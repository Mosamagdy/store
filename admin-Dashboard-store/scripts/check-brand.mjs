/**
 * QA-0024: fail if retired brand tokens appear in the admin README or app source.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();
const banned = /VitaCare|VITA20|EXIR50|Exir Labs|فيتا كير/;

function collect(path, out) {
  const info = statSync(path);
  if (info.isDirectory()) {
    for (const name of readdirSync(path)) {
      if (name === 'node_modules' || name === 'dist' || name === '.angular') continue;
      collect(join(path, name), out);
    }
    return;
  }
  if (path.endsWith('.spec.ts')) return;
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
