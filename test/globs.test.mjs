// "**/" in a glob is any number of whole folders: "app/**/tag*" takes app/models/tag.ts but not
// app/jobs/fix_staged_users.ts, and an exclude of "**/test/**" does not take src/latest/x.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const build = fileURLToPath(new URL("../skills/atlas/build.mjs", import.meta.url));

test("**/ matches whole folders only, in paths and in exclude", (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-globs-"));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const files = ["app/tag.ts", "app/models/tag.ts", "app/jobs/fix_staged_users.ts", "src/latest/x.ts", "src/test/x.test.ts"];
  for (const f of files) { fs.mkdirSync(path.join(repo, path.dirname(f)), { recursive: true }); fs.writeFileSync(path.join(repo, f), "export const x = 1;\n"); }
  const model = { name: "g", repo: ".", exclude: ["**/test/**"], root: { id: "w", kind: "world", name: "g", children: [
    { id: "tags", name: "Tags", paths: ["app/**/tag*"] },
    { id: "rest", name: "Rest", paths: ["**"] },
  ] } };
  fs.writeFileSync(path.join(repo, "model.json"), JSON.stringify(model));
  execFileSync(process.execPath, [build, path.join(repo, "model.json"), "--no-history", "--out", path.join(repo, "atlas.html")], { encoding: "utf8" });
  const html = fs.readFileSync(path.join(repo, "atlas.html"), "utf8");
  const data = JSON.parse(html.split("const DATA=")[1].split("</script>")[0].trim().replace(/;$/, ""));
  const parent = (p) => data.nodes.find((n) => n.path === p && n.kind === "file")?.parent;
  assert.equal(parent("app/tag.ts"), "tags");
  assert.equal(parent("app/models/tag.ts"), "tags");
  assert.equal(parent("app/jobs/fix_staged_users.ts"), "rest");
  assert.equal(parent("src/latest/x.ts"), "rest"); // "latest" is not a folder named "test"
  assert.equal(parent("src/test/x.test.ts"), undefined); // excluded
});
