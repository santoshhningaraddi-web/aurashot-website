import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    path.join(__dirname, 'index.html'),
    path.join(__dirname, 'src/**/*.{js,jsx}'),
  ],
  theme: {
    extend: {
      fontFamily: {
        serif: ['"Playfair Display"', 'Georgia', 'serif'],
        sans: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'monospace'],
      },
      colors: {
        obsidian: '#141413',
        espresso: '#1E1C1A',
        gold: {
          DEFAULT: '#C9A24D',
          light: '#E6CC8F',
          dark: '#A37F33',
        },
        ivory: '#FAF8F5',
        stone: '#F1EDE5',
      },
    },
  },
  plugins: [],
};
