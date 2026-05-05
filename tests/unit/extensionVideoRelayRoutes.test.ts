import { describe, expect, it } from 'vitest';
import { decodeExtensionVideoPayload } from '../../server/routes/extensionVideoRelayRoutes';

describe('extension video relay payload validation', () => {
  it('decodes valid mp4 base64 payloads', () => {
    const result = decodeExtensionVideoPayload({
      manifestId: 'manifest:123',
      mimeType: 'video/mp4',
      base64: Buffer.from('video-bytes').toString('base64'),
    });

    expect(result.manifestId).toBe('manifest123');
    expect(result.mimeType).toBe('video/mp4');
    expect(result.buffer.toString()).toBe('video-bytes');
  });

  it('rejects non-video MIME types', () => {
    expect(() =>
      decodeExtensionVideoPayload({
        mimeType: 'text/html',
        base64: Buffer.from('<html>').toString('base64'),
      }),
    ).toThrow(/Unsupported video MIME type/);
  });

  it('rejects invalid base64 payloads', () => {
    expect(() =>
      decodeExtensionVideoPayload({
        mimeType: 'video/mp4',
        base64: 'not base64!',
      }),
    ).toThrow(/Invalid or missing Base64/);
  });
});
