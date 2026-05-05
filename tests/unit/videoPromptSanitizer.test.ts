import { describe, expect, it } from 'vitest';
import { VideoPromptSanitizer } from '../../server/services/VideoPromptSanitizer';

describe('VideoPromptSanitizer', () => {
  it('extracts clean render prompt from internal evolution directives', () => {
    const prompt = [
      'A clean vertical product-style shot of a glowing glass cube on a desk.',
      '[SOURCE_GENE GENE_1] Use a fast AI reveal.',
      '[RETENTION_GENOME] Hook viewers inside 1.1s with a surge cadence.',
      '[FAILURE_IMMUNITY] Avoid prior failure tags: low_hook.'
    ].join(' ');

    const renderPrompt = VideoPromptSanitizer.toRenderPrompt(prompt, 'test');

    expect(renderPrompt).toContain('product-style shot');
    expect(renderPrompt).toContain('glowing glass cube');
    expect(renderPrompt).not.toContain('[SOURCE_GENE');
    expect(renderPrompt).not.toContain('[RETENTION_GENOME]');
    expect(renderPrompt).not.toContain('[FAILURE_IMMUNITY]');
  });

  it('does not rewrite camera shot into equipment', () => {
    expect(VideoPromptSanitizer.sanitize('A clean product shot of a cube')).toContain('product shot');
  });
});
