from pathlib import Path
import re

p = Path(__file__).resolve().parents[1] / "storefront" / "e2e" / "realtime.spec.ts"
text = p.read_text(encoding="utf-8")

# Replace the broken Performance API wait with a fixed idle wait (PF-0002 = 2.5s).
pattern = re.compile(
    r"await storePage\.goto\(`\$\{STORE\}/products\?sortBy=newest`, \{ waitUntil: 'domcontentloaded', timeout: 60_000 \}\);\s*"
    r"// PF-0002[\s\S]*?\.catch\(async \(\) => \{\s*await storePage\.waitForTimeout\(3000\);\s*\}\);",
    re.M,
)
replacement = (
    "await storePage.goto(`${STORE}/products?sortBy=newest`, { waitUntil: 'domcontentloaded', timeout: 60_000 });\n"
    "    // PF-0002 defers EventSource up to 2.5s — give it time before mutating.\n"
    "    await storePage.waitForTimeout(3000);"
)
new, n = pattern.subn(replacement, text)
if n == 0:
    # also replace any remaining performance wait blocks
    if "getEntriesByType('resource')" in text:
        raise SystemExit("pattern not matched but performance wait still present")
    print("no performance wait found; ensuring 3s sleep after first goto")
    if "await storePage.waitForTimeout(3000);" not in text:
        new = text.replace(
            "await storePage.goto(`${STORE}/products?sortBy=newest`, { waitUntil: 'domcontentloaded', timeout: 60_000 });",
            "await storePage.goto(`${STORE}/products?sortBy=newest`, { waitUntil: 'domcontentloaded', timeout: 60_000 });\n"
            "    await storePage.waitForTimeout(3000);",
            1,
        )
    else:
        new = text
else:
    print(f"replaced {n} wait blocks")
p.write_text(new, encoding="utf-8")
