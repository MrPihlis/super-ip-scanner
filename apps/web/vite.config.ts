import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  server: {
    port: 5173,
    proxy: { '/api': { target: 'http://127.0.0.1:7878', changeOrigin: false } },
  },
  build: { target: 'es2020', chunkSizeWarningLimit: 900 },
});
