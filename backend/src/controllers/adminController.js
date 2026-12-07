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

export async function getAdminAnalytics(_req, res) {
  try {
    const [
      totalEvents,
      liveEvents,
      totalPhotographers,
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
      User.countDocuments({ role: 'photographer' }),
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
        totalPhotographers,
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

export async function listAllUsers(req, res) {
  try {
    const { role, search } = req.query;
    const filter = {};
    if (role && role !== 'all') filter.role = role;
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } },
        { studioName: { $regex: search, $options: 'i' } },
      ];
    }
    const users = await User.find(filter).sort({ createdAt: -1 });
    return res.json({ users });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to load users' });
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
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid user data' });
    }
    const existing = await User.findOne({ email: parsed.data.email.toLowerCase() });
    if (existing) return res.status(409).json({ error: 'Email already registered' });

    const passwordHash = await User.hashPassword(parsed.data.password);
    const user = await User.create({
      ...parsed.data,
      email: parsed.data.email.toLowerCase(),
      passwordHash,
    });

    await logActivity({
      actor: req.user,
      action: 'admin.user_created',
      summary: `Admin created ${user.role} account for ${user.email}`,
    });

    return res.status(201).json({ user });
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
      newPassword: z.string().min(6).max(128).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update' });
    }

    const user = await User.findById(req.params.userId);
    if (!user) return res.status(404).json({ error: 'User not found' });

    if (parsed.data.role !== undefined) user.role = parsed.data.role;
    if (parsed.data.isActive !== undefined) user.isActive = parsed.data.isActive;
    if (parsed.data.studioName !== undefined) user.studioName = parsed.data.studioName;
    if (parsed.data.newPassword) {
      user.passwordHash = await User.hashPassword(parsed.data.newPassword);
    }

    await user.save();
    await logActivity({
      actor: req.user,
      action: 'admin.user_updated',
      summary: `Admin updated account settings for ${user.email || user.phone || user.name}`,
    });

    return res.json({ user });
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
