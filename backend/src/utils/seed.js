import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import sharp from 'sharp';
import { User } from '../models/User.js';
import { Event } from '../models/Event.js';
import { Photo } from '../models/Photo.js';
import { AgentDevice } from '../models/AgentDevice.js';
import { ActivityLog } from '../models/ActivityLog.js';
import { env } from '../config/env.js';
import { connectDB, disconnectDB } from '../config/db.js';
import { getStorageProvider } from '../services/storage/index.js';
import { generateRandomToken, sha256Hex } from './tokens.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_IMAGES_DIR = path.resolve(__dirname, '../../../frontend/public/images');

async function loadRealPhotoOrFallback(imageName, resizeOptions, fallbackMeta) {
  const imgPath = path.join(PUBLIC_IMAGES_DIR, imageName || '');
  if (imageName && fs.existsSync(imgPath)) {
    return sharp(imgPath)
      .rotate()
      .resize(resizeOptions)
      .jpeg({ quality: 88, mozjpeg: true })
      .toBuffer();
  }
  return createSampleImageBuffer(fallbackMeta);
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function createSampleImageBuffer({ width = 1200, height = 800, bg, title, subtitle }) {
  const safeTitle = escapeXml(title);
  const safeSubtitle = escapeXml(subtitle);
  const svg = `
  <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${bg[0]}" />
        <stop offset="100%" stop-color="${bg[1]}" />
      </linearGradient>
    </defs>
    <rect width="100%" height="100%" fill="url(#g)" />
    <circle cx="${width * 0.78}" cy="${height * 0.25}" r="${Math.round(height * 0.24)}" fill="rgba(255,255,255,0.08)" />
    <circle cx="${width * 0.22}" cy="${height * 0.75}" r="${Math.round(height * 0.3)}" fill="rgba(255,255,255,0.06)" />
    <text x="64" y="${height - 110}" fill="#FAF8F5" font-family="Georgia, serif" font-size="46" font-weight="bold">${safeTitle}</text>
    <text x="64" y="${height - 62}" fill="rgba(250,248,245,0.8)" font-family="Arial, sans-serif" font-size="24">${safeSubtitle}</text>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 86 }).toBuffer();
}

export async function ensureDemoSeed() {
  await User.syncIndexes();
  const [existingEvents, existingGuest] = await Promise.all([
    Event.countDocuments(),
    User.findOne({ email: 'guest@aurashot.in' }).select('_id'),
  ]);
  if (existingEvents > 0 || existingGuest) return;

  console.log('[Seed] Creating initial demo users, events, photos, and DSLR agent...');
  const storage = getStorageProvider();

  const [photoHash, guestHash] = await Promise.all([
    User.hashPassword('Photo@1234'),
    User.hashPassword('Guest@1234'),
  ]);

  const seedDocs = [
    {
      name: 'Riya Kapoor',
      email: 'photographer@aurashot.in',
      passwordHash: photoHash,
      role: 'photographer',
      photographerId: 'PHOTO-RIYA01',
      mustChangePassword: false,
      studioName: 'Lumiere Royal Studios',
      phone: '+919820144510',
      emailVerified: true,
      phoneVerified: true,
    },
    {
      name: 'Arjun Nair',
      email: 'arjun@aurashot.in',
      passwordHash: photoHash,
      role: 'photographer',
      photographerId: 'PHOTO-ARJN02',
      mustChangePassword: false,
      studioName: 'Candid Frames Co.',
      emailVerified: true,
    },
    {
      name: 'Ananya Sharma',
      email: 'guest@aurashot.in',
      passwordHash: guestHash,
      role: 'guest',
      phone: '+919820111222',
      emailVerified: true,
      phoneVerified: true,
    },
  ];

  const createdUsers = await User.create(seedDocs);
  const photographer1 = createdUsers.find((u) => u.email === 'photographer@aurashot.in');
  const photographer2 = createdUsers.find((u) => u.email === 'arjun@aurashot.in');
  const guest1 = createdUsers.find((u) => u.email === 'guest@aurashot.in');

  const eventDefs = [
    {
      title: 'Aarav & Meera Royal Wedding',
      slug: 'aarav-meera-wedding',
      category: 'wedding',
      date: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
      location: 'Taj Lake Palace, Udaipur',
      description: 'Three days of sangeet, haldi, sunset pheras, and grand reception captured live via tethered DSLR delivery.',
      accessMode: 'public_link',
      galleryVisibility: 'full_gallery',
      bg: ['#2C1E1A', '#8D6137'],
      coverAsset: 'promo-wedding.webp',
      albums: ['Highlights', 'Haldi', 'Sangeet', 'Ceremony', 'Reception'],
    },
    {
      title: 'Zara 25th Soiree & Gala',
      slug: 'zara-25th-soiree',
      category: 'birthday',
      date: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
      location: 'Olive Bar & Kitchen, Mumbai',
      description: 'Candlelight rooftop celebration with instant QR photo delivery and AI selfie finder.',
      accessMode: 'public_link',
      galleryVisibility: 'full_gallery',
      bg: ['#181B2C', '#5C3D6E'],
      coverAsset: 'promo-birthday.webp',
      albums: ['Highlights', 'Cocktails', 'Cake Cutting'],
    },
    {
      title: 'IIT Bombay Convocation Night',
      slug: 'iitb-convocation-gala',
      category: 'college',
      date: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000),
      location: 'Convocation Hall, Powai',
      description: 'Class of 2026 convocation portraits, stage moments, and alumni reception.',
      accessMode: 'pin_protected',
      accessPin: '2026',
      galleryVisibility: 'full_gallery',
      bg: ['#13242B', '#2E5E63'],
      coverAsset: 'promo-event.webp',
      albums: ['Highlights', 'Stage', 'Portraits'],
    },
  ];

  const createdEvents = [];
  for (const def of eventDefs) {
    const coverBuf = await loadRealPhotoOrFallback(
      def.coverAsset,
      { width: 1400, height: 840, fit: 'cover' },
      {
        width: 1400,
        height: 840,
        bg: def.bg,
        title: def.title,
        subtitle: def.location,
      }
    );
    const coverRes = await storage.putObject(`covers/${def.slug}.jpg`, coverBuf, {
      mimeType: 'image/jpeg',
    });

    const ev = await Event.create({
      title: def.title,
      slug: def.slug,
      category: def.category,
      date: def.date,
      location: def.location,
      description: def.description,
      coverImageKey: coverRes.key,
      coverImageProvider: coverRes.provider,
      status: 'live',
      accessMode: def.accessMode,
      accessPin: def.accessPin || '',
      galleryVisibility: def.galleryVisibility,
      qrToken: generateRandomToken('ev_', 10),
      albums: def.albums,
      createdBy: photographer1._id,
      photographers: [photographer1._id, photographer2._id],
    });
    createdEvents.push(ev);
  }

  // Create sample photos in first two events using real event photography assets
  const sampleShots = [
    { name: 'DSC_8801.jpg', asset: 'hero-wedding.webp', album: 'Ceremony', source: 'dslr_agent', bg: ['#3D231C', '#B6854D'], cam: 'Canon EOS R5' },
    { name: 'DSC_8802.jpg', asset: 'promo-wedding.webp', album: 'Haldi', source: 'dslr_agent', bg: ['#5C3E14', '#D9A74A'], cam: 'Canon EOS R5' },
    { name: 'DSC_8803.jpg', asset: 'promo-reception.webp', album: 'Sangeet', source: 'web', bg: ['#1F1B33', '#7A3E65'], cam: 'Sony A7 IV' },
    { name: 'DSC_8804.jpg', asset: 'portfolio-photographer.webp', album: 'Reception', source: 'dslr_agent', bg: ['#17252A', '#3A6B78'], cam: 'Canon EOS R5' },
    { name: 'DSC_8805.jpg', asset: 'promo-birthday.webp', album: 'Highlights', source: 'web', bg: ['#2D1A24', '#9A5467'], cam: 'Nikon Z8' },
  ];

  for (let i = 0; i < sampleShots.length; i += 1) {
    const shot = sampleShots[i];
    const targetEvent = i < 4 ? createdEvents[0] : createdEvents[1];
    const targetHeight = i % 2 === 0 ? 800 : 1400;
    const origBuf = await loadRealPhotoOrFallback(
      shot.asset,
      { width: 1200, withoutEnlargement: true },
      {
        width: 1200,
        height: targetHeight,
        bg: shot.bg,
        title: `${targetEvent.title.split(' ')[0]} — ${shot.album}`,
        subtitle: `Captured on ${shot.cam}`,
      }
    );
    const origMeta = await sharp(origBuf).metadata();
    const thumbBuf = await sharp(origBuf).resize({ width: 480 }).jpeg({ quality: 80 }).toBuffer();

    const origKey = `events/${targetEvent._id}/originals/${shot.name}`;
    const prevKey = `events/${targetEvent._id}/previews/${shot.name}`;
    const thumbKey = `events/${targetEvent._id}/thumbs/${shot.name}`;

    await Promise.all([
      storage.putObject(origKey, origBuf),
      storage.putObject(prevKey, origBuf),
      storage.putObject(thumbKey, thumbBuf),
    ]);

    await Photo.create({
      eventId: targetEvent._id,
      uploadedBy: photographer1._id,
      source: shot.source,
      originalName: shot.name,
      storageProvider: 'local',
      originalKey: origKey,
      previewKey: prevKey,
      thumbKey,
      mimeType: 'image/jpeg',
      sizeBytes: origBuf.length,
      width: origMeta.width || 1200,
      height: origMeta.height || targetHeight,
      sha256: sha256Hex(origBuf),
      album: shot.album,
      tags: [shot.album.toLowerCase(), 'featured'],
      exif: {
        cameraMake: shot.cam.split(' ')[0],
        cameraModel: shot.cam,
        iso: 400,
        aperture: 'f/1.8',
        shutterSpeed: '1/250s',
        focalLength: '50mm',
        capturedAt: new Date(),
      },
      isFeatured: i === 0,
      aiProcessed: false,
    });

    await Event.updateOne(
      { _id: targetEvent._id },
      { $inc: { photoCount: 1, totalBytes: origBuf.length } }
    );
  }

  // Create a sample paired DSLR agent
  const demoAgentToken = 'as_agent_demo_token_canon_r5_2026';
  await AgentDevice.create({
    name: 'Studio MacBook Pro — Canon EOS R5',
    photographerId: photographer1._id,
    eventId: createdEvents[0]._id,
    tokenHash: sha256Hex(demoAgentToken),
    tokenPrefix: demoAgentToken.slice(0, 14),
    adapterType: 'tether-folder',
    cameraModel: 'Canon EOS R5',
    status: 'offline',
    stats: { uploadedCount: 3, failedCount: 0, bytesTransferred: 245000, lastFileName: 'DSC_8804.jpg' },
  });

  await ActivityLog.create([
    {
      actorId: photographer1._id,
      actorName: photographer1.name,
      actorRole: 'photographer',
      action: 'event.created',
      eventId: createdEvents[0]._id,
      summary: `${photographer1.name} created "${createdEvents[0].title}"`,
    },
    {
      actorId: photographer1._id,
      actorName: photographer1.name,
      actorRole: 'photographer',
      action: 'photo.dslr_uploaded',
      eventId: createdEvents[0]._id,
      summary: `DSLR Agent uploaded 3 live photos to "${createdEvents[0].title}"`,
    },
    {
      actorId: guest1._id,
      actorName: guest1.name,
      actorRole: 'guest',
      action: 'user.registered',
      summary: `${guest1.name} joined as a guest`,
    },
  ]);

  console.log('[Seed] Demo data ready! Guest demo: guest@aurashot.in / Guest@1234');
}

// Run standalone if called directly
if (process.argv[1]?.endsWith('seed.js')) {
  connectDB()
    .then(() => ensureDemoSeed())
    .then(() => disconnectDB())
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
