export interface ErrorRecoveryPlan {
  category: 'PLATFORM_BUSY' | 'AUTH_REQUIRED' | 'SELECTOR_DRIFT' | 'QUALITY_GATE' | 'METADATA_CONTRACT' | 'NETWORK' | 'UNKNOWN';
  retryable: boolean;
  nextRetryAt: number | null;
  reason: string;
}

export class ErrorSelfHealingService {
  public static classify(message: string, retryCount: number = 0): ErrorRecoveryPlan {
    const text = String(message || '');
    const lower = text.toLowerCase();
    const retryDelayMinutes = Math.min(60, 5 * Math.pow(2, Math.max(0, retryCount)));

    if (/recoveronly did not find a generated video|did not find a generated video in dom or history/i.test(lower)) {
      return ErrorSelfHealingService.retry('SELECTOR_DRIFT', retryDelayMinutes, 'history_dom_contract_drift', retryCount);
    }

    if (/high traffic|too many requests|busy|rate limit|try again|temporarily unavailable/i.test(text)) {
      return ErrorSelfHealingService.retry('PLATFORM_BUSY', retryDelayMinutes, 'platform_backoff', retryCount);
    }

    if (/login|sign in|signed out|authorization required|oauth|account|captcha|consent|verify/i.test(lower)) {
      const minutes = Math.min(12 * 60, Math.max(5, 5 * Math.pow(2, Math.min(6, Math.max(0, retryCount)))));
      return {
        category: 'AUTH_REQUIRED',
        retryable: true,
        nextRetryAt: Date.now() + minutes * 60 * 1000,
        reason: 'await_authentication',
      };
    }

    if (/selector|locator|shadow dom|button|input|timeout|not visible|strict mode violation/i.test(lower)) {
      return ErrorSelfHealingService.retry('SELECTOR_DRIFT', retryDelayMinutes, 'semantic_selector_retry', retryCount);
    }

    if (/quality gate|asset_too|unknown_video_container|missing_file/i.test(lower)) {
      return {
        category: 'QUALITY_GATE',
        retryable: retryCount < 2,
        nextRetryAt: retryCount < 2 ? Date.now() + retryDelayMinutes * 60 * 1000 : null,
        reason: 'regenerate_asset',
      };
    }

    if (/metadata contract|missing_tag|missing_playlist|altered_content|schedule_missing|title_over_80/i.test(lower)) {
      return {
        category: 'METADATA_CONTRACT',
        retryable: false,
        nextRetryAt: null,
        reason: 'repair_manifest_metadata',
      };
    }

    if (/net::|network|econn|socket|fetch|http 5\d\d/i.test(lower)) {
      return ErrorSelfHealingService.retry('NETWORK', retryDelayMinutes, 'network_backoff', retryCount);
    }

    return {
      category: 'UNKNOWN',
      retryable: retryCount < 1,
      nextRetryAt: retryCount < 1 ? Date.now() + retryDelayMinutes * 60 * 1000 : null,
      reason: 'single_unknown_retry',
    };
  }

  private static retry(category: ErrorRecoveryPlan['category'], minutes: number, reason: string, retryCount: number): ErrorRecoveryPlan {
    const retryable = retryCount < 2;
    return {
      category,
      retryable,
      nextRetryAt: retryable ? Date.now() + minutes * 60 * 1000 : null,
      reason,
    };
  }
}
