#!/usr/bin/env node
/**
 * FIN-0007: run mobile LH ×5 median + 1 CPU×1 per route; write fin-task7-summary.json
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(root, '..');
const evidenceDir = path.join(root, 'evidence', 'lighthouse');

const ROUTES = [
  { key: 'home', url: 'http://127.0.0.1:3011/' },
  { key: 'category', url: 'http://127.0.0.1:3011/categories/skincare' },
  { key: 'product', url: 'http://127.0.0.1:3011/products/r3-product-10' },
  { key: 'cart', url: 'http://127.0.0.1:3011/cart' },
  { key: 'checkout', url: 'http://127.0.0.1:3011/checkout' },
];

const TARGETS = {
  perf: 0.85,
  lcp: 2500,
  tbt: 300,
  cls: 0.1,
  js: 150_000,
};

function median(nums) {
  const a = [...nums].filter((n) => typeof n === 'number').sort((x, y) => x - y);
  if (!a.length) return null;
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}

function runBatch(url, outBase, runs, noCpu) {
  const args = [
    path.join(root, 'run-lighthouse-batch.mjs'),
    '--url',
    url,
    '--out',
    outBase,
    '--runs',
    String(runs),
  ];
  if (noCpu) args.push('--no-cpu-throttle');
  execFileSync('node', args, { stdio: 'inherit', cwd: repoRoot, shell: false });
}

function metricsFromLh(json) {
  const audits = json.audits || {};
  const script = audits['network-requests']?.details?.items?.filter(
    (i) => i.resourceType === 'Script' || i.mimeType?.includes('javascript')
  );
  const jsXfer = script?.reduce((s, i) => s + (i.transferSize || 0), 0) ?? null;
  let lcpNode =
    audits['largest-contentful-paint-element']?.details?.items?.[0]?.node?.nodeLabel ||
  audits['lcp-breakdown-insight']?.details?.items?.find((x) => x.type === 'node')?.nodeLabel ||
    null;
  const longTasks = audits['long-tasks']?.details?.items?.length ?? 0;
  return {
    perf: json.categories?.performance?.score ?? null,
    lcp: audits['largest-contentful-paint']?.numericValue ?? null,
    tbt: audits['total-blocking-time']?.numericValue ?? null,
    cls: audits['cumulative-layout-shift']?.numericValue ?? null,
    js: jsXfer,
    lcpNode,
    longTasks,
  };
}

function verdict(metric, value) {
  if (value == null) return 'UNRESOLVED';
  const t = TARGETS[metric];
  if (metric === 'perf') return value >= t ? 'PASS' : 'FAIL';
  if (metric === 'js') return value < t ? 'PASS' : 'FAIL';
  return value < t ? 'PASS' : 'FAIL';
}

function loadSummary(outBase) {
  const p = path.resolve(`${outBase}-summary.json`);
  if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
  return null;
}

fs.mkdirSync(evidenceDir, { recursive: true });

for (const r of ROUTES) {
  const outBase = path.join(evidenceDir, `fin0007-final-${r.key}`).replace(/\\/g, '/');
  console.error(`\n=== ${r.key} mobile ×5 ===`);
  runBatch(r.url, `qa/evidence/lighthouse/fin0007-final-${r.key}`, 5, false);
  console.error(`=== ${r.key} CPU×1 ===`);
  runBatch(r.url, `qa/evidence/lighthouse/fin0007-final-${r.key}-nothrottle`, 1, true);
}

// Baseline R4 / pre-PF session medians from PERF_LOG
const before = {
  home: { perf: 0.54, lcp: 5018, tbt: 1770, cls: 0, js: 240000, source: 'R4 lh-home-median' },
};

const pfGate = {};
for (const r of ROUTES) {
  const sPath = path.join(root, 'evidence', 'perf', `pf0008-${r.key}-summary.json`);
  if (fs.existsSync(sPath)) {
    pfGate[r.key] = JSON.parse(fs.readFileSync(sPath, 'utf8')).median;
  }
}

const report = {
  task: 'FIN-0007',
  branch: 'full-test',
  harness: { api: 'http://127.0.0.1:3000', storefront: 'http://127.0.0.1:3011' },
  method: 'Mobile Lighthouse ×5 median + 1 CPU×1 unthrottled; production next build --webpack; STOREFRONT_ALLOW_LOOPBACK_API=1',
  targets: TARGETS,
  before,
  pfGateAfterPF0008: pfGate,
  attemptedFix: {
    description: 'Hero H1-first DOM + demote hero image lazy load (re-PF-0001 LCP pattern)',
    result: 'REVERTED — LCP still hero img; home median LCP ~4306ms vs ~4271ms baseline',
    evidence: [
      'qa/evidence/lighthouse/fin0007-after-home-summary.json',
      'qa/evidence/lighthouse/fin0007-after-home-m-3.json (lcp-breakdown-insight)',
    ],
  },
  routes: {},
  overallVerdict: 'FAIL',
};

for (const r of ROUTES) {
  const mob = loadSummary(path.join(evidenceDir, `fin0007-final-${r.key}`));
  const nth = loadSummary(path.join(evidenceDir, `fin0007-final-${r.key}-nothrottle`));
  const med = mob?.median ?? {};
  const repRun = mob?.runs?.[Math.floor((mob?.runs?.length || 1) / 2) - 1] ?? mob?.runs?.[0];
  const repFile = path.join(evidenceDir, `fin0007-final-${r.key}-m-${repRun?.run ?? 3}.json`);
  let extra = {};
  if (fs.existsSync(repFile)) {
    extra = metricsFromLh(JSON.parse(fs.readFileSync(repFile, 'utf8')));
  }
  const row = {
    url: r.url,
    mobileMedian: {
      perf: med.perf,
      lcp: med.lcp,
      tbt: med.tbt,
      cls: med.cls,
      js: extra.js,
      lcpNode: extra.lcpNode,
      longTasks: extra.longTasks,
    },
    cpuX1: nth?.median ?? nth?.runs?.[0] ?? null,
    verdict: {},
    evidence: {
      mobile: `qa/evidence/lighthouse/fin0007-final-${r.key}-summary.json`,
      rawPrefix: `qa/evidence/lighthouse/fin0007-final-${r.key}-m-*.json`,
      nothrottle: `qa/evidence/lighthouse/fin0007-final-${r.key}-nothrottle-summary.json`,
    },
  };
  for (const m of ['perf', 'lcp', 'tbt', 'cls', 'js']) {
    const val = m === 'js' ? row.mobileMedian.js : row.mobileMedian[m];
    row.verdict[m] = verdict(m, val);
  }
  row.verdict.overall =
    Object.entries(row.verdict).every(([k, v]) => k === 'overall' || v === 'PASS')
      ? 'PASS'
      : Object.values(row.verdict).some((v) => v === 'UNRESOLVED')
        ? 'UNRESOLVED'
        : 'FAIL';
  report.routes[r.key] = row;
}

const allPass = Object.values(report.routes).every((r) => r.verdict.overall === 'PASS');
report.overallVerdict = allPass ? 'PASS' : 'FAIL';

const out = path.join(evidenceDir, 'fin-task7-summary.json');
fs.writeFileSync(out, JSON.stringify(report, null, 2));
console.log('Wrote', out);
console.log(JSON.stringify(report, null, 2));