import { defineConfig } from 'vite';

// Relative base so the built `dist/` folder works from any path on any static host
// (Cloudflare Pages, Netlify, GitHub Pages project sites, itch.io, S3, a plain folder behind nginx…).
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
  },
});
