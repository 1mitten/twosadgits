import { defineConfig } from 'vite';
import { relayPlugin } from './server/devRelay.ts';

// Relative base so the built `dist/` folder works from any path on any static host
// (Cloudflare Pages, Netlify, GitHub Pages project sites, itch.io, S3, a plain folder behind nginx…).
export default defineConfig({
  base: './',
  // Online play needs something to pass messages between the two browsers; in development and
  // preview that is this plugin, in production the Cloudflare Worker in server/worker.ts.
  plugins: [relayPlugin()],
  define: {
    // Two players must be running the same build; this is how each side tells.
    __BUILD__: JSON.stringify(Date.now().toString(36)),
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
  },
});
