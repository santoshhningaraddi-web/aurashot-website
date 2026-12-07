import archiver from 'archiver';
import { Event } from '../models/Event.js';
import { Photo } from '../models/Photo.js';
import { GuestFaceProfile } from '../models/GuestFaceProfile.js';
import { canManageEvent } from './eventController.js';
import { assertValidImageBuffers } from '../middleware/upload.js';
import {
  processAndStorePhoto,
  serializePhoto,
  indexPhotoFacesAsync,
} from '../services/photoPipeline.js';
import { getStorageProvider } from '../services/storage/index.js';
import { verifyJwt, signEventShareToken, verifyEventShareToken } from '../utils/tokens.js';
import { env } from '../config/env.js';
import { resolvePublicClientOrigin } from '../utils/network.js';

function hasEventAccessToken(req, eventId) {
  const token = req.headers['x-event-access'] || req.query.eventAccessToken || '';
  if (!token) return false;
  try {
    const decoded = verifyJwt(token);
    return decoded.type === 'event_access' && decoded.eventId === eventId.toString();
  } catch {
    return false;
  }
}

async function authorizeEventRead(req, event) {
  if (canManageEvent(req.user, event)) return { ok: true, isManager: true };
  if (event.status !== 'live') return { ok: false, status: 403, error: 'Event is not live' };
  if (event.accessMode === 'public_link') return { ok: true, isManager: false };
  if (req.query.k && req.query.k === event.qrToken) return { ok: true, isManager: false };
  if (hasEventAccessToken(req, event._id)) return { ok: true, isManager: false };
  if (req.query.share && verifyEventShareToken({ eventId: event._id.toString(), photoId: req.query.sharePhotoId || '', token: req.query.share })) {
    return { ok: true, isManager: false, isSharedPhoto: true };
  }
  return { ok: false, status: 403, error: 'Event PIN or QR authorization required' };
}

export async function uploadEventPhotos(req, res) {
  try {
    const event = await Event.findById(req.params.eventId);
    if (!event) return res.status(404).json({ error: 'Event not found' });
    if (!canManageEvent(req.user, event)) {
      return res.status(403).json({ error: 'Only assigned photographers or admins can upload photos' });
    }
    const files = req.files || [];
    if (!files.length) return res.status(400).json({ error: 'At least one photo is required' });

    assertValidImageBuffers(files);

    const album = (req.body.album || 'Highlights').trim();
    const tags = req.body.tags
      ? String(req.body.tags)
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
      : [];

    const io = req.app.get('io');
    const results = [];
    for (const file of files) {
      const outcome = await processAndStorePhoto({
        event,
        user: req.user,
        file,
        source: 'web',
        album,
        tags,
        io,
      });
      results.push(outcome);
    }

    return res.status(201).json({
      uploadedCount: results.filter((r) => !r.skipped).length,
      skippedCount: results.filter((r) => r.skipped).length,
      photos: results.map((r) => r.photo),
    });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Photo upload failed' });
  }
}

export async function listEventPhotos(req, res) {
  try {
    const event = await Event.findById(req.params.eventId);
    if (!event) return res.status(404).json({ error: 'Event not found' });

    const authz = await authorizeEventRead(req, event);
    if (!authz.ok) return res.status(authz.status).json({ error: authz.error });

    const { album, search, source, featured, page = 1, limit = 60, photoId } = req.query;
    const filter = { eventId: event._id };

    // Shared single-photo link override for direct WhatsApp sharing
    if (photoId && req.query.share) {
      const validShare = verifyEventShareToken({
        eventId: event._id.toString(),
        photoId: String(photoId),
        token: req.query.share,
      });
      if (!validShare) return res.status(403).json({ error: 'Invalid or expired share link' });
      const sharedPhoto = await Photo.findOne({ _id: photoId, eventId: event._id });
      if (!sharedPhoto) return res.status(404).json({ error: 'Shared photo not found' });
      return res.json({
        photos: [serializePhoto(sharedPhoto)],
        total: 1,
        page: 1,
        totalPages: 1,
        aiRestricted: false,
      });
    }

    // Strict privacy: if photographer enabled AI-matched-only gallery, guests only see their own matched photos
    if (!authz.isManager && event.galleryVisibility === 'ai_matched_only') {
      if (!req.user) {
        return res.json({
          photos: [],
          total: 0,
          page: 1,
          totalPages: 1,
          aiRestricted: true,
        });
      }
      const profile = await GuestFaceProfile.findOne({
        eventId: event._id,
        userId: req.user._id,
      });
      if (!profile || !profile.matchedPhotoIds.length) {
        return res.json({
          photos: [],
          total: 0,
          page: 1,
          totalPages: 1,
          aiRestricted: true,
        });
      }
      filter._id = { $in: profile.matchedPhotoIds };
    }

    if (album && album !== 'All') filter.album = album;
    if (source && source !== 'all') filter.source = source;
    if (featured === 'true') filter.isFeatured = true;
    if (search) {
      filter.$or = [
        { originalName: { $regex: search, $options: 'i' } },
        { tags: { $regex: search, $options: 'i' } },
        { album: { $regex: search, $options: 'i' } },
        { 'exif.cameraModel': { $regex: search, $options: 'i' } },
      ];
    }

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(120, Math.max(1, Number(limit) || 60));

    const [photos, total] = await Promise.all([
      Photo.find(filter)
        .sort({ isFeatured: -1, createdAt: -1 })
        .skip((pageNum - 1) * limitNum)
        .limit(limitNum),
      Photo.countDocuments(filter),
    ]);

    return res.json({
      photos: photos.map(serializePhoto),
      total,
      page: pageNum,
      totalPages: Math.max(1, Math.ceil(total / limitNum)),
      aiRestricted: !authz.isManager && event.galleryVisibility === 'ai_matched_only',
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to load photos' });
  }
}

export async function updatePhoto(req, res) {
  try {
    const event = await Event.findById(req.params.eventId);
    if (!event) return res.status(404).json({ error: 'Event not found' });
    if (!canManageEvent(req.user, event)) return res.status(403).json({ error: 'Permission denied' });

    const photo = await Photo.findOne({ _id: req.params.photoId, eventId: event._id });
    if (!photo) return res.status(404).json({ error: 'Photo not found' });

    if (req.body.album !== undefined) photo.album = String(req.body.album).trim() || 'Highlights';
    if (req.body.tags !== undefined) {
      photo.tags = Array.isArray(req.body.tags)
        ? req.body.tags
        : String(req.body.tags)
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean);
    }
    if (req.body.isFeatured !== undefined) photo.isFeatured = Boolean(req.body.isFeatured);

    await photo.save();
    if (photo.album) {
      await Event.updateOne({ _id: event._id }, { $addToSet: { albums: photo.album } });
    }
    return res.json({ photo: serializePhoto(photo) });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to update photo' });
  }
}

export async function deletePhoto(req, res) {
  try {
    const event = await Event.findById(req.params.eventId);
    if (!event) return res.status(404).json({ error: 'Event not found' });
    if (!canManageEvent(req.user, event)) return res.status(403).json({ error: 'Permission denied' });

    const photo = await Photo.findOne({ _id: req.params.photoId, eventId: event._id });
    if (!photo) return res.status(404).json({ error: 'Photo not found' });

    const storage = getStorageProvider(photo.storageProvider);
    await Promise.allSettled([
      storage.deleteObject(photo.originalKey),
      storage.deleteObject(photo.previewKey),
      storage.deleteObject(photo.thumbKey),
    ]);

    await Photo.deleteOne({ _id: photo._id });
    await Event.updateOne(
      { _id: event._id },
      { $inc: { photoCount: -1, totalBytes: -photo.sizeBytes } }
    );
    await GuestFaceProfile.updateMany(
      { eventId: event._id },
      {
        $pull: {
          matchedPhotoIds: photo._id,
          matchScores: { photoId: photo._id },
        },
      }
    );

    const io = req.app.get('io');
    if (io) {
      io.to(`event:${event._id}`).emit('photo:deleted', {
        eventId: event._id.toString(),
        photoId: photo._id.toString(),
      });
    }

    return res.json({ message: 'Photo deleted' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to delete photo' });
  }
}

export async function downloadPhotosZip(req, res) {
  try {
    const event = await Event.findById(req.params.eventId);
    if (!event) return res.status(404).json({ error: 'Event not found' });

    const authz = await authorizeEventRead(req, event);
    if (!authz.ok) return res.status(authz.status).json({ error: authz.error });
    if (!authz.isManager && !event.allowGuestDownloads) {
      return res.status(403).json({ error: 'Downloads are disabled for guests on this event' });
    }

    const { photoIds } = req.body;
    if (!Array.isArray(photoIds) || photoIds.length === 0 || photoIds.length > 100) {
      return res.status(400).json({ error: 'Select between 1 and 100 photos to download' });
    }

    const filter = { _id: { $in: photoIds }, eventId: event._id };
    if (!authz.isManager && event.galleryVisibility === 'ai_matched_only') {
      if (!req.user) return res.status(403).json({ error: 'Authentication required' });
      const profile = await GuestFaceProfile.findOne({ eventId: event._id, userId: req.user._id });
      const allowed = new Set((profile?.matchedPhotoIds || []).map((id) => id.toString()));
      filter._id = { $in: photoIds.filter((id) => allowed.has(String(id))) };
    }

    const photos = await Photo.find(filter);
    if (!photos.length) return res.status(404).json({ error: 'No authorized photos found' });

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${event.slug}-photos.zip"`);

    const archive = archiver('zip', { zlib: { level: 5 } });
    archive.on('error', (err) => {
      console.error('[ZIP] Archive error:', err);
      if (!res.headersSent) res.status(500).end();
    });
    archive.pipe(res);

    const usedNames = new Set();
    for (const photo of photos) {
      try {
        const storage = getStorageProvider(photo.storageProvider);
        const buf = await storage.getBuffer(photo.originalKey);
        let name = photo.originalName || `${photo._id}.jpg`;
        if (usedNames.has(name)) {
          name = `${photo._id.toString().slice(-6)}-${name}`;
        }
        usedNames.add(name);
        archive.append(buf, { name });
      } catch (err) {
        console.warn(`[ZIP] Skipping missing photo ${photo._id}:`, err.message);
      }
    }

    await Photo.updateMany({ _id: { $in: photos.map((p) => p._id) } }, { $inc: { downloadCount: 1 } });
    await archive.finalize();
  } catch (err) {
    if (!res.headersSent) {
      return res.status(500).json({ error: err.message || 'Failed to build ZIP archive' });
    }
  }
}

export async function createPhotoShareLink(req, res) {
  try {
    const event = await Event.findById(req.params.eventId);
    if (!event) return res.status(404).json({ error: 'Event not found' });

    const authz = await authorizeEventRead(req, event);
    if (!authz.ok) return res.status(authz.status).json({ error: authz.error });

    const photo = await Photo.findOne({ _id: req.params.photoId, eventId: event._id });
    if (!photo) return res.status(404).json({ error: 'Photo not found' });

    const shareToken = signEventShareToken({
      eventId: event._id.toString(),
      photoId: photo._id.toString(),
    });
    const clientOrigin = resolvePublicClientOrigin(req);
    const shareUrl = `${clientOrigin}/e/${event.slug}?k=${event.qrToken}&photo=${photo._id}&share=${shareToken}`;
    const whatsappMessage = `Check out this moment from ${event.title}! 📸\n${shareUrl}`;
    const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(whatsappMessage)}`;

    return res.json({ shareUrl, whatsappUrl, shareToken });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create share link' });
  }
}

export async function reindexEventAi(req, res) {
  try {
    const event = await Event.findById(req.params.eventId);
    if (!event) return res.status(404).json({ error: 'Event not found' });
    if (!canManageEvent(req.user, event)) return res.status(403).json({ error: 'Permission denied' });

    const filter =
      req.query.force === 'true'
        ? { eventId: event._id }
        : { eventId: event._id, $or: [{ aiProcessed: false }, { faceCount: 0 }] };

    const photos = await Photo.find(filter);
    const io = req.app.get('io');
    for (let i = 0; i < photos.length; i += 4) {
      const chunk = photos.slice(i, i + 4);
      await Promise.allSettled(
        chunk.map(async (photo) => {
          const storage = getStorageProvider(photo.storageProvider);
          const buf = await storage.getBuffer(photo.previewKey);
          await indexPhotoFacesAsync(photo._id, buf, event._id, io);
        })
      );
    }

    return res.json({ processed: photos.length });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to reindex AI faces' });
  }
}
