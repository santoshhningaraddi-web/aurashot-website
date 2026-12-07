import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import {
  initFaceEngine,
  isEngineReady,
  extractFaceDescriptors,
  matchDescriptorAgainstCandidates,
} from '../src/faceEngine.js';

describe('AuraShot AI Face Recognition Service', () => {
  it('loads neural face detection and 128-D recognition models', async () => {
    const ready = await initFaceEngine();
    expect(ready).toBe(true);
    expect(isEngineReady()).toBe(true);
  }, 30000);

  it('matches real human faces across cropped/mirrored selfie and group event photo', async () => {
    const groupPath = path.resolve(
      process.cwd(),
      '../frontend/public/images/promo-birthday.webp'
    );
    const otherPath = path.resolve(
      process.cwd(),
      '../frontend/public/images/hero-wedding.webp'
    );
    const groupBuf = fs.readFileSync(groupPath);
    const otherBuf = fs.readFileSync(otherPath);

    const [groupFaces, otherFaces] = await Promise.all([
      extractFaceDescriptors(groupBuf),
      extractFaceDescriptors(otherBuf),
    ]);
    expect(groupFaces.length).toBeGreaterThanOrEqual(2);
    expect(otherFaces.length).toBeGreaterThanOrEqual(1);

    // Extract a simulated mirrored webcam selfie of person #0 from the group photo
    const meta = await sharp(groupBuf).metadata();
    const scale = meta.width / 1280;
    const box = groupFaces[0].box;
    const pad = 65;
    const left = Math.max(0, Math.round(box.x * scale) - pad);
    const top = Math.max(0, Math.round(box.y * scale) - pad);
    const width = Math.min(meta.width - left, Math.round(box.width * scale) + pad * 2);
    const height = Math.min(meta.height - top, Math.round(box.height * scale) + pad * 2);

    const mirroredSelfie = await sharp(groupBuf)
      .extract({ left, top, width, height })
      .resize({ width: 480 })
      .flop()
      .modulate({ brightness: 1.1 })
      .jpeg({ quality: 88 })
      .toBuffer();

    const selfieFaces = await extractFaceDescriptors(mirroredSelfie, { includeFlipped: true });
    expect(selfieFaces.length).toBeGreaterThan(0);

    const queries = [
      selfieFaces[0].descriptor,
      ...(selfieFaces[0].altDescriptor ? [selfieFaces[0].altDescriptor] : []),
    ];
    const matches = matchDescriptorAgainstCandidates(queries, [
      { photoId: 'group-photo', faces: groupFaces },
      { photoId: 'unrelated-photo', faces: otherFaces },
    ]);

    expect(matches.some((m) => m.photoId === 'group-photo')).toBe(true);
    expect(matches.some((m) => m.photoId === 'unrelated-photo')).toBe(false);
  }, 30000);
});
