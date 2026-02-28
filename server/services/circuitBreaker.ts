import { SysLogService } from './sysLogService';
import { config } from '../config';

enum CircuitState {
  CLOSED,
  OPEN,
  HALF_OPEN
}

export class CircuitBreaker {
  private state: CircuitState = CircuitState.CLOSED;
  private failureCount: number = 0;
  private nextAttempt: number = Date.now();
  private readonly failureThreshold = config.circuitBreaker.failureThreshold;
  private readonly resetTimeout = config.circuitBreaker.resetTimeout;

  async execute<T>(action: () => Promise<T>, fallback?: () => Promise<T>): Promise<T> {
    if (this.state === CircuitState.OPEN) {
      if (Date.now() > this.nextAttempt) {
        SysLogService.info('[CircuitBreaker] State transitioning from OPEN to HALF_OPEN');
        this.state = CircuitState.HALF_OPEN;
      } else {
        SysLogService.warn('[CircuitBreaker] Circuit is OPEN. Failing fast.');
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
    this.failureCount = 0;
    if (this.state === CircuitState.HALF_OPEN) {
      SysLogService.info('[CircuitBreaker] State transitioning from HALF_OPEN to CLOSED');
      this.state = CircuitState.CLOSED;
    }
  }

  private onFailure(error: any) {
    this.failureCount++;
    if (this.failureCount >= this.failureThreshold) {
      SysLogService.error(`[CircuitBreaker] Failure threshold reached. Circuit transitioning to OPEN.`, { error: error.message });
      this.state = CircuitState.OPEN;
      this.nextAttempt = Date.now() + this.resetTimeout;
    }
  }
}
