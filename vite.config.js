import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { rm } from 'node:fs/promises';
export default defineConfig({
  envDir: false,
  envPrefix: 'PUBLIC_BUILD_',
  plugins: [react(), tailwindcss(), {
    name: 'remove-legacy-cloudflare-assets',
    async closeBundle() {
      await Promise.all(['dist/_worker.js','dist/_headers'].map(path => rm(path, { force: true })));
    },
  }],
});
