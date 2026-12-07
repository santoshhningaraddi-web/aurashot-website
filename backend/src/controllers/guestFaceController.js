import sharp from 'sharp';
import { Event } from '../models/Event.js';
import { Photo } from '../models/Photo.js';
import { GuestFaceProfile } from '../models/GuestFaceProfile.js';
import { assertValidImageBuffers } from '../middleware/upload.js';
import { getStorageProvider, getSignedAssetUrl } from '../services/storage/index.js';
import {
  extractFacesFromBuffer,
  matchFacesAgainstCandidates,
} from '../services/ai/faceClient.js';
import { serializePhoto, indexPhotoFacesAsync } from '../services/photoPipeline.js';
import { logActivity } from '../utils/activity.js';
import { verifyJwt } from '../utils/tokens.js';
import { canManageEvent } from './eventController.js';

function authorizeEventFaceScan(req, event) {
  if (canManageEvent(req.user, event)) return { ok: true };
  if (event.status !== 'live') {
    return { ok: false, status: 403, error: 'This event is not currently live' };
  }
  if (event.accessMode === 'public_link') return { ok: true };
  const qrKey = req.query.k || req.body?.k || '';
  if (qrKey && qrKey === event.qrToken) return { ok: true };

  const accessHeader = req.headers['x-event-access'] || '';
  if (accessHeader) {
    try {
      const decoded = verifyJwt(accessHeader);
      if (decoded.type === 'event_access' && decoded.eventId === event._id.toString()) {
        return { ok: true };
      }
    } catch {
      // Invalid access token
    }
  }
  return { ok: false, status: 403, error: 'Event PIN or QR authorization required before scanning' };
}

function serializeMatchedPhotos(photos, scoreMap) {
  return photos
    .map((p) => ({
      ...serializePhoto(p),
      similarity: scoreMap.get(p._id.toString()) ?? null,
    }))
    .sort((a, b) => (b.similarity ?? 0) - (a.similarity ?? 0));
}

export async function getMyFaceProfile(req, res) {
  try {
    const { eventId } = req.params;
    const profile = await GuestFaceProfile.findOne({
      eventId,
      userId: req.user._id,
    }).select('+descriptor +altDescriptor');

    if (!profile) {
      return res.json({ hasProfile: false, matchedPhotos: [], matchScores: [] });
    }

    // Auto-refresh matches if newly indexed photos updated after lastMatchedAt
    if (profile.descriptor?.length) {
      const hasNewlyIndexedPhotos = await Photo.exists({
        eventId,
        aiProcessed: true,
        updatedAt: { $gt: profile.lastMatchedAt || new Date(0) },
      });

      if (hasNewlyIndexedPhotos) {
        const queryDescriptors = [
          profile.descriptor,
          ...(profile.altDescriptor?.length ? [profile.altDescriptor] : []),
        ];
        const { matches, stats } = await runEventFaceMatch({
          eventId,
          descriptors: queryDescriptors,
          indexPending: false,
        });
        const matchedIds = matches.map((m) => m.photoId);
        profile.matchedPhotoIds = matchedIds;
        profile.matchScores = matches.map((m) => ({
          photoId: m.photoId,
          distance: m.distance,
          similarity: m.similarity,
        }));
        profile.lastMatchedAt = new Date();
        await profile.save();

        const refreshedPhotos = await Photo.find({ _id: { $in: matchedIds }, eventId });
        const scoreMap = new Map(matches.map((m) => [m.photoId, m.similarity]));
        return res.json({
          eventId: eventId.toString(),
          hasProfile: true,
          consentGivenAt: profile.consentGivenAt,
          lastMatchedAt: profile.lastMatchedAt,
          selfieUrl: profile.selfieKey
            ? getSignedAssetUrl(profile.selfieKey, profile.storageProvider || 'local')
            : '',
          stats,
          matchedCount: refreshedPhotos.length,
          matchedPhotos: serializeMatchedPhotos(refreshedPhotos, scoreMap),
        });
      }
    }

    const [photos, totalEventPhotos, indexedPhotosCount, facesAgg] = await Promise.all([
      Photo.find({
        _id: { $in: profile.matchedPhotoIds },
        eventId,
      }),
      Photo.countDocuments({ eventId }),
      Photo.countDocuments({ eventId, aiProcessed: true }),
      Photo.find({ eventId, aiProcessed: true }).select('faceCount'),
    ]);

    const scoreMap = new Map(
      (profile.matchScores || []).map((s) => [s.photoId.toString(), s.similarity])
    );

    return res.json({
      eventId: eventId.toString(),
      hasProfile: true,
      consentGivenAt: profile.consentGivenAt,
      lastMatchedAt: profile.lastMatchedAt,
      selfieUrl: profile.selfieKey
        ? getSignedAssetUrl(profile.selfieKey, profile.storageProvider || 'local')
        : '',
      stats: {
        totalEventPhotos,
        indexedPhotosCount,
        facesDetectedInEvent: facesAgg.reduce((sum, p) => sum + (p.faceCount || 0), 0),
      },
      matchedCount: photos.length,
      matchedPhotos: serializeMatchedPhotos(photos, scoreMap),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to load personal gallery' });
  }
}

async function runEventFaceMatch({ eventId, descriptors, indexPending = true }) {
  // Ensure unindexed photos in this event are indexed before explicit selfie/rematch runs
  if (indexPending) {
    const pendingPhotos = await Photo.find({
      eventId,
      aiProcessed: false,
    });
    for (let i = 0; i < pendingPhotos.length; i += 2) {
      const chunk = pendingPhotos.slice(i, i + 2);
      await Promise.allSettled(
        chunk.map(async (pending) => {
          const storage = getStorageProvider(pending.storageProvider);
          let buf;
          try {
            buf = await storage.getBuffer(pending.previewKey);
          } catch {
            buf = await storage.getBuffer(pending.originalKey);
          }
          await indexPhotoFacesAsync(pending._id, buf, eventId);
        })
      );
    }
  }

  const [totalEventPhotos, indexedPhotosCount, photosWithFaces] = await Promise.all([
    Photo.countDocuments({ eventId }),
    Photo.countDocuments({ eventId, aiProcessed: true }),
    Photo.find({
      eventId,
      aiProcessed: true,
      faceCount: { $gt: 0 },
    }).select('+faceEmbeddings'),
  ]);

  if (totalEventPhotos === 0 || photosWithFaces.length === 0) {
    return {
      matches: [],
      stats: {
        totalEventPhotos,
        indexedPhotosCount,
        facesDetectedInEvent: 0,
      },
    };
  }

  const candidates = photosWithFaces.map((p) => ({
    photoId: p._id.toString(),
    faces: (p.faceEmbeddings || []).map((f) => ({ descriptor: f.descriptor })),
  }));

  const matches = await matchFacesAgainstCandidates(descriptors, candidates);
  return {
    matches,
    stats: {
      totalEventPhotos,
      indexedPhotosCount,
      facesDetectedInEvent: photosWithFaces.reduce((sum, p) => sum + (p.faceCount || 0), 0),
    },
  };
}

export async function uploadSelfieAndMatch(req, res) {
  try {
    const { eventId } = req.params;
    const event = await Event.findById(eventId);
    if (!event) return res.status(404).json({ error: 'Event not found' });

    const authz = authorizeEventFaceScan(req, event);
    if (!authz.ok) return res.status(authz.status).json({ error: authz.error });

    if (!event.allowFaceMatching) {
      return res.status(403).json({ error: 'AI face matching is disabled for this event' });
    }

    const consent = req.body.consent === true || req.body.consent === 'true';
    if (!consent) {
      return res.status(400).json({
        error: 'Explicit consent is required before processing your selfie for AI face matching',
      });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'Selfie image file is required' });
    }

    assertValidImageBuffers([req.file]);
    const normalizedSelfie = await sharp(req.file.buffer)
      .rotate()
      .resize({ width: 960, withoutEnlargement: true })
      .jpeg({ quality: 90 })
      .toBuffer();

    const aiResult = await extractFacesFromBuffer(normalizedSelfie, 'selfie.jpg', {
      includeFlipped: true,
    });
    const faces = aiResult.faces || [];
    if (faces.length === 0) {
      return res.status(422).json({
        error: 'No clear face was detected in your selfie. Please center your face in good lighting and try again.',
      });
    }

    // Use highest-prominence foreground face from selfie (plus its spatially matched un-mirrored variant)
    const faceScore = (f) => {
      const area = Math.max(1, (f.box?.width || 1) * (f.box?.height || 1));
      return (f.confidence || 0.5) * Math.sqrt(area);
    };
    faces.sort((a, b) => faceScore(b) - faceScore(a));
    const primaryDescriptor = faces[0].descriptor;
    const altDescriptor = Array.isArray(faces[0].altDescriptor) ? faces[0].altDescriptor : [];
    const queryDescriptors = [primaryDescriptor, ...(altDescriptor.length ? [altDescriptor] : [])];

    const storage = getStorageProvider();
    const selfieKey = `events/${event._id}/selfies/${req.user._id}.jpg`;
    const stored = await storage.putObject(selfieKey, normalizedSelfie, { mimeType: 'image/jpeg' });

    const { matches, stats } = await runEventFaceMatch({
      eventId: event._id,
      descriptors: queryDescriptors,
    });
    const matchedIds = matches.map((m) => m.photoId);

    const existing = await GuestFaceProfile.findOne({ eventId: event._id, userId: req.user._id });
    const profile = await GuestFaceProfile.findOneAndUpdate(
      { eventId: event._id, userId: req.user._id },
      {
        $set: {
          consentGiven: true,
          consentGivenAt: new Date(),
          consentVersion: '1.0',
          selfieKey: stored.key,
          storageProvider: stored.provider,
          descriptor: primaryDescriptor,
          altDescriptor,
          matchedPhotoIds: matchedIds,
          matchScores: matches.map((m) => ({
            photoId: m.photoId,
            distance: m.distance,
            similarity: m.similarity,
          })),
          lastMatchedAt: new Date(),
        },
      },
      { upsert: true, new: true }
    );

    if (!existing) {
      await Event.updateOne({ _id: event._id }, { $inc: { guestCount: 1 } });
    }

    const photos = await Photo.find({ _id: { $in: matchedIds }, eventId: event._id });
    const scoreMap = new Map(matches.map((m) => [m.photoId, m.similarity]));

    await logActivity({
      actor: req.user,
      action: 'guest.face_matched',
      eventId: event._id,
      summary: `${req.user.name} matched ${photos.length} photos via AI face recognition`,
    });

    return res.json({
      eventId: event._id.toString(),
      eventTitle: event.title,
      hasProfile: true,
      consentGivenAt: profile.consentGivenAt,
      lastMatchedAt: profile.lastMatchedAt,
      selfieUrl: getSignedAssetUrl(stored.key, stored.provider),
      selfieFacesCount: faces.length,
      stats,
      matchedCount: photos.length,
      matchedPhotos: serializeMatchedPhotos(photos, scoreMap),
    });
  } catch (err) {
    return res.status(500).json({
      error: err.message || 'AI face matching service is currently unavailable',
    });
  }
}

export async function rematchMyFaces(req, res) {
  try {
    const { eventId } = req.params;
    const event = await Event.findById(eventId);
    if (!event) return res.status(404).json({ error: 'Event not found' });

    const authz = authorizeEventFaceScan(req, event);
    if (!authz.ok) return res.status(authz.status).json({ error: authz.error });

    const profile = await GuestFaceProfile.findOne({
      eventId,
      userId: req.user._id,
    }).select('+descriptor +altDescriptor');

    if (!profile || !profile.descriptor?.length) {
      return res.status(404).json({ error: 'No face profile found. Please capture or upload a selfie first.' });
    }

    const queryDescriptors = [
      profile.descriptor,
      ...(profile.altDescriptor?.length ? [profile.altDescriptor] : []),
    ];

    const { matches, stats } = await runEventFaceMatch({
      eventId,
      descriptors: queryDescriptors,
    });
    const matchedIds = matches.map((m) => m.photoId);

    profile.matchedPhotoIds = matchedIds;
    profile.matchScores = matches.map((m) => ({
      photoId: m.photoId,
      distance: m.distance,
      similarity: m.similarity,
    }));
    profile.lastMatchedAt = new Date();
    await profile.save();

    const photos = await Photo.find({ _id: { $in: matchedIds }, eventId });
    const scoreMap = new Map(matches.map((m) => [m.photoId, m.similarity]));

    return res.json({
      eventId: event._id.toString(),
      eventTitle: event.title,
      hasProfile: true,
      consentGivenAt: profile.consentGivenAt,
      lastMatchedAt: profile.lastMatchedAt,
      selfieUrl: profile.selfieKey
        ? getSignedAssetUrl(profile.selfieKey, profile.storageProvider || 'local')
        : '',
      stats,
      matchedCount: photos.length,
      matchedPhotos: serializeMatchedPhotos(photos, scoreMap),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Re-matching failed' });
  }
}

export async function deleteMyFaceData(req, res) {
  try {
    const { eventId } = req.params;
    const profile = await GuestFaceProfile.findOne({ eventId, userId: req.user._id });
    if (!profile) {
      return res.json({ message: 'No face data found to delete' });
    }

    if (profile.selfieKey) {
      await getStorageProvider(profile.storageProvider)
        .deleteObject(profile.selfieKey)
        .catch(() => { });
    }

    await GuestFaceProfile.deleteOne({ _id: profile._id });

    await logActivity({
      actor: req.user,
      action: 'guest.face_deleted',
      eventId,
      summary: `${req.user.name} permanently deleted their biometric face data`,
    });

    return res.json({ message: 'Your selfie and facial embedding data have been permanently deleted' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to delete face data' });
  }
}
