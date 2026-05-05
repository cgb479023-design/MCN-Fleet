import { describe, expect, it } from 'vitest';
import { DopamineService } from '../../server/services/dopamineService';

describe('DopamineService growth compliance', () => {
  it('blocks secondary comment swarm at the service boundary', async () => {
    const previous = process.env.ALLOW_SECONDARY_COMMENT_SWARM;
    process.env.ALLOW_SECONDARY_COMMENT_SWARM = 'true';

    try {
      const count = await new DopamineService().deployGhostFleet('KAREN_AI', 'https://youtu.be/test', 5);
      expect(count).toBe(0);
    } finally {
      if (previous === undefined) {
        delete process.env.ALLOW_SECONDARY_COMMENT_SWARM;
      } else {
        process.env.ALLOW_SECONDARY_COMMENT_SWARM = previous;
      }
    }
  });
});
