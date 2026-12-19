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
  // `npm run preview` listens on this machine's network too, so an invite link made there works
  // for anyone on the same Wi-Fi. It only serves the built game. `npm run dev` stays on this
  // machine unless started with `-- --host`, because the dev server also serves the source.
  preview: {
    host: true,
    // `npm run share` reaches the preview server through a Cloudflare quick tunnel.
    allowedHosts: ['.trycloudflare.com'],
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
  },
});
