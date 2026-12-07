import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { isAllowedCorsOrigin } from '../utils/network.js';
import { verifyJwt, sha256Hex } from '../utils/tokens.js';
import { AgentDevice } from '../models/AgentDevice.js';
import { Event } from '../models/Event.js';
import { logActivity } from '../utils/activity.js';

export function setupSockets(httpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin: (origin, cb) => cb(null, isAllowedCorsOrigin(origin)),
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    try {
      const { token, agentToken, mobileToken } = socket.handshake.auth || {};
      if (agentToken) {
        const tokenHash = sha256Hex(agentToken);
        const agent = await AgentDevice.findOne({ tokenHash, isActive: true });
        if (!agent) return next(new Error('Invalid agent token'));
        socket.data.kind = 'agent';
        socket.data.agent = agent;
        return next();
      }

      if (mobileToken) {
        const tokenHash = sha256Hex(mobileToken);
        const device = await AgentDevice.findOne({
          tokenHash,
          deviceType: 'mobile',
          isActive: true,
        });
        if (!device) return next(new Error('Invalid mobile camera token'));
        socket.data.kind = 'mobile';
        socket.data.mobileDevice = device;
        return next();
      }

      if (token) {
        const decoded = verifyJwt(token);
        socket.data.kind = 'user';
        socket.data.user = decoded;
        return next();
      }

      // Allow anonymous event viewers to join public event rooms cleanly
      socket.data.kind = 'viewer';
      return next();
    } catch {
      return next(new Error('Socket authentication failed'));
    }
  });

  io.on('connection', async (socket) => {
    if (socket.data.kind === 'agent') {
      const agent = socket.data.agent;
      const agentRoom = `agent:${agent._id}`;
      const photographerRoom = `photographer:${agent.photographerId}`;
      const eventRoom = `event:${agent.eventId}`;

      socket.join(agentRoom);
      socket.join(photographerRoom);

      await AgentDevice.updateOne(
        { _id: agent._id },
        { $set: { status: 'connected', lastHeartbeatAt: new Date() } }
      );

      const payload = {
        agentId: agent._id.toString(),
        eventId: agent.eventId.toString(),
        name: agent.name,
        status: 'connected',
        cameraModel: agent.cameraModel,
        adapterType: agent.adapterType,
        lastHeartbeatAt: new Date().toISOString(),
      };

      io.to(photographerRoom).to(eventRoom).emit('agent:status', payload);
      await logActivity({
        actor: { _id: agent.photographerId, name: agent.name, role: 'photographer' },
        action: 'dslr.connected',
        eventId: agent.eventId,
        summary: `DSLR Upload Agent "${agent.name}" connected`,
      });

      socket.on('agent:heartbeat', async (data = {}) => {
        const update = {
          lastHeartbeatAt: new Date(),
          status: data.status || 'connected',
        };
        if (data.cameraModel) update.cameraModel = data.cameraModel;
        if (data.adapterType) update.adapterType = data.adapterType;
        await AgentDevice.updateOne({ _id: agent._id }, { $set: update });

        io.to(photographerRoom).to(eventRoom).emit('agent:status', {
          agentId: agent._id.toString(),
          eventId: agent.eventId.toString(),
          name: agent.name,
          ...update,
        });
      });

      socket.on('agent:upload:progress', (data = {}) => {
        io.to(photographerRoom).to(eventRoom).emit('agent:upload:progress', {
          agentId: agent._id.toString(),
          eventId: agent.eventId.toString(),
          ...data,
        });
      });

      socket.on('agent:upload:error', async (data = {}) => {
        await AgentDevice.updateOne(
          { _id: agent._id },
          {
            $inc: { 'stats.failedCount': 1 },
            $set: { 'stats.lastError': data.error || 'Upload failed', status: 'error' },
          }
        );
        io.to(photographerRoom).to(eventRoom).emit('agent:upload:error', {
          agentId: agent._id.toString(),
          eventId: agent.eventId.toString(),
          ...data,
        });
      });

      socket.on('disconnect', async () => {
        await AgentDevice.updateOne({ _id: agent._id }, { $set: { status: 'offline' } });
        io.to(photographerRoom).to(eventRoom).emit('agent:status', {
          agentId: agent._id.toString(),
          eventId: agent.eventId.toString(),
          name: agent.name,
          status: 'offline',
          lastHeartbeatAt: new Date().toISOString(),
        });
      });
      return;
    }

    if (socket.data.kind === 'mobile') {
      const device = socket.data.mobileDevice;
      const mobileRoom = `mobile:${device._id}`;
      const photographerRoom = `photographer:${device.photographerId}`;
      const eventRoom = `event:${device.eventId}`;

      socket.join(mobileRoom);
      socket.join(photographerRoom);

      await AgentDevice.updateOne(
        { _id: device._id },
        { $set: { status: 'connected', lastHeartbeatAt: new Date() } }
      );

      io.to(photographerRoom).to(eventRoom).emit('mobile:status', {
        deviceId: device._id.toString(),
        eventId: device.eventId.toString(),
        name: device.name,
        status: 'connected',
        cameraModel: device.cameraModel,
        lastHeartbeatAt: new Date().toISOString(),
      });

      await logActivity({
        actor: { _id: device.photographerId, name: device.name, role: 'photographer' },
        action: 'mobile.connected',
        eventId: device.eventId,
        summary: `Mobile Camera "${device.name}" connected`,
      });

      socket.on('mobile:status', async (data = {}) => {
        const update = {
          lastHeartbeatAt: new Date(),
          status: data.status || 'connected',
        };
        if (data.cameraModel) update.cameraModel = String(data.cameraModel).slice(0, 120);
        await AgentDevice.updateOne({ _id: device._id }, { $set: update });

        io.to(photographerRoom).to(eventRoom).emit('mobile:status', {
          deviceId: device._id.toString(),
          eventId: device.eventId.toString(),
          name: device.name,
          ...update,
        });
      });

      socket.on('mobile:upload:progress', (data = {}) => {
        io.to(photographerRoom).to(eventRoom).emit('mobile:upload:progress', {
          deviceId: device._id.toString(),
          eventId: device.eventId.toString(),
          ...data,
        });
      });

      socket.on('disconnect', async () => {
        await AgentDevice.updateOne({ _id: device._id }, { $set: { status: 'offline' } });
        io.to(photographerRoom).to(eventRoom).emit('mobile:status', {
          deviceId: device._id.toString(),
          eventId: device.eventId.toString(),
          name: device.name,
          status: 'offline',
          lastHeartbeatAt: new Date().toISOString(),
        });
      });
      return;
    }

    if (socket.data.kind === 'user') {
      socket.join(`user:${socket.data.user.sub}`);
      if (socket.data.user.role === 'photographer' || socket.data.user.role === 'admin') {
        socket.join(`photographer:${socket.data.user.sub}`);
      }
    }

    socket.on('join:event', async ({ eventId }) => {
      if (!eventId) return;
      const event = await Event.findById(eventId).select('status accessMode');
      if (!event) return;
      socket.join(`event:${eventId}`);
    });

    socket.on('leave:event', ({ eventId }) => {
      if (eventId) socket.leave(`event:${eventId}`);
    });
  });

  return io;
}
