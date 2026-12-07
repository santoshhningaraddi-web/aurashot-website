import { User } from '../models/User.js';
import { AgentDevice } from '../models/AgentDevice.js';
import { verifyJwt, sha256Hex } from '../utils/tokens.js';

export async function authenticate(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : req.query.authToken || '';

    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const decoded = verifyJwt(token);
    const user = await User.findById(decoded.sub);
    if (!user || !user.isActive) {
      return res.status(401).json({ error: 'Account inactive or not found' });
    }

    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired authentication token' });
  }
}

export async function optionalAuth(req, _res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (token) {
      const decoded = verifyJwt(token);
      const user = await User.findById(decoded.sub);
      if (user && user.isActive) {
        req.user = user;
      }
    }
  } catch {
    // Optional auth ignores invalid tokens
  }
  next();
}

export function authorize(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions for this resource' });
    }
    next();
  };
}

export async function authenticateAgent(req, res, next) {
  try {
    const rawToken =
      req.headers['x-agent-token'] ||
      (req.headers.authorization?.startsWith('Bearer ')
        ? req.headers.authorization.slice(7).trim()
        : '');

    if (!rawToken) {
      return res.status(401).json({ error: 'Missing DSLR agent token' });
    }

    const tokenHash = sha256Hex(rawToken);
    const agent = await AgentDevice.findOne({ tokenHash, isActive: true }).populate('eventId');

    if (!agent) {
      return res.status(401).json({ error: 'Invalid or revoked DSLR agent token' });
    }

    const photographer = await User.findById(agent.photographerId);
    if (!photographer || !photographer.isActive) {
      return res.status(403).json({ error: 'Photographer account disabled' });
    }

    req.agent = agent;
    req.user = photographer;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Agent authentication failed' });
  }
}

export async function authenticateMobileDevice(req, res, next) {
  try {
    const rawToken =
      req.headers['x-mobile-token'] ||
      (req.headers.authorization?.startsWith('Bearer ')
        ? req.headers.authorization.slice(7).trim()
        : '');

    if (!rawToken) {
      return res.status(401).json({ error: 'Missing mobile camera pairing token' });
    }

    const tokenHash = sha256Hex(rawToken);
    const device = await AgentDevice.findOne({
      tokenHash,
      deviceType: 'mobile',
      isActive: true,
    }).populate('eventId');

    if (!device) {
      return res.status(401).json({ error: 'Invalid or revoked mobile camera pairing token' });
    }

    const photographer = await User.findById(device.photographerId);
    if (!photographer || !photographer.isActive) {
      return res.status(403).json({ error: 'Photographer account disabled' });
    }

    req.mobileDevice = device;
    req.user = photographer;
    next();
  } catch {
    return res.status(401).json({ error: 'Mobile camera authentication failed' });
  }
}
