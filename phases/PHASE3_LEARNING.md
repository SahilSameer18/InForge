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

- [ ] **Module 3.1**: Redis Internals, Connection Resilience & Circuit Breaking *(Active)*
- [ ] **Module 3.2**: BullMQ Mechanics & Multi-Queue Worker Architecture *(Upcoming)*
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
  retryStrategy(attempt) {
    return Math.min(attempt * 200, 5000); // 200ms, 400ms, 800ms... capped at 5s
  }
  ```
- **Circuit Breaker Pattern**:
  A software switch that guards external dependencies:
  - **CLOSED (Normal)**: Requests pass through to Redis.
  - **OPEN (Tripped)**: Redis has failed consecutive requests; the circuit breaker immediately throws `RedisUnavailableError` without attempting network I/O, protecting response times.
  - **HALF-OPEN (Probing)**: After a cooldown period, allows one probe request through to see if Redis has recovered.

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

---

# Module 3.2: BullMQ Mechanics & Multi-Queue Worker Architecture
*(To be populated and explored during Subphase 3.2 implementation)*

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
