#!/usr/bin/env node
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { Command } from 'commander';
import pc from 'picocolors';
import { DslrUploadAgent } from './agent.js';

dotenv.config();

const program = new Command();
program
  .name('aurashot-agent')
  .description('AuraShot Local DSLR Tethered Upload Agent')
  .option('-u, --url <url>', 'Backend API URL', process.env.BACKEND_URL || 'http://localhost:5000')
  .option('-t, --token <token>', 'Photographer DSLR Agent pairing token', process.env.AGENT_TOKEN)
  .option('-a, --adapter <type>', 'Camera adapter (tether-folder | digicamcontrol | gphoto2 | simulator)', process.env.CAMERA_ADAPTER || 'tether-folder')
  .option('-w, --watch <dir>', 'Local tethered capture folder', process.env.WATCH_DIR || './tether-inbox')
  .option('--album <name>', 'Target event album name', 'DSLR Live')
  .option('--camera <name>', 'Override camera display name', process.env.CAMERA_NAME || '')
  .option('--simulate', 'Shortcut for --adapter simulator')
  .option('--interval <ms>', 'Simulator capture interval in ms', process.env.SIMULATE_INTERVAL_MS || '8000')
  .option('--ignore-initial', 'Only upload new photos captured after agent starts')
  .option('-c, --config <path>', 'Load JSON config file exported from Photographer Dashboard');

program.parse(process.argv);
const opts = program.opts();

let fileConfig = {};
if (opts.config) {
  const raw = fs.readFileSync(path.resolve(opts.config), 'utf8');
  fileConfig = JSON.parse(raw);
}

const backendUrl = fileConfig.BACKEND_URL || opts.url;
const agentToken = fileConfig.AGENT_TOKEN || opts.token;
const adapterType = opts.simulate ? 'simulator' : (fileConfig.CAMERA_ADAPTER || opts.adapter);
const watchDir = fileConfig.WATCH_DIR || opts.watch;
const cameraName = fileConfig.CAMERA_NAME || opts.camera;

if (!agentToken) {
  console.error(pc.red('Error: AGENT_TOKEN is required. Generate one in your Photographer Dashboard -> DSLR Agent tab.'));
  process.exit(1);
}

const agent = new DslrUploadAgent({
  backendUrl,
  agentToken,
  adapterType,
  watchDir,
  cameraName,
  album: opts.album,
  intervalMs: Number(opts.interval),
  ignoreInitial: opts.ignoreInitial,
});

process.on('SIGINT', async () => {
  console.log(pc.yellow('\n[Agent] Shutting down gracefully...'));
  await agent.stop();
  process.exit(0);
});

agent.start().catch((err) => {
  console.error(pc.red('[Agent] Startup failed:'), err.response?.data?.error || err.message);
  process.exit(1);
});
