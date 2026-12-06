from pathlib import Path

p = Path(__file__).resolve().parents[1] / "storefront" / "e2e" / "realtime.spec.ts"
text = p.read_text(encoding="utf-8")

# Open newest-sorted listing so refreshed SSR also includes the new SKU.
text = text.replace(
    "await storePage.goto(`${STORE}/products`, { waitUntil: 'domcontentloaded', timeout: 60_000 });",
    "await storePage.goto(`${STORE}/products?sortBy=newest`, { waitUntil: 'domcontentloaded', timeout: 60_000 });",
)

old = """    const domMs = await waitForText(storePage, created.nameEn, 5_000);
    expect(domMs, `DOM latency for ${created.nameEn}`).not.toBeNull();
    expect(domMs!).toBeLessThanOrEqual(2000);"""

new = """    const tDom = Date.now();
    const domMs = await storePage
      .waitForFunction(
        (slug) => {
          const hrefHit = !!document.querySelector(`a[href*="/products/${slug}"]`);
          const textHit = (document.body?.innerText || '').includes(slug);
          return hrefHit || textHit;
        },
        created.slug,
        { timeout: 5_000 },
      )
      .then(() => Date.now() - tDom)
      .catch(() => null);
    expect(domMs, `DOM latency for ${created.slug}`).not.toBeNull();
    expect(domMs!).toBeLessThanOrEqual(2000);"""

if old not in text:
    raise SystemExit("create assertion anchor not found")
p.write_text(text.replace(old, new, 1), encoding="utf-8")
print("patched", p)
