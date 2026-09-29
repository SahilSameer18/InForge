# InForge — Phase 3 Distributed Systems & Asynchronous Engineering Learning Guide

> **Document Role**: Living Learning & Conceptual Curriculum for Phase 3.  
> **Approach**: Updated progressively along with implementation. Each subphase's module is studied before writing code, and enriched with real-world observations and empirical test results upon completion.

---

## The Big Picture: Why Do We Need Queues & Asynchrony?

### The Problem With Synchronous Request Threads
In Phases 1 and 2, when a user clicked "Sync" or "Approve All", the Express HTTP thread handled the entire operation:
1. Contacted Google's Gmail API over HTTPS (300–800ms).
2. Contacted Google's Gemini AI endpoint for Tier-2 classifications (1000–3000ms).
3. Evaluated rules and performed database transactions.
4. Sent the HTTP response back to the client.

In Node.js, the **Event Loop is single-threaded**. While asynchronous I/O (`await fetch()`) does not block the thread while waiting for a socket, **holding open an HTTP connection for 4 to 8 seconds causes fatal scalability bottlenecks**:
- **Client Timeouts:** Mobile networks drop connections after a few seconds of silence.
- **Connection Saturation:** Reverse proxies (Nginx, Cloudflare) and load balancers have strict connection limits (e.g., 100 concurrent HTTP requests). A few large mailbox syncs can starve all other users from loading the application.
- **Zero Retry Guarantees:** If the server process restarts while handling an HTTP request, the client receives a broken connection (`ECONNRESET`), half-finished database writes, and zero recovery.

### The Asynchronous Event-Driven Solution
Instead of doing heavy work inside the HTTP request-response cycle, we split our system into two distinct worlds:
1. **The Request Thread (Fast & Ephemeral)**:
   Takes the user's intent, validates the input, places a tiny "Job Ticket" into Redis in $<10\text{ ms}$, returns `HTTP 202 Accepted`, and closes the connection immediately.
2. **The Worker Process (Resilient & Durable)**:
   A pool of background worker processes picks up job tickets from Redis, executes the slow network I/O, retries upon network hiccups, and writes the final results into PostgreSQL.

---

## Phase 3 Curriculum Index

- [x] **Module 3.1**: Redis Internals, Connection Resilience & Circuit Breaking *(Completed ✅)*
- [x] **Module 3.2**: BullMQ Mechanics & Multi-Queue Worker Architecture *(Completed ✅)*
- [ ] **Module 3.3**: Async Sync Pipeline & Per-Account Concurrency Control *(Upcoming)*
- [ ] **Module 3.4**: Async AI Classification & Token Rate Management *(Upcoming)*
- [ ] **Module 3.5**: Cryptographic Idempotency & Mutation Execution Queues *(Upcoming)*
- [ ] **Module 3.6**: Reliability Engine: Backoff, Jitter & Dead-Letter Queues (DLQ) *(Upcoming)*
- [ ] **Module 3.7**: Real-Time Webhook Pipeline & Pub/Sub Ingestion *(Upcoming)*
- [ ] **Module 3.8**: Watch Renewal Maintenance & Confirmed Unsubscribe Automation *(Upcoming)*

---

# Module 3.1: Redis Internals, Connection Resilience & Circuit Breaking

### 1. What Are We Doing?
Connecting InForge to an in-memory Redis instance using `ioredis`, and wrapping our connection with an automated reconnection strategy, event monitors, and an architectural **Circuit Breaker**.

### 2. Why Are We Doing This?
If your application depends on Redis to enqueue jobs, **what happens when Redis restarts, suffers a network blip, or exceeds its memory limit?**
- A naive application crashes with `UnhandledPromiseRejection: Redis connection lost`.
- Or incoming HTTP requests hang for 60 seconds waiting for a socket timeout, crashing the web server.
- **Our Goal**: We treat Redis as a *performance buffer*, not a system of record. If Redis is down, reads from PostgreSQL must continue normally. Only write queues fail fast with an informative `HTTP 503 Service Unavailable`.

### 3. How It Works Under the Hood
- **Single-Threaded In-Memory Event Loop**: Redis executes all commands in memory with sub-millisecond latency using an optimized single-threaded event loop and non-blocking sockets.
- **Connection State Machine in `ioredis`**:
  $$\text{Connecting} \longrightarrow \text{Ready} \longleftrightarrow \text{Reconnecting} \longrightarrow \text{Closed}$$
- **Reconnection Strategy**: If the TCP socket drops, `ioredis` invokes `retryStrategy(attempt)`. Instead of blasting Redis with 1000 reconnection attempts per second (which crashes a recovering Redis server), we use a **capped exponential backoff**:
  ```javascript
  function calculateRetryDelay(times) {
    return Math.min(50 * Math.pow(2, times), 3000); // 50ms, 100ms, 200ms... capped at 3000ms
  }
  ```
- **Circuit Breaker Pattern**:
  A software switch that guards external dependencies:
  - **CLOSED (Normal)**: Requests pass through to Redis.
  - **OPEN (Tripped)**: Redis has failed 5 consecutive requests; the circuit breaker immediately throws `CircuitBreakerOpenError` without attempting network I/O, protecting response times.
  - **HALF-OPEN (Probing)**: After a 10s cooldown period, allows one probe request through to see if Redis has recovered.

### 4. Alternatives & Trade-offs
| Solution | Pros | Cons | Why InForge Chose Redis |
| :--- | :--- | :--- | :--- |
| **Redis** | Blazing fast ($<1\text{ms}$ latency); rich data structures (Hashes, Sorted Sets, Streams); native TTL expiry. | In-memory storage is expensive; data can be lost if persistence is misconfigured. | **Winner**: Industry standard for fast job queues and caching; backed by BullMQ. |
| **PostgreSQL Table Queue (`SKIP LOCKED`)** | No extra infrastructure needed; ACID transactions guarantee 100% persistence. | High write load generates table bloat (`VACUUM` overhead); polling creates database CPU spikes at scale. | Neon DB is serverless; putting 1,000 transient queue operations/min into Postgres wastes connection pools. |
| **RabbitMQ** | Purpose-built message broker; advanced routing (exchanges, topics); durable disk queues. | Heavy Erlang runtime; complex setup; requires dedicated management and monitoring. | Overkill for email background jobs; doesn't offer Redis's caching/locking primitives. |

### 5. Failure Modes & Chaos Scenarios
- **Scenario: Upstash Free-Tier Daily Command Limit Exceeded (10,000 commands/day)**:
  - *Symptom*: Redis rejects commands with `ERR daily quota exceeded`.
  - *InForge Defense*: Circuit breaker trips to OPEN. The API server stays alive; users can still read all past emails from PostgreSQL. The UI displays an informative alert instead of an infinite loading spinner.

### 6. Empirical Observations, Gotchas & Lessons Learned (Subphase 3.1)
- **Gotcha 1: BullMQ's `maxRetriesPerRequest: null` Mandate**:
  BullMQ strictly requires `maxRetriesPerRequest: null` because worker queue pollers (`BRPOPLPUSH`) must be allowed to wait indefinitely without per-request retry aborts. If this is omitted, BullMQ crashes on boot.
- **Gotcha 2: Upstash Cloud TLS Handshake**:
  Upstash connections use TLS (`rediss://`). When configuring `ioredis`, passing `tls: { rejectUnauthorized: false }` ensures reliable handshakes across varied cloud environments without SSL negotiation drops.
- **Gotcha 3: Testing Express 5 Routes**:
  Express 5 routes should not be inspected via private internals like `app._router.stack`. Using ephemeral test HTTP servers (`startTestServer()`) ensures tests execute against the real HTTP network stack and verify true end-to-end status codes.
- **Empirical Measurement**:
  In our automated test run, the Circuit Breaker rejected operations in the `OPEN` state in **0ms** (without executing network I/O), preventing a 1500ms socket timeout per request during outages. Upstash live PING latency measured at **600ms** over TLS, and the `/api/health` contract verified cleanly.

---

# Module 3.2: BullMQ Mechanics & Multi-Queue Worker Architecture

### 1. What Are We Doing?
We are installing **BullMQ** (the modern, TypeScript-native Redis queue engine for Node.js) and creating a structured **multi-queue background architecture** with:
- 5 dedicated queues: `sync`, `classify`, `actions`, `unsubscribe`, and `maintenance`.
- Standardized job options (`removeOnComplete`, `removeOnFail`) to protect Redis memory.
- A **Queue Service** (`services/queue.service.js`) for queue metrics and health monitoring.
- A **Worker Lifecycle Coordinator** (`workers/index.js`) featuring **Graceful Shutdown** (`SIGTERM` / `SIGINT`).

### 2. Why Are We Doing This?

#### Problem 1: The "Single Queue Traffic Jam" (Head-of-Line Blocking)
If an application puts all jobs into a single `tasks` queue:
- User A triggers an initial sync of 2,000 emails.
- User B clicks "Approve 1 urgent recommendation".
- **Result:** User B's urgent 100ms action is stuck behind 2,000 slow email sync jobs!
- **Our Solution:** Separate queues with dedicated concurrency. User B's `actions` queue processes instantly on its own worker pool, completely decoupled from User A's `sync` queue.

#### Problem 2: Why Not Just Use Raw Redis Lists (`LPUSH` / `RPOP`)?
Building queues with raw Redis lists seems simple at first, but fails in production:
- **No Atomic Lock**: If Worker 1 crashes while processing a job popped with `RPOP`, the job is lost forever.
- **No Concurrency Limits**: Hard to enforce "run at most 2 AI classifications at once" across distributed servers without complex distributed semaphores.
- **BullMQ Solution**: Uses atomic Lua scripts (`EVAL`) so job state transitions (`wait` $\to$ `active` $\to$ `completed`) are ACID-atomic inside Redis. If a worker crashes, BullMQ's **stall detector** automatically recovers the orphaned job!

#### Problem 3: The Mid-Deployment Worker Crash
When you deploy new code to production, the hosting platform (Docker, Render, Kubernetes) sends a `SIGTERM` signal to terminate the process:
- A naive app dies immediately. An active Gmail mutation or database transaction is sliced in half.
- **Our Solution (Graceful Shutdown Coordinator)**:
  1. Intercept `SIGTERM` and `SIGINT`.
  2. Tell all queue workers to **stop accepting new jobs**.
  3. Grant in-flight active jobs a **10-second drain window** to finish cleanly.
  4. Close all queues and the Redis connection cleanly before `process.exit(0)`.

### 3. How It Works Under the Hood: BullMQ Redis Anatomy

For every queue (e.g. `sync`), BullMQ manages internal Redis keys:
```text
bull:sync:id         -> String (Atomic autoincrement integer for job IDs)
bull:sync:wait       -> List (Job IDs waiting to be picked up)
bull:sync:active     -> List (Job IDs currently being executed by a worker)
bull:sync:completed  -> Sorted Set (Job IDs with completion timestamps)
bull:sync:failed     -> Sorted Set (Job IDs with failure error stacks)
bull:sync:<id>       -> Hash (Full job payload: { accountId, userId, syncType })
```

#### The Worker State Machine
$$\text{wait} \xrightarrow{\text{BRPOPLPUSH}} \text{active} \xrightarrow{\text{Job finished}} \text{completed}$$
$$\text{active} \xrightarrow{\text{Unhandled error}} \text{failed} \xrightarrow{\text{retry strategy}} \text{delayed} \to \text{wait}$$

### 4. Alternatives & Trade-offs
| Architecture | Latency | Complexity | Durability | Why InForge Chose BullMQ |
| :--- | :--- | :--- | :--- | :--- |
| **BullMQ + Redis** | $<2\text{ms}$ | Medium | High (with Redis AOF) | **Winner**: Ultra-fast, native Node.js event-driven streams, distributed locks, stall recovery. |
| **Apache Kafka** | $10\text{--}50\text{ms}$ | Very High | Extreme (Log-based) | Overkill for email tasks; Kafka lacks built-in job retry delay and job-level state tracking. |
| **Agenda (MongoDB)** | $50\text{--}200\text{ms}$| Low | Medium | Requires MongoDB; polling-based execution introduces latency and database CPU load. |
| **RabbitMQ** | $5\text{--}15\text{ms}$ | High | High | Good broker, but requires separate AMQP management and lacks BullMQ's rich Node.js ecosystem. |

### 5. Failure Modes & Edge Cases
- **Scenario: Worker stalls or process runs out of memory (OOM)**:
  - *Mechanism*: BullMQ workers update an internal lock token every `lockDuration / 2` ms.
  - *Recovery*: If a worker dies, the lock expires. Another worker's stall detector identifies the stalled job, moves it back to `wait`, and emits a `'stalled'` event for logging.

### 6. Empirical Observations, Gotchas & Lessons Learned (Subphase 3.2)
- **Gotcha 1: Dedicated Client Management in BullMQ Workers**:
  BullMQ workers require dedicated Redis client connections with `maxRetriesPerRequest: null`. Passing a duplicated client (`client.duplicate()`) means the worker does not automatically close that duplicate socket when `worker.close()` finishes. In `workers/index.js`, we store `worker._dedicatedRedisClient = redisClient` and close both during `shutdownWorkers()`.
- **Gotcha 2: Redis Client Teardown Hanging with `quit()`**:
  Calling `redisClient.quit()` can hang indefinitely waiting for background packets or blocking commands to drain. In `config/redis.js`, wrapping `quit()` in `Promise.race([client.quit(), timeout(1000)])` followed by a forced `disconnect()` cut test teardown latency from 120s down to <1.5s.
- **Gotcha 3: Error Isolation in BullMQ Workers**:
  Unhandled errors inside a worker's job processor (`job.process()`) transition the job to `failed` and emit the `'failed'` event. Listening on `worker.on('error', ...)` and `worker.on('failed', ...)` ensures that bad user payloads or simulated exceptions never crash the parent Node.js runtime.
- **Empirical Measurement**:
  In our automated test run (`test-3.2-queues.js`), all 5 queues initialized, jobs enqueued and processed asynchronously, failed jobs cleanly caught, queue metrics updated, and the full teardown completed in 3.26s.

---

# Module 3.3: Async Sync Pipeline & Per-Account Concurrency Control
*(To be populated and explored during Subphase 3.3 implementation)*

---

# Module 3.4: Async AI Classification & Token Rate Management
*(To be populated and explored during Subphase 3.4 implementation)*

---

# Module 3.5: Cryptographic Idempotency & Mutation Execution Queues
*(To be populated and explored during Subphase 3.5 implementation)*

---

# Module 3.6: Reliability Engine: Backoff, Jitter & Dead-Letter Queues (DLQ)
*(To be populated and explored during Subphase 3.6 implementation)*

---

# Module 3.7: Real-Time Webhook Pipeline & Pub/Sub Ingestion
*(To be populated and explored during Subphase 3.7 implementation)*

---

# Module 3.8: Watch Renewal Maintenance & Confirmed Unsubscribe Automation
*(To be populated and explored during Subphase 3.8 implementation)*
