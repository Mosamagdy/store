/**
 * FIN Task 2 — refuse obvious test stubs in production bundles.
 * Exit 1 if patterns found in storefront .next or admin dist.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const evidenceDir = join(root, 'qa', 'evidence');
mkdirSync(evidenceDir, { recursive: true });

const PATTERNS = [
  /PAYMENT_PROVIDER["']?\s*[:=]\s*["']mock["']/i,
  /egy_sk_test_/i,
  /egy_pk_test_/i,
  /NEXT_PUBLIC_USE_MOCKS["']?\s*[:=]\s*["']true["']/i,
  /paymob-stub/i,
  /ADMIN_ALLOW_LOOPBACK_API["']?\s*[:=]\s*["']1["']/,
];

const TARGETS = [
  join(root, 'storefront', '.next'),
  join(root, 'admin-Dashboard-store', 'dist'),
];

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    let st;
    try {
      st = statSync(p);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      if (name === 'cache' || name === 'node_modules') continue;
      walk(p, out);
    } else if (/\.(js|mjs|css|html|json)$/i.test(name) && st.size < 5_000_000) {
      out.push(p);
    }
  }
  return out;
}

const hits = [];
for (const target of TARGETS) {
  const files = walk(target);
  for (const file of files) {
    let text;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    for (const re of PATTERNS) {
      if (re.test(text)) {
        hits.push({ file: file.replace(root, ''), pattern: String(re) });
      }
    }
  }
}

const report = {
  at: new Date().toISOString(),
  targets: TARGETS.map((t) => ({ path: t, exists: existsSync(t) })),
  hits,
  status: hits.length === 0 ? 'PASS' : 'FAIL',
};
writeFileSync(join(evidenceDir, 'fin-task2-bundle-grep.json'), JSON.stringify(report, null, 2));
console.log(report.status, 'hits=', hits.length);
if (hits.length) {
  console.log(hits.slice(0, 20));
  process.exit(1);
}
