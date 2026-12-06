/**
 * QA-0024: fail if retired brand tokens appear in the storefront source or README.
 * Tests may name the tokens only to assert they stay out of product code.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();
const banned = /VitaCare|VITA20|EXIR50|فيتا كير/;

function collect(path, out) {
  const info = statSync(path);
  if (info.isDirectory()) {
    for (const name of readdirSync(path)) {
      if (name === 'node_modules' || name === '.next') continue;
      collect(join(path, name), out);
    }
    return;
  }
  if (path.endsWith('.test.mjs') || path.endsWith('.spec.ts') || path.endsWith('.spec.tsx')) return;
  out.push(path);
}

const files = [];
collect(join(root, 'README.md'), files);
collect(join(root, 'src'), files);

let failed = false;
for (const file of files) {
  if (banned.test(readFileSync(file, 'utf8'))) {
    console.error(`brand deny: ${relative(root, file)}`);
    failed = true;
  }
}

if (failed) process.exit(1);
console.log(`brand deny-list ok (${files.length} files)`);
