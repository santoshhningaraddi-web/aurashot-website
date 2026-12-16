import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { getDbStatus } from './config/db.js';
import {
  getLanIPv4Addresses,
  getPrimaryLanIp,
  isAllowedCorsOrigin,
  resolvePublicClientOrigin,
} from './utils/network.js';
import authRoutes from './routes/auth.js';
import eventRoutes from './routes/events.js';
import photoRoutes from './routes/photos.js';
import agentRoutes from './routes/agent.js';
import mobileCameraRoutes from './routes/mobileCamera.js';
import adminRoutes from './routes/admin.js';
import mediaRoutes from './routes/media.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );
  app.use(
    cors({
      origin: (origin, cb) => cb(null, isAllowedCorsOrigin(origin)),
      credentials: true,
    })
  );
  app.use(express.json({ limit: '4mb' }));
  app.use(express.urlencoded({ extended: true }));
  if (env.nodeEnv !== 'test') {
    app.use(morgan('dev'));
  }

  const healthHandler = (_req, res) => {
    const db = getDbStatus();
    res.status(db.connected ? 200 : 503).json({
      status: db.connected ? 'ok' : 'degraded',
      service: 'aurashot-backend',
      storageProvider: env.storageProvider,
      database: db,
      timestamp: new Date().toISOString(),
    });
  };

  app.get('/health', healthHandler);
  app.get('/api/health', healthHandler);

  app.get('/api/network-info', (req, res) => {
    const primaryLanIp = getPrimaryLanIp();
    const lanAddresses = getLanIPv4Addresses();
    const defaultClientOrigin = resolvePublicClientOrigin(req);
    res.json({
      primaryLanIp,
      lanAddresses,
      defaultClientOrigin,
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/events', eventRoutes);
  app.use('/api/events/:eventId', photoRoutes);
  app.use('/api/agent', agentRoutes);
  app.use('/api/mobile-camera', mobileCameraRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/media', mediaRoutes);

  // Centralized error handler (including multer, validation, and DB errors)
  app.use((err, _req, res, _next) => {
    if (err?.code === 11000) {
      return res.status(409).json({
        error: 'An account or record with these details already exists.',
      });
    }
    if (err?.name === 'ValidationError' || err?.name === 'CastError') {
      return res.status(400).json({
        error: err.message || 'Invalid request data',
      });
    }
    const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 413 : 400);
    return res.status(status).json({
      error: err.message || 'An unexpected server error occurred',
    });
  });

  return app;
}
