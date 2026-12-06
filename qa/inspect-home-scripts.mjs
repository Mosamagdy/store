import fs from 'node:fs';
import http from 'node:http';

function get(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    }).on('error', reject);
  });
}

const h = await get('http://127.0.0.1:3011/');
const scripts = [...h.matchAll(/src="(\/_next\/[^"]+)"/g)].map((m) => m[1]);
console.log(scripts.slice(0, 25).join('\n'));
console.log('---');
console.log({
  turbopack: h.includes('turbopack'),
  devtools: h.includes('devtools'),
  webpack: h.includes('webpack-'),
  len: h.length,
});
