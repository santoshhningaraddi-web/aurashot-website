import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import multer from 'multer';
import {
  initFaceEngine,
  isEngineReady,
  extractFaceDescriptors,
  matchDescriptorAgainstCandidates,
} from './faceEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const PORT = Number(process.env.PORT) || 5001;
const AI_SERVICE_SECRET = process.env.AI_SERVICE_SECRET || 'aurashot_ai_internal_secret';

const app = express();
app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '25mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

function verifyInternalSecret(req, res, next) {
  const secret = req.headers['x-ai-secret'];
  if (secret !== AI_SERVICE_SECRET) {
    return res.status(401).json({ error: 'Unauthorized AI service request' });
  }
  next();
}

app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'aurashot-ai-service',
    modelsLoaded: isEngineReady(),
  });
});

app.post('/api/ai/extract-faces', verifyInternalSecret, upload.single('image'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Image file is required' });
    const includeFlipped =
      req.query.includeFlipped === 'true' || req.body?.includeFlipped === 'true';
    const faces = await extractFaceDescriptors(req.file.buffer, { includeFlipped });
    return res.json({ count: faces.length, faces });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Face extraction failed' });
  }
});

app.post('/api/ai/match', verifyInternalSecret, (req, res) => {
  try {
    const { descriptor, descriptors, candidates, threshold = 0.62 } = req.body;
    const query = Array.isArray(descriptors) && descriptors.length > 0 ? descriptors : descriptor;
    const matches = matchDescriptorAgainstCandidates(query, candidates, Number(threshold));
    return res.json({ matches });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Face matching failed' });
  }
});

initFaceEngine()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`[AI] AuraShot AI Face Service listening on http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('[AI] Failed to initialize models:', err);
    process.exit(1);
  });
