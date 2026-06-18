import { describe, expect, it, vi } from 'vitest';
import { BaseVideoGenerator } from '../../server/matrix/generators/BaseVideoGenerator';

class TestGenerator extends BaseVideoGenerator {
  public override async generate(): Promise<string> {
    return 'noop';
  }
}

describe('BaseVideoGenerator.cleanup', () => {
  it('does not hang if context.close never resolves', async () => {
    vi.useFakeTimers();

    const gen = new TestGenerator('TestGen', 'TEST') as any;
    gen.context = { close: () => new Promise(() => undefined) };

    const cleanupPromise = gen.cleanup();
    await vi.advanceTimersByTimeAsync(15001);
    await expect(cleanupPromise).resolves.toBeUndefined();

    vi.useRealTimers();
  });
});

