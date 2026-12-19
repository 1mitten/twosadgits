#!/usr/bin/env node
// Play a mate anywhere on the internet from this computer, without deploying anything:
//
//   npm run share
//
// It builds the game, serves it here as `npm run preview` does, and opens a Cloudflare quick
// tunnel to it: a free, temporary https address that reaches this computer from anywhere, with
// no account and no router settings. Open the game at the localhost address it prints and make a
// room; the invite link uses the tunnel's address, so it works for your mate wherever they are.
//
// The tunnel lasts as long as this command runs (Ctrl+C ends both), and its address changes every
// time. The first run downloads Cloudflare's `cloudflared` program from its GitHub releases.
// For an address that stays put, use `npm run deploy` instead.
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const built = spawnSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
if (built.status !== 0) process.exit(built.status ?? 1);

const { preview } = await import('vite');
const server = await preview({ root, preview: { port: 4173, strictPort: false, open: false } });
const port = server.httpServer.address().port;
const here = `http://localhost:${port}/`;

let tunnel = null;
let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  tunnel?.stop();
  await server.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

const say = (lines) => console.log(`\n${lines.join('\n')}\n`);

try {
  const { Tunnel, bin, install } = await import('cloudflared');
  // Fetches the program on first use; after that this reuses it.
  await install(bin, {});
  tunnel = Tunnel.quick(`http://127.0.0.1:${port}`);
  // Ready means an address of our own and a live connection. cloudflared's error messages name
  // Cloudflare's own service (api.trycloudflare.com), which is not an address to hand out.
  const url = await new Promise((done, fail) => {
    let found = null;
    let connected = false;
    const timer = setTimeout(() => fail(new Error('the tunnel did not open within 60 seconds')), 60_000);
    const check = () => {
      if (found && connected) {
        clearTimeout(timer);
        done(found);
      }
    };
    tunnel.on('url', (u) => {
      const host = new URL(u).hostname;
      if (host === 'api.trycloudflare.com' || !host.endsWith('.trycloudflare.com')) return;
      found = `https://${host}`;
      check();
    });
    tunnel.once('connected', () => {
      connected = true;
      check();
    });
    tunnel.once('error', (e) => fail(e));
    tunnel.once('exit', (code) => fail(new Error(`cloudflared stopped (exit ${code}): Cloudflare could not be reached`)));
  });
  // The relay and the lobby read this to make links, and to let pages from it in.
  process.env.TSG_PUBLIC_URL = url;
  tunnel.on('exit', () => {
    delete process.env.TSG_PUBLIC_URL;
    if (!stopping) say(['The tunnel has closed. Links made from now on only work on your Wi-Fi.']);
  });
  say([
    `Ready. Open ${here} and choose "Play a mate online".`,
    `Invite links will use ${url}, so they work for a mate anywhere.`,
    'Keep this running while you play. Ctrl+C stops it.',
  ]);
} catch (e) {
  tunnel?.stop();
  tunnel = null;
  server.printUrls();
  say([
    `Could not open a tunnel: ${e instanceof Error ? e.message : e}`,
    `The game is still at ${here}, and invite links made there work for anyone on your Wi-Fi.`,
    'For a mate elsewhere, try again later, or use npm run deploy.',
  ]);
}
