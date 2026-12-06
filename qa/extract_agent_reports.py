import json
import os

base = r"C:\Users\Abdo Mostafa\.cursor\projects\c-Users-Abdo-Mostafa-AppData-Local-Temp-NGL-Downloads-admin-Dashboard\agent-transcripts\c80c33a7-b640-45e2-bb28-ee952190e092\subagents"
outdir = r"qa-agent-outputs"
os.makedirs(outdir, exist_ok=True)
mapping = {
    "a12102cc-eee3-4b12-b254-c17ece769a96": "backend-security",
    "939e3878-ada3-4f58-b7af-31fc170b5a6b": "storefront",
    "78d31334-8357-434b-a69a-26ce579fadca": "admin",
    "5c01c161-1502-4be6-9cd4-9f38c1a41f80": "payments-idor",
    "4432a388-b05e-4920-817e-4dd3ea44cecf": "migrations",
}
for id_, name in mapping.items():
    path = os.path.join(base, id_ + ".jsonl")
    texts = []
    with open(path, "r", encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
            except Exception:
                continue
            msg = obj.get("message") or {}
            content = msg.get("content")
            if isinstance(content, list):
                for c in content:
                    if isinstance(c, dict) and c.get("type") == "text" and c.get("text"):
                        texts.append(c["text"])
            elif isinstance(content, str):
                texts.append(content)
    texts.sort(key=len, reverse=True)
    body = texts[0] if texts else ""
    out = os.path.join(outdir, name + ".md")
    with open(out, "w", encoding="utf-8") as f:
        f.write(body)
    print(name, "chars", len(body), "qa", body.count("### QA-"))
