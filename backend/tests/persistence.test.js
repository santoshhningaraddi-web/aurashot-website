import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { connectDB, disconnectDB, getDbStatus } from '../src/config/db.js';
import { ensureDemoSeed } from '../src/utils/seed.js';
import { User } from '../src/models/User.js';

describe('AuraShot Persistent Database & Restart Survival Suite', () => {
  const originalEnvSnapshot = {
    nodeEnv: env.nodeEnv,
    useMemoryDb: env.useMemoryDb,
    mongodbDataDir: env.mongodbDataDir,
    otpMode: env.otp.mode,
    otpDevConsole: env.otp.devConsole,
    smsProvider: env.sms.provider,
    emailProvider: env.email.provider,
  };

  let tempDataDir = '';
  let app = null;

  beforeAll(() => {
    tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurashot-persist-db-'));
    env.nodeEnv = 'development';
    env.useMemoryDb = true;
    env.mongodbDataDir = tempDataDir;
    env.otp.mode = 'self_managed';
    env.otp.devConsole = true;
    env.sms.provider = 'self_managed';
    env.email.provider = 'self_managed';
  });

  afterAll(async () => {
    await disconnectDB().catch(() => {});
    env.nodeEnv = originalEnvSnapshot.nodeEnv;
    env.useMemoryDb = originalEnvSnapshot.useMemoryDb;
    env.mongodbDataDir = originalEnvSnapshot.mongodbDataDir;
    env.otp.mode = originalEnvSnapshot.otpMode;
    env.otp.devConsole = originalEnvSnapshot.otpDevConsole;
    env.sms.provider = originalEnvSnapshot.smsProvider;
    env.email.provider = originalEnvSnapshot.emailProvider;
    fs.rmSync(tempDataDir, { recursive: true, force: true });
  });

  it('persists registered email/phone users across server restart and stale mongod.lock recovery', async () => {
    await connectDB();
    await ensureDemoSeed();
    app = createApp();

    const health1 = await request(app).get('/health');
    expect(health1.status).toBe(200);
    expect(health1.body.status).toBe('ok');
    expect(health1.body.database.connected).toBe(true);
    expect(health1.body.database.persistent).toBe(true);
    expect(health1.body.database.mode).toBe('persistent_local_mongod');

    // Intercept dev console OTP while still forwarding logs
    const capturedOtps = [];
    const origLog = console.log;
    console.log = (...args) => {
      const text = args.map(String).join(' ');
      const m = text.match(/OTP\s*:\s*(\d{6})/);
      if (m) capturedOtps.push(m[1]);
      origLog(...args);
    };

    try {
      // Register a guest with both Email + Mobile (+91) + Password via SMS OTP
      const reqOtp = await request(app).post('/api/auth/register/request-otp').send({
        name: 'Persistent Guest',
        email: 'persist.guest@aurashot.in',
        phone: '9876512340',
        countryCode: '+91',
        password: 'PersistPass@123',
        role: 'guest',
        channel: 'sms',
      });
      expect(reqOtp.status).toBe(201);
      expect(capturedOtps.length).toBe(1);

      const verifyRes = await request(app).post('/api/auth/register/verify-otp').send({
        challengeId: reqOtp.body.challengeId,
        otp: capturedOtps[0],
      });
      expect(verifyRes.status).toBe(201);
      expect(verifyRes.body.user.email).toBe('persist.guest@aurashot.in');
      expect(verifyRes.body.user.phone).toBe('+919876512340');
      expect(verifyRes.body.user.role).toBe('guest');
      const savedUserId = verifyRes.body.user._id;

      // Clean disconnect, then write a stale mongod.lock (simulating abrupt laptop sleep/power-off)
      await disconnectDB();
      fs.writeFileSync(path.join(tempDataDir, 'mongod.lock'), '999999', 'utf8');

      // Reopen backend and run ensureDemoSeed again
      await connectDB();
      await ensureDemoSeed();
      app = createApp();

      const statusAfter = getDbStatus();
      expect(statusAfter.connected).toBe(true);
      expect(statusAfter.persistent).toBe(true);

      // Existing registered user must NOT be deleted or recreated on restart
      const persistedUser = await User.findById(savedUserId);
      expect(persistedUser).toBeTruthy();
      expect(persistedUser.email).toBe('persist.guest@aurashot.in');
      expect(persistedUser.phone).toBe('+919876512340');

      // Log in with Email + Password after restart
      const emailLogin = await request(app).post('/api/auth/login').send({
        email: 'persist.guest@aurashot.in',
        password: 'PersistPass@123',
      });
      expect(emailLogin.status).toBe(200);
      expect(emailLogin.body.user._id).toBe(savedUserId);

      // Log in with Phone (10 digits without +91) + Password after restart
      const phoneLogin = await request(app).post('/api/auth/login').send({
        email: '9876512340',
        password: 'PersistPass@123',
      });
      expect(phoneLogin.status).toBe(200);
      expect(phoneLogin.body.user._id).toBe(savedUserId);

      // Log in with Mobile SMS OTP after restart
      const loginOtpReq = await request(app).post('/api/auth/login/request-otp').send({
        channel: 'sms',
        phone: '+919876512340',
        countryCode: '+91',
      });
      expect(loginOtpReq.status).toBe(201);
      const loginOtpVerify = await request(app).post('/api/auth/login/verify-otp').send({
        challengeId: loginOtpReq.body.challengeId,
        otp: capturedOtps.at(-1),
      });
      expect(loginOtpVerify.status).toBe(200);
      expect(loginOtpVerify.body.user._id).toBe(savedUserId);

      // Invalid identifier format gives 400 validation error
      const invalidIdRes = await request(app).post('/api/auth/login').send({
        email: 'not-valid-phone-or-email',
        password: 'PersistPass@123',
      });
      expect(invalidIdRes.status).toBe(400);
    } finally {
      console.log = origLog;
    }
  }, 60000);
});
