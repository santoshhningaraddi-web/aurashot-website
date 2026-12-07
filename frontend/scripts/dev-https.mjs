import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn, spawnSync } from 'child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, '..');
const certDir = path.join(frontendRoot, '.cert');
const keyPath = path.join(certDir, 'dev-key.pem');
const certPath = path.join(certDir, 'dev-cert.pem');
const confPath = path.join(certDir, 'openssl-san.cnf');

function findOpenSsl() {
  const candidates = [
    'openssl',
    'C:\\Program Files\\Git\\usr\\bin\\openssl.exe',
    'C:\\Program Files (x86)\\Git\\usr\\bin\\openssl.exe',
  ];
  for (const bin of candidates) {
    const res = spawnSync(bin, ['version'], { stdio: 'ignore' });
    if (res.status === 0) return bin;
  }
  return null;
}

function getLanIps() {
  const ips = [];
  const nets = os.networkInterfaces();
  for (const [name, addrs] of Object.entries(nets)) {
    if (!Array.isArray(addrs)) continue;
    if (/vethernet|hyper-v|wsl|virtualbox|vmware|docker|loopback/i.test(name)) continue;
    for (const info of addrs) {
      if (!info || info.internal || info.family !== 'IPv4') continue;
      if (info.address.startsWith('169.254.')) continue;
      ips.push(info.address);
    }
  }
  return Array.from(new Set(ips));
}

const openssl = findOpenSsl();
if (!openssl) {
  console.error('[HTTPS] OpenSSL not found. Install OpenSSL or Git for Windows to use dev:https.');
  process.exit(1);
}

const lanIps = getLanIps();
fs.mkdirSync(certDir, { recursive: true });

const altNames = ['DNS.1 = localhost', 'IP.1 = 127.0.0.1'];
lanIps.forEach((ip, idx) => {
  altNames.push(`IP.${idx + 2} = ${ip}`);
});

const opensslConf = `[req]
default_bits = 2048
prompt = no
default_md = sha256
x509_extensions = v3_req
distinguished_name = dn

[dn]
CN = AuraShot Local Dev

[v3_req]
subjectAltName = @alt_names

[alt_names]
${altNames.join('\n')}
`;

fs.writeFileSync(confPath, opensslConf, 'utf8');

const gen = spawnSync(
  openssl,
  [
    'req',
    '-x509',
    '-nodes',
    '-days',
    '30',
    '-newkey',
    'rsa:2048',
    '-keyout',
    keyPath,
    '-out',
    certPath,
    '-config',
    confPath,
  ],
  { stdio: 'inherit' }
);

if (gen.status !== 0) {
  console.error('[HTTPS] Failed to generate self-signed certificate.');
  process.exit(gen.status || 1);
}

console.log('[HTTPS] Generated local dev certificate for localhost, 127.0.0.1', lanIps.join(', '));
console.log('[HTTPS] Starting Vite on https://0.0.0.0:5173 (accept browser cert warning once on mobile).');

const viteBin = path.join(frontendRoot, 'node_modules', 'vite', 'bin', 'vite.js');
const child = spawn(process.execPath, [viteBin], {
  cwd: frontendRoot,
  env: { ...process.env, VITE_HTTPS: 'true' },
  stdio: 'inherit',
});

child.on('exit', (code) => process.exit(code ?? 0));
