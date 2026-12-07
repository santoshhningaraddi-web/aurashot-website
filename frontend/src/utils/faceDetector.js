import * as faceapi from '@vladmandic/face-api';

let modelsLoaded = false;
let loadPromise = null;
let activeBackend = '';

/**
 * Loads TinyFaceDetector and SSD MobileNet v1 weights from /models.
 * Retries cleanly if an earlier load failed.
 */
export async function ensureFaceDetectorLoaded() {
  if (modelsLoaded) {
    return { ok: true, backend: activeBackend };
  }
  if (loadPromise) {
    return loadPromise;
  }

  loadPromise = (async () => {
    try {
      if (faceapi.tf) {
        try {
          await faceapi.tf.setBackend('webgl');
          await faceapi.tf.ready();
        } catch {
          await faceapi.tf.setBackend('cpu');
          await faceapi.tf.ready();
        }
        activeBackend = faceapi.tf.getBackend?.() || 'tfjs';
      }

      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri('/models'),
        faceapi.nets.ssdMobilenetv1.loadFromUri('/models'),
      ]);
      modelsLoaded = true;
      return { ok: true, backend: activeBackend };
    } catch (err) {
      loadPromise = null;
      throw new Error(
        err?.message || 'Failed to load browser face detection model from /models'
      );
    }
  })();

  return loadPromise;
}

export function isFaceDetectorLoaded() {
  return modelsLoaded;
}

async function switchToCpuBackendIfNeeded() {
  if (!faceapi.tf || activeBackend === 'cpu') return false;
  try {
    await faceapi.tf.setBackend('cpu');
    await faceapi.tf.ready();
    activeBackend = faceapi.tf.getBackend?.() || 'cpu';
    return true;
  } catch {
    return false;
  }
}

/**
 * Checks sampled pixels on a CPU-backed 2D canvas to reject black/uninitialized
 * or green-corrupted YUV hardware video frames seen on some mobile Chrome GPUs.
 */
export function isCanvasFrameValid(ctx, width, height) {
  if (!ctx || width < 16 || height < 16) return false;
  try {
    const { data } = ctx.getImageData(0, 0, width, height);
    const cols = 12;
    const rows = 12;
    let total = 0;
    let lumaSum = 0;
    let lumaSqSum = 0;
    let greenCorruptCount = 0;

    for (let r = 1; r <= rows; r += 1) {
      const y = Math.min(height - 1, Math.floor((r / (rows + 1)) * height));
      for (let c = 1; c <= cols; c += 1) {
        const x = Math.min(width - 1, Math.floor((c / (cols + 1)) * width));
        const idx = (y * width + x) * 4;
        const red = data[idx];
        const green = data[idx + 1];
        const blue = data[idx + 2];
        const luma = 0.299 * red + 0.587 * green + 0.114 * blue;

        total += 1;
        lumaSum += luma;
        lumaSqSum += luma * luma;

        if (red < 35 && blue < 35 && green > 70 && green - Math.max(red, blue) > 45) {
          greenCorruptCount += 1;
        }
      }
    }

    if (total === 0) return false;
    const avgLuma = lumaSum / total;
    const variance = Math.max(0, lumaSqSum / total - avgLuma * avgLuma);
    const greenRatio = greenCorruptCount / total;

    if (avgLuma < 5 || variance < 6) return false;
    if (greenRatio > 0.72) return false;
    return true;
  } catch {
    return true;
  }
}

/**
 * Copies the current video frame onto an even-dimension CPU 2D canvas so
 * TensorFlow/face-api never binds an Android hardware HTMLVideoElement directly.
 */
export function grabVideoFrameToCanvas(video, targetCanvas = null, maxDimension = 480) {
  if (
    !video ||
    video.readyState < 2 ||
    !video.videoWidth ||
    !video.videoHeight
  ) {
    return null;
  }

  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const scale = Math.min(1, maxDimension / Math.max(vw, vh));
  const width = Math.max(2, Math.round(vw * scale) & ~1);
  const height = Math.max(2, Math.round(vh * scale) & ~1);

  const canvas = targetCanvas || document.createElement('canvas');
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;

  const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
  if (!ctx) return null;

  ctx.drawImage(video, 0, 0, width, height);
  const valid = isCanvasFrameValid(ctx, width, height);
  return { canvas, ctx, width, height, videoWidth: vw, videoHeight: vh, valid };
}

/**
 * Runs real-time face detection against an HTMLVideoElement, HTMLImageElement, or HTMLCanvasElement.
 * Uses fast TinyFaceDetector first and falls back to SSD MobileNet v1 so webcam/side/small faces are never missed.
 */
export async function detectFacesInElement(
  inputEl,
  { inputSize = 320, scoreThreshold = 0.3, minConfidence = 0.34, preferAccurate = false } = {}
) {
  if (!inputEl) return [];
  await ensureFaceDetectorLoaded();

  const runPass = async () => {
    let detections = [];
    if (preferAccurate) {
      detections = await faceapi.detectAllFaces(
        inputEl,
        new faceapi.SsdMobilenetv1Options({ minConfidence })
      );
      if (detections.length === 0) {
        detections = await faceapi.detectAllFaces(
          inputEl,
          new faceapi.TinyFaceDetectorOptions({ inputSize, scoreThreshold })
        );
      }
    } else {
      detections = await faceapi.detectAllFaces(
        inputEl,
        new faceapi.TinyFaceDetectorOptions({ inputSize, scoreThreshold })
      );
      if (detections.length === 0) {
        detections = await faceapi.detectAllFaces(
          inputEl,
          new faceapi.SsdMobilenetv1Options({ minConfidence })
        );
      }
    }
    return detections;
  };

  let detections = [];
  try {
    detections = await runPass();
  } catch (err) {
    const switched = await switchToCpuBackendIfNeeded();
    if (!switched) throw err;
    detections = await runPass();
  }

  return detections.map((det) => ({
    box: {
      x: det.box.x,
      y: det.box.y,
      width: det.box.width,
      height: det.box.height,
    },
    score: det.score,
  }));
}

/**
 * Snapshots a live <video> frame onto an offscreen CPU canvas, validates pixels,
 * runs face detection on the canvas, and rescales boxes to native video dimensions.
 */
export async function detectFacesInVideoFrame(
  video,
  offscreenCanvas,
  { maxFrameDimension = 480, ...detectOptions } = {}
) {
  const grabbed = grabVideoFrameToCanvas(video, offscreenCanvas, maxFrameDimension);
  if (!grabbed) {
    return { detections: [], frameValid: false, reason: 'not_ready' };
  }
  if (!grabbed.valid) {
    return { detections: [], frameValid: false, reason: 'corrupted_or_blank' };
  }

  const rawDetections = await detectFacesInElement(grabbed.canvas, detectOptions);
  const scaleX = grabbed.videoWidth / grabbed.width;
  const scaleY = grabbed.videoHeight / grabbed.height;

  const detections = rawDetections.map((det) => ({
    box: {
      x: det.box.x * scaleX,
      y: det.box.y * scaleY,
      width: det.box.width * scaleX,
      height: det.box.height * scaleY,
    },
    score: det.score,
  }));

  return { detections, frameValid: true, reason: 'ok' };
}

/**
 * Captures a high-quality, pixel-validated JPEG selfie File directly from the video stream.
 */
export async function captureValidatedSelfieFromVideo(
  video,
  { maxDimension = 960, quality = 0.92 } = {}
) {
  const grabbed = grabVideoFrameToCanvas(video, null, maxDimension);
  if (!grabbed) {
    throw new Error('Camera stream is not ready yet');
  }
  if (!grabbed.valid) {
    throw new Error(
      'Camera frame appeared blank or green-corrupted. Keep your face lit cleanly and try again.'
    );
  }

  const blob = await new Promise((resolve) =>
    grabbed.canvas.toBlob(resolve, 'image/jpeg', quality)
  );
  if (!blob || blob.size < 1024) {
    throw new Error('Failed to capture a valid selfie image');
  }

  const file = new File([blob], `selfie-${Date.now()}.jpg`, { type: 'image/jpeg' });
  const previewUrl = URL.createObjectURL(blob);
  return { file, previewUrl, width: grabbed.width, height: grabbed.height };
}

/**
 * Maps a bounding box from intrinsic video/image dimensions onto an `object-cover`
 * container canvas, preserving coordinates when front camera preview is mirrored.
 */
export function mapBoxToObjectCoverCanvas(
  box,
  mediaWidth,
  mediaHeight,
  canvasWidth,
  canvasHeight,
  mirrored = false
) {
  if (!box || !mediaWidth || !mediaHeight || !canvasWidth || !canvasHeight) {
    return null;
  }

  const scale = Math.max(canvasWidth / mediaWidth, canvasHeight / mediaHeight);
  const renderedWidth = mediaWidth * scale;
  const renderedHeight = mediaHeight * scale;
  const offsetX = (canvasWidth - renderedWidth) / 2;
  const offsetY = (canvasHeight - renderedHeight) / 2;

  const rawX = box.x * scale + offsetX;
  const y = box.y * scale + offsetY;
  const width = box.width * scale;
  const height = box.height * scale;
  const x = mirrored ? canvasWidth - (rawX + width) : rawX;

  return { x, y, width, height };
}

/**
 * Renders bounding rectangles and confidence badges onto the overlay canvas.
 */
export function drawFaceDetectionsOnCanvas(
  canvas,
  detections,
  mediaWidth,
  mediaHeight,
  mirrored = false
) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const displayWidth = canvas.clientWidth || canvas.width;
  const displayHeight = canvas.clientHeight || canvas.height;
  if (!displayWidth || !displayHeight) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const targetWidth = Math.round(displayWidth * dpr);
  const targetHeight = Math.round(displayHeight * dpr);

  if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
    canvas.width = targetWidth;
    canvas.height = targetHeight;
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, displayWidth, displayHeight);

  for (const det of detections || []) {
    const mapped = mapBoxToObjectCoverCanvas(
      det.box,
      mediaWidth,
      mediaHeight,
      displayWidth,
      displayHeight,
      mirrored
    );
    if (!mapped) continue;

    const { x, y, width, height } = mapped;
    const confidencePct = Math.round((det.score || 0) * 100);

    // Subtle translucent fill + crisp emerald detection rectangle
    ctx.fillStyle = 'rgba(16, 185, 129, 0.08)';
    ctx.fillRect(x, y, width, height);

    ctx.strokeStyle = '#10B981';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(x, y, width, height);

    // Highlighted corner brackets
    const corner = Math.max(10, Math.min(22, Math.round(Math.min(width, height) * 0.22)));
    ctx.strokeStyle = '#34D399';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    // Top-left
    ctx.moveTo(x, y + corner);
    ctx.lineTo(x, y);
    ctx.lineTo(x + corner, y);
    // Top-right
    ctx.moveTo(x + width - corner, y);
    ctx.lineTo(x + width, y);
    ctx.lineTo(x + width, y + corner);
    // Bottom-right
    ctx.moveTo(x + width, y + height - corner);
    ctx.lineTo(x + width, y + height);
    ctx.lineTo(x + width - corner, y + height);
    // Bottom-left
    ctx.moveTo(x + corner, y + height);
    ctx.lineTo(x, y + height);
    ctx.lineTo(x, y + height - corner);
    ctx.stroke();

    // Label pill
    const label = `Face Detected • ${confidencePct}%`;
    ctx.font = '600 11px Inter, system-ui, sans-serif';
    const textWidth = ctx.measureText(label).width;
    const pillW = textWidth + 14;
    const pillH = 22;
    const pillX = Math.max(4, Math.min(displayWidth - pillW - 4, x));
    const pillY = y >= pillH + 6 ? y - pillH - 4 : y + 4;

    ctx.fillStyle = 'rgba(6, 78, 59, 0.88)';
    ctx.fillRect(pillX, pillY, pillW, pillH);
    ctx.fillStyle = '#ECFDF5';
    ctx.fillText(label, pillX + 7, pillY + 15);
  }

  ctx.restore();
}
