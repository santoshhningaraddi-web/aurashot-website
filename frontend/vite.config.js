import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const certKeyPath = path.resolve(__dirname, '.cert/dev-key.pem');
const certPemPath = path.resolve(__dirname, '.cert/dev-cert.pem');

const useHttps =
  process.env.VITE_HTTPS === 'true' &&
  fs.existsSync(certKeyPath) &&
  fs.existsSync(certPemPath);

const backendUrl = process.env.VITE_BACKEND_PROXY_TARGET || 'http://127.0.0.1:5000';

const sharedProxy = {
  '/api': {
    target: backendUrl,
    changeOrigin: true,
    xfwd: true,
    configure(proxy) {
      proxy.on('error', (_err, _req, res) => {
        if (res && typeof res.writeHead === 'function' && !res.headersSent) {
          res.writeHead(502, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              error: 'Cannot reach the AuraShot backend server (port 5000). Ensure the backend is running and try again.',
            })
          );
        }
      });
    },
  },
  '/socket.io': {
    target: backendUrl,
    ws: true,
    changeOrigin: true,
    xfwd: true,
  },
};

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    ...(useHttps
      ? {
          https: {
            key: fs.readFileSync(certKeyPath),
            cert: fs.readFileSync(certPemPath),
          },
        }
      : {}),
    proxy: sharedProxy,
  },
  preview: {
    host: '0.0.0.0',
    port: 5173,
    proxy: sharedProxy,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          'vendor-charts': ['recharts'],
          'vendor-ai': ['@vladmandic/face-api'],
          'vendor-socket': ['socket.io-client', 'axios'],
        },
      },
    },
  },
});
