import { z } from 'zod';
import { AgentDevice } from '../models/AgentDevice.js';
import { Event } from '../models/Event.js';
import { canManageEvent } from './eventController.js';
import { generateRandomToken, sha256Hex } from '../utils/tokens.js';
import { assertValidImageBuffers } from '../middleware/upload.js';
import { processAndStorePhoto } from '../services/photoPipeline.js';
import { env } from '../config/env.js';

export async function listAgentDevices(req, res) {
  try {
    const filter = req.user.role === 'admin' ? {} : { photographerId: req.user._id };
    if (req.query.eventId) filter.eventId = req.query.eventId;
    filter.deviceType = req.query.deviceType || 'dslr';

    const devices = await AgentDevice.find(filter)
      .populate('eventId', 'title slug status')
      .sort({ createdAt: -1 });

    return res.json({ devices });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to list DSLR agents' });
  }
}

export async function createAgentDevice(req, res) {
  try {
    const schema = z.object({
      name: z.string().trim().min(2).max(120),
      eventId: z.string().min(1),
      adapterType: z
        .enum(['tether-folder', 'digicamcontrol', 'gphoto2', 'simulator'])
        .optional()
        .default('tether-folder'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid agent payload' });
    }

    const event = await Event.findById(parsed.data.eventId);
    if (!event) return res.status(404).json({ error: 'Target event not found' });
    if (!canManageEvent(req.user, event)) {
      return res.status(403).json({ error: 'You cannot pair a DSLR agent to this event' });
    }

    const rawToken = generateRandomToken('as_agent_', 24);
    const tokenHash = sha256Hex(rawToken);
    const tokenPrefix = rawToken.slice(0, 14);

    const device = await AgentDevice.create({
      name: parsed.data.name,
      photographerId: req.user._id,
      eventId: event._id,
      tokenHash,
      tokenPrefix,
      adapterType: parsed.data.adapterType,
    });

    await device.populate('eventId', 'title slug status');

    const backendUrl = `${req.protocol}://${req.get('host')}`;
    return res.status(201).json({
      device,
      pairingToken: rawToken,
      agentConfig: {
        BACKEND_URL: backendUrl,
        AGENT_TOKEN: rawToken,
        EVENT_ID: event._id.toString(),
        CAMERA_ADAPTER: parsed.data.adapterType,
        WATCH_DIR: './tether-inbox',
        CAMERA_NAME: parsed.data.name,
      },
      cliCommand: `node src/index.js --url ${backendUrl} --token ${rawToken} --adapter ${parsed.data.adapterType}`,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to pair DSLR agent' });
  }
}

export async function deleteAgentDevice(req, res) {
  try {
    const filter = { _id: req.params.deviceId };
    if (req.user.role !== 'admin') filter.photographerId = req.user._id;
    const deleted = await AgentDevice.findOneAndDelete(filter);
    if (!deleted) return res.status(404).json({ error: 'DSLR agent not found' });
    return res.json({ message: 'DSLR agent revoked' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to revoke DSLR agent' });
  }
}

export async function agentHandshake(req, res) {
  const agent = req.agent;
  const event = agent.eventId;
  if (!event) return res.status(404).json({ error: 'Assigned event no longer exists' });

  await AgentDevice.updateOne(
    { _id: agent._id },
    { $set: { status: 'connected', lastHeartbeatAt: new Date() } }
  );

  return res.json({
    agent: {
      id: agent._id.toString(),
      name: agent.name,
      adapterType: agent.adapterType,
      status: 'connected',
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
    clientUrl: env.clientUrl,
  });
}

export async function agentHeartbeat(req, res) {
  try {
    const { cameraModel, adapterType, status } = req.body;
    const update = { lastHeartbeatAt: new Date() };
    if (cameraModel) update.cameraModel = String(cameraModel);
    if (adapterType) update.adapterType = String(adapterType);
    if (status) update.status = String(status);

    await AgentDevice.updateOne({ _id: req.agent._id }, { $set: update });

    const io = req.app.get('io');
    if (io) {
      io.to(`photographer:${req.agent.photographerId}`)
        .to(`event:${req.agent.eventId._id || req.agent.eventId}`)
        .emit('agent:status', {
          agentId: req.agent._id.toString(),
          eventId: (req.agent.eventId._id || req.agent.eventId).toString(),
          name: req.agent.name,
          ...update,
        });
    }
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Heartbeat failed' });
  }
}

export async function agentUploadPhoto(req, res) {
  try {
    const agent = req.agent;
    const event = await Event.findById(agent.eventId._id || agent.eventId);
    if (!event) return res.status(404).json({ error: 'Target event not found' });
    if (!req.file) return res.status(400).json({ error: 'Photo file is required' });

    assertValidImageBuffers([req.file]);

    const album = (req.body.album || 'DSLR Live').trim();
    const cameraModel = req.body.cameraModel ? String(req.body.cameraModel) : agent.cameraModel;
    const io = req.app.get('io');

    const result = await processAndStorePhoto({
      event,
      user: req.user,
      file: req.file,
      source: 'dslr_agent',
      agentDeviceId: agent._id,
      album,
      tags: ['dslr-live'],
      io,
    });

    await AgentDevice.updateOne(
      { _id: agent._id },
      {
        $set: {
          status: 'connected',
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
      io.to(`photographer:${req.agent.photographerId}`)
        .to(`event:${event._id}`)
        .emit('agent:upload:complete', {
          agentId: agent._id.toString(),
          eventId: event._id.toString(),
          fileName: req.file.originalname,
          skipped: result.skipped,
          photo: result.photo,
        });
    }

    return res.status(201).json(result);
  } catch (err) {
    await AgentDevice.updateOne(
      { _id: req.agent._id },
      {
        $inc: { 'stats.failedCount': 1 },
        $set: { status: 'error', 'stats.lastError': err.message },
      }
    ).catch(() => {});
    return res.status(400).json({ error: err.message || 'DSLR upload failed' });
  }
}
