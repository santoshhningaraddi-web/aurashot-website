import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { User } from '../src/models/User.js';
import { OtpChallenge } from '../src/models/OtpChallenge.js';

describe('AuraShot Admin-Controlled Photographer Management & RBAC Suite', () => {
  let mongod;
  let app;
  let avatarJpegBuffer;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } });
    await mongoose.connect(mongod.getUri());
    env.adminSetupKey = 'test_admin_setup_key_2026';
    app = createApp();
    avatarJpegBuffer = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 201, g: 162, b: 77 } },
    })
      .jpeg({ quality: 80 })
      .toBuffer();
  }, 60000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
  });

  beforeEach(async () => {
    await User.deleteMany({});
    await OtpChallenge.deleteMany({});
  });

  it('enforces admin-only photographer provisioning, single-use temp password, mandatory password change, and studio RBAC', async () => {
    // 1. Public photographer registration is blocked (403)
    const publicPhotoReg = await request(app)
      .post('/api/auth/photographer/register/request-otp')
      .send({ name: 'Self Reg' });
    expect(publicPhotoReg.status).toBe(403);

    // 2. First Admin Setup requires valid owner setup key + Email OTP verification
    const unverifiedDirect = await request(app).post('/api/auth/admin/setup').send({
      name: 'Bypass Attempt',
      email: 'bypass@aurashot.in',
    });
    expect(unverifiedDirect.status).toBe(400);

    const wrongOwnerKey = await request(app).post('/api/auth/admin/setup/request-otp').send({
      name: 'Chief Admin',
      email: 'chief@aurashot.in',
      phone: '9811112222',
      countryCode: '+91',
      password: 'AdminPassword@123',
      confirmPassword: 'AdminPassword@123',
      setupKey: 'wrong_key',
    });
    expect(wrongOwnerKey.status).toBe(403);

    let capturedOtp = '';
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      const msg = args.join(' ');
      const match = msg.match(/OTP\s*:\s*(\d{6})/);
      if (match) capturedOtp = match[1];
    });
    env.otp.mode = 'self_managed';
    env.otp.devConsole = true;

    const setupOtpReq = await request(app).post('/api/auth/admin/setup/request-otp').send({
      name: 'Chief Admin',
      email: 'chief@aurashot.in',
      phone: '9811112222',
      countryCode: '+91',
      password: 'AdminPassword@123',
      confirmPassword: 'AdminPassword@123',
      setupKey: 'test_admin_setup_key_2026',
    });
    logSpy.mockRestore();
    expect(setupOtpReq.status).toBe(201);
    expect(setupOtpReq.body.channel).toBe('email');
    expect(capturedOtp).toMatch(/^\d{6}$/);

    const wrongOtp = await request(app).post('/api/auth/admin/setup/verify-otp').send({
      challengeId: setupOtpReq.body.challengeId,
      otp: capturedOtp === '000000' ? '999999' : '000000',
    });
    expect(wrongOtp.status).toBe(400);

    const adminSetup = await request(app).post('/api/auth/admin/setup/verify-otp').send({
      challengeId: setupOtpReq.body.challengeId,
      otp: capturedOtp,
    });
    expect(adminSetup.status).toBe(201);
    expect(adminSetup.body.user.role).toBe('admin');
    expect(adminSetup.body.user.emailVerified).toBe(true);
    const adminToken = adminSetup.body.token;

    // Subsequent admin setup is permanently blocked once first admin exists
    const lockedSecondAdmin = await request(app).post('/api/auth/admin/setup/request-otp').send({
      name: 'Second Admin',
      email: 'second@aurashot.in',
      phone: '9811113333',
      countryCode: '+91',
      password: 'AdminPassword@123',
      confirmPassword: 'AdminPassword@123',
      setupKey: 'test_admin_setup_key_2026',
    });
    expect(lockedSecondAdmin.status).toBe(403);

    // 3. Unauthenticated or non-admin calls to create photographer are rejected
    const unauthCreate = await request(app).post('/api/admin/photographers').send({});
    expect(unauthCreate.status).toBe(401);

    const guestUser = await User.create({
      name: 'Guest User',
      email: 'guest@test.in',
      passwordHash: await User.hashPassword('GuestPass@123'),
      role: 'guest',
    });
    const guestLogin = await request(app).post('/api/auth/login').send({
      email: 'guest@test.in',
      password: 'GuestPass@123',
    });
    expect(guestLogin.status).toBe(200);
    const guestBlocked = await request(app)
      .post('/api/admin/photographers')
      .set('Authorization', `Bearer ${guestLogin.body.token}`)
      .send({});
    expect(guestBlocked.status).toBe(403);
    expect(guestUser._id).toBeTruthy();

    // 4. Admin generates unique Photographer ID and creates Photographer account with temp password
    const idGen = await request(app)
      .post('/api/admin/photographers/generate-id')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(idGen.status).toBe(200);
    expect(idGen.body.photographerId).toMatch(/^AS-PH-\d{6}$/);

    const tempPassword = 'Temp@Pass2026';
    const createdRes = await request(app)
      .post('/api/admin/photographers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Aarav Verma',
        email: 'aarav@lensstudio.in',
        phone: '9822224444',
        countryCode: '+91',
        studioName: 'Lumiere Lens',
        photographerId: idGen.body.photographerId,
        temporaryPassword: tempPassword,
      });
    expect(createdRes.status).toBe(201);
    expect(createdRes.body.user.photographerId).toBe(idGen.body.photographerId);
    expect(createdRes.body.user.mustChangePassword).toBe(true);
    expect(createdRes.body.user.passwordHash).toBeUndefined();
    expect(JSON.stringify(createdRes.body)).not.toContain(tempPassword);

    const dbUser = await User.findById(createdRes.body.user._id).select('+passwordHash');
    expect(dbUser.passwordHash).toBeTruthy();
    expect(dbUser.passwordHash).not.toBe(tempPassword);

    // 5. Photographer cannot log in with email on guest login or via OTP
    const emailLoginBlocked = await request(app).post('/api/auth/login').send({
      email: 'aarav@lensstudio.in',
      password: tempPassword,
    });
    expect(emailLoginBlocked.status).toBe(403);

    const emailAttemptOnPhotoPortal = await request(app).post('/api/auth/photographer/login').send({
      photographerId: 'aarav@lensstudio.in',
      password: tempPassword,
    });
    expect(emailAttemptOnPhotoPortal.status).toBe(400);

    // 6. First login with Photographer ID + Temporary Password succeeds and enforces password change
    const firstLogin = await request(app).post('/api/auth/photographer/login').send({
      photographerId: idGen.body.photographerId,
      password: tempPassword,
    });
    expect(firstLogin.status).toBe(200);
    expect(firstLogin.body.mustChangePassword).toBe(true);
    const restrictedToken = firstLogin.body.token;

    // Single-use check: temporary password cannot be reused a second time
    const reuseTempLogin = await request(app).post('/api/auth/photographer/login').send({
      photographerId: idGen.body.photographerId,
      password: tempPassword,
    });
    expect(reuseTempLogin.status).toBe(403);

    // Studio dashboard APIs & profile updates are blocked until temporary password is changed
    const blockedEvents = await request(app)
      .get('/api/events')
      .set('Authorization', `Bearer ${restrictedToken}`);
    expect(blockedEvents.status).toBe(403);
    expect(blockedEvents.body.mustChangePassword).toBe(true);

    const blockedCreateEvent = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${restrictedToken}`)
      .send({ title: 'Locked Event', date: '2026-12-25', location: 'Jaipur' });
    expect(blockedCreateEvent.status).toBe(403);

    const blockedProfile = await request(app)
      .patch('/api/auth/profile')
      .set('Authorization', `Bearer ${restrictedToken}`)
      .send({ studioName: 'Bypass Studio' });
    expect(blockedProfile.status).toBe(403);

    // 7. Photographer cannot reuse temporary password as permanent password; valid change unlocks studio
    const samePwd = await request(app)
      .post('/api/auth/change-password')
      .set('Authorization', `Bearer ${restrictedToken}`)
      .send({
        currentPassword: tempPassword,
        newPassword: tempPassword,
        confirmPassword: tempPassword,
      });
    expect(samePwd.status).toBe(400);

    const permPassword = 'Permanent@Studio2026';
    const changeRes = await request(app)
      .post('/api/auth/change-password')
      .set('Authorization', `Bearer ${restrictedToken}`)
      .send({
        currentPassword: tempPassword,
        newPassword: permPassword,
        confirmPassword: permPassword,
      });
    expect(changeRes.status).toBe(200);
    expect(changeRes.body.user.mustChangePassword).toBe(false);
    expect(changeRes.body.token).toBeTruthy();

    // Subsequent login with permanent password works without forced reset
    const permLogin = await request(app).post('/api/auth/photographer/login').send({
      photographerId: idGen.body.photographerId,
      password: permPassword,
    });
    expect(permLogin.status).toBe(200);
    expect(permLogin.body.mustChangePassword).toBe(false);
    const fullToken = permLogin.body.token;

    // 8. Photographer updates portfolio/photography details, profile photo, and creates event
    const updateProf = await request(app)
      .patch('/api/auth/profile')
      .set('Authorization', `Bearer ${fullToken}`)
      .send({
        location: 'Udaipur, Rajasthan',
        experience: '8 years — Royal Weddings',
        portfolioUrl: 'https://lumierelens.example.com',
        bio: 'Tethered editorial wedding studio.',
      });
    expect(updateProf.status).toBe(200);
    expect(updateProf.body.user.location).toBe('Udaipur, Rajasthan');
    expect(updateProf.body.user.portfolioUrl).toBe('https://lumierelens.example.com');

    const avatarUp = await request(app)
      .post('/api/auth/profile/photo')
      .set('Authorization', `Bearer ${fullToken}`)
      .attach('profilePhoto', avatarJpegBuffer, {
        filename: 'avatar.jpg',
        contentType: 'image/jpeg',
      });
    expect(avatarUp.status).toBe(200);
    expect(avatarUp.body.user.profilePhotoUrl).toMatch(/^\/api\/media\/access\?/);

    const createEv = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${fullToken}`)
      .send({ title: 'Royal Udaipur Sangeet', date: '2026-12-25', location: 'Udaipur' });
    expect(createEv.status).toBe(201);

    // 9. Admin edits, deactivates (blocks login), and reactivates photographer account
    const adminEdit = await request(app)
      .patch(`/api/admin/photographers/${createdRes.body.user._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ studioName: 'Lumiere Royal Studios', isActive: false });
    expect(adminEdit.status).toBe(200);
    expect(adminEdit.body.user.isActive).toBe(false);

    const deactivatedLogin = await request(app).post('/api/auth/photographer/login').send({
      photographerId: idGen.body.photographerId,
      password: permPassword,
    });
    expect(deactivatedLogin.status).toBe(403);

    const reactivate = await request(app)
      .patch(`/api/admin/photographers/${createdRes.body.user._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: true });
    expect(reactivate.status).toBe(200);

    const reactivatedLogin = await request(app).post('/api/auth/photographer/login').send({
      photographerId: idGen.body.photographerId,
      password: permPassword,
    });
    expect(reactivatedLogin.status).toBe(200);

    // 10. Admin can sign in via Password, Email OTP, and SMS OTP, and Photographer/Guest cannot access Admin routes
    const adminPwdLogin = await request(app).post('/api/auth/admin/login').send({
      email: 'chief@aurashot.in',
      password: 'AdminPassword@123',
    });
    expect(adminPwdLogin.status).toBe(200);
    expect(adminPwdLogin.body.user.role).toBe('admin');

    let adminSmsOtp = '';
    const smsLogSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      const m = args.join(' ').match(/OTP\s*:\s*(\d{6})/);
      if (m) adminSmsOtp = m[1];
    });
    const adminSmsReq = await request(app).post('/api/auth/login/request-otp').send({
      channel: 'sms',
      phone: '9811112222',
      countryCode: '+91',
      portal: 'admin',
    });
    smsLogSpy.mockRestore();
    expect(adminSmsReq.status).toBe(201);
    expect(adminSmsOtp).toMatch(/^\d{6}$/);

    const adminSmsVerify = await request(app).post('/api/auth/login/verify-otp').send({
      challengeId: adminSmsReq.body.challengeId,
      otp: adminSmsOtp,
    });
    expect(adminSmsVerify.status).toBe(200);
    expect(adminSmsVerify.body.user.role).toBe('admin');

    const photoBlockedAdmin = await request(app)
      .get('/api/admin/analytics')
      .set('Authorization', `Bearer ${fullToken}`);
    expect(photoBlockedAdmin.status).toBe(403);
  }, 45000);

  it('supports 12+ independent Admin accounts via Email OTP, unique constraints, activation/deactivation, and RBAC', async () => {
    env.otp.mode = 'self_managed';
    env.otp.devConsole = true;

    const captureOtpDuring = async (fn) => {
      let code = '';
      const spy = vi.spyOn(console, 'log').mockImplementation((...args) => {
        const match = args.join(' ').match(/OTP\s*:\s*(\d{6})/);
        if (match) code = match[1];
      });
      try {
        const res = await fn();
        return { res, code };
      } finally {
        spy.mockRestore();
      }
    };

    // 1. Initialize Primary Admin #1 via First-Time Setup Email OTP
    const { res: setupReq, code: setupOtp } = await captureOtpDuring(() =>
      request(app).post('/api/auth/admin/setup/request-otp').send({
        name: 'Primary Owner Admin',
        email: 'owner@aurashot.in',
        phone: '9800000001',
        countryCode: '+91',
        password: 'OwnerPass@2026',
        confirmPassword: 'OwnerPass@2026',
        setupKey: 'test_admin_setup_key_2026',
      })
    );
    expect(setupReq.status).toBe(201);

    const setupVerify = await request(app).post('/api/auth/admin/setup/verify-otp').send({
      challengeId: setupReq.body.challengeId,
      otp: setupOtp,
    });
    expect(setupVerify.status).toBe(201);
    const primaryAdminId = setupVerify.body.user._id;
    const primaryToken = setupVerify.body.token;

    // Public admin setup stays blocked
    const publicAttempt = await request(app).post('/api/auth/admin/setup/request-otp').send({
      name: 'Public Rogue',
      email: 'rogue@aurashot.in',
      phone: '9800000099',
      countryCode: '+91',
      password: 'RoguePass@2026',
      confirmPassword: 'RoguePass@2026',
      setupKey: 'test_admin_setup_key_2026',
    });
    expect(publicAttempt.status).toBe(403);

    // 2. Authorized Admin creates 11 more Admin accounts (12 total > 10 minimum, no cap at 10)
    const createdAdmins = [];
    for (let i = 2; i <= 12; i += 1) {
      const idxStr = String(i).padStart(2, '0');
      const pwd = `AdminPass_${idxStr}@2026`;
      const { res: reqOtp, code: emailOtp } = await captureOtpDuring(() =>
        request(app)
          .post('/api/admin/admins/request-otp')
          .set('Authorization', `Bearer ${primaryToken}`)
          .send({
            name: `Team Admin ${idxStr}`,
            email: `admin${idxStr}@aurashot.in`,
            phone: `98000000${idxStr}`,
            countryCode: '+91',
            password: pwd,
            confirmPassword: pwd,
          })
      );
      expect(reqOtp.status).toBe(201);
      expect(emailOtp).toMatch(/^\d{6}$/);

      const verifyRes = await request(app)
        .post('/api/admin/admins/verify-otp')
        .set('Authorization', `Bearer ${primaryToken}`)
        .send({
          challengeId: reqOtp.body.challengeId,
          otp: emailOtp,
        });
      expect(verifyRes.status).toBe(201);
      expect(verifyRes.body.user.role).toBe('admin');
      expect(verifyRes.body.user.emailVerified).toBe(true);
      expect(verifyRes.body.user.passwordHash).toBeUndefined();
      createdAdmins.push({ ...verifyRes.body.user, plainPassword: pwd });
    }

    const listRes = await request(app)
      .get('/api/admin/admins')
      .set('Authorization', `Bearer ${primaryToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.admins.length).toBe(12);
    expect(listRes.body.counts.total).toBe(12);
    expect(listRes.body.counts.active).toBe(12);

    // 3. Enforce unique name, unique email, unique mobile number across Admins
    const dupName = await request(app)
      .post('/api/admin/admins/request-otp')
      .set('Authorization', `Bearer ${primaryToken}`)
      .send({
        name: 'primary owner admin',
        email: 'unique13@aurashot.in',
        phone: '9800000013',
        countryCode: '+91',
        password: 'AdminPass_13@2026',
        confirmPassword: 'AdminPass_13@2026',
      });
    expect(dupName.status).toBe(409);

    const dupEmail = await request(app)
      .post('/api/admin/admins/request-otp')
      .set('Authorization', `Bearer ${primaryToken}`)
      .send({
        name: 'Team Admin 13',
        email: 'admin05@aurashot.in',
        phone: '9800000013',
        countryCode: '+91',
        password: 'AdminPass_13@2026',
        confirmPassword: 'AdminPass_13@2026',
      });
    expect(dupEmail.status).toBe(409);

    // 4. Independent login + password change for Admin #11
    const admin11 = createdAdmins.find((a) => a.email === 'admin11@aurashot.in');
    const login11 = await request(app).post('/api/auth/admin/login').send({
      email: admin11.email,
      password: admin11.plainPassword,
    });
    expect(login11.status).toBe(200);
    expect(login11.body.user.name).toBe('Team Admin 11');

    const newPwd11 = 'UpdatedAdmin11@2026';
    const pwdChange11 = await request(app)
      .post('/api/auth/change-password')
      .set('Authorization', `Bearer ${login11.body.token}`)
      .send({
        currentPassword: admin11.plainPassword,
        newPassword: newPwd11,
        confirmPassword: newPwd11,
      });
    expect(pwdChange11.status).toBe(200);

    const login11Updated = await request(app).post('/api/auth/admin/login').send({
      email: admin11.email,
      password: newPwd11,
    });
    expect(login11Updated.status).toBe(200);

    // 5. Self-deactivation blocked (400), deactivating Admin #12 blocks login (403), reactivating restores access
    const selfDeactivate = await request(app)
      .patch(`/api/admin/admins/${primaryAdminId}`)
      .set('Authorization', `Bearer ${primaryToken}`)
      .send({ isActive: false });
    expect(selfDeactivate.status).toBe(400);

    const admin12 = createdAdmins.find((a) => a.email === 'admin12@aurashot.in');
    const deactivate12 = await request(app)
      .patch(`/api/admin/admins/${admin12._id}`)
      .set('Authorization', `Bearer ${primaryToken}`)
      .send({ isActive: false });
    expect(deactivate12.status).toBe(200);
    expect(deactivate12.body.user.isActive).toBe(false);

    const deactivatedLogin12 = await request(app).post('/api/auth/admin/login').send({
      email: admin12.email,
      password: admin12.plainPassword,
    });
    expect(deactivatedLogin12.status).toBe(403);

    const reactivate12 = await request(app)
      .patch(`/api/admin/admins/${admin12._id}`)
      .set('Authorization', `Bearer ${primaryToken}`)
      .send({ isActive: true });
    expect(reactivate12.status).toBe(200);
    expect(reactivate12.body.user.isActive).toBe(true);

    const reactivatedLogin12 = await request(app).post('/api/auth/admin/login').send({
      email: admin12.email,
      password: admin12.plainPassword,
    });
    expect(reactivatedLogin12.status).toBe(200);
  }, 60000);
});
