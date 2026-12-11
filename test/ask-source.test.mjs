// source.json (the code "Ask Claude" reads) stays within --source-kb, counted in real JSON bytes. Full files
// take at most half of it, outlines fill the rest, and the files past the limit are only counted.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const build = fileURLToPath(new URL("../skills/atlas/build.mjs", import.meta.url));

test("source.json stays within --source-kb, with full files in at most half of it", (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-source-"));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  fs.mkdirSync(path.join(repo, "src"));
  // 40 files of about 1 KB each, with "é" and quotes that JSON escapes or UTF-8 makes longer
  for (let i = 0; i < 40; i++) {
    const body = Array.from({ length: 12 }, (_, k) => `export function f${k}() { return "é\\"${"x".repeat(50)}"; }`).join("\n");
    fs.writeFileSync(path.join(repo, "src", `m${i}.js`), (i ? `import { f0 } from "./m${i - 1}.js";\n` : "") + body + "\n");
  }
  fs.writeFileSync(path.join(repo, "model.json"), JSON.stringify({ name: "s", repo: ".", root: { id: "w", kind: "world", name: "s", children: [{ id: "a", name: "A", paths: ["src/**"] }] } }));
  const log = execFileSync(process.execPath, [build, path.join(repo, "model.json"), "--no-history", "--source-kb", "16", "--out", path.join(repo, "atlas.html")], { encoding: "utf8" });
  const raw = fs.readFileSync(path.join(repo, "source.json"));
  assert.ok(raw.length <= 16 * 1024, `source.json is ${raw.length} bytes`);
  const files = Object.entries(JSON.parse(raw));
  const fullBytes = files.filter(([, v]) => v.t).reduce((a, [k, v]) => a + Buffer.byteLength(JSON.stringify(k)) + Buffer.byteLength(JSON.stringify(v.t)), 0);
  assert.ok(fullBytes <= 8 * 1024, `full files take ${fullBytes} bytes`);
  const full = files.filter(([, v]) => v.t).length, outl = files.filter(([, v]) => v.o).length, left = 40 - files.length;
  assert.ok(full > 0 && outl > 0 && left > 0, JSON.stringify({ full, outl, left }));
  assert.match(log, new RegExp(`source for Ask: ${full} files in full, ${outl} as outlines, ${left} left out \\(over --source-kb\\)`));
});
