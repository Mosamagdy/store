/**
 * QA-0033: Fail the production gate if first-load JS exceeds the budget.
 * Next 16 App Router may omit app-build-manifest / route-bundle-stats;
 * fall back to build-manifest rootMainFiles + largest static chunks.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const MAX_FIRST_LOAD_BYTES = 1024 * 1024;
const MAX_SINGLE_CHUNK_BYTES = 1024 * 1024;
const nextDir = join(process.cwd(), '.next');
const statsPath = join(nextDir, 'diagnostics', 'route-bundle-stats.json');
const appManifestPath = join(nextDir, 'app-build-manifest.json');
const buildManifestPath = join(nextDir, 'build-manifest.json');
const chunksDir = join(nextDir, 'static', 'chunks');

function fileBytes(relOrAbs) {
  const abs = relOrAbs.startsWith(nextDir) ? relOrAbs : join(nextDir, relOrAbs);
  if (!existsSync(abs)) return 0;
  return statSync(abs).size;
}

function rowsFromRouteStats() {
  if (!existsSync(statsPath)) return null;
  const rows = JSON.parse(readFileSync(statsPath, 'utf8'));
  return Array.isArray(rows) ? rows : null;
}

function rowsFromAppManifest() {
  if (!existsSync(appManifestPath)) return null;
  const manifest = JSON.parse(readFileSync(appManifestPath, 'utf8'));
  const pages = manifest.pages && typeof manifest.pages === 'object' ? manifest.pages : manifest;
  const rows = [];
  for (const [route, files] of Object.entries(pages)) {
    if (!Array.isArray(files)) continue;
    let bytes = 0;
    for (const file of files) {
      if (typeof file !== 'string' || !file.endsWith('.js')) continue;
      bytes += fileBytes(file);
    }
    rows.push({ route, firstLoadUncompressedJsBytes: bytes });
  }
  return rows.length ? rows : null;
}

function rowsFromBuildManifest() {
  if (!existsSync(buildManifestPath)) return null;
  const manifest = JSON.parse(readFileSync(buildManifestPath, 'utf8'));
  const shared = [
    ...(manifest.polyfillFiles || []),
    ...(manifest.rootMainFiles || []),
  ].filter((f) => typeof f === 'string' && f.endsWith('.js'));
  let sharedBytes = 0;
  for (const file of shared) sharedBytes += fileBytes(file);

  const rows = [
    { route: '(shared rootMain+polyfill)', firstLoadUncompressedJsBytes: sharedBytes },
  ];

  if (existsSync(chunksDir)) {
    for (const name of readdirSync(chunksDir)) {
      if (!name.endsWith('.js')) continue;
      const bytes = fileBytes(join(chunksDir, name));
      rows.push({ route: `static/chunks/${name}`, firstLoadUncompressedJsBytes: bytes });
    }
  }
  return rows;
}

if (
  !existsSync(statsPath) &&
  !existsSync(appManifestPath) &&
  !existsSync(buildManifestPath)
) {
  console.error('Missing Next build output. Run npm run build first.');
  process.exit(1);
}

const rows =
  rowsFromRouteStats() || rowsFromAppManifest() || rowsFromBuildManifest() || [];

if (!rows.length) {
  console.error('No bundle rows found in Next build output.');
  process.exit(1);
}

let failed = false;
const ranked = [...rows].sort(
  (a, b) => b.firstLoadUncompressedJsBytes - a.firstLoadUncompressedJsBytes,
);

const shared = ranked.find((r) => String(r.route).includes('shared'));
if (shared && shared.firstLoadUncompressedJsBytes > MAX_FIRST_LOAD_BYTES) {
  console.error(
    `Shared first-load exceeds budget: ${(shared.firstLoadUncompressedJsBytes / 1024).toFixed(1)} kB`,
  );
  failed = true;
}

for (const row of ranked.slice(0, 15)) {
  const bytes = Number(row.firstLoadUncompressedJsBytes ?? 0);
  console.log(`${(bytes / 1024).toFixed(1)} kB\t${row.route}`);
  if (
    String(row.route).includes('static/chunks/') &&
    bytes > MAX_SINGLE_CHUNK_BYTES
  ) {
    console.error(`Chunk budget exceeded: ${row.route}`);
    failed = true;
  }
  if (
    !String(row.route).includes('static/chunks/') &&
    bytes > MAX_FIRST_LOAD_BYTES
  ) {
    console.error(`Budget exceeded: ${row.route}`);
    failed = true;
  }
}

const worst = ranked[0];
console.log(
  `worst ${worst.route} ${(worst.firstLoadUncompressedJsBytes / 1024).toFixed(1)} kB / budget ${(MAX_FIRST_LOAD_BYTES / 1024).toFixed(0)} kB`,
);
if (failed) process.exit(1);
