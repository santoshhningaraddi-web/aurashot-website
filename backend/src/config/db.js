import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import { env } from './env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LEGACY_DB_DIR = path.resolve(__dirname, '../../storage/mongodb-dev');

let memoryServer = null;
let activeDbMeta = {
  mode: env.useMemoryDb ? 'uninitialized' : 'external_mongodb',
  persistent: !env.useMemoryDb || env.nodeEnv !== 'test',
  dataDir: '',
};

export function resolvePersistentDbPath() {
  if (env.mongodbDataDir) {
    return path.resolve(env.mongodbDataDir);
  }
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, 'AuraShot', 'mongodb-data');
  }
  return path.join(os.homedir(), '.aurashot', 'mongodb-data');
}

function isMongodPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
  } catch (err) {
    if (err.code === 'ESRCH') return false;
  }

  if (process.platform === 'win32') {
    try {
      const output = execFileSync(
        'tasklist',
        ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
      );
      return /mongod/i.test(output);
    } catch {
      return false;
    }
  }
  return true;
}

function recoverStaleLockFile(dbPath) {
  const lockPath = path.join(dbPath, 'mongod.lock');
  if (!fs.existsSync(lockPath)) return;

  let raw = '';
  try {
    raw = fs.readFileSync(lockPath, 'utf8').trim();
  } catch {
    return;
  }

  if (!raw) {
    fs.rmSync(lockPath, { force: true });
    console.warn(`[DB] Removed empty stale lock file at ${lockPath}`);
    return;
  }

  const pid = Number.parseInt(raw, 10);
  if (Number.isInteger(pid) && isMongodPidAlive(pid)) {
    throw new Error(
      `Persistent MongoDB storage at "${dbPath}" is already in use by running mongod (PID ${pid}). Stop the other AuraShot backend process before starting a new one.`
    );
  }

  fs.rmSync(lockPath, { force: true });
  console.warn(
    `[DB] Cleared stale mongod.lock (dead PID ${raw}) left by an unclean shutdown at ${dbPath}`
  );
}

function migrateLegacyDbIfNeeded(targetDir) {
  if (env.mongodbDataDir) return;
  const targetMarker = path.join(targetDir, 'WiredTiger.wt');
  const legacyMarker = path.join(LEGACY_DB_DIR, 'WiredTiger.wt');

  if (path.resolve(targetDir) === path.resolve(LEGACY_DB_DIR)) return;
  if (fs.existsSync(targetMarker) || !fs.existsSync(legacyMarker)) return;

  console.log(`[DB] Migrating existing database from ${LEGACY_DB_DIR} to ${targetDir}...`);
  fs.cpSync(LEGACY_DB_DIR, targetDir, {
    recursive: true,
    filter: (src) => {
      const base = path.basename(src);
      return base !== 'mongod.lock' && base !== 'WiredTiger.lock';
    },
  });
  console.log('[DB] Existing users and event records preserved in persistent local storage.');
}

export function getDbStatus() {
  const readyState = mongoose.connection.readyState;
  return {
    connected: readyState === 1,
    readyState,
    mode: activeDbMeta.mode,
    persistent: activeDbMeta.persistent,
    dbName: mongoose.connection.name || '',
    dataDir: activeDbMeta.dataDir || undefined,
  };
}

export async function connectDB() {
  let uri = env.mongodbUri;

  if (env.useMemoryDb) {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    if (env.nodeEnv !== 'test') {
      const dbPath = resolvePersistentDbPath();
      fs.mkdirSync(dbPath, { recursive: true });
      migrateLegacyDbIfNeeded(dbPath);
      recoverStaleLockFile(dbPath);

      memoryServer = await MongoMemoryServer.create({
        instance: {
          dbPath,
          storageEngine: 'wiredTiger',
          launchTimeout: 60000,
        },
      });
      uri = memoryServer.getUri();
      activeDbMeta = {
        mode: 'persistent_local_mongod',
        persistent: true,
        dataDir: dbPath,
      };
      console.log(`[DB] Using permanent local MongoDB storage at ${dbPath}`);
    } else {
      memoryServer = await MongoMemoryServer.create({
        instance: {
          launchTimeout: 60000,
        },
      });
      uri = memoryServer.getUri();
      activeDbMeta = {
        mode: 'ephemeral_test',
        persistent: false,
        dataDir: '',
      };
    }
  } else {
    activeDbMeta = {
      mode: 'external_mongodb',
      persistent: true,
      dataDir: '',
    };
  }

  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
  });

  // Ensure User partial unique indexes (email / phone) exist on startup
  const { User } = await import('../models/User.js');
  await User.syncIndexes();

  console.log(
    `[DB] MongoDB connected (${mongoose.connection.name}) | mode=${activeDbMeta.mode} | persistent=${activeDbMeta.persistent}`
  );
  return mongoose.connection;
}

export async function disconnectDB() {
  if (memoryServer && mongoose.connection.readyState === 1 && mongoose.connection.db) {
    try {
      await mongoose.connection.db.admin().command({ fsync: 1 });
    } catch {
      // Ignore if already disconnected
    }
    try {
      await mongoose.connection.db.admin().command({ shutdown: 1, force: true, timeoutSecs: 2 });
    } catch {
      // Expected socket close (ECONNRESET) when mongod shuts down cleanly
    }
  }
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (memoryServer) {
    await memoryServer.stop({ doCleanup: env.nodeEnv === 'test' });
    memoryServer = null;
  }
}
