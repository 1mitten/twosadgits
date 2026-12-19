#!/usr/bin/env node
// Build the game and upload dist/ to Cloudflare Pages from this machine.
//
//   npm run deploy              production deploy (the project's production branch)
//   npm run deploy -- --preview upload as a preview instead; Cloudflare prints a separate URL
//
// The first run opens a browser to sign in to Cloudflare and creates the Pages project if it does
// not exist yet. To run without a browser (CI, a server), set CLOUDFLARE_API_TOKEN and
// CLOUDFLARE_ACCOUNT_ID instead.
//
// Environment:
//   CF_PAGES_PROJECT  Pages project name                           (default: two-sad-gits)
//   CF_PAGES_BRANCH   the project's production branch on Cloudflare (default: main)
//
// Cloudflare decides production or preview by branch name: an upload filed under the project's
// production branch goes live, anything else is a preview. This is only a label on the upload; it
// does not have to match the git branch you are on.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const preview = process.argv.includes('--preview');
const project = process.env.CF_PAGES_PROJECT || 'two-sad-gits';
const productionBranch = process.env.CF_PAGES_BRANCH || 'main';
const branch = preview ? 'preview' : productionBranch;

const fail = (message) => {
  console.error(`\n✖ ${message}`);
  process.exit(1);
};

// These two values end up on a command line, so only accept plain names.
if (!/^[a-z0-9][a-z0-9-]{0,57}$/.test(project)) fail(`"${project}" is not a valid Pages project name (lowercase letters, digits and dashes).`);
if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,100}$/.test(productionBranch)) fail(`"${productionBranch}" is not a valid branch name.`);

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

const wrangler = 'npx --yes wrangler@4';

/** Names of the account's Pages projects, or null if the list could not be read. */
const listProjects = () => {
  // Output is captured, which also makes wrangler non-interactive: it fails here instead of
  // starting a sign-in, and the caller handles that.
  const result = spawnSync(`${wrangler} pages project list --json`, { cwd: root, stdio: ['inherit', 'pipe', 'inherit'], shell: true, encoding: 'utf8' });
  if (result.error || result.status !== 0) return null;
  const out = result.stdout || '';
  try {
    const rows = JSON.parse(out.slice(out.indexOf('['), out.lastIndexOf(']') + 1));
    return Array.isArray(rows) ? rows.map((row) => row?.['Project Name']) : null;
  } catch {
    return null;
  }
};

/**
 * Make sure the project exists with the production branch this script uploads under. Left to
 * itself, wrangler creates a missing project during the upload and proposes whatever git branch is
 * checked out as its production branch; every `npm run deploy` would then land as a preview.
 */
const ensureProject = () => {
  console.log(`\n▸ Checking Cloudflare Pages project "${project}"\n`);
  let projects = listProjects();
  if (!projects && !process.env.CLOUDFLARE_API_TOKEN) {
    run('Signing in to Cloudflare', `${wrangler} login`);
    projects = listProjects();
  }
  if (!projects) fail('Could not read your Cloudflare Pages projects. Check the sign-in (or CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID) and try again.');
  if (projects.includes(project)) return;
  run(`Creating Pages project "${project}" with production branch "${productionBranch}"`, `${wrangler} pages project create ${project} --production-branch ${productionBranch}`);
};

if (!existsSync(resolve(root, 'node_modules'))) run('Installing dependencies', 'npm ci');
run('Building', 'npm run build');
if (!existsSync(resolve(root, 'dist', 'index.html'))) fail('The build finished but dist/index.html is missing.');
ensureProject();
run(
  `Uploading dist/ to Cloudflare Pages project "${project}" (${preview ? 'preview' : `production branch "${productionBranch}"`})`,
  `${wrangler} pages deploy dist --project-name ${project} --branch ${branch}`,
);
console.log('\n✔ Deployed. The address is printed above.');
