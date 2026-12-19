#!/usr/bin/env node
// Build the game and put it on Cloudflare from this machine, as one Worker: the site in dist/
// and the relay that passes messages between two players (server/worker.ts, wrangler.jsonc).
//
//   npm run deploy
//
// The first run opens a browser to sign in to Cloudflare. To run without a browser (CI, a
// server), set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID instead.
//
// Environment:
//   CF_WORKER_NAME  the Worker's name, which is the first part of its address
//                   (default: the "name" in wrangler.jsonc, two-sad-gits)
//
// A plain static host (Cloudflare Pages, Netlify, itch.io…) can serve dist/ as well, and the
// game against the computer works there. Playing a mate online needs the relay, so it needs
// this Worker, or `npm run preview` on a machine both players can reach.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const name = process.env.CF_WORKER_NAME || '';

const fail = (message) => {
  console.error(`\n✖ ${message}`);
  process.exit(1);
};

// The name ends up on a command line, so only accept a plain one.
if (name && !/^[a-z0-9][a-z0-9-]{0,57}$/.test(name)) fail(`"${name}" is not a valid Worker name (lowercase letters, digits and dashes).`);

// Wrangler 4 needs Node 22.19 or newer.
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 19)) fail(`Node ${process.versions.node} is too old for the Cloudflare CLI. Install Node 22.19 or newer.`);

const run = (title, command) => {
  console.log(`\n▸ ${title}\n  ${command}\n`);
  // One command string through the shell: npm and npx are .cmd files on Windows.
  const result = spawnSync(command, { cwd: root, stdio: 'inherit', shell: true });
  if (result.error) fail(`${title} could not start: ${result.error.message}`);
  if (result.status !== 0) fail(`${title} failed (exit code ${result.status ?? 'none'}). Nothing further was run.`);
};

if (!existsSync(resolve(root, 'node_modules'))) run('Installing dependencies', 'npm ci');
run('Building', 'npm run build');
if (!existsSync(resolve(root, 'dist', 'index.html'))) fail('The build finished but dist/index.html is missing.');
run('Uploading the game and its relay to Cloudflare', `npx --yes wrangler@4 deploy${name ? ` --name ${name}` : ''}`);
console.log('\n✔ Deployed. The address is printed above; invite links made there work for anyone.');
