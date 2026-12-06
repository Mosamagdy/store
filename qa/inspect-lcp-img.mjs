import http from 'node:http';

const h = await new Promise((resolve, reject) => {
  http.get('http://127.0.0.1:3011/', (res) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  }).on('error', reject);
});

const preloads = [...h.matchAll(/<link[^>]+rel="preload"[^>]*>/gi)].map((m) => m[0]);
console.log('PRELOADS', preloads.length);
for (const p of preloads) console.log(p.replace(/&amp;/g, '&'));

const imgs = [...h.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
for (const img of imgs.slice(0, 8)) {
  const alt = (img.match(/alt="([^"]*)"/) || [])[1];
  const sizes = (img.match(/sizes="([^"]*)"/) || [])[1];
  const src = (img.match(/src="([^"]*)"/) || [])[1];
  const pri = /fetchpriority="high"/i.test(img);
  const loading = (img.match(/loading="([^"]*)"/) || [])[1];
  console.log({ alt: alt?.slice(0, 40), sizes, src: src?.slice(0, 120), pri, loading });
}

const j = JSON.parse(
  await import('node:fs').then((fs) =>
    fs.readFileSync('qa/evidence/perf/gate-home-nothrottle.json', 'utf8'),
  ),
);
const br = j.audits['lcp-breakdown-insight']?.details?.items?.[0]?.items;
const node = j.audits['lcp-breakdown-insight']?.details?.items?.[1];
console.log('LCP breakdown', br);
console.log('LCP node', node?.selector, node?.nodeLabel, node?.boundingRect);
const net = (j.audits['network-requests']?.details?.items || [])
  .filter((x) => /luxury_beauty|image\?url/.test(x.url || ''))
  .map((x) => ({
    url: x.url.slice(0, 100),
    transfer: x.transferSize,
    start: x.networkRequestTime,
    end: x.networkEndTime,
  }));
console.log('image network', net);
