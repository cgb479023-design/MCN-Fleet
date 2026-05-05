import { describe, expect, it } from 'vitest';
import { ViralProtocolValidator } from '../../server/services/ViralProtocolValidator';

describe('ViralProtocolValidator', () => {
  it('repairs a safe prompt into a machine-verifiable 7-point prompt', () => {
    const result = ViralProtocolValidator.enforce({
      videoPrompt: 'A generic adult shopper taps an unbranded self-checkout screen and gets harmless foam sprayed on their jacket.',
      viralProtocol: ViralProtocolValidator.defaultSpec()
    });

    expect(result.passed).toBe(true);
    expect(result.repairedPrompt).toContain('0.0s');
    expect(result.repairedPrompt).toContain('seamless loop');
    expect(result.repairedPrompt).toContain('photorealistic grainy low-fi');
  });

  it('rejects invalid timeline constraints', () => {
    const result = ViralProtocolValidator.enforce({
      videoPrompt: 'A generic adult shopper taps an unbranded self-checkout screen.',
      viralProtocol: {
        ...ViralProtocolValidator.defaultSpec(),
        hookWindowSeconds: 1.4,
        payoffStartSecond: 8.0
      }
    });

    expect(result.passed).toBe(false);
    expect(result.errors).toContain('hookWindowSeconds_must_be_lte_1_0');
    expect(result.errors).toContain('payoffStartSecond_must_be_4_5_to_7_5');
  });

  it('rejects forbidden brands and cinematic style', () => {
    const result = ViralProtocolValidator.enforce({
      videoPrompt: 'Cinematic studio lighting of a Tesla robot dog near a police protest.',
      viralProtocol: ViralProtocolValidator.defaultSpec()
    });

    expect(result.passed).toBe(false);
    expect(result.errors).toContain('forbidden:brand_or_ip');
    expect(result.errors).toContain('forbidden:cinematic_or_studio_style');
    expect(result.errors).toContain('forbidden:politics_or_law_enforcement');
  });
});
