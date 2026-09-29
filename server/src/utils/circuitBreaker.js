/**
 * Circuit Breaker States
 */
export const CIRCUIT_STATES = {
  CLOSED: "CLOSED",       // Normal operation: all operations executed
  OPEN: "OPEN",           // Tripped: fails fast without attempting I/O
  HALF_OPEN: "HALF_OPEN", // Cooldown passed: allows 1 probe to test recovery
};

/**
 * Custom error thrown when an operation is rejected by an open circuit breaker.
 */
export class CircuitBreakerOpenError extends Error {
  constructor(message = "Circuit breaker is OPEN: service is degraded") {
    super(message);
    this.name = "CircuitBreakerOpenError";
    this.statusCode = 503;
  }
}

/**
 * Enterprise-grade 3-state Circuit Breaker.
 * Protects applications from cascading latency failures and socket hangs when external
 * dependencies (such as Redis or third-party APIs) experience downtime or rate limiting.
 */
export class CircuitBreaker {
  /**
   * @param {Object} options
   * @param {number} [options.failureThreshold=5] - Consecutive failures before tripping to OPEN
   * @param {number} [options.resetTimeoutMs=10000] - Duration circuit remains OPEN before probing in HALF_OPEN
   * @param {number} [options.operationTimeoutMs=1500] - Per-operation execution timeout
   */
  constructor({
    failureThreshold = 5,
    resetTimeoutMs = 10000,
    operationTimeoutMs = 1500,
    name = "RedisCircuitBreaker",
  } = {}) {
    this.failureThreshold = failureThreshold;
    this.resetTimeoutMs = resetTimeoutMs;
    this.operationTimeoutMs = operationTimeoutMs;
    this.name = name;

    this.state = CIRCUIT_STATES.CLOSED;
    this.consecutiveFailures = 0;
    this.lastFailureTime = null;
    this.probeInProgress = false;
  }

  /**
   * Returns current internal state of the circuit breaker.
   *
   * @returns {{ state: string, consecutiveFailures: number, lastFailureTime: number|null }}
   */
  getStatus() {
    this._checkHalfOpenTransition();
    return {
      name: this.name,
      state: this.state,
      consecutiveFailures: this.consecutiveFailures,
      lastFailureTime: this.lastFailureTime,
    };
  }

  /**
   * Checks if cooldown period has elapsed to move from OPEN to HALF_OPEN.
   * @private
   */
  _checkHalfOpenTransition() {
    if (this.state === CIRCUIT_STATES.OPEN) {
      const elapsed = Date.now() - (this.lastFailureTime || 0);
      if (elapsed >= this.resetTimeoutMs) {
        this.state = CIRCUIT_STATES.HALF_OPEN;
        this.probeInProgress = false;
        console.warn(`⚡ [${this.name}] Cooldown elapsed (${elapsed}ms). Transitioning to HALF_OPEN (probing).`);
      }
    }
  }

  /**
   * Records a successful operation and resets counters.
   * @private
   */
  _onSuccess() {
    if (this.state === CIRCUIT_STATES.HALF_OPEN) {
      console.log(`✅ [${this.name}] Probe succeeded. Circuit reset to CLOSED.`);
    }
    this.consecutiveFailures = 0;
    this.state = CIRCUIT_STATES.CLOSED;
    this.probeInProgress = false;
  }

  /**
   * Records a failure and evaluates whether to trip to OPEN.
   * @param {Error} error
   * @private
   */
  _onFailure(error) {
    this.consecutiveFailures += 1;
    this.lastFailureTime = Date.now();

    if (this.state === CIRCUIT_STATES.HALF_OPEN) {
      console.error(`❌ [${this.name}] Probe failed in HALF_OPEN: ${error.message}. Returning to OPEN.`);
      this.state = CIRCUIT_STATES.OPEN;
      this.probeInProgress = false;
      return;
    }

    if (this.consecutiveFailures >= this.failureThreshold) {
      if (this.state !== CIRCUIT_STATES.OPEN) {
        console.error(
          `🚨 [${this.name}] ${this.consecutiveFailures} consecutive failures reached threshold (${this.failureThreshold}). Circuit tripped to OPEN.`
        );
      }
      this.state = CIRCUIT_STATES.OPEN;
    }
  }

  /**
   * Executes an asynchronous operation wrapped with timeout and circuit state protections.
   *
   * @template T
   * @param {() => Promise<T>} operation - Function returning the promise to execute
   * @param {((error: Error) => Promise<T>|T)|null} [fallback=null] - Optional fallback handler
   * @param {number} [timeoutMs] - Optional override for operation timeout
   * @returns {Promise<T>}
   */
  async execute(operation, fallback = null, timeoutMs = this.operationTimeoutMs) {
    this._checkHalfOpenTransition();

    // 1. If circuit is OPEN, fail fast immediately
    if (this.state === CIRCUIT_STATES.OPEN) {
      const openError = new CircuitBreakerOpenError(
        `Service unavailable: ${this.name} circuit is OPEN. Consecutive failures: ${this.consecutiveFailures}`
      );
      if (typeof fallback === "function") {
        return fallback(openError);
      }
      throw openError;
    }

    // 2. If in HALF_OPEN, permit exactly one probe at a time
    if (this.state === CIRCUIT_STATES.HALF_OPEN) {
      if (this.probeInProgress) {
        const probeBusyError = new CircuitBreakerOpenError(
          `Service degraded: ${this.name} is probing recovery in HALF_OPEN.`
        );
        if (typeof fallback === "function") {
          return fallback(probeBusyError);
        }
        throw probeBusyError;
      }
      this.probeInProgress = true;
    }

    // 3. Execute with bounded timeout
    let timerId = null;
    const timeoutPromise = new Promise((_, reject) => {
      timerId = setTimeout(() => {
        reject(new Error(`[${this.name}] Operation timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    });

    try {
      const result = await Promise.race([operation(), timeoutPromise]);
      clearTimeout(timerId);
      this._onSuccess();
      return result;
    } catch (err) {
      clearTimeout(timerId);
      this._onFailure(err);

      if (typeof fallback === "function") {
        return fallback(err);
      }
      throw err;
    }
  }

  /**
   * Resets the circuit breaker to clean CLOSED state (useful in test teardowns).
   */
  reset() {
    this.state = CIRCUIT_STATES.CLOSED;
    this.consecutiveFailures = 0;
    this.lastFailureTime = null;
    this.probeInProgress = false;
  }
}

// Global Singleton Instance for Redis Operations
export const redisCircuitBreaker = new CircuitBreaker({
  name: "RedisCircuitBreaker",
  failureThreshold: 5,
  resetTimeoutMs: 10000,
  operationTimeoutMs: 1500,
});

/**
 * Convenient wrapper executing an operation guarded by the global Redis circuit breaker.
 *
 * @template T
 * @param {() => Promise<T>} operation
 * @param {((error: Error) => Promise<T>|T)|null} [fallback=null]
 * @param {number} [timeoutMs=1500]
 * @returns {Promise<T>}
 */
export async function withRedisFallback(operation, fallback = null, timeoutMs = 1500) {
  return redisCircuitBreaker.execute(operation, fallback, timeoutMs);
}

export default redisCircuitBreaker;