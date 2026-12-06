/**
 * QA-0033: production build must emit esbuild stats and stay inside the
 * initial-bundle error budget from angular.json (1 MB).
 * Initial bytes are the local JS/CSS files referenced by index.html
 * (main, polyfills, and the initial chunks Angular preloads).
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

const INITIAL_ERROR_BYTES = 1024 * 1024;
const distRoot = join(process.cwd(), 'dist');

function findFile(dir, name) {
  if (!existsSync(dir)) return null;
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (entry === name) return path;
    if (statSync(path).isDirectory()) {
      const found = findFile(path, name);
      if (found) return found;
    }
  }
  return null;
}

const statsPath = findFile(distRoot, 'browser-stats.json');
const indexPath = findFile(distRoot, 'index.html');
if (!statsPath || !indexPath) {
  console.error('browser-stats.json and index.html are required. Production build needs "statsJson": true.');
  process.exit(1);
}

const html = readFileSync(indexPath, 'utf8');
const refs = new Set();
for (const match of html.matchAll(/\b(?:src|href)="([^"]+)"/g)) {
  const url = match[1];
  if (/^https?:/i.test(url)) continue;
  if (!/\.(?:js|css)(?:\?|$)/.test(url)) continue;
  refs.add(url.split('?')[0].replace(/^\//, ''));
}

if (refs.size === 0) {
  console.error(`No initial JS/CSS references in ${indexPath}`);
  process.exit(1);
}

const browserDir = dirname(indexPath);
let initialBytes = 0;
const rows = [];
for (const ref of refs) {
  const file = join(browserDir, ref);
  if (!existsSync(file)) {
    console.error(`Missing initial asset ${ref}`);
    process.exit(1);
  }
  const bytes = statSync(file).size;
  initialBytes += bytes;
  rows.push({ ref, bytes });
}

rows.sort((a, b) => b.bytes - a.bytes);
for (const row of rows) {
  console.log(`${(row.bytes / 1024).toFixed(1)} kB\t${row.ref}`);
}
console.log(
  `initial ${(initialBytes / 1024).toFixed(1)} kB / budget ${(INITIAL_ERROR_BYTES / 1024).toFixed(0)} kB (${statsPath})`,
);

if (initialBytes > INITIAL_ERROR_BYTES) {
  console.error('Admin initial bundle exceeds 1 MB error budget');
  process.exit(1);
}
