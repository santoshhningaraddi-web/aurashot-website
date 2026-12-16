import net from 'net';
import http from 'http';
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { User } from '../src/models/User.js';
import { OtpChallenge } from '../src/models/OtpChallenge.js';
import { PasswordResetToken } from '../src/models/PasswordResetToken.js';
import { ensureDemoSeed } from '../src/utils/seed.js';

function startMockSmtpServer() {
  const sentEmails = [];
  let rejectAuthWith535 = false;

  const server = net.createServer((socket) => {
    let buffer = '';
    let inData = false;
    let currentData = '';
    let authStep = 0;

    socket.write('220 localhost ESMTP Mock Ready\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      while (buffer.includes('\r\n')) {
        const idx = buffer.indexOf('\r\n');
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);

        if (inData) {
          if (line === '.') {
            inData = false;
            const match = currentData.match(/(\d{6}) is your AuraShot verification code/);
            sentEmails.push({
              raw: currentData,
              otp: match ? match[1] : null,
            });
            currentData = '';
            socket.write('250 2.0.0 OK queued\r\n');
          } else {
            currentData += `${line}\r\n`;
          }
          continue;
        }

        const upper = line.toUpperCase();
        if (authStep === 1) {
          authStep = 2;
          socket.write('334 UGFzc3dvcmQ6\r\n');
          continue;
        }
        if (authStep === 2) {
          authStep = 0;
          if (rejectAuthWith535) {
            socket.write('535 5.7.8 Authentication failed\r\n');
          } else {
            socket.write('235 2.7.0 Authentication successful\r\n');
          }
          continue;
        }

        if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
          socket.write('250-localhost\r\n250-AUTH LOGIN PLAIN\r\n250 OK\r\n');
        } else if (upper.startsWith('AUTH PLAIN')) {
          if (rejectAuthWith535) {
            socket.write('535 5.7.8 Authentication failed\r\n');
          } else {
            socket.write('235 2.7.0 Authentication successful\r\n');
          }
        } else if (upper.startsWith('AUTH LOGIN')) {
          authStep = 1;
          socket.write('334 VXNlcm5hbWU6\r\n');
        } else if (upper.startsWith('MAIL FROM') || upper.startsWith('RCPT TO')) {
          socket.write('250 OK\r\n');
        } else if (upper === 'DATA') {
          inData = true;
          currentData = '';
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (upper === 'QUIT') {
          socket.write('221 Bye\r\n');
          socket.end();
        } else {
          socket.write('250 OK\r\n');
        }
      }
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        server,
        port: server.address().port,
        sentEmails,
        setRejectAuth535: (val) => {
          rejectAuthWith535 = val;
        },
      });
    });
  });
}

function startMockSmsServer() {
  const sentSms = [];
  let rejectMsg91Error = null;
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => {
      body += d.toString('utf8');
    });
    req.on('end', () => {
      const contentType = req.headers['content-type'] || '';
      if (req.url?.startsWith('/msg91')) {
        if (rejectMsg91Error) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ type: 'error', message: rejectMsg91Error }));
          return;
        }
        try {
          const parsed = JSON.parse(body || '{}');
          sentSms.push({
            provider: 'msg91',
            headers: req.headers,
            payload: parsed,
            mobile: parsed.mobile,
            otp: parsed.otp || null,
          });
        } catch {
          // Ignore malformed
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ type: 'success', request_id: 'msg91_mock_req_01' }));
        return;
      }

      if (contentType.includes('application/x-www-form-urlencoded')) {
        const params = new URLSearchParams(body);
        const msg = params.get('Body') || '';
        sentSms.push({
          provider: 'twilio',
          to: params.get('To'),
          from: params.get('From'),
          otp: (msg.match(/\b(\d{6})\b/) || [])[1] || null,
        });
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ sid: 'SM_mock_01', status: 'queued' }));
        return;
      }

      try {
        const parsed = JSON.parse(body || '{}');
        sentSms.push({
          provider: 'fast2sms',
          headers: req.headers,
          payload: parsed,
          otp: parsed.variables_values || (parsed.message?.match(/\b(\d{6})\b/) || [])[1] || null,
        });
      } catch {
        // Ignore malformed
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ return: true, request_id: 'mock_sms_req_01' }));
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        server,
        port: server.address().port,
        sentSms,
        setRejectMsg91Error: (msg) => {
          rejectMsg91Error = msg;
        },
      });
    });
  });
}

describe('AuraShot Email OTP & Multi-Country Mobile SMS OTP Suite', () => {
  let mongod;
  let app;
  let smtp;
  let sms;

  function applyDefaultEnv() {
    process.env.NODE_ENV = 'test';
    process.env.OTP_MODE = 'provider';
    process.env.OTP_DEV_CONSOLE = 'false';
    process.env.OTP_DEV_FALLBACK = 'false';
    process.env.EMAIL_PROVIDER = 'smtp';
    process.env.SMTP_HOST = '127.0.0.1';
    process.env.SMTP_PORT = String(smtp.port);
    process.env.SMTP_SECURE = 'false';
    process.env.SMTP_USER = '';
    process.env.SMTP_PASS = '';
    process.env.SMS_PROVIDER = 'fast2sms';
    process.env.FAST2SMS_API_KEY = 'test_fast2sms_key_123';
    process.env.FAST2SMS_API_URL = `http://127.0.0.1:${sms.port}/sms`;
    process.env.TWILIO_ACCOUNT_SID = 'AC_test_sid_123';
    process.env.TWILIO_AUTH_TOKEN = 'twilio_test_token_123';
    process.env.TWILIO_FROM_NUMBER = '+15005550006';
    process.env.TWILIO_API_BASE = `http://127.0.0.1:${sms.port}/twilio`;
    process.env.MSG91_AUTH_KEY = '';
    process.env.MSG91_TEMPLATE_ID = '';
    process.env.MSG91_SENDER_ID = '';
    process.env.MSG91_API_URL = `http://127.0.0.1:${sms.port}/msg91`;
  }

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
    await User.syncIndexes();

    smtp = await startMockSmtpServer();
    sms = await startMockSmsServer();
    applyDefaultEnv();

    app = createApp();
  }, 60000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
    smtp?.server.close();
    sms?.server.close();
  });

  beforeEach(() => {
    smtp.sentEmails.length = 0;
    smtp.setRejectAuth535(false);
    sms.sentSms.length = 0;
    sms.setRejectMsg91Error(null);
    applyDefaultEnv();
  });

  it('registers user via Email OTP only after verification, hashing OTP and rejecting plain POST /register', async () => {
    const directRes = await request(app).post('/api/auth/register').send({
      name: 'Bypass User',
      email: 'bypass@test.in',
      password: 'Password123',
      role: 'guest',
    });
    expect(directRes.status).toBe(400);

    const badPhotoReq = await request(app).post('/api/auth/register/request-otp').send({
      name: 'Riya Email',
      email: 'riya.email@aurashot.in',
      password: 'Password123',
      role: 'photographer',
      channel: 'email',
    });
    expect(badPhotoReq.status).toBe(400);

    const reqRes = await request(app).post('/api/auth/register/request-otp').send({
      name: 'Riya Email',
      email: 'riya.email@aurashot.in',
      password: 'Password123',
      role: 'guest',
      channel: 'email',
    });
    expect(reqRes.status).toBe(201);
    expect(reqRes.body.channel).toBe('email');
    expect(reqRes.body.challengeId).toBeTruthy();
    expect(reqRes.body.otp).toBeUndefined();
    expect(smtp.sentEmails.length).toBe(1);

    const plainOtp = smtp.sentEmails[0].otp;
    expect(plainOtp).toMatch(/^\d{6}$/);

    const prematureUser = await User.findOne({ email: 'riya.email@aurashot.in' });
    expect(prematureUser).toBeNull();

    const storedChallenge = await OtpChallenge.findOne({ challengeId: reqRes.body.challengeId });
    expect(storedChallenge).toBeTruthy();
    expect(storedChallenge.otpHash).toBeTruthy();
    expect(storedChallenge.otpHash).not.toBe(plainOtp);
    expect(JSON.stringify(storedChallenge.toObject())).not.toContain(plainOtp);

    const verifyRes = await request(app).post('/api/auth/register/verify-otp').send({
      challengeId: reqRes.body.challengeId,
      otp: plainOtp,
    });
    expect(verifyRes.status).toBe(201);
    expect(verifyRes.body.token).toBeTruthy();
    expect(verifyRes.body.user.email).toBe('riya.email@aurashot.in');
    expect(verifyRes.body.user.emailVerified).toBe(true);
    expect(verifyRes.body.user.role).toBe('guest');

    const dupEmailRes = await request(app).post('/api/auth/register/request-otp').send({
      name: 'Duplicate',
      email: 'riya.email@aurashot.in',
      password: 'Password123',
      role: 'guest',
      channel: 'email',
    });
    expect(dupEmailRes.status).toBe(409);
  });

  it('supports +91 India and international mobile numbers with country code via SMS OTP (without requiring email)', async () => {
    // Reject invalid mobile numbers (no country code on non-Indian digits, invalid +91 subscriber, too short)
    for (const badNum of ['1234567890', '5123456789', '+915123456789', '98765']) {
      const badRes = await request(app).post('/api/auth/register/request-otp').send({
        name: 'Bad Phone',
        phone: badNum,
        role: 'guest',
        channel: 'sms',
      });
      expect(badRes.status).toBe(400);
    }

    // 1. +91 Indian mobile number (Fast2SMS) without requiring email or password
    const inReq = await request(app).post('/api/auth/register/request-otp').send({
      name: 'Arjun India',
      phone: '9876543210',
      countryCode: '+91',
      role: 'guest',
      channel: 'sms',
    });
    expect(inReq.status).toBe(201);
    expect(inReq.body.channel).toBe('sms');
    expect(sms.sentSms.length).toBe(1);
    expect(sms.sentSms[0].provider).toBe('fast2sms');

    const inVerify = await request(app).post('/api/auth/register/verify-otp').send({
      challengeId: inReq.body.challengeId,
      otp: sms.sentSms[0].otp,
    });
    expect(inVerify.status).toBe(201);
    expect(inVerify.body.user.phone).toBe('+919876543210');
    expect(inVerify.body.user.phoneVerified).toBe(true);

    // Duplicate +91 mobile rejected
    const dupPhone = await request(app).post('/api/auth/register/request-otp').send({
      name: 'Other Person',
      phone: '+91 98765 43210',
      role: 'guest',
      channel: 'sms',
    });
    expect(dupPhone.status).toBe(409);

    // 2. International mobile number with country code (+1 US) routed automatically via Twilio
    const usReq = await request(app).post('/api/auth/register/request-otp').send({
      name: 'Alex USA',
      phone: '+14155552671',
      role: 'guest',
      channel: 'sms',
    });
    expect(usReq.status).toBe(201);
    expect(sms.sentSms.length).toBe(2);
    expect(sms.sentSms[1].provider).toBe('twilio');
    expect(sms.sentSms[1].to).toBe('+14155552671');

    const usVerify = await request(app).post('/api/auth/register/verify-otp').send({
      challengeId: usReq.body.challengeId,
      otp: sms.sentSms[1].otp,
    });
    expect(usVerify.status).toBe(201);
    expect(usVerify.body.user.phone).toBe('+14155552671');
    expect(usVerify.body.user.phoneVerified).toBe(true);
  });

  it('supports passwordless Email OTP and Mobile SMS OTP sign-in for existing users and Find My Photos auto-guest flow', async () => {
    await User.create({
      name: 'Studio Admin',
      email: 'otp.admin@aurashot.in',
      phone: '+447911123456',
      role: 'admin',
      passwordHash: await User.hashPassword('Admin@1234'),
    });

    // Sign in existing user via Email OTP
    const emailLoginReq = await request(app).post('/api/auth/login/request-otp').send({
      channel: 'email',
      email: 'otp.admin@aurashot.in',
    });
    expect(emailLoginReq.status).toBe(201);
    expect(smtp.sentEmails.length).toBe(1);

    const emailLoginVerify = await request(app).post('/api/auth/login/verify-otp').send({
      challengeId: emailLoginReq.body.challengeId,
      otp: smtp.sentEmails[0].otp,
    });
    expect(emailLoginVerify.status).toBe(200);
    expect(emailLoginVerify.body.token).toBeTruthy();
    expect(emailLoginVerify.body.user.role).toBe('admin');
    expect(emailLoginVerify.body.user.emailVerified).toBe(true);

    // Sign in existing user via UK (+44) Mobile SMS OTP
    const smsLoginReq = await request(app).post('/api/auth/login/request-otp').send({
      channel: 'sms',
      phone: '+44 7911 123456',
    });
    expect(smsLoginReq.status).toBe(201);
    expect(sms.sentSms.length).toBe(1);

    const smsLoginVerify = await request(app).post('/api/auth/login/verify-otp').send({
      challengeId: smsLoginReq.body.challengeId,
      otp: sms.sentSms[0].otp,
    });
    expect(smsLoginVerify.status).toBe(200);
    expect(smsLoginVerify.body.user.phoneVerified).toBe(true);

    // Auto-create guest via Find My Photos Quick Pass Email OTP
    const guestPassReq = await request(app).post('/api/auth/login/request-otp').send({
      channel: 'email',
      email: 'quickguest@aurashot.in',
      autoCreateGuest: true,
      name: 'Quick Guest',
    });
    expect(guestPassReq.status).toBe(201);
    const guestPassVerify = await request(app).post('/api/auth/login/verify-otp').send({
      challengeId: guestPassReq.body.challengeId,
      otp: smtp.sentEmails[1].otp,
    });
    expect(guestPassVerify.status).toBe(200);
    expect(guestPassVerify.body.user.role).toBe('guest');
    expect(guestPassVerify.body.user.emailVerified).toBe(true);
    const guestToken = guestPassVerify.body.token;

    // Logged-in user can verify & link an Indian +91 mobile via /verify-contact OTP
    const linkPhoneReq = await request(app)
      .post('/api/auth/verify-contact/request-otp')
      .set('Authorization', `Bearer ${guestToken}`)
      .send({
        channel: 'sms',
        phone: '9811122334',
        countryCode: '+91',
      });
    expect(linkPhoneReq.status).toBe(201);
    const linkPhoneVerify = await request(app)
      .post('/api/auth/verify-contact/verify-otp')
      .set('Authorization', `Bearer ${guestToken}`)
      .send({
        challengeId: linkPhoneReq.body.challengeId,
        otp: sms.sentSms[1].otp,
      });
    expect(linkPhoneVerify.status).toBe(200);
    expect(linkPhoneVerify.body.user.phone).toBe('+919811122334');
    expect(linkPhoneVerify.body.user.phoneVerified).toBe(true);
  });

  it('rejects placeholder SMTP credentials cleanly and maps SMTP 535 5.7.8 errors without exposing secrets', async () => {
    process.env.SMTP_HOST = 'smtp-relay.brevo.com';
    process.env.SMTP_USER = 'YOUR_BREVO_SMTP_LOGIN';
    process.env.SMTP_PASS = 'YOUR_BREVO_SMTP_KEY';

    const statusRes = await request(app).get('/api/auth/otp-status');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.emailConfigured).toBe(false);

    const placeholderRes = await request(app).post('/api/auth/register/request-otp').send({
      name: 'Placeholder Test',
      email: 'placeholder@aurashot.in',
      channel: 'email',
    });
    expect(placeholderRes.status).toBe(503);
    expect(placeholderRes.body.error).not.toContain('YOUR_BREVO_SMTP_KEY');

    // Simulate real SMTP host returning 535 5.7.8 Authentication failed
    process.env.SMTP_HOST = '127.0.0.1';
    process.env.SMTP_USER = 'user@gmail.com';
    process.env.SMTP_PASS = 'wrong_secret_password_999';
    smtp.setRejectAuth535(true);

    const authFailRes = await request(app).post('/api/auth/register/request-otp').send({
      name: 'Auth Fail Test',
      email: 'authfail@aurashot.in',
      channel: 'email',
    });
    expect(authFailRes.status).toBe(502);
    expect(authFailRes.body.error).toContain('535 5.7.8');
    expect(authFailRes.body.error).not.toContain('wrong_secret_password_999');
  });

  it('supports self-managed dev console OTP in development and never logs or exposes OTPs in production', async () => {
    process.env.OTP_MODE = 'self_managed';
    process.env.EMAIL_PROVIDER = 'self_managed';
    process.env.SMS_PROVIDER = 'self_managed';
    process.env.SMTP_HOST = '';
    process.env.OTP_DEV_CONSOLE = 'true';
    process.env.NODE_ENV = 'development';

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => { });
    try {
      const devReq = await request(app).post('/api/auth/register/request-otp').send({
        name: 'Self Managed Dev',
        phone: '+919822334455',
        channel: 'sms',
      });
      expect(devReq.status).toBe(201);
      expect(devReq.body.deliveryMode).toBe('self_managed_dev');
      expect(devReq.body.otp).toBeUndefined();

      const otpLogLine = logSpy.mock.calls
        .flat()
        .map(String)
        .find((line) => line.includes('OTP     :'));
      expect(otpLogLine).toBeTruthy();
      const otpCode = otpLogLine.match(/(\d{6})/)?.[1];
      expect(otpCode).toMatch(/^\d{6}$/);

      const verifyRes = await request(app).post('/api/auth/register/verify-otp').send({
        challengeId: devReq.body.challengeId,
        otp: otpCode,
      });
      expect(verifyRes.status).toBe(201);
      expect(verifyRes.body.user.phone).toBe('+919822334455');
      expect(verifyRes.body.user.phoneVerified).toBe(true);

      // In production, self-managed mode MUST NEVER log OTPs and must fail closed (503) without a provider
      logSpy.mockClear();
      process.env.NODE_ENV = 'production';
      const prodReq = await request(app).post('/api/auth/register/request-otp').send({
        name: 'Prod Fail Closed',
        email: 'prod.fail@aurashot.in',
        channel: 'email',
      });
      expect(prodReq.status).toBe(503);
      const loggedText = logSpy.mock.calls.flat().join(' ');
      expect(loggedText).not.toContain('SELF-MANAGED OTP');
    } finally {
      logSpy.mockRestore();
    }
  });

  it('delivers OTP via MSG91 SMS gateway, validates securely, handles gateway errors, and never leaks secrets', async () => {
    process.env.SMS_PROVIDER = 'msg91';
    process.env.MSG91_AUTH_KEY = '';
    process.env.MSG91_TEMPLATE_ID = '';

    // Missing MSG91 keys must fail closed (503) even in development
    const missingRes = await request(app).post('/api/auth/register/request-otp').send({
      name: 'MSG91 Missing',
      phone: '+919876500111',
      channel: 'sms',
    });
    expect(missingRes.status).toBe(503);

    // Configure MSG91 credentials
    process.env.MSG91_AUTH_KEY = 'secret_msg91_auth_key_xyz';
    process.env.MSG91_TEMPLATE_ID = 'tmpl_aurashot_otp_01';
    process.env.MSG91_SENDER_ID = 'AURASH';

    const statusRes = await request(app).get('/api/auth/otp-status');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.smsProvider).toBe('msg91');
    expect(statusRes.body.msg91Configured).toBe(true);
    expect(statusRes.body.smsLiveConfigured).toBe(true);
    expect(statusRes.body.smsSelfManagedActive).toBe(false);

    // Even if OTP_MODE=self_managed and EMAIL_PROVIDER=self_managed, configuring MSG91 must mark SMS as live (not self-managed)
    process.env.NODE_ENV = 'development';
    process.env.OTP_MODE = 'self_managed';
    process.env.OTP_DEV_CONSOLE = 'true';
    process.env.EMAIL_PROVIDER = 'self_managed';
    process.env.SMTP_HOST = '';
    const mixedStatusRes = await request(app).get('/api/auth/otp-status');
    expect(mixedStatusRes.status).toBe(200);
    expect(mixedStatusRes.body.smsLiveConfigured).toBe(true);
    expect(mixedStatusRes.body.smsSelfManagedActive).toBe(false);
    expect(mixedStatusRes.body.emailSelfManagedActive).toBe(true);
    process.env.NODE_ENV = 'test';
    process.env.OTP_MODE = 'provider';
    process.env.OTP_DEV_CONSOLE = 'false';

    // Register via MSG91 SMS OTP on Indian +91 mobile
    const regReq = await request(app).post('/api/auth/register/request-otp').send({
      name: 'Kavya MSG91',
      email: 'kavya.msg91@aurashot.in',
      phone: '+91 9876500111',
      channel: 'sms',
    });
    expect(regReq.status).toBe(201);
    expect(regReq.body.deliveryMode).toBe('msg91');
    expect(regReq.body.otp).toBeUndefined();
    expect(sms.sentSms.length).toBe(1);
    expect(sms.sentSms[0].provider).toBe('msg91');
    expect(sms.sentSms[0].headers.authkey).toBe('secret_msg91_auth_key_xyz');
    expect(sms.sentSms[0].payload.mobile).toBe('919876500111');
    expect(sms.sentSms[0].payload.template_id).toBe('tmpl_aurashot_otp_01');
    expect(sms.sentSms[0].payload.otp_expiry).toBe(5);

    const regVerify = await request(app).post('/api/auth/register/verify-otp').send({
      challengeId: regReq.body.challengeId,
      otp: sms.sentSms[0].otp,
    });
    expect(regVerify.status).toBe(201);
    expect(regVerify.body.user.phone).toBe('+919876500111');
    expect(regVerify.body.user.phoneVerified).toBe(true);

    // Login via SMS OTP using registered account email -> sends OTP to registered mobile via MSG91
    const loginReq = await request(app).post('/api/auth/login/request-otp').send({
      channel: 'sms',
      email: 'kavya.msg91@aurashot.in',
    });
    expect(loginReq.status).toBe(201);
    expect(loginReq.body.deliveryMode).toBe('msg91');
    expect(sms.sentSms.length).toBe(2);
    expect(sms.sentSms[1].mobile).toBe('919876500111');

    const loginVerify = await request(app).post('/api/auth/login/verify-otp').send({
      challengeId: loginReq.body.challengeId,
      otp: sms.sentSms[1].otp,
    });
    expect(loginVerify.status).toBe(200);
    expect(loginVerify.body.token).toBeTruthy();

    // Gateway error must return sanitized 502 and never expose MSG91_AUTH_KEY
    sms.setRejectMsg91Error('Invalid authentication key');
    const errReq = await request(app).post('/api/auth/register/request-otp').send({
      name: 'MSG91 Err',
      phone: '+919876500222',
      channel: 'sms',
    });
    expect(errReq.status).toBe(502);
    expect(errReq.body.error).toContain('MSG91');
    expect(errReq.body.error).not.toContain('secret_msg91_auth_key_xyz');
  });

  it('enforces 60s resend cooldown, 5-minute expiry, and incorrect attempt lockout', async () => {
    const reqRes = await request(app).post('/api/auth/register/request-otp').send({
      name: 'Security Guest',
      email: 'security.otp@aurashot.in',
      password: 'Password123',
      role: 'guest',
      channel: 'email',
    });
    expect(reqRes.status).toBe(201);
    const { challengeId } = reqRes.body;
    const firstOtp = smtp.sentEmails[0].otp;

    const earlyResend = await request(app).post('/api/auth/register/resend-otp').send({ challengeId });
    expect(earlyResend.status).toBe(429);
    expect(earlyResend.body.retryAfterSeconds).toBeGreaterThan(0);

    await OtpChallenge.updateOne(
      { challengeId },
      { $set: { resendAvailableAt: new Date(Date.now() - 1000) } }
    );
    const okResend = await request(app).post('/api/auth/register/resend-otp').send({ challengeId });
    expect(okResend.status).toBe(200);
    expect(smtp.sentEmails.length).toBe(2);
    const secondOtp = smtp.sentEmails[1].otp;

    const wrongOtp = secondOtp === '000000' ? '111111' : '000000';
    for (let i = 1; i <= 5; i += 1) {
      const attempt = await request(app).post('/api/auth/register/verify-otp').send({
        challengeId,
        otp: wrongOtp,
      });
      expect(attempt.status).toBe(i < 5 ? 400 : 429);
    }

    const blockedAttempt = await request(app).post('/api/auth/register/verify-otp').send({
      challengeId,
      otp: secondOtp,
    });
    expect(blockedAttempt.status).toBe(429);
    expect(await User.findOne({ email: 'security.otp@aurashot.in' })).toBeNull();

    const expReq = await request(app).post('/api/auth/register/request-otp').send({
      name: 'Expired Guest',
      email: 'expired.otp@aurashot.in',
      password: 'Password123',
      role: 'guest',
      channel: 'email',
    });
    const expOtp = smtp.sentEmails[2]?.otp || firstOtp;
    await OtpChallenge.updateOne(
      { challengeId: expReq.body.challengeId },
      { $set: { expiresAt: new Date(Date.now() - 1000) } }
    );
    const expVerify = await request(app).post('/api/auth/register/verify-otp').send({
      challengeId: expReq.body.challengeId,
      otp: expOtp,
    });
    expect(expVerify.status).toBe(410);
    expect(await User.findOne({ email: 'expired.otp@aurashot.in' })).toBeNull();
  });

  it('preserves purpose across login OTP resend, blocks photographer login, and gives clear errors for Event Guest mobile auth', async () => {
    await ensureDemoSeed();
    await User.create({
      name: 'Vikram Mehta',
      email: 'admin@aurashot.in',
      passwordHash: await User.hashPassword('Admin@1234'),
      role: 'admin',
      studioName: 'AuraShot HQ',
      emailVerified: true,
    });

    // Admin & Guest accounts can sign in via password
    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'admin@aurashot.in',
      password: 'Admin@1234',
    });
    expect(adminLogin.status).toBe(200);
    expect(adminLogin.body.user.role).toBe('admin');

    const guestPhoneLogin = await request(app).post('/api/auth/login').send({
      email: '9820111222',
      password: 'Guest@1234',
    });
    expect(guestPhoneLogin.status).toBe(200);
    expect(guestPhoneLogin.body.user.role).toBe('guest');
    expect(guestPhoneLogin.body.user.phone).toBe('+919820111222');

    // Photographers sign in exclusively via Photographer ID + password; OTP login for photographers is blocked
    const photographerIdLogin = await request(app).post('/api/auth/photographer/login').send({
      photographerId: 'PHOTO-RIYA01',
      password: 'Photo@1234',
    });
    expect(photographerIdLogin.status).toBe(200);
    expect(photographerIdLogin.body.user.role).toBe('photographer');
    expect(photographerIdLogin.body.mustChangePassword).toBe(false);

    const photographerOtpBlocked = await request(app).post('/api/auth/login/request-otp').send({
      channel: 'sms',
      phone: '9820144510',
      countryCode: '+91',
    });
    expect(photographerOtpBlocked.status).toBe(403);

    // Clear 404 for unregistered mobile/email and 401 for incorrect password
    const unregisteredRes = await request(app).post('/api/auth/login').send({
      email: '+919899990001',
      password: 'Password123',
    });
    expect(unregisteredRes.status).toBe(404);
    expect(unregisteredRes.body.error).toMatch(/No account found with this mobile number/i);

    const wrongPassRes = await request(app).post('/api/auth/login').send({
      email: '+919820111222',
      password: 'WrongPassword123',
    });
    expect(wrongPassRes.status).toBe(401);
    expect(wrongPassRes.body.error).toMatch(/Incorrect password/i);

    // Seeded Event Guest can sign in via SMS OTP and resend preserves purpose: 'login'
    const smsReq = await request(app).post('/api/auth/login/request-otp').send({
      channel: 'sms',
      phone: '9820111222',
      countryCode: '+91',
    });
    expect(smsReq.status).toBe(201);
    expect(smsReq.body.purpose).toBe('login');

    await OtpChallenge.updateOne(
      { challengeId: smsReq.body.challengeId },
      { $set: { resendAvailableAt: new Date(Date.now() - 1000) } }
    );

    const smsResend = await request(app).post('/api/auth/login/resend-otp').send({
      challengeId: smsReq.body.challengeId,
    });
    expect(smsResend.status).toBe(200);
    expect(smsResend.body.purpose).toBe('login');

    const latestOtp = sms.sentSms.at(-1)?.otp;
    const smsVerify = await request(app).post('/api/auth/login/verify-otp').send({
      challengeId: smsResend.body.challengeId,
      otp: latestOtp,
    });
    expect(smsVerify.status).toBe(200);
    expect(smsVerify.body.token).toBeTruthy();
    expect(smsVerify.body.user.role).toBe('guest');
    expect(smsVerify.body.user.phone).toBe('+919820111222');
  }, 30000);

  it('handles full Forgot Password & Reset Password lifecycle securely without exposing tokens', async () => {
    await User.create({
      name: 'Reset User',
      email: 'reset.user@aurashot.in',
      role: 'guest',
      passwordHash: await User.hashPassword('OldPass@123'),
    });

    // Invalid email format -> 400
    const badEmailRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'not-an-email' });
    expect(badEmailRes.status).toBe(400);

    // Unregistered email -> 200 generic response without revealing existence or sending email
    const missingRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'nobody@aurashot.in' });
    expect(missingRes.status).toBe(200);
    expect(smtp.sentEmails.length).toBe(0);
    expect(await PasswordResetToken.findOne({ email: 'nobody@aurashot.in' })).toBeNull();

    // Registered email -> 200, sends email link, hides raw token from response and DB
    const reqReset = await request(app)
      .post('/api/auth/forgot-password')
      .set('Origin', 'http://localhost:5173')
      .send({ email: 'reset.user@aurashot.in' });
    expect(reqReset.status).toBe(200);
    expect(reqReset.body.maskedEmail).toBe('re********@aurashot.in');
    expect(reqReset.body.token).toBeUndefined();
    expect(reqReset.body.resetUrl).toBeUndefined();
    expect(smtp.sentEmails.length).toBe(1);

    const unfoldedRaw = smtp.sentEmails[0].raw.replace(/=\r?\n/g, '').replace(/=3D/g, '=');
    const tokenMatch = unfoldedRaw.match(/\/reset-password\?token=([a-zA-Z0-9_]+)/);
    expect(tokenMatch).toBeTruthy();
    const rawToken = decodeURIComponent(tokenMatch[1]);
    expect(JSON.stringify(reqReset.body)).not.toContain(rawToken);

    const storedTokenDoc = await PasswordResetToken.findOne({ email: 'reset.user@aurashot.in' });
    expect(storedTokenDoc).toBeTruthy();
    expect(storedTokenDoc.tokenHash).not.toBe(rawToken);

    // Validate token endpoint -> 200
    const validateOk = await request(app)
      .get('/api/auth/reset-password/validate')
      .query({ token: rawToken });
    expect(validateOk.status).toBe(200);
    expect(validateOk.body.valid).toBe(true);

    // Mismatched confirmPassword -> 400
    const mismatchRes = await request(app).post('/api/auth/reset-password').send({
      token: rawToken,
      password: 'NewPass@456',
      confirmPassword: 'Different@456',
    });
    expect(mismatchRes.status).toBe(400);

    // Successful password reset -> 200
    const resetOk = await request(app).post('/api/auth/reset-password').send({
      token: rawToken,
      password: 'NewPass@456',
      confirmPassword: 'NewPass@456',
    });
    expect(resetOk.status).toBe(200);

    // Old password fails; new password succeeds
    const oldLogin = await request(app).post('/api/auth/login').send({
      email: 'reset.user@aurashot.in',
      password: 'OldPass@123',
    });
    expect(oldLogin.status).toBe(401);

    const newLogin = await request(app).post('/api/auth/login').send({
      email: 'reset.user@aurashot.in',
      password: 'NewPass@456',
    });
    expect(newLogin.status).toBe(200);
    expect(newLogin.body.token).toBeTruthy();

    // Single-use enforcement: reusing token returns 410
    const reuseValidate = await request(app)
      .get('/api/auth/reset-password/validate')
      .query({ token: rawToken });
    expect(reuseValidate.status).toBe(410);

    const reuseSubmit = await request(app).post('/api/auth/reset-password').send({
      token: rawToken,
      password: 'AnotherPass@789',
      confirmPassword: 'AnotherPass@789',
    });
    expect(reuseSubmit.status).toBe(410);

    // Expired reset link -> 410
    const reqSecond = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'reset.user@aurashot.in' });
    expect(reqSecond.status).toBe(200);
    const unfolded2 = smtp.sentEmails[1].raw.replace(/=\r?\n/g, '').replace(/=3D/g, '=');
    const rawToken2 = decodeURIComponent(
      unfolded2.match(/\/reset-password\?token=([a-zA-Z0-9_]+)/)[1]
    );
    await PasswordResetToken.updateOne(
      { email: 'reset.user@aurashot.in', usedAt: null },
      { $set: { expiresAt: new Date(Date.now() - 1000) } }
    );
    const expiredRes = await request(app)
      .get('/api/auth/reset-password/validate')
      .query({ token: rawToken2 });
    expect(expiredRes.status).toBe(410);
  });

  it('supports Email OTP and Mobile SMS OTP password recovery without account enumeration', async () => {
    // User with email + Indian mobile, and an SMS-only user with NO email address
    await User.create({
      name: 'Dual Recovery User',
      email: 'dual.recovery@aurashot.in',
      phone: '+919876511223',
      role: 'guest',
      passwordHash: await User.hashPassword('Initial@123'),
    });

    await User.create({
      name: 'SMS Only User',
      phone: '+919876544556',
      role: 'guest',
      passwordHash: '',
    });

    // 1. Unregistered email & unregistered mobile must return same 201 generic shape and NEVER send OTP
    const unknownEmailReq = await request(app).post('/api/auth/forgot-password/request-otp').send({
      channel: 'email',
      email: 'unregistered@aurashot.in',
    });
    expect(unknownEmailReq.status).toBe(201);
    expect(unknownEmailReq.body.purpose).toBe('password_reset');
    expect(unknownEmailReq.body.challengeId).toBeTruthy();
    expect(unknownEmailReq.body.otp).toBeUndefined();
    expect(smtp.sentEmails.length).toBe(0);

    const unknownSmsReq = await request(app).post('/api/auth/forgot-password/request-otp').send({
      channel: 'sms',
      phone: '9876599999',
      countryCode: '+91',
    });
    expect(unknownSmsReq.status).toBe(201);
    expect(unknownSmsReq.body.purpose).toBe('password_reset');
    expect(unknownSmsReq.body.challengeId).toBeTruthy();
    expect(sms.sentSms.length).toBe(0);

    // 2. Email OTP password recovery flow (request -> resend cooldown -> resend -> verify -> reset -> login)
    const emailReq = await request(app).post('/api/auth/forgot-password/request-otp').send({
      channel: 'email',
      email: 'dual.recovery@aurashot.in',
    });
    expect(emailReq.status).toBe(201);
    expect(emailReq.body.purpose).toBe('password_reset');
    expect(smtp.sentEmails.length).toBe(1);

    // Resend within 60s blocked with 429
    const earlyEmailResend = await request(app).post('/api/auth/forgot-password/resend-otp').send({
      challengeId: emailReq.body.challengeId,
    });
    expect(earlyEmailResend.status).toBe(429);

    await OtpChallenge.updateOne(
      { challengeId: emailReq.body.challengeId },
      { $set: { resendAvailableAt: new Date(Date.now() - 1000) } }
    );
    const emailResend = await request(app).post('/api/auth/forgot-password/resend-otp').send({
      challengeId: emailReq.body.challengeId,
    });
    expect(emailResend.status).toBe(200);
    expect(emailResend.body.purpose).toBe('password_reset');
    expect(smtp.sentEmails.length).toBe(2);

    const latestEmailOtp = smtp.sentEmails[1].otp;
    const emailVerify = await request(app).post('/api/auth/forgot-password/verify-otp').send({
      challengeId: emailResend.body.challengeId,
      otp: latestEmailOtp,
    });
    expect(emailVerify.status).toBe(200);
    expect(emailVerify.body.resetToken).toBeTruthy();

    const emailReset = await request(app).post('/api/auth/reset-password').send({
      token: emailVerify.body.resetToken,
      password: 'EmailRecovered@999',
      confirmPassword: 'EmailRecovered@999',
    });
    expect(emailReset.status).toBe(200);

    const loginAfterEmailReset = await request(app).post('/api/auth/login').send({
      email: 'dual.recovery@aurashot.in',
      password: 'EmailRecovered@999',
    });
    expect(loginAfterEmailReset.status).toBe(200);

    // 3. Mobile SMS OTP password recovery for SMS-only user (no email on account) + 5-attempt lockout & expiry
    const smsReq = await request(app).post('/api/auth/forgot-password/request-otp').send({
      channel: 'sms',
      phone: '9876544556',
      countryCode: '+91',
    });
    expect(smsReq.status).toBe(201);
    expect(smsReq.body.channel).toBe('sms');
    expect(sms.sentSms.length).toBe(1);
    expect(sms.sentSms[0].provider).toBe('fast2sms');

    const smsVerify = await request(app).post('/api/auth/forgot-password/verify-otp').send({
      challengeId: smsReq.body.challengeId,
      otp: sms.sentSms[0].otp,
    });
    expect(smsVerify.status).toBe(200);
    expect(smsVerify.body.resetToken).toBeTruthy();

    const smsReset = await request(app).post('/api/auth/reset-password').send({
      token: smsVerify.body.resetToken,
      password: 'SmsSetPass@777',
      confirmPassword: 'SmsSetPass@777',
    });
    expect(smsReset.status).toBe(200);

    const smsUserLogin = await request(app).post('/api/auth/login').send({
      email: '+919876544556',
      password: 'SmsSetPass@777',
    });
    expect(smsUserLogin.status).toBe(200);
    expect(smsUserLogin.body.user.phone).toBe('+919876544556');

    // Attempt lockout after 5 wrong OTPs on password recovery (works identically on unregistered target too)
    const wrongOtp = '123456';
    for (let i = 1; i <= 5; i += 1) {
      const attempt = await request(app).post('/api/auth/forgot-password/verify-otp').send({
        challengeId: unknownSmsReq.body.challengeId,
        otp: wrongOtp,
      });
      expect(attempt.status).toBe(i < 5 ? 400 : 429);
    }

    // 5-minute OTP expiry -> 410
    await OtpChallenge.updateOne(
      { challengeId: unknownEmailReq.body.challengeId },
      { $set: { expiresAt: new Date(Date.now() - 1000) } }
    );
    const expiredOtpRes = await request(app).post('/api/auth/forgot-password/verify-otp').send({
      challengeId: unknownEmailReq.body.challengeId,
      otp: '123456',
    });
    expect(expiredOtpRes.status).toBe(410);
  });
});
