import http from 'http';
import { env } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { createApp } from './app.js';
import { setupSockets } from './sockets/index.js';
import { ensureDemoSeed } from './utils/seed.js';
import { getPrimaryLanIp } from './utils/network.js';
import { getOtpDeliveryStatus } from './services/otpService.js';
import { User } from './models/User.js';
import { ensureRuntimeOwnerToken } from './services/adminSetupService.js';

let activeServer = null;
let activeIo = null;
let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[Server] Received ${signal}, shutting down gracefully...`);

  try {
    if (activeIo) {
      await new Promise((resolve) => activeIo.close(() => resolve()));
    }
    if (activeServer) {
      await new Promise((resolve) => activeServer.close(() => resolve()));
    }
    await disconnectDB();
  } catch (err) {
    console.error('[Server] Error during shutdown:', err);
  } finally {
    process.exit(0);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGBREAK', () => shutdown('SIGBREAK'));
process.on('unhandledRejection', (reason) => {
  console.error('[Server] Unhandled promise rejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[Server] Uncaught exception:', err);
  process.exit(1);
});

async function bootstrap() {
  await connectDB();

  if (env.useMemoryDb || process.env.AUTO_SEED === 'true') {
    await ensureDemoSeed();
  }

  const existingAdminCount = await User.countDocuments({ role: 'admin' });
  const ownerToken = ensureRuntimeOwnerToken(existingAdminCount > 0);
  if (ownerToken) {
    console.log('');
    console.log('============================================================');
    console.log('[SECURITY] FIRST-TIME ADMIN OWNER SETUP AUTHORIZATION');
    console.log(`  Owner Setup Token : ${ownerToken}`);
    if (env.adminOwnerEmail) {
      console.log(`  Allowed Email     : ${env.adminOwnerEmail}`);
    }
    console.log('  Setup URL         : /admin/setup (requires Email OTP verification)');
    console.log('============================================================');
    console.log('');
  }

  const app = createApp();
  const httpServer = http.createServer(app);
  const io = setupSockets(httpServer);
  app.set('io', io);

  activeServer = httpServer;
  activeIo = io;

  httpServer.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`[Server] Port ${env.port} is already in use. Stop the existing process or change PORT in backend/.env.`);
    } else {
      console.error('[Server] HTTP server error:', err);
    }
    process.exit(1);
  });

  httpServer.listen(env.port, '0.0.0.0', () => {
    const lanIp = getPrimaryLanIp();
    const otpStatus = getOtpDeliveryStatus();
    console.log(`[Server] AuraShot backend listening on http://localhost:${env.port}`);
    if (lanIp) {
      console.log(`[Server] Network LAN endpoint: http://${lanIp}:${env.port}`);
    }
    console.log(
      `[OTP] NODE_ENV=${env.nodeEnv} | OTP_MODE=${otpStatus.otpMode} | SMS=${otpStatus.smsLiveConfigured ? `${otpStatus.smsProvider} (live)` : `${otpStatus.smsProvider} (no live SMS gateway)`} | Email=${otpStatus.emailLiveConfigured ? 'smtp (live)' : 'self_managed (no live SMTP)'}`
    );
  });
}

bootstrap().catch((err) => {
  console.error('[Server] Fatal startup error:', err);
  process.exit(1);
});
