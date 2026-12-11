import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { resolve } from 'node:path';

export default defineConfig({
  root: 'web', publicDir: '../public',
  plugins: [react(), tailwindcss()],
  build: { outDir: '../dist', emptyOutDir: true, rollupOptions: { input: { index: resolve('web/index.html'), admin: resolve('web/admin.html') } } },
  server: { proxy: { '/api': 'http://localhost:8000' } },
});
