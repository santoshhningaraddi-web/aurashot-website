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
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
        xfwd: true,
      },
      '/socket.io': {
        target: 'http://127.0.0.1:5000',
        ws: true,
        changeOrigin: true,
        xfwd: true,
      },
    },
  },
  preview: {
    host: '0.0.0.0',
    port: 5173,
  },
});
