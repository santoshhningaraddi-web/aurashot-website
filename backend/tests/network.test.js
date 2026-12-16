import net from 'net';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { User } from '../src/models/User.js';
import { isAllowedCorsOrigin, resolvePublicClientOrigin } from '../src/utils/network.js';

function startLocalTestSmtp() {
  const sent = [];
  const server = net.createServer((socket) => {
    let buffer = '';
    let inData = false;
    let body = '';
    socket.write('220 localhost ESMTP Test\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      while (buffer.includes('\r\n')) {
        const idx = buffer.indexOf('\r\n');
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        if (inData) {
          if (line === '.') {
            inData = false;
            const m = body.match(/(\d{6}) is your AuraShot verification code/);
            if (m) sent.push(m[1]);
            body = '';
            socket.write('250 OK\r\n');
          } else {
            body += `${line}\r\n`;
          }
          continue;
        }
        const up = line.toUpperCase();
        if (up.startsWith('EHLO') || up.startsWith('HELO')) socket.write('250-localhost\r\n250 OK\r\n');
        else if (up === 'DATA') {
          inData = true;
          socket.write('354 Start mail input\r\n');
        } else if (up === 'QUIT') {
          socket.write('221 Bye\r\n');
          socket.end();
        } else socket.write('250 OK\r\n');
      }
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, sent }));
  });
}

describe('LAN Network & QR URL Resolution', () => {
  let mongod;
  let smtp;
  let app;
  let photographerToken = '';
  let eventId = '';
  let eventSlug = '';
  let eventQrToken = '';

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
    smtp = await startLocalTestSmtp();
    process.env.SMTP_HOST = '127.0.0.1';
    process.env.SMTP_PORT = String(smtp.port);
    process.env.SMTP_SECURE = 'false';
    process.env.SMTP_USER = '';
    process.env.SMTP_PASS = '';
    app = createApp();

    // Event Guest accounts cannot be registered as photographer; verify photographer registration is rejected
    const badPhotoOtp = await request(app).post('/api/auth/register/request-otp').send({
      name: 'Network Test Studio',
      email: 'netstudio@test.in',
      password: 'Password123',
      role: 'photographer',
      channel: 'email',
    });
    expect(badPhotoOtp.status).toBe(400);

    // Create Admin account for event creation test
    const adminHash = await User.hashPassword('Admin@1234');
    await User.create({
      name: 'Network Test Admin',
      email: 'admin@nettest.in',
      passwordHash: adminHash,
      role: 'admin',
      emailVerified: true,
    });
    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'admin@nettest.in',
      password: 'Admin@1234',
    });
    photographerToken = adminLogin.body.token;

    const evRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${photographerToken}`)
      .send({
        title: 'LAN QR Test Event',
        category: 'wedding',
        date: '2026-12-22',
        location: 'Jaipur',
      });
    eventId = evRes.body.event._id;
    eventSlug = evRes.body.event.slug;
    eventQrToken = evRes.body.event.qrToken;
  }, 60000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
    smtp?.server.close();
  });

  it('allows localhost and private Wi-Fi LAN origins in CORS while rejecting untrusted external domains', () => {
    expect(isAllowedCorsOrigin('http://localhost:5173')).toBe(true);
    expect(isAllowedCorsOrigin('http://192.168.1.42:5173')).toBe(true);
    expect(isAllowedCorsOrigin('https://10.38.218.17:5173')).toBe(true);
    expect(isAllowedCorsOrigin('http://172.20.10.3:5173')).toBe(true);
    expect(isAllowedCorsOrigin('https://untrusted-site.example.com')).toBe(false);
  });

  it('resolves non-local origin from headers or explicit baseUrl', () => {
    expect(
      resolvePublicClientOrigin({ headers: { origin: 'http://192.168.1.50:5173' } })
    ).toBe('http://192.168.1.50:5173');

    expect(
      resolvePublicClientOrigin({}, 'https://10.38.218.17:5173/')
    ).toBe('https://10.38.218.17:5173');
  });

  it('serves GET /api/network-info and generates event QR URLs using accessible network origin', async () => {
    const netRes = await request(app).get('/api/network-info');
    expect(netRes.status).toBe(200);
    expect(Array.isArray(netRes.body.lanAddresses)).toBe(true);
    expect(netRes.body.defaultClientOrigin).toBeTruthy();

    const qrRes = await request(app)
      .get(`/api/events/${eventId}/qr`)
      .query({ baseUrl: 'http://10.38.218.17:5173' })
      .set('Authorization', `Bearer ${photographerToken}`);

    expect(qrRes.status).toBe(200);
    expect(qrRes.body.shareUrl).toBe(`http://10.38.218.17:5173/e/${eventSlug}?k=${eventQrToken}`);
    expect(qrRes.body.qrDataUrl).toContain('data:image/png;base64');
  });
});
