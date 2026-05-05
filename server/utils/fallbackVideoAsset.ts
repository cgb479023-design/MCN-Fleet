import fs from 'fs';
import path from 'path';

function looksLikeMp4(filePath: string): boolean {
  const stat = fs.statSync(filePath);
  if (stat.size < 1024) {
    return false;
  }

  const fd = fs.openSync(filePath, 'r');
  try {
    const header = Buffer.alloc(64);
    const bytesRead = fs.readSync(fd, header, 0, header.length, 0);
    const slice = header.subarray(0, bytesRead).toString('latin1');
    return slice.includes('ftyp') || slice.includes('mdat') || slice.includes('moov');
  } finally {
    fs.closeSync(fd);
  }
}

export function getBestFallbackVideoAsset(): string {
  const assetDir = path.join(process.cwd(), 'assets');
  const preferred = [
    path.join(assetDir, 'real_video.mp4'),
    path.join(assetDir, 'dummy_vids_export.mp4')
  ];

  const candidates = fs.existsSync(assetDir)
    ? Array.from(
        new Set([
          ...preferred,
          ...fs.readdirSync(assetDir)
            .filter((entry) => entry.toLowerCase().endsWith('.mp4'))
            .map((entry) => path.join(assetDir, entry))
        ])
      )
    : preferred;

  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    if (looksLikeMp4(candidate)) {
      return candidate;
    }
  }

  throw new Error(`No valid fallback MP4 asset found in ${assetDir}`);
}
