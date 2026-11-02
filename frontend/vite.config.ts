import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // без встраивания файлов в data:-URI: строгая CSP разрешает шрифты и картинки только с этого сайта
  build: { outDir: 'dist', sourcemap: false, target: 'es2022', chunkSizeWarningLimit: 800, assetsInlineLimit: 0 },
  server: {
    port: 5173,
    proxy: { '/api': { target: process.env.VITE_API_PROXY ?? 'http://127.0.0.1:3000', changeOrigin: false } },
  },
  preview: {
    port: 4173,
    proxy: { '/api': { target: process.env.VITE_API_PROXY ?? 'http://127.0.0.1:3000', changeOrigin: false } },
  },
});
