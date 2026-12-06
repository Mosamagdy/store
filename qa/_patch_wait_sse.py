from pathlib import Path

p = Path(__file__).resolve().parents[1] / "storefront" / "e2e" / "realtime.spec.ts"
text = p.read_text(encoding="utf-8")

needle = "await storePage.goto(`${STORE}/products?sortBy=newest`, { waitUntil: 'domcontentloaded', timeout: 60_000 });"
insert = """await storePage.goto(`${STORE}/products?sortBy=newest`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    // PF-0002 defers EventSource up to 2.5s — wait until catalog stream is open.
    await storePage.waitForFunction(
      () =>
        performance
          .getEntriesByType('resource')
          .some((r) => String((r as PerformanceResourceTiming).name).includes('/stream/catalog')),
      { timeout: 10_000 },
    ).catch(async () => {
      await storePage.waitForTimeout(3000);
    });"""

if "stream/catalog" in text:
    print("already patched")
else:
    if needle not in text:
        raise SystemExit("goto needle missing")
    text = text.replace(needle, insert)
    p.write_text(text, encoding="utf-8")
    print("patched wait-for-SSE")
