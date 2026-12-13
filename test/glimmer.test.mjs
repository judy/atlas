// Ember's Glimmer files (.gjs, .gts: a component with its <template>) are JavaScript, and an import without an
// extension reaches them.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const build = fileURLToPath(new URL("../skills/atlas/build.mjs", import.meta.url));

test(".gjs and .gts files are mapped, and imports reach them", (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-gjs-"));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const put = (f, text) => { fs.mkdirSync(path.join(repo, path.dirname(f)), { recursive: true }); fs.writeFileSync(path.join(repo, f), text); };
  put("app/components/card.gjs", 'import Badge from "./badge";\nimport { format } from "../lib/format";\n<template><Badge />{{format @x}}</template>\n');
  put("app/components/badge.gts", "<template>!</template>\n");
  put("app/lib/format.js", "export const format = (x) => x;\n");
  put("model.json", JSON.stringify({ name: "e", repo: ".", root: { id: "w", kind: "world", name: "e", children: [{ id: "a", name: "A", paths: ["app/**"] }] } }));
  execFileSync(process.execPath, [build, path.join(repo, "model.json"), "--no-history", "--out", path.join(repo, "atlas.html")], { encoding: "utf8" });
  const html = fs.readFileSync(path.join(repo, "atlas.html"), "utf8");
  const data = JSON.parse(html.split("const DATA=")[1].split("</script>")[0].trim().replace(/;$/, ""));
  const edges = data.edges.map((e) => `${e.s} -> ${e.t}`);
  assert.ok(edges.includes("f:app/components/card.gjs -> f:app/components/badge.gts"), edges.join("\n"));
  assert.ok(edges.includes("f:app/components/card.gjs -> f:app/lib/format.js"), edges.join("\n"));
});
