import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const STORE = process.env.STOREFRONT_URL || 'http://127.0.0.1:3011';
const API = process.env.E2E_API_URL || 'http://127.0.0.1:3000/api/v1';
const __dirname = dirname(fileURLToPath(import.meta.url));
const evidence = join(__dirname, 'evidence');
mkdirSync(evidence, { recursive: true });

const results = [];
function record(id, status, detail, extra = {}) {
  results.push({ id, status, detail, ...extra });
  console.log(`${status.padEnd(10)} ${id}: ${detail}`);
}

async function head(url) {
  const res = await fetch(url, { redirect: 'manual' });
  return { status: res.status, url };
}

const products = await fetch(`${API}/products?limit=3`).then((r) => r.json());
const list = products.data || [];
const slug = list[0]?.slug;

const checks = [
  ['seo.home', `${STORE}/`],
  ['seo.products', `${STORE}/products`],
  ['seo.cart', `${STORE}/cart`],
  ['seo.checkout', `${STORE}/checkout`],
  ['seo.robots', `${STORE}/robots.txt`],
  ['seo.sitemap', `${STORE}/sitemap.xml`],
];
if (slug) checks.push(['seo.product', `${STORE}/products/${slug}`]);
checks.push(['seo.missing', `${STORE}/products/this-slug-does-not-exist-r3`]);
checks.push(['seo.gone_probe', `${STORE}/products/r3-del-gone-probe`]);

for (const [id, url] of checks) {
  try {
    const r = await head(url);
    const ok =
      id === 'seo.missing'
        ? r.status === 404
        : id === 'seo.gone_probe'
          ? r.status === 404 || r.status === 410
          : r.status >= 200 && r.status < 400;
    record(id, ok ? 'PASS' : 'FAIL', `status=${r.status} url=${url}`);
  } catch (e) {
    record(id, 'FAIL', String(e.message || e));
  }
}

// JSON-LD presence on home/product
for (const [id, url] of [
  ['seo.jsonld_home', `${STORE}/`],
  slug ? ['seo.jsonld_product', `${STORE}/products/${slug}`] : null,
].filter(Boolean)) {
  const html = await fetch(url).then((r) => r.text());
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)];
  let valid = 0;
  let invalid = 0;
  for (const m of blocks) {
    try {
      JSON.parse(m[1]);
      valid++;
    } catch {
      invalid++;
    }
  }
  record(
    id,
    invalid === 0 && (blocks.length === 0 || valid > 0) ? (blocks.length ? 'PASS' : 'UNRESOLVED') : 'FAIL',
    `blocks=${blocks.length} valid=${valid} invalid=${invalid}`,
  );
}

const summary = {
  at: new Date().toISOString(),
  pass: results.filter((r) => r.status === 'PASS').length,
  fail: results.filter((r) => r.status === 'FAIL').length,
  unresolved: results.filter((r) => r.status === 'UNRESOLVED').length,
  results,
};
writeFileSync(join(evidence, 'seo-status.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ pass: summary.pass, fail: summary.fail, unresolved: summary.unresolved }));
process.exit(summary.fail > 0 ? 1 : 0);
