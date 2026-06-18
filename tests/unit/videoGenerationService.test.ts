import { describe, expect, it, vi } from 'vitest';
import { VideoGenerationService, withTimeout } from '../../server/services/VideoGenerationService';

describe('VideoGenerationService', () => {
  it('wraps render prompts with strict YouTube Shorts output constraints', () => {
    const prompt = VideoGenerationService.buildStrictShortsPrompt(
      'A generic adult shopper taps an unbranded self-checkout screen.',
      { aspectRatio: '9:16', duration: '8s' }
    );

    expect(prompt).toContain('YouTube Shorts vertical portrait video only: 9:16, 1080x1920 pixels.');
    expect(prompt).toContain('Duration must be 8s');
    expect(prompt).toContain('Do not generate landscape, horizontal, widescreen, 16:9, square, or letterboxed output.');
    expect(prompt).toContain('SCENE PROMPT:');
    expect(prompt).toContain('A generic adult shopper taps an unbranded self-checkout screen.');
  });

  it('rejects with timeout and runs onTimeout callback', async () => {
    vi.useFakeTimers();
    const onTimeout = vi.fn();

    const pending = new Promise<void>(() => undefined);
    const promise = withTimeout('T', pending, 1000, onTimeout);

    const assertion = expect(promise).rejects.toThrow(/timed out/i);
    await vi.advanceTimersByTimeAsync(1001);
    await assertion;
    expect(onTimeout).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
