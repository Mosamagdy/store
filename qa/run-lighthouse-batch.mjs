#!/usr/bin/env node
/**
 * Mobile Lighthouse batch runner. Median of N runs; optional unthrottled run.
 * Usage:
 *   node qa/run-lighthouse-batch.mjs --url http://127.0.0.1:3011/ --out qa/evidence/perf/home --runs 5
 *   node qa/run-lighthouse-batch.mjs --url http://127.0.0.1:3011/ --out qa/evidence/perf/home --runs 1 --no-cpu-throttle
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  return fallback;
}
function has(flag) {
  return process.argv.includes(`--${flag}`);
}

const url = arg('url', 'http://127.0.0.1:3011/');
const outBase = arg('out', 'qa/evidence/perf/run');
const runs = Number(arg('runs', '5'));
const noCpu = has('no-cpu-throttle');
const chromePath =
  process.env.CHROME_PATH ||
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

fs.mkdirSync(path.dirname(path.resolve(outBase)), { recursive: true });

const results = [];
for (let i = 1; i <= runs; i++) {
  const outPath = path.resolve(`${outBase}-${noCpu ? 'nothrottle' : 'm'}-${i}.json`);
  const args = [
    '--yes',
    'lighthouse',
    url,
    '--only-categories=performance',
    '--form-factor=mobile',
    '--output=json',
    `--output-path=${outPath}`,
    '--quiet',
    '--chrome-flags=--headless=new --no-sandbox --disable-gpu',
  ];
  if (fs.existsSync(chromePath)) {
    args.push(`--chrome-path=${chromePath}`);
  }
  if (noCpu) {
    args.push('--throttling-method=devtools');
    args.push('--throttling.cpuSlowdownMultiplier=1');
    args.push('--throttling.rttMs=150');
    args.push('--throttling.throughputKbps=1638.4');
    args.push('--throttling.requestLatencyMs=0');
    args.push('--throttling.downloadThroughputKbps=0');
    args.push('--throttling.uploadThroughputKbps=0');
  }
  // Quote paths/flags for Windows cmd so spaces don't become extra URLs.
  const quotedArgs = args.map((a) => {
    if (a.startsWith('--chrome-flags=') || a.startsWith('--chrome-path=') || a.startsWith('--output-path=')) {
      const eq = a.indexOf('=');
      return `${a.slice(0, eq + 1)}"${a.slice(eq + 1)}"`;
    }
    return a;
  });
  console.error(`LH ${i}/${runs} ${noCpu ? '(CPU×1)' : '(mobile)'} → ${outPath}`);
  try {
    execFileSync('npx', quotedArgs, {
      stdio: 'inherit',
      shell: true,
      env: process.env,
      windowsHide: true,
    });
  } catch (err) {
    console.error('Lighthouse failed', err?.status ?? err);
    process.exit(err?.status || 1);
  }
  const j = JSON.parse(fs.readFileSync(outPath, 'utf8'));
  const audits = j.audits || {};
  const row = {
    run: i,
    perf: j.categories?.performance?.score ?? null,
    lcp: audits['largest-contentful-paint']?.numericValue ?? null,
    tbt: audits['total-blocking-time']?.numericValue ?? null,
    cls: audits['cumulative-layout-shift']?.numericValue ?? null,
    fcp: audits['first-contentful-paint']?.numericValue ?? null,
    si: audits['speed-index']?.numericValue ?? null,
    tti: audits['interactive']?.numericValue ?? null,
  };
  results.push(row);
  console.error(JSON.stringify(row));
}

function median(nums) {
  const a = [...nums].filter((n) => typeof n === 'number').sort((x, y) => x - y);
  if (!a.length) return null;
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}

const summary = {
  url,
  noCpuThrottle: noCpu,
  runs: results,
  median: {
    perf: median(results.map((r) => r.perf)),
    lcp: median(results.map((r) => r.lcp)),
    tbt: median(results.map((r) => r.tbt)),
    cls: median(results.map((r) => r.cls)),
    fcp: median(results.map((r) => r.fcp)),
    si: median(results.map((r) => r.si)),
    tti: median(results.map((r) => r.tti)),
  },
};

const summaryPath = path.resolve(`${outBase}-summary.json`);
fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
console.error(`Wrote ${summaryPath}`);
