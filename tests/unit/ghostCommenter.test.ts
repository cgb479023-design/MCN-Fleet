import { describe, expect, it } from 'vitest';
import { GhostCommenter } from '../../server/services/ghostCommenter';

describe('GhostCommenter growth compliance', () => {
  it('does not dispatch secondary-account comments', async () => {
    const result = await new GhostCommenter().dispatchSwarm('https://youtu.be/test', ['blocked']);

    expect(result).toEqual({ attempted: 0, posted: 0, failed: 0 });
  });
});
