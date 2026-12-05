import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const src = (path: string) => fileURLToPath(new URL(`../src/${path}`, import.meta.url));

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  plugins: [react()],
  resolve: {
    alias: [
      { find: /^snell-glass\/react$/, replacement: src('react.tsx') },
      { find: /^snell-glass$/, replacement: src('index.ts') }
    ]
  },
  server: { port: 5199 }
});
