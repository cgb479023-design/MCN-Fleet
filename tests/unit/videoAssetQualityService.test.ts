import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import { VideoAssetQualityService } from '../../server/services/VideoAssetQualityService';

describe('VideoAssetQualityService', () => {
  const dir = path.join(process.cwd(), '.runtime');

  it('accepts a sufficiently large mp4 container', () => {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'quality_valid.mp4');
    fs.writeFileSync(file, Buffer.concat([
      Buffer.from([0, 0, 0, 24]),
      Buffer.from('ftypisom'),
      Buffer.alloc(100_000),
    ]));

    const report = VideoAssetQualityService.inspect(file, { probe: false });

    expect(report.status).toBe('PASSED');
    expect(report.container).toBe('mp4');
    expect(report.probeStatus).toBe('UNAVAILABLE');
    expect(report.reasons).toEqual([]);
  });

  it('rejects tiny or unknown assets before upload', () => {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'quality_invalid.mp4');
    fs.writeFileSync(file, Buffer.alloc(32));

    const report = VideoAssetQualityService.inspect(file, { probe: false });

    expect(report.status).toBe('FAILED');
    expect(report.reasons).toContain('asset_too_small');
    expect(report.reasons).toContain('unknown_video_container');
  });

  it('accepts strict 9:16 ffprobe metadata in the 8-10 second shorts window', () => {
    const report = VideoAssetQualityService.evaluateFfprobePayload({
      streams: [{
        codec_type: 'video',
        codec_name: 'h264',
        width: 1080,
        height: 1920,
        duration: '8.9'
      }],
      format: { duration: '8.9' }
    });

    expect(report).toMatchObject({
      probeStatus: 'PASSED',
      width: 1080,
      height: 1920,
      durationSeconds: 8.9,
      aspectRatio: 0.5625,
      videoCodec: 'h264',
      hasVideoStream: true,
      reasons: []
    });
  });

  it('resolves FFPROBE_PATH before bundled ffprobe', () => {
    const previous = process.env.FFPROBE_PATH;
    process.env.FFPROBE_PATH = 'custom-ffprobe';

    try {
      expect(VideoAssetQualityService.resolveFfprobePath()).toBe('custom-ffprobe');
    } finally {
      if (previous === undefined) {
        delete process.env.FFPROBE_PATH;
      } else {
        process.env.FFPROBE_PATH = previous;
      }
    }
  });

  it('rejects non-vertical or wrong-duration ffprobe metadata', () => {
    const report = VideoAssetQualityService.evaluateFfprobePayload({
      streams: [{
        codec_type: 'video',
        codec_name: 'h264',
        width: 1920,
        height: 1080,
        duration: '14.2'
      }],
      format: { duration: '14.2' }
    });

    expect(report.probeStatus).toBe('FAILED');
    expect(report.reasons).toContain('not_9_16_vertical');
    expect(report.reasons).toContain('video_too_long');
  });
});
