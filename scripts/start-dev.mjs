import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const SERVICES = [
  {
    name: 'ai-service',
    cwd: path.join(rootDir, 'ai-service'),
    args: ['src/server.js'],
  },
  {
    name: 'backend',
    cwd: path.join(rootDir, 'backend'),
    args: ['src/server.js'],
  },
  {
    name: 'frontend',
    cwd: path.join(rootDir, 'frontend'),
    args: ['./node_modules/vite/bin/vite.js'],
  },
];

const children = [];
let shuttingDown = false;

function stopAll(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      child.kill('SIGTERM');
    }
  }
  setTimeout(() => process.exit(code), 300);
}

for (const svc of SERVICES) {
  const child = spawn(process.execPath, svc.args, {
    cwd: svc.cwd,
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const prefixLine = (chunk, stream) => {
    const lines = chunk.toString().split(/\r?\n/);
    for (const line of lines) {
      if (line.trim()) {
        stream.write(`[${svc.name}] ${line}\n`);
      }
    }
  };

  child.stdout.on('data', (chunk) => prefixLine(chunk, process.stdout));
  child.stderr.on('data', (chunk) => prefixLine(chunk, process.stderr));
  child.on('exit', (code, signal) => {
    if (!shuttingDown) {
      console.error(`[${svc.name}] exited unexpectedly (code=${code}, signal=${signal})`);
      stopAll(code || 1);
    }
  });

  children.push(child);
}

process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));
