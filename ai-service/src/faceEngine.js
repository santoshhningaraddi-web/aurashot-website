import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import sharp from 'sharp';

const require = createRequire(import.meta.url);
const faceapi = require('@vladmandic/face-api/dist/face-api.node-wasm.js');
const { tf } = faceapi;

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let modelsLoaded = false;
let loadingPromise = null;

function resolveModelDir() {
  if (process.env.MODEL_DIR && fs.existsSync(process.env.MODEL_DIR)) {
    return process.env.MODEL_DIR;
  }
  const bundled = path.resolve(__dirname, '../node_modules/@vladmandic/face-api/model');
  if (fs.existsSync(bundled)) return bundled;
  throw new Error('Face recognition model weights directory not found');
}

export async function initFaceEngine() {
  if (modelsLoaded) return true;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    const wasmDir = path.resolve(__dirname, '../node_modules/@tensorflow/tfjs-backend-wasm/dist/');
    if (tf.wasm?.setWasmPaths && fs.existsSync(wasmDir)) {
      tf.wasm.setWasmPaths(wasmDir + path.sep);
    }
    try {
      await tf.setBackend('wasm');
      await tf.ready();
    } catch {
      await tf.setBackend('cpu');
      await tf.ready();
    }
    const modelDir = resolveModelDir();
    await Promise.all([
      faceapi.nets.ssdMobilenetv1.loadFromDisk(modelDir),
      faceapi.nets.tinyFaceDetector.loadFromDisk(modelDir),
      faceapi.nets.faceLandmark68Net.loadFromDisk(modelDir),
      faceapi.nets.faceRecognitionNet.loadFromDisk(modelDir),
    ]);
    modelsLoaded = true;
    console.log(`[AI] Face recognition models loaded from ${modelDir} (backend: ${tf.getBackend()})`);
    return true;
  })();

  return loadingPromise;
}

export function isEngineReady() {
  return modelsLoaded;
}

function computeBoxIoU(boxA, boxB) {
  const x1 = Math.max(boxA.x, boxB.x);
  const y1 = Math.max(boxA.y, boxB.y);
  const x2 = Math.min(boxA.x + boxA.width, boxB.x + boxB.width);
  const y2 = Math.min(boxA.y + boxA.height, boxB.y + boxB.height);
  const intersection = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  if (intersection <= 0) return 0;
  const areaA = Math.max(1, boxA.width * boxA.height);
  const areaB = Math.max(1, boxB.width * boxB.height);
  return intersection / (areaA + areaB - intersection);
}

async function detectWithBuffer(rawBuffer, width, height, channels) {
  const tensor = tf.tensor3d(new Uint8Array(rawBuffer), [height, width, channels], 'int32');
  try {
    const ssdDetections = await faceapi
      .detectAllFaces(tensor, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.34 }))
      .withFaceLandmarks()
      .withFaceDescriptors();

    const merged = [...ssdDetections];

    // Use TinyFaceDetector when SSD finds nothing, or to pick up high-confidence non-overlapping group faces
    const tinyThreshold = ssdDetections.length === 0 ? 0.36 : 0.48;
    const tinyDetections = await faceapi
      .detectAllFaces(
        tensor,
        new faceapi.TinyFaceDetectorOptions({ inputSize: 512, scoreThreshold: tinyThreshold })
      )
      .withFaceLandmarks()
      .withFaceDescriptors();

    for (const tinyDet of tinyDetections) {
      const tinyBox = tinyDet.detection.box;
      if (ssdDetections.length > 0 && (tinyBox.width < 36 || tinyBox.height < 36)) {
        continue;
      }
      const overlapsExisting = merged.some(
        (existing) => computeBoxIoU(existing.detection.box, tinyBox) > 0.45
      );
      if (!overlapsExisting) {
        merged.push(tinyDet);
      }
    }

    return merged.map((det) => ({
      box: {
        x: Math.round(det.detection.box.x),
        y: Math.round(det.detection.box.y),
        width: Math.round(det.detection.box.width),
        height: Math.round(det.detection.box.height),
      },
      confidence: Number((det.detection.score || 0).toFixed(4)),
      descriptor: Array.from(det.descriptor, (v) => Number(v.toFixed(6))),
    }));
  } finally {
    tensor.dispose();
  }
}

export async function extractFaceDescriptors(imageBuffer, { includeFlipped = false } = {}) {
  await initFaceEngine();

  const { data, info } = await sharp(imageBuffer)
    .rotate()
    .removeAlpha()
    .resize({ width: 1440, height: 1440, fit: 'inside', withoutEnlargement: true })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const faces = await detectWithBuffer(data, info.width, info.height, info.channels);

  if (!includeFlipped) {
    return faces;
  }

  // Also compute un-mirrored descriptor for front-camera selfies and spatially match boxes by horizontal flip
  const flipped = await sharp(imageBuffer)
    .rotate()
    .flop()
    .removeAlpha()
    .resize({ width: 1440, height: 1440, fit: 'inside', withoutEnlargement: true })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const flippedFaces = await detectWithBuffer(
    flipped.data,
    flipped.info.width,
    flipped.info.height,
    flipped.info.channels
  );

  if (faces.length === 0) {
    return flippedFaces;
  }

  return faces.map((f) => {
    let bestFlipped = null;
    let bestScore = -1;
    for (const ff of flippedFaces) {
      const unflippedBox = {
        x: flipped.info.width - (ff.box.x + ff.box.width),
        y: ff.box.y,
        width: ff.box.width,
        height: ff.box.height,
      };
      const iou = computeBoxIoU(f.box, unflippedBox);
      if (iou > bestScore) {
        bestScore = iou;
        bestFlipped = ff;
      }
    }
    return {
      ...f,
      altDescriptor: bestScore > 0.25 && bestFlipped ? bestFlipped.descriptor : null,
    };
  });
}

export function matchDescriptorAgainstCandidates(guestDescriptorsInput, candidates, threshold = 0.62) {
  const queryDescriptors = Array.isArray(guestDescriptorsInput?.[0])
    ? guestDescriptorsInput.filter((d) => Array.isArray(d) && d.length > 0)
    : Array.isArray(guestDescriptorsInput) && guestDescriptorsInput.length > 0
    ? [guestDescriptorsInput]
    : [];

  if (queryDescriptors.length === 0) return [];
  const matches = [];

  for (const candidate of candidates || []) {
    let bestDistance = Infinity;
    for (const face of candidate.faces || []) {
      if (!Array.isArray(face.descriptor)) continue;
      for (const qDesc of queryDescriptors) {
        if (face.descriptor.length !== qDesc.length) continue;
        const dist = faceapi.euclideanDistance(qDesc, face.descriptor);
        if (dist < bestDistance) bestDistance = dist;
      }
    }
    if (bestDistance <= threshold) {
      const similarity = Math.max(
        1,
        Math.min(100, Math.round((1 - bestDistance / (threshold * 1.45)) * 100))
      );
      matches.push({
        photoId: candidate.photoId,
        distance: Number(bestDistance.toFixed(4)),
        similarity,
      });
    }
  }

  matches.sort((a, b) => a.distance - b.distance);
  return matches;
}
