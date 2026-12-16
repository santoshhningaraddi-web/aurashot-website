import net from 'net';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { User } from '../src/models/User.js';
import { Photo } from '../src/models/Photo.js';
import { GuestFaceProfile } from '../src/models/GuestFaceProfile.js';

let mongod;
let smtp;
let app;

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

async function registerViaEmailOtp(payload) {
  const otpReq = await request(app).post('/api/auth/register/request-otp').send({
    ...payload,
    channel: 'email',
  });
  if (otpReq.status !== 201) return otpReq;
  return request(app).post('/api/auth/register/verify-otp').send({
    challengeId: otpReq.body.challengeId,
    otp: smtp.sent.at(-1),
  });
}

async function makeTestJpeg(text = 'AuraShot Test') {
  const svg = `<svg width="600" height="400" xmlns="http://www.w3.org/2000/svg">
    <rect width="100%" height="100%" fill="#2C1E1A"/>
    <text x="40" y="200" fill="#FAF8F5" font-size="32">${text}</text>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer();
}

describe('AuraShot Platform End-to-End API & Security Suite', () => {
  let adminToken = '';
  let photographerToken = '';
  let guestAToken = '';
  let guestBToken = '';
  let publicEvent = null;
  let pinEvent = null;
  let uploadedPhotoId = '';
  let agentPairingToken = '';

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

    const adminHash = await User.hashPassword('Admin@1234');
    await User.create({
      name: 'Platform Admin',
      email: 'admin@test.in',
      passwordHash: adminHash,
      role: 'admin',
    });

    const loginAdmin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@test.in', password: 'Admin@1234' });
    adminToken = loginAdmin.body.token;
  }, 60000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
    smtp?.server.close();
  });

  it('GET /health returns service ok', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('registers guests only and enforces role boundaries', async () => {
    const badPhoto = await registerViaEmailOtp({
      name: 'Riya Kapoor',
      email: 'riya@studio.in',
      password: 'Password123',
      role: 'photographer',
      studioName: 'Lumiere Studio',
    });
    expect(badPhoto.status).toBe(400);

    // Attempting to self-register as admin must be rejected by zod enum
    const badAdmin = await registerViaEmailOtp({
      name: 'Hacker',
      email: 'hack@test.in',
      password: 'Password123',
      role: 'admin',
    });
    expect(badAdmin.status).toBe(400);

    // Reuse seeded admin token to exercise event-studio endpoints
    photographerToken = adminToken;

    const gA = await registerViaEmailOtp({
      name: 'Guest One',
      email: 'guest1@test.in',
      password: 'Password123',
      role: 'guest',
    });
    guestAToken = gA.body.token;

    const gB = await registerViaEmailOtp({
      name: 'Guest Two',
      email: 'guest2@test.in',
      password: 'Password123',
      role: 'guest',
    });
    guestBToken = gB.body.token;

    // Guest cannot access admin analytics
    const forbidden = await request(app)
      .get('/api/admin/analytics')
      .set('Authorization', `Bearer ${guestAToken}`);
    expect(forbidden.status).toBe(403);
  });

  it('creates public & PIN-protected events and generates QR codes', async () => {
    const coverBuf = await makeTestJpeg('Wedding Cover');
    const ev1 = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${photographerToken}`)
      .field('title', 'Udaipur Royal Wedding')
      .field('category', 'wedding')
      .field('date', '2026-12-15')
      .field('location', 'Taj Lake Palace')
      .attach('cover', coverBuf, 'cover.jpg');
    expect(ev1.status).toBe(201);
    publicEvent = ev1.body.event;
    expect(publicEvent.qrToken).toBeTruthy();

    const ev2 = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${photographerToken}`)
      .send({
        title: 'Private Family Reception',
        category: 'reception',
        date: '2026-12-20',
        location: 'Mumbai',
        accessMode: 'pin_protected',
        accessPin: '7890',
      });
    expect(ev2.status).toBe(201);
    pinEvent = ev2.body.event;

    const qrRes = await request(app)
      .get(`/api/events/${publicEvent._id}/qr`)
      .set('Authorization', `Bearer ${photographerToken}`);
    expect(qrRes.status).toBe(200);
    expect(qrRes.body.qrDataUrl).toContain('data:image/png;base64');
    expect(qrRes.body.qrSvg).toContain('<svg');
  });

  it('enforces PIN access & QR token bypass for private events', async () => {
    const locked = await request(app).get(`/api/events/access/${pinEvent.slug}`);
    expect(locked.status).toBe(200);
    expect(locked.body.requiresPin).toBe(true);

    const wrongPin = await request(app)
      .post(`/api/events/access/${pinEvent.slug}/verify-pin`)
      .send({ pin: '0000' });
    expect(wrongPin.status).toBe(401);

    const okPin = await request(app)
      .post(`/api/events/access/${pinEvent.slug}/verify-pin`)
      .send({ pin: '7890' });
    expect(okPin.status).toBe(200);
    expect(okPin.body.eventAccessToken).toBeTruthy();

    const qrBypass = await request(app).get(
      `/api/events/access/${pinEvent.slug}?k=${pinEvent.qrToken}`
    );
    expect(qrBypass.status).toBe(200);
    expect(qrBypass.body.requiresPin).toBe(false);
  });

  it('validates image magic bytes, stores signed photos, streams ZIP & WhatsApp share', async () => {
    // Fake text file renamed to .jpg must be rejected
    const fakeRes = await request(app)
      .post(`/api/events/${publicEvent._id}/photos`)
      .set('Authorization', `Bearer ${photographerToken}`)
      .attach('photos', Buffer.from('not a real jpeg'), {
        filename: 'evil.jpg',
        contentType: 'image/jpeg',
      });
    expect(fakeRes.status).toBe(400);

    const imgBuf = await makeTestJpeg('Ceremony Shot 1');
    const upRes = await request(app)
      .post(`/api/events/${publicEvent._id}/photos`)
      .set('Authorization', `Bearer ${photographerToken}`)
      .field('album', 'Ceremony')
      .attach('photos', imgBuf, 'DSC_0001.jpg');

    expect(upRes.status).toBe(201);
    expect(upRes.body.uploadedCount).toBe(1);
    const photo = upRes.body.photos[0];
    uploadedPhotoId = photo._id;

    // Signed media URL works; tampered signature returns 403
    const mediaOk = await request(app).get(photo.thumbUrl);
    expect(mediaOk.status).toBe(200);
    expect(mediaOk.headers['content-type']).toContain('image/jpeg');

    const tampered = await request(app).get(`${photo.thumbUrl}tamper`);
    expect(tampered.status).toBe(403);

    // Bulk ZIP download
    const zipRes = await request(app)
      .post(`/api/events/${publicEvent._id}/photos/download-zip`)
      .send({ photoIds: [uploadedPhotoId] });
    expect(zipRes.status).toBe(200);
    expect(zipRes.headers['content-type']).toContain('application/zip');

    // WhatsApp share link
    const shareRes = await request(app)
      .post(`/api/events/${publicEvent._id}/photos/${uploadedPhotoId}/share-link`)
      .send({});
    expect(shareRes.status).toBe(200);
    expect(shareRes.body.whatsappUrl).toContain('https://wa.me/?text=');
  });

  it('pairs DSLR Upload Agent, handles handshake, upload, and SHA-256 deduplication', async () => {
    const pairRes = await request(app)
      .post('/api/agent/devices')
      .set('Authorization', `Bearer ${photographerToken}`)
      .send({
        name: 'Studio Laptop Canon R5',
        eventId: publicEvent._id,
        adapterType: 'tether-folder',
      });
    expect(pairRes.status).toBe(201);
    agentPairingToken = pairRes.body.pairingToken;
    expect(agentPairingToken).toMatch(/^as_agent_/);

    const hs = await request(app)
      .get('/api/agent/handshake')
      .set('x-agent-token', agentPairingToken);
    expect(hs.status).toBe(200);
    expect(hs.body.event.id).toBe(publicEvent._id);

    const dslrBuf = await makeTestJpeg('DSLR Live Capture');
    const up1 = await request(app)
      .post('/api/agent/upload')
      .set('x-agent-token', agentPairingToken)
      .field('album', 'DSLR Live')
      .field('cameraModel', 'Canon EOS R5')
      .attach('photo', dslrBuf, 'EOSR5_9001.jpg');
    expect(up1.status).toBe(201);
    expect(up1.body.skipped).toBe(false);
    expect(up1.body.photo.source).toBe('dslr_agent');

    // Duplicate upload of identical file must be deduplicated
    const upDup = await request(app)
      .post('/api/agent/upload')
      .set('x-agent-token', agentPairingToken)
      .attach('photo', dslrBuf, 'EOSR5_9001.jpg');
    expect(upDup.status).toBe(201);
    expect(upDup.body.skipped).toBe(true);
  });

  it('enforces guest consent, private AI match isolation, and biometric deletion', async () => {
    const selfieBuf = await makeTestJpeg('Guest Selfie');

    // Missing consent must fail
    const noConsent = await request(app)
      .post(`/api/events/${publicEvent._id}/face-match/selfie`)
      .set('Authorization', `Bearer ${guestAToken}`)
      .field('consent', 'false')
      .attach('selfie', selfieBuf, 'selfie.jpg');
    expect(noConsent.status).toBe(400);

    // Locked PIN-protected event must block face scanning until unlocked
    const lockedScan = await request(app)
      .post(`/api/events/${pinEvent._id}/face-match/selfie`)
      .set('Authorization', `Bearer ${guestAToken}`)
      .field('consent', 'true')
      .attach('selfie', selfieBuf, 'selfie.jpg');
    expect(lockedScan.status).toBe(403);

    // Seed isolated face profile for Guest A and verify Guest B cannot see it
    const guestAUser = await User.findOne({ email: 'guest1@test.in' });
    await Photo.updateOne(
      { _id: uploadedPhotoId },
      {
        $set: {
          aiProcessed: true,
          faceCount: 1,
          faceEmbeddings: [{ box: { x: 10, y: 10, width: 100, height: 100 }, confidence: 0.99, descriptor: new Array(128).fill(0.1) }],
        },
      }
    );

    await GuestFaceProfile.create({
      eventId: publicEvent._id,
      userId: guestAUser._id,
      consentGiven: true,
      consentGivenAt: new Date(),
      descriptor: new Array(128).fill(0.1),
      matchedPhotoIds: [uploadedPhotoId],
      matchScores: [{ photoId: uploadedPhotoId, distance: 0.12, similarity: 92 }],
      lastMatchedAt: new Date(),
    });

    const aProfile = await request(app)
      .get(`/api/events/${publicEvent._id}/face-match/me`)
      .set('Authorization', `Bearer ${guestAToken}`);
    expect(aProfile.status).toBe(200);
    expect(aProfile.body.matchedCount).toBe(1);

    const bProfile = await request(app)
      .get(`/api/events/${publicEvent._id}/face-match/me`)
      .set('Authorization', `Bearer ${guestBToken}`);
    expect(bProfile.status).toBe(200);
    expect(bProfile.body.hasProfile).toBe(false);
    expect(bProfile.body.matchedPhotos).toEqual([]);

    // Guest A deletes their biometric face data
    const delRes = await request(app)
      .delete(`/api/events/${publicEvent._id}/face-match/me`)
      .set('Authorization', `Bearer ${guestAToken}`);
    expect(delRes.status).toBe(200);

    const afterDel = await request(app)
      .get(`/api/events/${publicEvent._id}/face-match/me`)
      .set('Authorization', `Bearer ${guestAToken}`);
    expect(afterDel.body.hasProfile).toBe(false);
  });

  it('returns comprehensive admin analytics', async () => {
    const res = await request(app)
      .get('/api/admin/analytics')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.totals.totalEvents).toBe(2);
    expect(res.body.totals.totalPhotos).toBe(2);
    expect(res.body.totals.dslrUploadsCount).toBe(1);
    expect(res.body.eventStats.length).toBeGreaterThan(0);
    expect(res.body.uploadsTimeline.length).toBe(14);
  });

  it('pairs multiple mobile cameras independently of DSLR agents and uploads live photos', async () => {
    const mob1 = await request(app)
      .post('/api/mobile-camera/devices')
      .set('Authorization', `Bearer ${photographerToken}`)
      .send({ name: 'iPhone 15 Pro Lead', eventId: publicEvent._id });
    expect(mob1.status).toBe(201);
    expect(mob1.body.pairingToken).toMatch(/^as_mob_/);
    expect(mob1.body.qrDataUrl).toContain('data:image/png;base64');

    const mob2 = await request(app)
      .post('/api/mobile-camera/devices')
      .set('Authorization', `Bearer ${photographerToken}`)
      .send({ name: 'Pixel 9 Pro Second', eventId: publicEvent._id });
    expect(mob2.status).toBe(201);

    // Ensure DSLR list and Mobile list remain completely independent
    const dslrList = await request(app)
      .get(`/api/agent/devices?eventId=${publicEvent._id}&deviceType=dslr`)
      .set('Authorization', `Bearer ${photographerToken}`);
    expect(dslrList.body.devices.length).toBe(1);

    const mobileList = await request(app)
      .get(`/api/mobile-camera/devices?eventId=${publicEvent._id}`)
      .set('Authorization', `Bearer ${photographerToken}`);
    expect(mobileList.body.devices.length).toBe(2);

    // Mobile handshake & status transition
    const hs = await request(app)
      .get('/api/mobile-camera/handshake')
      .set('x-mobile-token', mob1.body.pairingToken)
      .query({ cameraModel: 'iPhone Camera' });
    expect(hs.status).toBe(200);
    expect(hs.body.device.status).toBe('connected');

    // Invalid file upload rejected and sets upload_failed status
    const badUp = await request(app)
      .post('/api/mobile-camera/upload')
      .set('x-mobile-token', mob1.body.pairingToken)
      .attach('photo', Buffer.from('not-an-image'), {
        filename: 'bad.jpg',
        contentType: 'image/jpeg',
      });
    expect(badUp.status).toBe(400);

    // Real JPEG upload from both phones to same event gallery
    const img1 = await makeTestJpeg('Mobile Capture 1');
    const up1 = await request(app)
      .post('/api/mobile-camera/upload')
      .set('x-mobile-token', mob1.body.pairingToken)
      .field('album', 'Mobile Live')
      .field('cameraModel', 'Smartphone Rear Camera')
      .attach('photo', img1, 'MOB_001.jpg');
    expect(up1.status).toBe(201);
    expect(up1.body.photo.source).toBe('mobile_camera');
    expect(up1.body.photo.agentDeviceId).toBe(mob1.body.device._id);

    const img2 = await makeTestJpeg('Mobile Capture 2');
    const up2 = await request(app)
      .post('/api/mobile-camera/upload')
      .set('x-mobile-token', mob2.body.pairingToken)
      .field('album', 'Mobile Live')
      .attach('photo', img2, 'MOB_002.jpg');
    expect(up2.status).toBe(201);
    expect(up2.body.photo.agentDeviceId).toBe(mob2.body.device._id);

    // Gallery filterable by mobile_camera source
    const galleryRes = await request(app).get(
      `/api/events/${publicEvent._id}/photos?source=mobile_camera`
    );
    expect(galleryRes.status).toBe(200);
    expect(galleryRes.body.photos.length).toBe(2);
  });

  it('supports portraits category and authenticated Guest Dashboard permissions', async () => {
    const portraitEventRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${photographerToken}`)
      .send({
        title: 'Editorial Portraits Session',
        category: 'portraits',
        date: '2026-12-20',
        location: 'Studio One, Mumbai',
        accessMode: 'public_link',
      });
    expect(portraitEventRes.status).toBe(201);
    expect(portraitEventRes.body.event.category).toBe('portraits');

    // Unauthenticated access rejected
    const unauth = await request(app).get('/api/events/guest/dashboard');
    expect(unauth.status).toBe(401);

    // Guest A matched profile is strictly isolated from Guest B, and PIN event secrets stay hidden
    const guestAUser = await User.findOne({ email: 'guest1@test.in' });
    await GuestFaceProfile.create({
      eventId: publicEvent._id,
      userId: guestAUser._id,
      consentGiven: true,
      consentGivenAt: new Date(),
      descriptor: new Array(128).fill(0.1),
      matchedPhotoIds: [uploadedPhotoId],
      matchScores: [{ photoId: uploadedPhotoId, distance: 0.05, similarity: 0.95 }],
      lastMatchedAt: new Date(),
    });

    const dashA = await request(app)
      .get('/api/events/guest/dashboard')
      .set('Authorization', `Bearer ${guestAToken}`);
    expect(dashA.status).toBe(200);
    expect(dashA.body.matchedCollections.length).toBe(1);
    expect(dashA.body.matchedCollections[0].photos[0]._id).toBe(uploadedPhotoId);

    const pinSummary = dashA.body.events.find((e) => e._id === pinEvent._id);
    expect(pinSummary).toBeTruthy();
    expect(pinSummary.qrToken).toBeUndefined();
    expect(pinSummary.accessPin).toBeUndefined();
    expect(pinSummary.previewPhotos).toEqual([]);

    const dashB = await request(app)
      .get('/api/events/guest/dashboard')
      .set('Authorization', `Bearer ${guestBToken}`);
    expect(dashB.status).toBe(200);
    expect(dashB.body.matchedCollections.length).toBe(0);
  });
});
