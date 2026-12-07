import QRCode from 'qrcode';
import { z } from 'zod';
import { AgentDevice } from '../models/AgentDevice.js';
import { Event } from '../models/Event.js';
import { canManageEvent } from './eventController.js';
import { generateRandomToken, sha256Hex } from '../utils/tokens.js';
import { assertValidImageBuffers } from '../middleware/upload.js';
import { processAndStorePhoto } from '../services/photoPipeline.js';
import { env } from '../config/env.js';
import { logActivity } from '../utils/activity.js';
import { resolvePublicClientOrigin } from '../utils/network.js';

export async function listMobileCameras(req, res) {
  try {
    const filter = {
      ...(req.user.role === 'admin' ? {} : { photographerId: req.user._id }),
      deviceType: 'mobile',
    };
    if (req.query.eventId) filter.eventId = req.query.eventId;

    const devices = await AgentDevice.find(filter)
      .populate('eventId', 'title slug status')
      .sort({ createdAt: -1 });

    return res.json({ devices });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to list mobile cameras' });
  }
}

export async function createMobileCamera(req, res) {
  try {
    const schema = z.object({
      name: z.string().trim().min(2).max(120),
      eventId: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid mobile station payload' });
    }

    const event = await Event.findById(parsed.data.eventId);
    if (!event) return res.status(404).json({ error: 'Target event not found' });
    if (!canManageEvent(req.user, event)) {
      return res.status(403).json({ error: 'You cannot pair a mobile camera to this event' });
    }

    const rawToken = generateRandomToken('as_mob_', 24);
    const tokenHash = sha256Hex(rawToken);
    const tokenPrefix = rawToken.slice(0, 14);

    const device = await AgentDevice.create({
      name: parsed.data.name,
      photographerId: req.user._id,
      eventId: event._id,
      tokenHash,
      tokenPrefix,
      deviceType: 'mobile',
      adapterType: 'mobile-web',
      cameraModel: 'Smartphone Camera (Pending Scan)',
      status: 'offline',
    });

    await device.populate('eventId', 'title slug status');

    const baseClientUrl = resolvePublicClientOrigin(req, req.body.clientOrigin);
    const pairingUrl = `${baseClientUrl}/mobile-camera?token=${encodeURIComponent(rawToken)}`;
    const qrDataUrl = await QRCode.toDataURL(pairingUrl, {
      width: 512,
      margin: 2,
      color: { dark: '#141413', light: '#FFFFFF' },
    });

    await logActivity({
      actor: req.user,
      action: 'mobile.paired',
      eventId: event._id,
      summary: `${req.user.name} generated Mobile Camera QR for "${device.name}"`,
    });

    return res.status(201).json({
      device,
      pairingToken: rawToken,
      pairingUrl,
      qrDataUrl,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create mobile camera station' });
  }
}

export async function deleteMobileCamera(req, res) {
  try {
    const filter = { _id: req.params.deviceId, deviceType: 'mobile' };
    if (req.user.role !== 'admin') filter.photographerId = req.user._id;
    const deleted = await AgentDevice.findOneAndDelete(filter);
    if (!deleted) return res.status(404).json({ error: 'Mobile camera station not found' });
    return res.json({ message: 'Mobile camera station revoked' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to revoke mobile camera' });
  }
}

export async function mobileHandshake(req, res) {
  const device = req.mobileDevice;
  const event = device.eventId;
  if (!event) return res.status(404).json({ error: 'Assigned event no longer exists' });

  const cameraModel = req.query.cameraModel
    ? String(req.query.cameraModel).slice(0, 120)
    : device.cameraModel === 'Smartphone Camera (Pending Scan)'
    ? 'Smartphone Rear Camera'
    : device.cameraModel;

  await AgentDevice.updateOne(
    { _id: device._id },
    { $set: { status: 'connected', cameraModel, lastHeartbeatAt: new Date() } }
  );

  const io = req.app.get('io');
  if (io) {
    io.to(`photographer:${device.photographerId}`)
      .to(`event:${event._id}`)
      .emit('mobile:status', {
        deviceId: device._id.toString(),
        eventId: event._id.toString(),
        name: device.name,
        status: 'connected',
        cameraModel,
        lastHeartbeatAt: new Date().toISOString(),
      });
  }

  return res.json({
    device: {
      id: device._id.toString(),
      name: device.name,
      cameraModel,
      status: 'connected',
      stats: device.stats,
    },
    event: {
      id: event._id.toString(),
      title: event.title,
      slug: event.slug,
      status: event.status,
      albums: event.albums,
    },
    photographer: {
      id: req.user._id.toString(),
      name: req.user.name,
      studioName: req.user.studioName,
    },
  });
}

export async function mobileUpdateStatus(req, res) {
  try {
    const device = req.mobileDevice;
    const eventId = (device.eventId._id || device.eventId).toString();
    const { status, cameraModel, lastError } = req.body;

    const allowedStatuses = ['offline', 'connected', 'uploading', 'upload_success', 'upload_failed'];
    const nextStatus = allowedStatuses.includes(status) ? status : 'connected';

    const update = {
      status: nextStatus,
      lastHeartbeatAt: new Date(),
    };
    if (cameraModel) update.cameraModel = String(cameraModel).slice(0, 120);
    if (lastError !== undefined) update['stats.lastError'] = String(lastError).slice(0, 300);

    await AgentDevice.updateOne({ _id: device._id }, { $set: update });

    const io = req.app.get('io');
    if (io) {
      io.to(`photographer:${device.photographerId}`)
        .to(`event:${eventId}`)
        .emit('mobile:status', {
          deviceId: device._id.toString(),
          eventId,
          name: device.name,
          status: nextStatus,
          cameraModel: update.cameraModel || device.cameraModel,
          lastError: update['stats.lastError'],
          lastHeartbeatAt: new Date().toISOString(),
        });
    }

    return res.json({ ok: true, status: nextStatus });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to update mobile status' });
  }
}

export async function mobileUploadPhoto(req, res) {
  const device = req.mobileDevice;
  const eventId = device.eventId._id || device.eventId;
  const io = req.app.get('io');

  try {
    const event = await Event.findById(eventId);
    if (!event) return res.status(404).json({ error: 'Target event not found' });
    if (!req.file) return res.status(400).json({ error: 'Photo file is required' });

    assertValidImageBuffers([req.file]);

    const album = (req.body.album || 'Mobile Live').trim();
    const cameraModel = req.body.cameraModel
      ? String(req.body.cameraModel).slice(0, 120)
      : device.cameraModel || 'Smartphone Rear Camera';

    await AgentDevice.updateOne(
      { _id: device._id },
      { $set: { status: 'uploading', cameraModel, lastHeartbeatAt: new Date() } }
    );
    if (io) {
      io.to(`photographer:${device.photographerId}`)
        .to(`event:${event._id}`)
        .emit('mobile:status', {
          deviceId: device._id.toString(),
          eventId: event._id.toString(),
          name: device.name,
          status: 'uploading',
          cameraModel,
          fileName: req.file.originalname,
        });
    }

    const result = await processAndStorePhoto({
      event,
      user: req.user,
      file: req.file,
      source: 'mobile_camera',
      agentDeviceId: device._id,
      album,
      tags: ['mobile-live'],
      io,
    });

    await AgentDevice.updateOne(
      { _id: device._id },
      {
        $set: {
          status: 'upload_success',
          cameraModel,
          lastHeartbeatAt: new Date(),
          'stats.lastFileName': req.file.originalname,
          'stats.lastError': '',
        },
        ...(result.skipped
          ? {}
          : {
              $inc: {
                'stats.uploadedCount': 1,
                'stats.bytesTransferred': req.file.size || req.file.buffer.length,
              },
            }),
      }
    );

    if (io) {
      io.to(`photographer:${device.photographerId}`)
        .to(`event:${event._id}`)
        .emit('mobile:status', {
          deviceId: device._id.toString(),
          eventId: event._id.toString(),
          name: device.name,
          status: 'upload_success',
          cameraModel,
          fileName: req.file.originalname,
          lastHeartbeatAt: new Date().toISOString(),
        });

      io.to(`photographer:${device.photographerId}`)
        .to(`event:${event._id}`)
        .emit('mobile:upload:complete', {
          deviceId: device._id.toString(),
          eventId: event._id.toString(),
          deviceName: device.name,
          fileName: req.file.originalname,
          skipped: result.skipped,
          photo: result.photo,
        });
    }

    return res.status(201).json(result);
  } catch (err) {
    await AgentDevice.updateOne(
      { _id: device._id },
      {
        $inc: { 'stats.failedCount': 1 },
        $set: { status: 'upload_failed', 'stats.lastError': err.message },
      }
    ).catch(() => {});

    if (io) {
      io.to(`photographer:${device.photographerId}`)
        .to(`event:${eventId}`)
        .emit('mobile:status', {
          deviceId: device._id.toString(),
          eventId: eventId.toString(),
          name: device.name,
          status: 'upload_failed',
          lastError: err.message,
        });
      io.to(`photographer:${device.photographerId}`)
        .to(`event:${eventId}`)
        .emit('mobile:upload:error', {
          deviceId: device._id.toString(),
          eventId: eventId.toString(),
          deviceName: device.name,
          error: err.message,
        });
    }

    return res.status(400).json({ error: err.message || 'Mobile photo upload failed' });
  }
}
