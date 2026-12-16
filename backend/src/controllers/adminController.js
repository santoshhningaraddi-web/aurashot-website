import crypto from 'crypto';
import { z } from 'zod';
import { User } from '../models/User.js';
import { Event } from '../models/Event.js';
import { Photo } from '../models/Photo.js';
import { GuestFaceProfile } from '../models/GuestFaceProfile.js';
import { AgentDevice } from '../models/AgentDevice.js';
import { ActivityLog } from '../models/ActivityLog.js';
import { checkAiServiceHealth } from '../services/ai/faceClient.js';
import { serializePhoto } from '../services/photoPipeline.js';
import { logActivity } from '../utils/activity.js';
import { serializeUser } from '../utils/userSerializer.js';
import { normalizeMobileNumber, maskEmail } from '../utils/phone.js';
import { generateRandomToken } from '../utils/tokens.js';
import { env } from '../config/env.js';
import { OtpChallenge } from '../models/OtpChallenge.js';
import {
  generateSixDigitOtp,
  hashOtp,
  dispatchOtp,
  getOtpDeliveryStatus,
} from '../services/otpService.js';
import {
  ensureNoChallengeCooldown,
  validateChallengeOtp,
  resendStoredChallenge,
} from '../services/otpChallengeService.js';

function escapeRegex(value = '') {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function findDuplicateAdminName(name, excludeUserId = null) {
  const cleanName = String(name || '').trim();
  if (!cleanName) return null;
  const filter = {
    role: 'admin',
    name: { $regex: `^${escapeRegex(cleanName)}$`, $options: 'i' },
  };
  if (excludeUserId) {
    filter._id = { $ne: excludeUserId };
  }
  return User.findOne(filter).select('_id name');
}

async function assertAdminRemainsSafe({ targetUser, actorId, nextRole, nextIsActive }) {
  if (targetUser.role !== 'admin') return null;

  const isTargetSelf = targetUser._id.toString() === actorId.toString();
  const losesAdminActiveState = nextIsActive === false || (nextRole !== undefined && nextRole !== 'admin');
  if (!losesAdminActiveState) return null;

  if (isTargetSelf) {
    return nextIsActive === false
      ? 'You cannot deactivate your own currently active administrator account.'
      : 'You cannot revoke your own administrator role.';
  }

  const otherActiveAdmins = await User.countDocuments({
    role: 'admin',
    isActive: true,
    _id: { $ne: targetUser._id },
  });
  if (otherActiveAdmins < 1) {
    return 'At least one active administrator account must remain in the system.';
  }
  return null;
}

export async function getAdminAnalytics(_req, res) {
  try {
    const [
      totalEvents,
      liveEvents,
      totalAdmins,
      activeAdmins,
      totalPhotographers,
      pendingPhotographers,
      approvedPhotographers,
      rejectedPhotographers,
      totalGuests,
      totalPhotos,
      dslrUploadsCount,
      webUploadsCount,
      faceMatchesCount,
      activeAgentsCount,
      storageAgg,
      eventStats,
      categoryBreakdown,
      uploadsTimelineRaw,
      recentActivity,
      aiHealth,
    ] = await Promise.all([
      Event.countDocuments(),
      Event.countDocuments({ status: 'live' }),
      User.countDocuments({ role: 'admin' }),
      User.countDocuments({ role: 'admin', isActive: true }),
      User.countDocuments({ role: 'photographer' }),
      User.countDocuments({ role: 'photographer', approvalStatus: 'pending' }),
      User.countDocuments({
        role: 'photographer',
        $or: [{ approvalStatus: 'approved' }, { approvalStatus: { $exists: false } }],
      }),
      User.countDocuments({ role: 'photographer', approvalStatus: 'rejected' }),
      User.countDocuments({ role: 'guest' }),
      Photo.countDocuments(),
      Photo.countDocuments({ source: 'dslr_agent' }),
      Photo.countDocuments({ source: 'web' }),
      GuestFaceProfile.countDocuments(),
      AgentDevice.countDocuments({ status: { $in: ['connected', 'uploading'] } }),
      Photo.aggregate([{ $group: { _id: null, totalBytes: { $sum: '$sizeBytes' } } }]),
      Event.find()
        .select('title slug category status date location photoCount totalBytes guestCount')
        .sort({ photoCount: -1, createdAt: -1 })
        .limit(10),
      Event.aggregate([
        {
          $group: {
            _id: '$category',
            events: { $sum: 1 },
            photos: { $sum: '$photoCount' },
            storageBytes: { $sum: '$totalBytes' },
          },
        },
        { $sort: { photos: -1 } },
      ]),
      Photo.aggregate([
        {
          $match: {
            createdAt: { $gte: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000) },
          },
        },
        {
          $group: {
            _id: {
              day: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
              source: '$source',
            },
            count: { $sum: 1 },
          },
        },
        { $sort: { '_id.day': 1 } },
      ]),
      ActivityLog.find().sort({ createdAt: -1 }).limit(25),
      checkAiServiceHealth(),
    ]);

    const dayMap = new Map();
    for (let i = 13; i >= 0; i -= 1) {
      const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
      const key = d.toISOString().slice(0, 10);
      dayMap.set(key, { date: key, web: 0, dslr: 0, total: 0 });
    }
    for (const row of uploadsTimelineRaw) {
      const entry = dayMap.get(row._id.day);
      if (entry) {
        if (row._id.source === 'dslr_agent') entry.dslr += row.count;
        else entry.web += row.count;
        entry.total += row.count;
      }
    }

    return res.json({
      totals: {
        totalEvents,
        liveEvents,
        totalAdmins,
        activeAdmins,
        totalPhotographers,
        pendingPhotographers,
        approvedPhotographers,
        rejectedPhotographers,
        totalGuests,
        totalPhotos,
        totalStorageBytes: storageAgg[0]?.totalBytes || 0,
        dslrUploadsCount,
        webUploadsCount,
        faceMatchesCount,
        activeAgentsCount,
      },
      eventStats,
      categoryBreakdown: categoryBreakdown.map((c) => ({
        category: c._id,
        events: c.events,
        photos: c.photos,
        storageMb: Number((c.storageBytes / (1024 * 1024)).toFixed(2)),
      })),
      uploadsTimeline: Array.from(dayMap.values()),
      recentActivity,
      aiHealth,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to compute analytics' });
  }
}

function buildUserFilter({ role, approvalStatus, search }) {
  const filter = {};
  if (role && role !== 'all') filter.role = role;
  if (approvalStatus && approvalStatus !== 'all') {
    if (approvalStatus === 'approved') {
      filter.$and = [
        ...(filter.$and || []),
        { $or: [{ approvalStatus: 'approved' }, { approvalStatus: { $exists: false } }] },
      ];
    } else {
      filter.approvalStatus = approvalStatus;
    }
  }
  if (search) {
    filter.$and = [
      ...(filter.$and || []),
      {
        $or: [
          { name: { $regex: search, $options: 'i' } },
          { email: { $regex: search, $options: 'i' } },
          { phone: { $regex: search, $options: 'i' } },
          { studioName: { $regex: search, $options: 'i' } },
          { location: { $regex: search, $options: 'i' } },
        ],
      },
    ];
  }
  return filter;
}

export async function listAllUsers(req, res) {
  try {
    const filter = buildUserFilter(req.query);
    const users = await User.find(filter).sort({ createdAt: -1 });
    return res.json({ users: users.map(serializeUser) });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to load users' });
  }
}

export async function listPhotographers(req, res) {
  try {
    const filter = buildUserFilter({ ...req.query, role: 'photographer' });

    const [photographers, pending, approved, rejected] = await Promise.all([
      User.find(filter).sort({ createdAt: -1 }),
      User.countDocuments({ role: 'photographer', approvalStatus: 'pending' }),
      User.countDocuments({
        role: 'photographer',
        $or: [{ approvalStatus: 'approved' }, { approvalStatus: { $exists: false } }],
      }),
      User.countDocuments({ role: 'photographer', approvalStatus: 'rejected' }),
    ]);

    return res.json({
      photographers: photographers.map(serializeUser),
      counts: {
        pending,
        approved,
        rejected,
        total: pending + approved + rejected,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to load photographers' });
  }
}

async function generateUniquePhotographerId() {
  for (let i = 0; i < 15; i += 1) {
    const num = crypto.randomInt(100000, 999999);
    const candidate = `AS-PH-${num}`;
    const exists = await User.exists({ photographerId: candidate });
    if (!exists) return candidate;
  }
  return `AS-PH-${Date.now().toString().slice(-6)}`;
}

export async function generateUniquePhotographerIdEndpoint(_req, res) {
  try {
    const photographerId = await generateUniquePhotographerId();
    return res.json({ photographerId });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to generate Photographer ID' });
  }
}

export async function createPhotographerByAdmin(req, res) {
  try {
    const schema = z.object({
      name: z.string().trim().min(2, 'Photographer name must be at least 2 characters').max(120),
      email: z.string().trim().email('Please provide a valid email address'),
      phone: z.string().trim().min(5, 'Mobile number is required').max(30),
      countryCode: z.string().trim().max(8).optional().default('+91'),
      studioName: z.string().trim().min(2, 'Studio name is required').max(120),
      photographerId: z.string().trim().max(24).optional().default(''),
      temporaryPassword: z
        .string()
        .min(8, 'Temporary password must be at least 8 characters')
        .max(128),
      location: z.string().trim().max(160).optional().default(''),
      experience: z.string().trim().max(120).optional().default(''),
      portfolioUrl: z.string().trim().max(300).optional().default(''),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid photographer account details',
      });
    }

    const {
      name,
      email,
      phone,
      countryCode,
      studioName,
      temporaryPassword,
      location,
      experience,
      portfolioUrl,
    } = parsed.data;
    const cleanEmail = email.toLowerCase();
    const normalizedPhone = normalizeMobileNumber(phone, countryCode);
    if (!normalizedPhone) {
      return res.status(400).json({
        error: 'Enter a valid mobile number with country code (e.g. +91 9876543210).',
      });
    }

    let finalPhotographerId = parsed.data.photographerId
      ? parsed.data.photographerId.trim().toUpperCase()
      : await generateUniquePhotographerId();

    if (!/^[A-Z0-9_-]{4,24}$/.test(finalPhotographerId)) {
      return res.status(400).json({
        error: 'Photographer ID must be 4-24 characters using letters, numbers, hyphens, or underscores.',
      });
    }

    const [dupEmail, dupPhone, dupId] = await Promise.all([
      User.findOne({ email: cleanEmail }).select('_id'),
      User.findOne({ phone: normalizedPhone }).select('_id'),
      User.findOne({ photographerId: finalPhotographerId }).select('_id'),
    ]);
    if (dupEmail) return res.status(409).json({ error: 'Email is already registered.' });
    if (dupPhone) return res.status(409).json({ error: 'Mobile number is already registered.' });
    if (dupId) return res.status(409).json({ error: 'Photographer ID is already assigned.' });

    const passwordHash = await User.hashPassword(temporaryPassword);
    const photographer = await User.create({
      name,
      email: cleanEmail,
      phone: normalizedPhone,
      passwordHash,
      role: 'photographer',
      photographerId: finalPhotographerId,
      mustChangePassword: true,
      tempPasswordUsedAt: null,
      studioName,
      location,
      experience,
      portfolioUrl,
      approvalStatus: 'approved',
      isActive: true,
      emailVerified: true,
      phoneVerified: true,
      verificationMethod: 'legacy',
      appliedAt: new Date(),
      reviewedAt: new Date(),
      reviewedBy: req.user._id,
    });

    await logActivity({
      actor: req.user,
      action: 'admin.photographer_created',
      summary: `Admin issued photographer account ${finalPhotographerId} for ${photographer.name} (${photographer.studioName})`,
    });

    return res.status(201).json({
      message: `Photographer account ${finalPhotographerId} created with single-use temporary credentials.`,
      user: serializeUser(photographer),
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({
        error: 'A photographer with this Email, Mobile Number, or Photographer ID already exists.',
      });
    }
    return res.status(500).json({ error: err.message || 'Failed to create photographer account' });
  }
}

export async function updatePhotographerByAdmin(req, res) {
  try {
    const schema = z.object({
      name: z.string().trim().min(2).max(120).optional(),
      email: z.string().trim().email().optional(),
      phone: z.string().trim().max(30).optional(),
      countryCode: z.string().trim().max(8).optional().default('+91'),
      studioName: z.string().trim().min(2).max(120).optional(),
      photographerId: z.string().trim().min(4).max(24).optional(),
      location: z.string().trim().max(160).optional(),
      experience: z.string().trim().max(120).optional(),
      portfolioUrl: z.string().trim().max(300).optional(),
      isActive: z.boolean().optional(),
      temporaryPassword: z.string().min(8).max(128).optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid photographer update data',
      });
    }

    const user = await User.findById(req.params.userId);
    if (!user) return res.status(404).json({ error: 'Photographer not found' });
    if (user.role !== 'photographer') {
      return res.status(400).json({ error: 'Selected user is not a photographer account' });
    }

    const d = parsed.data;
    if (d.email !== undefined) {
      const cleanEmail = d.email.toLowerCase();
      const dup = await User.findOne({ email: cleanEmail, _id: { $ne: user._id } }).select('_id');
      if (dup) return res.status(409).json({ error: 'Email is already linked to another account.' });
      user.email = cleanEmail;
    }
    if (d.phone !== undefined) {
      const normalized = d.phone.trim() ? normalizeMobileNumber(d.phone, d.countryCode) : '';
      if (d.phone.trim() && !normalized) {
        return res.status(400).json({ error: 'Enter a valid mobile number with country code.' });
      }
      if (normalized) {
        const dup = await User.findOne({ phone: normalized, _id: { $ne: user._id } }).select('_id');
        if (dup) {
          return res.status(409).json({ error: 'Mobile number is already linked to another account.' });
        }
      }
      user.phone = normalized;
    }
    if (d.photographerId !== undefined) {
      const cleanId = d.photographerId.trim().toUpperCase();
      if (!/^[A-Z0-9_-]{4,24}$/.test(cleanId)) {
        return res.status(400).json({ error: 'Invalid Photographer ID format.' });
      }
      const dup = await User.findOne({ photographerId: cleanId, _id: { $ne: user._id } }).select('_id');
      if (dup) return res.status(409).json({ error: 'Photographer ID is already in use.' });
      user.photographerId = cleanId;
    }
    if (d.name !== undefined) user.name = d.name;
    if (d.studioName !== undefined) user.studioName = d.studioName;
    if (d.location !== undefined) user.location = d.location;
    if (d.experience !== undefined) user.experience = d.experience;
    if (d.portfolioUrl !== undefined) user.portfolioUrl = d.portfolioUrl;
    if (d.isActive !== undefined) user.isActive = d.isActive;
    if (d.temporaryPassword) {
      user.passwordHash = await User.hashPassword(d.temporaryPassword);
      user.mustChangePassword = true;
      user.tempPasswordUsedAt = null;
    }

    await user.save();
    await logActivity({
      actor: req.user,
      action: 'admin.photographer_updated',
      summary: `Admin updated photographer ${user.photographerId || user.email} (${user.isActive ? 'Active' : 'Deactivated'})`,
    });

    return res.json({
      message: `Photographer account ${user.photographerId || user.name} updated.`,
      user: serializeUser(user),
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ error: 'Duplicate email, phone, or Photographer ID.' });
    }
    return res.status(500).json({ error: err.message || 'Failed to update photographer' });
  }
}

export async function reviewPhotographerApplication(req, res) {
  try {
    const schema = z.object({
      decision: z.enum(['approved', 'rejected']),
      reason: z.string().trim().max(500).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid decision' });
    }

    const photographer = await User.findById(req.params.userId);
    if (!photographer) {
      return res.status(404).json({ error: 'Photographer account not found' });
    }
    if (photographer.role !== 'photographer') {
      return res.status(400).json({ error: 'Selected user is not a photographer account' });
    }

    const { decision, reason } = parsed.data;
    photographer.approvalStatus = decision;
    photographer.rejectionReason =
      decision === 'rejected'
        ? reason || 'Application did not meet studio verification requirements.'
        : '';
    photographer.reviewedAt = new Date();
    photographer.reviewedBy = req.user._id;
    await photographer.save();

    await logActivity({
      actor: req.user,
      action: decision === 'approved' ? 'admin.photographer_approved' : 'admin.photographer_rejected',
      summary: `Admin ${decision} photographer ${photographer.name} (${photographer.studioName || photographer.email})`,
    });

    return res.json({
      message:
        decision === 'approved'
          ? `${photographer.name} has been approved and can now access Photographer Studio.`
          : `${photographer.name}'s photographer application was rejected.`,
      user: serializeUser(photographer),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to review photographer' });
  }
}

export async function createUserByAdmin(req, res) {
  try {
    const schema = z.object({
      name: z.string().trim().min(2).max(120),
      email: z.string().trim().email(),
      password: z.string().min(6).max(128),
      role: z.enum(['admin', 'photographer', 'guest']),
      studioName: z.string().trim().max(120).optional().default(''),
      phone: z.string().trim().max(30).optional().default(''),
      countryCode: z.string().trim().max(8).optional().default('+91'),
      location: z.string().trim().max(160).optional().default(''),
      experience: z.string().trim().max(120).optional().default(''),
      portfolioUrl: z.string().trim().max(300).optional().default(''),
      approvalStatus: z.enum(['approved', 'pending', 'rejected']).optional().default('approved'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid user data' });
    }

    const cleanEmail = parsed.data.email.toLowerCase();
    const existing = await User.findOne({ email: cleanEmail });
    if (existing) return res.status(409).json({ error: 'Email already registered' });

    if (parsed.data.role === 'admin') {
      const dupName = await findDuplicateAdminName(parsed.data.name);
      if (dupName) {
        return res.status(409).json({
          error: 'An administrator with this name already exists. Please use a unique admin name.',
        });
      }
    }

    let normalizedPhone = '';
    if (String(parsed.data.phone || '').trim()) {
      const normalized = normalizeMobileNumber(parsed.data.phone, parsed.data.countryCode);
      if (!normalized) {
        return res.status(400).json({ error: 'Enter a valid mobile number with country code' });
      }
      const dupPhone = await User.findOne({ phone: normalized }).select('_id');
      if (dupPhone) return res.status(409).json({ error: 'Mobile number already registered' });
      normalizedPhone = normalized;
    }

    const passwordHash = await User.hashPassword(parsed.data.password);
    const user = await User.create({
      name: parsed.data.name,
      email: cleanEmail,
      phone: normalizedPhone,
      passwordHash,
      role: parsed.data.role,
      studioName: parsed.data.studioName,
      location: parsed.data.location,
      experience: parsed.data.experience,
      portfolioUrl: parsed.data.portfolioUrl,
      approvalStatus: parsed.data.role === 'photographer' ? parsed.data.approvalStatus : 'approved',
      emailVerified: true,
      phoneVerified: Boolean(normalizedPhone),
    });

    await logActivity({
      actor: req.user,
      action: 'admin.user_created',
      summary: `Admin created ${user.role} account for ${user.email}`,
    });

    return res.status(201).json({ user: serializeUser(user) });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create user' });
  }
}

export async function updateUserByAdmin(req, res) {
  try {
    const schema = z.object({
      role: z.enum(['admin', 'photographer', 'guest']).optional(),
      isActive: z.boolean().optional(),
      studioName: z.string().trim().max(120).optional(),
      location: z.string().trim().max(160).optional(),
      experience: z.string().trim().max(120).optional(),
      portfolioUrl: z.string().trim().max(300).optional(),
      approvalStatus: z.enum(['approved', 'pending', 'rejected']).optional(),
      rejectionReason: z.string().trim().max(500).optional(),
      newPassword: z.string().min(6).max(128).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update' });
    }

    const user = await User.findById(req.params.userId);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const safetyErr = await assertAdminRemainsSafe({
      targetUser: user,
      actorId: req.user._id,
      nextRole: parsed.data.role,
      nextIsActive: parsed.data.isActive,
    });
    if (safetyErr) {
      return res.status(400).json({ error: safetyErr });
    }

    if (parsed.data.role === 'admin' && user.role !== 'admin') {
      const dupName = await findDuplicateAdminName(user.name, user._id);
      if (dupName) {
        return res.status(409).json({
          error: 'An administrator with this name already exists. Rename the user before promoting to Admin.',
        });
      }
    }

    if (parsed.data.role !== undefined) user.role = parsed.data.role;
    if (parsed.data.isActive !== undefined) user.isActive = parsed.data.isActive;
    if (parsed.data.studioName !== undefined) user.studioName = parsed.data.studioName;
    if (parsed.data.location !== undefined) user.location = parsed.data.location;
    if (parsed.data.experience !== undefined) user.experience = parsed.data.experience;
    if (parsed.data.portfolioUrl !== undefined) user.portfolioUrl = parsed.data.portfolioUrl;
    if (parsed.data.approvalStatus !== undefined) {
      user.approvalStatus = parsed.data.approvalStatus;
      user.reviewedAt = new Date();
      user.reviewedBy = req.user._id;
    }
    if (parsed.data.rejectionReason !== undefined) {
      user.rejectionReason = parsed.data.rejectionReason;
    }
    if (parsed.data.newPassword) {
      user.passwordHash = await User.hashPassword(parsed.data.newPassword);
    }

    await user.save();
    await logActivity({
      actor: req.user,
      action: 'admin.user_updated',
      summary: `Admin updated account settings for ${user.email || user.phone || user.name}`,
    });

    return res.json({ user: serializeUser(user) });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to update user' });
  }
}

export async function listAllPhotosAdmin(req, res) {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(80, Math.max(1, Number(req.query.limit) || 40));
    const filter = {};
    if (req.query.eventId) filter.eventId = req.query.eventId;
    if (req.query.source && req.query.source !== 'all') filter.source = req.query.source;

    const [photos, total] = await Promise.all([
      Photo.find(filter)
        .populate('eventId', 'title slug')
        .populate('uploadedBy', 'name email')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Photo.countDocuments(filter),
    ]);

    return res.json({
      photos: photos.map(serializePhoto),
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to load platform photos' });
  }
}

export async function listAdmins(_req, res) {
  try {
    const admins = await User.find({ role: 'admin' }).sort({ createdAt: 1 });
    const active = admins.filter((a) => a.isActive).length;
    return res.json({
      admins: admins.map(serializeUser),
      counts: {
        total: admins.length,
        active,
        inactive: admins.length - active,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to load administrators' });
  }
}

const createAdminRequestOtpSchema = z
  .object({
    name: z.string().trim().min(2, 'Admin name must be at least 2 characters').max(120),
    email: z.string().trim().email('Please provide a valid admin email address'),
    phone: z.string().trim().min(5, 'Mobile number is required').max(30),
    countryCode: z.string().trim().max(8).optional().default('+91'),
    password: z
      .string()
      .min(8, 'Admin password must be at least 8 characters')
      .max(128, 'Password must be 128 characters or fewer'),
    confirmPassword: z.string().min(8, 'Please confirm the password').max(128),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export async function requestCreateAdminOtp(req, res) {
  try {
    const parsed = createAdminRequestOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Please complete all required admin fields',
      });
    }

    const { name, email, phone, countryCode, password } = parsed.data;
    const cleanName = name.trim();
    const cleanEmail = email.toLowerCase();
    const normalizedPhone = normalizeMobileNumber(phone, countryCode);
    if (!normalizedPhone) {
      return res.status(400).json({
        error: 'Enter a valid admin mobile number with country code (e.g. +91 9876543210).',
      });
    }

    const [dupName, dupEmail, dupPhone] = await Promise.all([
      findDuplicateAdminName(cleanName),
      User.findOne({ email: cleanEmail }).select('_id'),
      User.findOne({ phone: normalizedPhone }).select('_id'),
    ]);
    if (dupName) {
      return res.status(409).json({
        error: 'An administrator with this name already exists. Each admin must have a unique name.',
      });
    }
    if (dupEmail) {
      return res.status(409).json({ error: 'An account with this email address already exists.' });
    }
    if (dupPhone) {
      return res.status(409).json({ error: 'An account with this mobile number already exists.' });
    }

    const statusInfo = getOtpDeliveryStatus();
    if (!statusInfo.emailConfigured) {
      return res.status(503).json({
        error:
          'Email OTP delivery is not configured. Configure SMTP credentials or enable self-managed dev mode before creating an Admin.',
      });
    }

    const now = Date.now();
    const retryAfterSeconds = await ensureNoChallengeCooldown({
      purpose: 'admin_create',
      channel: 'email',
      target: cleanEmail,
      now,
    });
    if (retryAfterSeconds > 0) {
      return res.status(429).json({
        error: `Please wait ${retryAfterSeconds}s before requesting a new Email OTP.`,
        retryAfterSeconds,
      });
    }

    const expiryMinutes = env.otp.expiryMinutes;
    const cooldownSeconds = env.otp.resendCooldownSeconds;
    const maxAttempts = env.otp.maxAttempts;
    const otp = generateSixDigitOtp();
    const { otpSalt, otpHash } = hashOtp(otp);
    const passwordHash = await User.hashPassword(password);

    const deliveryResult = await dispatchOtp({
      channel: 'email',
      email: cleanEmail,
      otp,
      name: cleanName,
      purpose: 'admin_create',
      expiryMinutes,
    });

    await OtpChallenge.deleteMany({ purpose: 'admin_create', channel: 'email', target: cleanEmail });

    const challengeId = generateRandomToken('otp_', 16);
    await OtpChallenge.create({
      challengeId,
      purpose: 'admin_create',
      userId: req.user._id,
      channel: 'email',
      target: cleanEmail,
      name: cleanName,
      email: cleanEmail,
      phone: normalizedPhone,
      passwordHash,
      role: 'admin',
      otpHash,
      otpSalt,
      maxAttempts,
      resendCount: 0,
      resendAvailableAt: new Date(now + cooldownSeconds * 1000),
      expiresAt: new Date(now + expiryMinutes * 60 * 1000),
    });

    const maskedTarget = maskEmail(cleanEmail);
    const isSelfManagedDev =
      deliveryResult.deliveryMode === 'self_managed_dev' || deliveryResult.deliveryMode === 'console';

    return res.status(201).json({
      message: isSelfManagedDev
        ? `Dev mode: Self-managed Email OTP generated for ${maskedTarget} (view OTP in backend terminal).`
        : `Verification Email OTP sent to ${maskedTarget}.`,
      challengeId,
      purpose: 'admin_create',
      channel: 'email',
      maskedTarget,
      deliveryMode: deliveryResult.deliveryMode,
      expiresInSeconds: expiryMinutes * 60,
      resendAfterSeconds: cooldownSeconds,
      maxAttempts,
    });
  } catch (err) {
    const status = err.status || 500;
    return res.status(status).json({ error: err.message || 'Failed to send Admin verification OTP' });
  }
}

export async function resendCreateAdminOtp(req, res) {
  try {
    const challengeId = String(req.body?.challengeId || '').trim();
    if (!challengeId) {
      return res.status(400).json({ error: 'Verification challengeId is required' });
    }
    const result = await resendStoredChallenge({
      challengeId,
      expectedPurpose: 'admin_create',
      actorUserId: req.user._id,
    });
    if (result.errorStatus) {
      return res.status(result.errorStatus).json(result.errorBody);
    }
    return res.json(result.payload);
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message || 'Failed to resend Email OTP' });
  }
}

export async function verifyCreateAdminOtp(req, res) {
  try {
    const schema = z.object({
      challengeId: z.string().trim().min(6),
      otp: z.string().trim().regex(/^\d{6}$/, 'Enter a valid 6-digit OTP'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Enter a valid 6-digit OTP',
      });
    }

    const result = await validateChallengeOtp({
      challengeId: parsed.data.challengeId,
      otp: parsed.data.otp,
      expectedPurpose: 'admin_create',
    });
    if (result.errorStatus) {
      return res.status(result.errorStatus).json(result.errorBody);
    }

    const { challenge } = result;
    if (!challenge.userId || challenge.userId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ error: 'Unauthorized verification session' });
    }

    const [dupName, dupEmail, dupPhone] = await Promise.all([
      findDuplicateAdminName(challenge.name),
      User.findOne({ email: challenge.email }).select('_id'),
      User.findOne({ phone: challenge.phone }).select('_id'),
    ]);
    if (dupName || dupEmail || dupPhone) {
      await OtpChallenge.deleteOne({ _id: challenge._id });
      return res.status(409).json({
        error: dupName
          ? 'An administrator with this name already exists.'
          : 'An account with this email or mobile number already exists.',
      });
    }

    const adminUser = await User.create({
      name: challenge.name,
      email: challenge.email,
      phone: challenge.phone,
      passwordHash: challenge.passwordHash,
      role: 'admin',
      studioName: 'AuraShot Administration',
      approvalStatus: 'approved',
      emailVerified: true,
      phoneVerified: false,
      verificationMethod: 'email_otp',
      isActive: true,
      reviewedBy: req.user._id,
      reviewedAt: new Date(),
    });

    await OtpChallenge.deleteOne({ _id: challenge._id });

    await logActivity({
      actor: req.user,
      action: 'admin.admin_created',
      summary: `${req.user.name} added administrator ${adminUser.name} (${adminUser.email})`,
    });

    return res.status(201).json({
      message: `Administrator account created and verified for ${adminUser.name}.`,
      user: serializeUser(adminUser),
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({
        error: 'An account with this email or mobile number already exists.',
      });
    }
    return res.status(500).json({ error: err.message || 'Failed to verify and create admin account' });
  }
}

export async function updateAdminAccount(req, res) {
  try {
    const schema = z.object({
      name: z.string().trim().min(2).max(120).optional(),
      email: z.string().trim().email('Please provide a valid email address').optional(),
      phone: z.string().trim().min(5).max(30).optional(),
      countryCode: z.string().trim().max(8).optional().default('+91'),
      isActive: z.boolean().optional(),
      newPassword: z.string().min(8, 'Password must be at least 8 characters').max(128).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid admin update' });
    }

    const adminUser = await User.findById(req.params.userId);
    if (!adminUser || adminUser.role !== 'admin') {
      return res.status(404).json({ error: 'Administrator account not found' });
    }

    const safetyErr = await assertAdminRemainsSafe({
      targetUser: adminUser,
      actorId: req.user._id,
      nextRole: 'admin',
      nextIsActive: parsed.data.isActive,
    });
    if (safetyErr) {
      return res.status(400).json({ error: safetyErr });
    }

    if (parsed.data.name !== undefined && parsed.data.name.trim() !== adminUser.name) {
      const dupName = await findDuplicateAdminName(parsed.data.name, adminUser._id);
      if (dupName) {
        return res.status(409).json({
          error: 'An administrator with this name already exists. Please use a unique admin name.',
        });
      }
      adminUser.name = parsed.data.name.trim();
    }

    if (parsed.data.email !== undefined) {
      const cleanEmail = parsed.data.email.toLowerCase();
      if (cleanEmail !== adminUser.email) {
        const dupEmail = await User.findOne({ email: cleanEmail, _id: { $ne: adminUser._id } }).select('_id');
        if (dupEmail) return res.status(409).json({ error: 'Email already in use by another account.' });
        adminUser.email = cleanEmail;
      }
    }

    if (parsed.data.phone !== undefined) {
      const normalized = normalizeMobileNumber(parsed.data.phone, parsed.data.countryCode);
      if (!normalized) {
        return res.status(400).json({ error: 'Enter a valid mobile number with country code.' });
      }
      if (normalized !== adminUser.phone) {
        const dupPhone = await User.findOne({ phone: normalized, _id: { $ne: adminUser._id } }).select('_id');
        if (dupPhone) return res.status(409).json({ error: 'Mobile number already in use by another account.' });
        adminUser.phone = normalized;
      }
    }

    if (parsed.data.isActive !== undefined) {
      adminUser.isActive = parsed.data.isActive;
    }

    if (parsed.data.newPassword) {
      adminUser.passwordHash = await User.hashPassword(parsed.data.newPassword);
    }

    await adminUser.save();

    await logActivity({
      actor: req.user,
      action:
        parsed.data.isActive === false
          ? 'admin.admin_deactivated'
          : parsed.data.isActive === true
          ? 'admin.admin_activated'
          : 'admin.admin_updated',
      summary: `${req.user.name} updated administrator ${adminUser.name} (active=${adminUser.isActive})`,
    });

    return res.json({
      message: `Administrator account ${adminUser.isActive ? 'updated' : 'deactivated'}.`,
      user: serializeUser(adminUser),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to update administrator account' });
  }
}
