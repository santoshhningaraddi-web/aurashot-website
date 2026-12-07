import sharp from 'sharp';
import exifr from 'exifr';
import { v4 as uuidv4 } from 'uuid';
import { Photo } from '../models/Photo.js';
import { Event } from '../models/Event.js';
import { sha256Hex } from '../utils/tokens.js';
import { getStorageProvider, getSignedAssetUrl } from './storage/index.js';
import { extractFacesFromBuffer } from './ai/faceClient.js';
import { logActivity } from '../utils/activity.js';

function formatShutterSpeed(exposureTime) {
  if (!exposureTime || typeof exposureTime !== 'number') return '';
  if (exposureTime >= 1) return `${exposureTime.toFixed(1)}s`;
  const denom = Math.round(1 / exposureTime);
  return `1/${denom}s`;
}

async function parseExifSafely(buffer) {
  try {
    const data = await exifr.parse(buffer, {
      pick: [
        'Make',
        'Model',
        'LensModel',
        'ISO',
        'FNumber',
        'ExposureTime',
        'FocalLength',
        'DateTimeOriginal',
      ],
    });
    if (!data) return {};
    return {
      cameraMake: data.Make ? String(data.Make).trim() : '',
      cameraModel: data.Model ? String(data.Model).trim() : '',
      lens: data.LensModel ? String(data.LensModel).trim() : '',
      iso: typeof data.ISO === 'number' ? data.ISO : null,
      aperture: data.FNumber ? `f/${data.FNumber}` : '',
      shutterSpeed: formatShutterSpeed(data.ExposureTime),
      focalLength: data.FocalLength ? `${Math.round(data.FocalLength)}mm` : '',
      capturedAt: data.DateTimeOriginal ? new Date(data.DateTimeOriginal) : null,
    };
  } catch {
    return {};
  }
}

export function serializePhoto(photoDoc) {
  const obj = photoDoc.toObject ? photoDoc.toObject() : { ...photoDoc };
  delete obj.faceEmbeddings;
  const provider = obj.storageProvider || 'local';
  const dlName = obj.originalName || `photo-${obj._id}.jpg`;
  return {
    ...obj,
    thumbUrl: getSignedAssetUrl(obj.thumbKey, provider),
    previewUrl: getSignedAssetUrl(obj.previewKey, provider),
    downloadUrl: getSignedAssetUrl(obj.originalKey, provider, { downloadName: dlName }),
  };
}

export async function processAndStorePhoto({
  event,
  user,
  file,
  source = 'web',
  agentDeviceId = null,
  album = 'Highlights',
  tags = [],
  io = null,
}) {
  const sha256 = sha256Hex(file.buffer);
  const existing = await Photo.findOne({ eventId: event._id, sha256 });
  if (existing) {
    return { skipped: true, reason: 'duplicate', photo: serializePhoto(existing) };
  }

  const exif = await parseExifSafely(file.buffer);
  const image = sharp(file.buffer).rotate();
  const metadata = await image.metadata();

  const previewBuffer = await sharp(file.buffer)
    .rotate()
    .resize({ width: 1600, withoutEnlargement: true })
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer();

  const thumbBuffer = await sharp(file.buffer)
    .rotate()
    .resize({ width: 480, withoutEnlargement: true })
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer();

  const id = uuidv4();
  const ext =
    file.mimetype === 'image/png' ? 'png' : file.mimetype === 'image/webp' ? 'webp' : 'jpg';
  const storage = getStorageProvider();

  const originalKey = `events/${event._id}/originals/${id}.${ext}`;
  const previewKey = `events/${event._id}/previews/${id}.jpg`;
  const thumbKey = `events/${event._id}/thumbs/${id}.jpg`;

  const [origRes, prevRes, thumbRes] = await Promise.all([
    storage.putObject(originalKey, file.buffer, { mimeType: file.mimetype }),
    storage.putObject(previewKey, previewBuffer, { mimeType: 'image/jpeg' }),
    storage.putObject(thumbKey, thumbBuffer, { mimeType: 'image/jpeg' }),
  ]);

  const photo = await Photo.create({
    eventId: event._id,
    uploadedBy: user._id,
    source,
    agentDeviceId,
    originalName: file.originalname || `${id}.${ext}`,
    storageProvider: origRes.provider,
    originalKey: origRes.key,
    previewKey: prevRes.key,
    thumbKey: thumbRes.key,
    mimeType: file.mimetype || 'image/jpeg',
    sizeBytes: file.size || file.buffer.length,
    width: metadata.width || 0,
    height: metadata.height || 0,
    sha256,
    album: album || 'Highlights',
    tags: Array.isArray(tags) ? tags : [],
    exif,
  });

  await Event.updateOne(
    { _id: event._id },
    {
      $inc: { photoCount: 1, totalBytes: photo.sizeBytes },
      $addToSet: { albums: album || 'Highlights' },
    }
  );

  const serialized = serializePhoto(photo);

  if (io) {
    io.to(`event:${event._id}`).emit('photo:added', {
      eventId: event._id.toString(),
      photo: serialized,
    });
    io.to(`photographer:${user._id}`).emit('photo:added', {
      eventId: event._id.toString(),
      photo: serialized,
    });
  }

  const sourceLabel =
    source === 'dslr_agent'
      ? 'DSLR Agent'
      : source === 'mobile_camera'
      ? 'Mobile Camera'
      : 'Web Studio';
  const actionType =
    source === 'dslr_agent'
      ? 'photo.dslr_uploaded'
      : source === 'mobile_camera'
      ? 'photo.mobile_uploaded'
      : 'photo.uploaded';

  await logActivity({
    actor: user,
    action: actionType,
    eventId: event._id,
    summary: `${user.name} uploaded ${photo.originalName} via ${sourceLabel}`,
    metadata: { photoId: photo._id, source, agentDeviceId, sizeBytes: photo.sizeBytes },
  });

  // Asynchronous AI face extraction (never blocks gallery delivery)
  indexPhotoFacesAsync(photo._id, previewBuffer, event._id, io);

  return { skipped: false, photo: serialized };
}

export async function indexPhotoFacesAsync(photoId, imageBuffer, eventId, io = null) {
  return enqueuePhotoIndexing(photoId, imageBuffer, eventId, io);
}

const inFlightIndexing = new Map();
const indexQueue = [];
let activeIndexWorkers = 0;
const MAX_CONCURRENT_INDEX = 2;

function pumpIndexQueue() {
  while (activeIndexWorkers < MAX_CONCURRENT_INDEX && indexQueue.length > 0) {
    const job = indexQueue.shift();
    activeIndexWorkers += 1;
    job()
      .catch(() => {})
      .finally(() => {
        activeIndexWorkers -= 1;
        pumpIndexQueue();
      });
  }
}

function enqueuePhotoIndexing(photoId, imageBuffer, eventId, io = null) {
  const key = photoId.toString();
  if (inFlightIndexing.has(key)) {
    return inFlightIndexing.get(key);
  }

  let resolveOuter;
  const promise = new Promise((resolve) => {
    resolveOuter = resolve;
  });
  inFlightIndexing.set(key, promise);

  indexQueue.push(async () => {
    try {
      const result = await extractFacesFromBuffer(imageBuffer, `${key}.jpg`);
      const faces = Array.isArray(result.faces) ? result.faces : [];
      await Photo.updateOne(
        { _id: photoId },
        {
          $set: {
            faceCount: faces.length,
            faceEmbeddings: faces,
            aiProcessed: true,
            aiError: '',
          },
        }
      );
      if (io) {
        io.to(`event:${eventId}`).emit('photo:ai-indexed', {
          eventId: eventId.toString(),
          photoId: key,
          faceCount: faces.length,
        });
      }
      resolveOuter({ ok: true, faceCount: faces.length });
    } catch (err) {
      const message = err.message || 'AI face extraction unavailable';
      await Photo.updateOne(
        { _id: photoId, aiProcessed: false },
        {
          $set: {
            aiProcessed: false,
            aiError: message,
          },
        }
      );
      resolveOuter({ ok: false, error: message });
    } finally {
      inFlightIndexing.delete(key);
    }
  });

  pumpIndexQueue();
  return promise;
}
