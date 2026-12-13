// Builds a map of a small repo for the Ruby and Rails tests, and reads back its arrows and boxes.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const build = fileURLToPath(new URL("../skills/atlas/build.mjs", import.meta.url));
export const lines = (...l) => l.join("\n") + "\n";

// A model with one group for the given paths, and a datastore for the tables.
export const oneGroup = (paths = ["**"]) => ({ name: "t", root: { id: "w", kind: "world", name: "t", children: [
  { id: "a", name: "App", paths }, { id: "db", kind: "datastore", tables: true, name: "DB" }] } });

export function atlas(tree, model = oneGroup()) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-rb-"));
  for (const [f, text] of Object.entries(tree)) {
    fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true });
    fs.writeFileSync(path.join(repo, f), text);
  }
  fs.mkdirSync(path.join(repo, ".atlas"));
  fs.writeFileSync(path.join(repo, ".atlas", "model.json"), JSON.stringify(model));
  const r = spawnSync(process.execPath, [build, path.join(repo, ".atlas", "model.json"), "--no-history", "--out", path.join(repo, "out.html")], { encoding: "utf8" });
  const html = r.status === 0 ? fs.readFileSync(path.join(repo, "out.html"), "utf8") : "";
  fs.rmSync(repo, { recursive: true, force: true });
  assert.equal(r.status, 0, r.stderr);
  const data = JSON.parse(html.match(/const DATA=(.*?)<\/script>/s)[1].trim().replace(/;$/, ""));
  const strip = (x) => x.replace(/^f:/, "");
  const edges = new Set(data.edges.map((e) => `${strip(e.s)} -> ${strip(e.t)}`));
  // "a -> b [label]" for each label an arrow carries (an arrow can carry several, such as maps and SQL)
  const labelled = new Set(data.edges.flatMap((e) => e.l.map((l) => `${strip(e.s)} -> ${strip(e.t)} [${l}]`)));
  const node = (id) => data.nodes.find((n) => n.id === id || n.id === "f:" + id);
  // has("a -> b") or has("a -> b [label]"); no("a -> b") for an arrow with any label
  const has = (e) => assert.ok(edges.has(e) || labelled.has(e), `missing ${e}`);
  const no = (e) => assert.ok(!edges.has(e), `unexpected ${e}`);
  return { data, edges, labelled, node, has, no };
}
