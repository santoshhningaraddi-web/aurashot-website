import sharp from 'sharp';
import QRCode from 'qrcode';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { Event } from '../models/Event.js';
import { Photo } from '../models/Photo.js';
import { GuestFaceProfile } from '../models/GuestFaceProfile.js';
import { AgentDevice } from '../models/AgentDevice.js';
import { env } from '../config/env.js';
import { generateRandomToken, slugify } from '../utils/tokens.js';
import { getStorageProvider, getSignedAssetUrl } from '../services/storage/index.js';
import { assertValidImageBuffers } from '../middleware/upload.js';
import { logActivity } from '../utils/activity.js';
import { getLanIPv4Addresses, resolvePublicClientOrigin } from '../utils/network.js';
import { serializePhoto } from '../services/photoPipeline.js';

const createEventSchema = z.object({
  title: z.string().trim().min(2).max(160),
  category: z
    .enum(['wedding', 'birthday', 'reception', 'family', 'portraits', 'college', 'corporate', 'other'])
    .optional()
    .default('wedding'),
  date: z.string().min(4),
  location: z.string().trim().min(2).max(200),
  description: z.string().trim().max(2000).optional().default(''),
  status: z.enum(['draft', 'live', 'archived']).optional().default('live'),
  accessMode: z.enum(['public_link', 'pin_protected']).optional().default('public_link'),
  accessPin: z.string().trim().max(12).optional().default(''),
  galleryVisibility: z
    .enum(['full_gallery', 'ai_matched_only'])
    .optional()
    .default('full_gallery'),
  allowGuestDownloads: z.union([z.boolean(), z.string()]).optional().default(true),
  allowFaceMatching: z.union([z.boolean(), z.string()]).optional().default(true),
  photographers: z.union([z.array(z.string()), z.string()]).optional(),
});

function parseBool(val, fallback = true) {
  if (typeof val === 'boolean') return val;
  if (val === 'true') return true;
  if (val === 'false') return false;
  return fallback;
}

export function canManageEvent(user, event) {
  if (!user || !event) return false;
  if (user.role === 'admin') return true;
  if (user.role !== 'photographer') return false;
  const uid = user._id.toString();
  if (event.createdBy?.toString() === uid) return true;
  return (event.photographers || []).some((p) => (p._id || p).toString() === uid);
}

export function serializeEvent(eventDoc, includeSecrets = false, clientOrigin = env.clientUrl) {
  const obj = eventDoc.toObject ? eventDoc.toObject() : { ...eventDoc };
  const isPinProtected = obj.accessMode === 'pin_protected';
  if (!includeSecrets) {
    delete obj.accessPin;
    if (isPinProtected) {
      delete obj.qrToken;
    }
  }
  const coverUrl = obj.coverImageKey
    ? getSignedAssetUrl(obj.coverImageKey, obj.coverImageProvider || 'local')
    : '';
  const sharePath =
    !includeSecrets && isPinProtected
      ? `/e/${obj.slug}`
      : `/e/${obj.slug}?k=${obj.qrToken}`;
  const origin = String(clientOrigin || env.clientUrl).replace(/\/+$/, '');
  return {
    ...obj,
    coverUrl,
    shareUrl: `${origin}${sharePath}`,
    sharePath,
  };
}

export async function listEvents(req, res) {
  try {
    res.set('Cache-Control', 'no-store');
    const { scope, status, category, search } = req.query;
    const filter = {};

    if (status) filter.status = status;
    if (category) filter.category = category;
    if (search) {
      filter.$or = [
        { title: { $regex: search, $options: 'i' } },
        { location: { $regex: search, $options: 'i' } },
      ];
    }

    if (req.user?.role === 'photographer' && req.user.mustChangePassword) {
      return res.status(403).json({
        error: 'You must change your temporary password before accessing the dashboard.',
        mustChangePassword: true,
      });
    }

    if (scope === 'scanner' || scope === 'explore' || !req.user || req.user.role === 'guest') {
      filter.status = 'live';
    } else if (req.user.role === 'photographer') {
      filter.$and = [
        ...(filter.$and || []),
        {
          $or: [{ createdBy: req.user._id }, { photographers: req.user._id }],
        },
      ];
    }

    const events = await Event.find(filter)
      .populate('createdBy', 'name email studioName')
      .populate('photographers', 'name email studioName')
      .sort({ createdAt: -1, date: -1 });

    const includeSecrets = req.user && ['admin', 'photographer'].includes(req.user.role);
    const clientOrigin = resolvePublicClientOrigin(req);
    return res.json({
      events: events.map((ev) =>
        serializeEvent(ev, includeSecrets && canManageEvent(req.user, ev), clientOrigin)
      ),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to list events' });
  }
}

export async function createEvent(req, res) {
  try {
    const parsed = createEventSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid event data' });
    }
    const data = parsed.data;
    const eventDate = new Date(data.date);
    if (Number.isNaN(eventDate.getTime())) {
      return res.status(400).json({ error: 'Please provide a valid event date' });
    }

    const dayStart = new Date(eventDate);
    dayStart.setUTCHours(0, 0, 0, 0);
    const dayEnd = new Date(eventDate);
    dayEnd.setUTCHours(23, 59, 59, 999);

    const escapedTitle = data.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escapedLocation = data.location.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const duplicate = await Event.findOne({
      createdBy: req.user._id,
      title: { $regex: `^${escapedTitle}$`, $options: 'i' },
      location: { $regex: `^${escapedLocation}$`, $options: 'i' },
      date: { $gte: dayStart, $lte: dayEnd },
    });
    if (duplicate) {
      return res.status(409).json({
        error: 'An event with the same title, date, and venue already exists.',
      });
    }

    const slug = slugify(data.title);
    const qrToken = generateRandomToken('ev_', 12);

    let photographers = [req.user._id];
    if (Array.isArray(data.photographers)) {
      photographers = Array.from(new Set([req.user._id.toString(), ...data.photographers]));
    } else if (typeof data.photographers === 'string' && data.photographers.trim()) {
      const extra = data.photographers.split(',').map((s) => s.trim()).filter(Boolean);
      photographers = Array.from(new Set([req.user._id.toString(), ...extra]));
    }

    let coverImageKey = '';
    let coverImageProvider = 'local';
    if (req.file) {
      assertValidImageBuffers([req.file]);
      const coverBuf = await sharp(req.file.buffer)
        .rotate()
        .resize({ width: 1400, withoutEnlargement: true })
        .jpeg({ quality: 85 })
        .toBuffer();
      const storage = getStorageProvider();
      const stored = await storage.putObject(`covers/${slug}.jpg`, coverBuf, {
        mimeType: 'image/jpeg',
      });
      coverImageKey = stored.key;
      coverImageProvider = stored.provider;
    }

    const event = await Event.create({
      title: data.title,
      slug,
      category: data.category,
      date: new Date(data.date),
      location: data.location,
      description: data.description,
      coverImageKey,
      coverImageProvider,
      status: data.status,
      accessMode: data.accessMode,
      accessPin:
        data.accessMode === 'pin_protected' ? data.accessPin || String(Math.floor(1000 + Math.random() * 9000)) : '',
      galleryVisibility: data.galleryVisibility,
      allowGuestDownloads: parseBool(data.allowGuestDownloads, true),
      allowFaceMatching: parseBool(data.allowFaceMatching, true),
      qrToken,
      createdBy: req.user._id,
      photographers,
    });

    await event.populate('createdBy', 'name email studioName');
    await event.populate('photographers', 'name email studioName');

    await logActivity({
      actor: req.user,
      action: 'event.created',
      eventId: event._id,
      summary: `${req.user.name} created event "${event.title}"`,
    });

    const clientOrigin = resolvePublicClientOrigin(req);
    const io = req.app.get('io');
    if (io && event.status === 'live') {
      io.emit('event:created', {
        event: serializeEvent(event, false, clientOrigin),
      });
    }

    return res.status(201).json({ event: serializeEvent(event, true, clientOrigin) });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create event' });
  }
}

export async function getEventById(req, res) {
  try {
    const event = await Event.findById(req.params.id)
      .select('+accessPin')
      .populate('createdBy', 'name email studioName')
      .populate('photographers', 'name email studioName');
    if (!event) return res.status(404).json({ error: 'Event not found' });
    if (!canManageEvent(req.user, event)) {
      return res.status(403).json({ error: 'You do not manage this event' });
    }
    const clientOrigin = resolvePublicClientOrigin(req);
    const io = req.app.get('io');
    if (io) {
      io.emit('event:updated', {
        event: serializeEvent(event, false, clientOrigin),
      });
    }

    return res.json({ event: serializeEvent(event, true, clientOrigin) });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to load event' });
  }
}

export async function updateEvent(req, res) {
  try {
    const event = await Event.findById(req.params.id).select('+accessPin');
    if (!event) return res.status(404).json({ error: 'Event not found' });
    if (!canManageEvent(req.user, event)) {
      return res.status(403).json({ error: 'You do not have permission to edit this event' });
    }

    const allowedFields = [
      'title',
      'category',
      'date',
      'location',
      'description',
      'status',
      'accessMode',
      'accessPin',
      'galleryVisibility',
      'allowGuestDownloads',
      'allowFaceMatching',
      'albums',
      'photographers',
    ];

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        if (field === 'date') event.date = new Date(req.body.date);
        else if (field === 'allowGuestDownloads' || field === 'allowFaceMatching') {
          event[field] = parseBool(req.body[field], event[field]);
        } else {
          event[field] = req.body[field];
        }
      }
    }

    await event.save();
    await event.populate('createdBy', 'name email studioName');
    await event.populate('photographers', 'name email studioName');

    await logActivity({
      actor: req.user,
      action: 'event.updated',
      eventId: event._id,
      summary: `${req.user.name} updated settings for "${event.title}"`,
    });

    const clientOrigin = resolvePublicClientOrigin(req);
    const io = req.app.get('io');
    if (io) {
      io.emit('event:updated', {
        event: serializeEvent(event, false, clientOrigin),
      });
    }

    return res.json({ event: serializeEvent(event, true, clientOrigin) });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to update event' });
  }
}

export async function uploadEventCover(req, res) {
  try {
    const event = await Event.findById(req.params.id);
    if (!event) return res.status(404).json({ error: 'Event not found' });
    if (!canManageEvent(req.user, event)) {
      return res.status(403).json({ error: 'Permission denied' });
    }
    if (!req.file) return res.status(400).json({ error: 'Cover image file is required' });

    assertValidImageBuffers([req.file]);
    const coverBuf = await sharp(req.file.buffer)
      .rotate()
      .resize({ width: 1400, withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer();

    const storage = getStorageProvider();
    const key = `covers/${event.slug}-${Date.now()}.jpg`;
    const stored = await storage.putObject(key, coverBuf, { mimeType: 'image/jpeg' });
    if (event.coverImageKey) {
      await getStorageProvider(event.coverImageProvider).deleteObject(event.coverImageKey);
    }
    event.coverImageKey = stored.key;
    event.coverImageProvider = stored.provider;
    await event.save();

    const clientOrigin = resolvePublicClientOrigin(req);
    const io = req.app.get('io');
    if (io) {
      io.emit('event:updated', {
        event: serializeEvent(event, false, clientOrigin),
      });
    }

    return res.json({ event: serializeEvent(event, true, clientOrigin) });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to upload cover' });
  }
}

export async function deleteEvent(req, res) {
  try {
    const event = await Event.findById(req.params.id);
    if (!event) return res.status(404).json({ error: 'Event not found' });
    if (!canManageEvent(req.user, event)) {
      return res.status(403).json({ error: 'Permission denied' });
    }

    const photos = await Photo.find({ eventId: event._id });
    for (const p of photos) {
      const storage = getStorageProvider(p.storageProvider);
      await Promise.allSettled([
        storage.deleteObject(p.originalKey),
        storage.deleteObject(p.previewKey),
        storage.deleteObject(p.thumbKey),
      ]);
    }
    const profiles = await GuestFaceProfile.find({ eventId: event._id });
    for (const prof of profiles) {
      if (prof.selfieKey) {
        await getStorageProvider(prof.storageProvider).deleteObject(prof.selfieKey).catch(() => {});
      }
    }

    await Promise.all([
      Photo.deleteMany({ eventId: event._id }),
      GuestFaceProfile.deleteMany({ eventId: event._id }),
      AgentDevice.deleteMany({ eventId: event._id }),
      Event.deleteOne({ _id: event._id }),
    ]);

    await logActivity({
      actor: req.user,
      action: 'event.deleted',
      summary: `${req.user.name} deleted event "${event.title}"`,
    });

    const io = req.app.get('io');
    if (io) {
      io.emit('event:deleted', { eventId: event._id.toString() });
    }

    return res.json({ message: 'Event and all associated photos deleted' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to delete event' });
  }
}

export async function getEventQrCode(req, res) {
  try {
    const event = await Event.findById(req.params.id).select('+accessPin');
    if (!event) return res.status(404).json({ error: 'Event not found' });
    if (!canManageEvent(req.user, event)) {
      return res.status(403).json({ error: 'Permission denied' });
    }

    const resolvedOrigin = resolvePublicClientOrigin(req, req.query.baseUrl);
    const sharePath = `/e/${event.slug}?k=${event.qrToken}`;
    const shareUrl = `${resolvedOrigin}${sharePath}`;
    const [qrDataUrl, qrSvg] = await Promise.all([
      QRCode.toDataURL(shareUrl, {
        width: 640,
        margin: 2,
        color: { dark: '#141413', light: '#FFFFFF' },
      }),
      QRCode.toString(shareUrl, {
        type: 'svg',
        margin: 2,
        color: { dark: '#141413', light: '#FFFFFF' },
      }),
    ]);

    await logActivity({
      actor: req.user,
      action: 'qr.generated',
      eventId: event._id,
      summary: `QR code generated for "${event.title}"`,
    });

    return res.json({
      eventId: event._id.toString(),
      title: event.title,
      date: event.date,
      location: event.location,
      accessMode: event.accessMode,
      accessPin: event.accessPin || '',
      shareUrl,
      sharePath,
      resolvedOrigin,
      lanIps: getLanIPv4Addresses(),
      qrDataUrl,
      qrSvg,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to generate QR code' });
  }
}

export async function accessEventBySlug(req, res) {
  try {
    const { slug } = req.params;
    const { k } = req.query;

    const event = await Event.findOne({ slug })
      .select('+accessPin')
      .populate('createdBy', 'name studioName')
      .populate('photographers', 'name studioName');

    if (!event) return res.status(404).json({ error: 'Event not found' });

    const isManager = canManageEvent(req.user, event);
    if (event.status !== 'live' && !isManager) {
      return res.status(403).json({ error: 'This event gallery is not currently live' });
    }

    const qrValid = Boolean(k && k === event.qrToken);
    const requiresPin = event.accessMode === 'pin_protected' && !qrValid && !isManager;

    let eventAccessToken = '';
    if (!requiresPin) {
      eventAccessToken = jwt.sign(
        { eventId: event._id.toString(), slug: event.slug, type: 'event_access' },
        env.jwtSecret,
        { expiresIn: '24h' }
      );
    }

    const serialized = serializeEvent(event, false, resolvePublicClientOrigin(req));
    if (requiresPin) {
      return res.json({
        requiresPin: true,
        event: {
          _id: serialized._id,
          title: serialized.title,
          slug: serialized.slug,
          category: serialized.category,
          date: serialized.date,
          location: serialized.location,
          coverUrl: serialized.coverUrl,
          accessMode: serialized.accessMode,
          createdBy: serialized.createdBy,
        },
      });
    }

    return res.json({
      requiresPin: false,
      eventAccessToken,
      event: serialized,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to access event' });
  }
}

export async function verifyEventPin(req, res) {
  try {
    const { slug } = req.params;
    const { pin } = req.body;
    const event = await Event.findOne({ slug })
      .select('+accessPin')
      .populate('createdBy', 'name studioName');

    if (!event) return res.status(404).json({ error: 'Event not found' });
    if (event.accessMode === 'pin_protected' && String(pin || '').trim() !== event.accessPin) {
      return res.status(401).json({ error: 'Incorrect event access PIN' });
    }

    const eventAccessToken = jwt.sign(
      { eventId: event._id.toString(), slug: event.slug, type: 'event_access' },
      env.jwtSecret,
      { expiresIn: '24h' }
    );

    return res.json({
      requiresPin: false,
      eventAccessToken,
      event: serializeEvent(event, false, resolvePublicClientOrigin(req)),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'PIN verification failed' });
  }
}

export async function getGuestDashboardData(req, res) {
  try {
    res.set('Cache-Control', 'no-store');
    const clientOrigin = resolvePublicClientOrigin(req);

    // 1. User's personal AI face-matched collections
    const profiles = await GuestFaceProfile.find({ userId: req.user._id })
      .sort({ lastMatchedAt: -1, updatedAt: -1 })
      .lean();

    const profileEventIds = profiles.map((p) => p.eventId).filter(Boolean);
    const matchedEventsList = profileEventIds.length
      ? await Event.find({ _id: { $in: profileEventIds } })
          .populate('createdBy', 'name studioName')
          .populate('photographers', 'name studioName')
      : [];
    const matchedEventMap = new Map(matchedEventsList.map((e) => [e._id.toString(), e]));

    const allMatchedPhotoIds = profiles.flatMap((p) => p.matchedPhotoIds || []);
    const matchedPhotosList = allMatchedPhotoIds.length
      ? await Photo.find({ _id: { $in: allMatchedPhotoIds } }).sort({ createdAt: -1 })
      : [];
    const matchedPhotoMap = new Map(matchedPhotosList.map((p) => [p._id.toString(), p]));

    const matchedCollections = [];
    for (const prof of profiles) {
      const ev = matchedEventMap.get(String(prof.eventId));
      if (!ev) continue;
      const isManager = canManageEvent(req.user, ev);
      if (ev.status !== 'live' && !isManager) continue;

      const scoreMap = new Map(
        (prof.matchScores || []).map((s) => [String(s.photoId), s.similarity ?? null])
      );
      const photos = (prof.matchedPhotoIds || [])
        .map((id) => matchedPhotoMap.get(String(id)))
        .filter((p) => p && String(p.eventId) === ev._id.toString())
        .map((p) => ({
          ...serializePhoto(p),
          similarity: scoreMap.get(p._id.toString()) ?? null,
        }))
        .sort((a, b) => (b.similarity ?? 0) - (a.similarity ?? 0));

      matchedCollections.push({
        event: serializeEvent(ev, isManager, clientOrigin),
        matchedCount: photos.length,
        lastMatchedAt: prof.lastMatchedAt || prof.updatedAt,
        photos,
      });
    }

    // 2. Live events & safe highlight previews for public full_gallery events only
    const liveEvents = await Event.find({ status: 'live' })
      .populate('createdBy', 'name studioName')
      .populate('photographers', 'name studioName')
      .sort({ createdAt: -1, date: -1 })
      .limit(24);

    const openPublicEventIds = liveEvents
      .filter((ev) => ev.accessMode === 'public_link' && ev.galleryVisibility === 'full_gallery')
      .map((ev) => ev._id);

    const openPhotos = openPublicEventIds.length
      ? await Photo.find({ eventId: { $in: openPublicEventIds } })
          .sort({ isFeatured: -1, createdAt: -1 })
          .limit(60)
      : [];

    const previewByEvent = new Map();
    for (const photo of openPhotos) {
      const eid = String(photo.eventId);
      const bucket = previewByEvent.get(eid) || [];
      if (bucket.length < 4) {
        bucket.push(serializePhoto(photo));
        previewByEvent.set(eid, bucket);
      }
    }

    const events = liveEvents.map((ev) => ({
      ...serializeEvent(ev, canManageEvent(req.user, ev), clientOrigin),
      previewPhotos: previewByEvent.get(ev._id.toString()) || [],
    }));

    return res.json({
      matchedCollections,
      events,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to load guest dashboard' });
  }
}
