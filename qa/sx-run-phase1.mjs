/**
 * Run SX phase-1 scripts in sequence: auth → csrf → idor → uploads-fuzz
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appendSxLog } from './sx-lib.mjs';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const scripts = [
  ['sx-auth-matrix.mjs', 'auth-matrix.json'],
  ['sx-csrf-cors.mjs', 'csrf-cors.json'],
  ['sx-idor-sweep.mjs', 'security-matrix.json'],
  ['sx-uploads-fuzz.mjs', 'uploads-fuzz.json'],
];

function readSummary(file) {
  try {
    const j = JSON.parse(readFileSync(join(__dirname, 'evidence', 'sx', file), 'utf8'));
    if (j.summary) return j.summary;
    if (Array.isArray(j.checks)) {
      const s = { pass: 0, fail: 0, unresolved: 0, total: 0 };
      for (const c of j.checks) {
        const st = String(c.status || (c.pass ? 'PASS' : 'FAIL')).toUpperCase();
        if (st === 'PASS') s.pass += 1;
        else if (st === 'UNRESOLVED') s.unresolved += 1;
        else s.fail += 1;
        s.total += 1;
      }
      return s;
    }
    return null;
  } catch {
    return null;
  }
}

const rollup = [];

for (const [name, evidenceFile] of scripts) {
  console.log(`\n=== ${name} ===\n`);
  appendSxLog(`phase1 start ${name}`);
  const r = spawnSync(process.execPath, [join(__dirname, name)], {
    stdio: 'inherit',
    env: process.env,
  });
  const summary = readSummary(evidenceFile);
  rollup.push({ script: name, exit: r.status, summary });
  appendSxLog(`phase1 done ${name} exit=${r.status}`);
  if (r.status !== 0) {
    console.error(`${name} exited ${r.status}`);
  }
}

console.log('\n=== Phase-1 summary ===');
let pass = 0;
let fail = 0;
let unresolved = 0;
for (const row of rollup) {
  const s = row.summary;
  if (s) {
    pass += s.pass || 0;
    fail += s.fail || 0;
    unresolved += s.unresolved || 0;
  }
  console.log(
    `${row.script.padEnd(22)} exit=${row.exit}  P=${s?.pass ?? '?'} F=${s?.fail ?? '?'} U=${s?.unresolved ?? '?'}`,
  );
}
console.log(`TOTAL checks: pass=${pass} fail=${fail} unresolved=${unresolved}`);
appendSxLog(`phase1 rollup P=${pass} F=${fail} U=${unresolved}`);
process.exit(fail > 0 ? 1 : 0);