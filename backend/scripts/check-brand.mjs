/**
 * QA-0024: fail if retired brand tokens return in docs or seed/config.
 * Applied migrations are excluded (editing them changes Prisma checksums).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();
const banned = /VitaCare|VITA20|EXIR50|Exir Labs|فيتا كير/;
const roots = [
  'README.md',
  'docs',
  '.env.example',
  'prisma/schema.prisma',
  'prisma/seed',
  'prisma/seed-exir.cjs',
  'src/app.setup.ts',
  'src/modules/settings/settings.keys.ts',
];

function collect(path, out) {
  const info = statSync(path);
  if (info.isDirectory()) {
    for (const name of readdirSync(path)) {
      if (name === 'migrations' || name === 'node_modules') continue;
      collect(join(path, name), out);
    }
    return;
  }
  out.push(path);
}

const files = [];
for (const rel of roots) collect(join(root, rel), files);

let failed = false;
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  if (banned.test(text)) {
    console.error(`brand deny: ${relative(root, file)}`);
    failed = true;
  }
}

if (failed) process.exit(1);
console.log(`brand deny-list ok (${files.length} files)`);
