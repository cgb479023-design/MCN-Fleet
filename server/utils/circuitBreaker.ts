import { logger } from './logger';

export enum CircuitState {
  CLOSED,
  OPEN,
  HALF_OPEN
}

export class CircuitBreaker {
  private state: CircuitState = CircuitState.CLOSED;
  private failureCount: number = 0;
  private nextAttemptTime: number = 0;

  constructor(
    private failureThreshold: number,
    private resetTimeout: number
  ) {}

  public async execute<T>(action: () => Promise<T>, fallback?: () => Promise<T>): Promise<T> {
    if (this.state === CircuitState.OPEN) {
      if (Date.now() >= this.nextAttemptTime) {
        logger.info('[CircuitBreaker] State changing from OPEN to HALF_OPEN');
        this.state = CircuitState.HALF_OPEN;
      } else {
        logger.warn('[CircuitBreaker] Circuit is OPEN. Failing fast.');
        if (fallback) {
          return fallback();
        }
        throw new Error('Circuit Breaker is OPEN');
      }
    }

    try {
      const result = await action();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure(error);
      if (fallback) {
        return fallback();
      }
      throw error;
    }
  }

  private onSuccess() {
    if (this.state === CircuitState.HALF_OPEN) {
      logger.info('[CircuitBreaker] State changing from HALF_OPEN to CLOSED');
    }
    this.state = CircuitState.CLOSED;
    this.failureCount = 0;
  }

  private onFailure(error: any) {
    this.failureCount++;
    logger.error(`[CircuitBreaker] Failure recorded. Count: ${this.failureCount}`, error);
    
    if (this.state === CircuitState.HALF_OPEN || this.failureCount >= this.failureThreshold) {
      this.state = CircuitState.OPEN;
      this.nextAttemptTime = Date.now() + this.resetTimeout;
      logger.warn(`[CircuitBreaker] State changing to OPEN. Next attempt at ${new Date(this.nextAttemptTime).toISOString()}`);
    }
  }
}
