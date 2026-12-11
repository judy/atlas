// An app in a folder of a bigger repo (a monorepo's web/): the history holds only its own commits, with paths
// from its folder, and the turn hook finds its atlas from the app's folder and from the top of the repo.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const skill = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "skills", "atlas");
const env = { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "commit.gpgsign", GIT_CONFIG_VALUE_0: "false", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };

test("history of an app in a folder of a bigger repo: its own commits, with paths from its folder", (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-mono-"));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const git = (...a) => assert.equal(spawnSync("git", ["-C", repo, ...a], { env }).status, 0, `git ${a.join(" ")}`);
  const put = (f, text) => { fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true }); fs.writeFileSync(path.join(repo, f), text); };
  git("init", "-q");
  put("web/src/project.js", "export const project = 1;\n");
  put("web/src/order.js", "export const order = 1;\n");
  put("api/main.go", "package main\n");
  git("add", "."); git("commit", "-qm", "one");
  put("web/src/order.js", 'import { project } from "./project.js";\nexport const order = project;\n');
  git("commit", "-qam", "an order knows its project");
  put("api/main.go", "package main\n\nfunc main() {}\n");
  git("commit", "-qam", "api only");
  put("web/.atlas/model.json", JSON.stringify({ name: "m", root: { id: "w", kind: "world", name: "m", children: [{ id: "a", name: "A", paths: ["src/**"] }] } }));
  const out = path.join(repo, "web", ".atlas", "atlas.html");
  const r = spawnSync(process.execPath, [path.join(skill, "build.mjs"), path.join(repo, "web", ".atlas", "model.json"), "--out", out], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const d = JSON.parse(fs.readFileSync(out, "utf8").match(/const DATA=(.*?)<\/script>/s)[1].trim().replace(/;$/, ""));
  assert.deepEqual(d.history.commits.map((c) => c.s), ["one", "an order knows its project"]); // "api only" is not this app's
  assert.deepEqual(d.history.commits[0].files.map((f) => f.st).sort(), ["A", "A"]); // new files stay new with --relative
  const c = d.history.commits[1];
  assert.deepEqual(c.files.map((f) => f.p), ["src/order.js"]);
  assert.deepEqual(c.edges.add, [["f:src/order.js", "f:src/project.js"]]);
});

test("the turn hook finds the atlas through a symlinked path, and from the top of a monorepo", () => {
  const hook = path.join(skill, "turn-hook.mjs");
  const run = (repo, cwd, edit) => {
    const input = JSON.stringify({ cwd, session_id: "s1", prompt: "p" });
    assert.equal(spawnSync(process.execPath, [hook, "start"], { input, env }).status, 0);
    edit();
    assert.equal(spawnSync(process.execPath, [hook, "stop"], { input, env }).status, 0);
    const log = path.join(repo, ".git", "atlas", "turns.jsonl");
    return fs.existsSync(log) ? fs.readFileSync(log, "utf8").split("\n").filter(Boolean).length : 0;
  };
  const make = (modelDir) => {
    const repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "atlas-hook-")));
    spawnSync("git", ["-C", repo, "init", "-q"], { env });
    fs.mkdirSync(path.join(repo, "src"), { recursive: true }); fs.writeFileSync(path.join(repo, "src", "a.js"), "1\n");
    fs.mkdirSync(path.join(repo, modelDir, ".atlas"), { recursive: true });
    fs.writeFileSync(path.join(repo, modelDir, ".atlas", "model.json"), JSON.stringify({ name: "h", root: { id: "w", kind: "world", name: "h", children: [] } }));
    spawnSync("git", ["-C", repo, "add", "."], { env }); spawnSync("git", ["-C", repo, "commit", "-qm", "one"], { env });
    fs.mkdirSync(path.join(repo, ".git", "atlas")); fs.writeFileSync(path.join(repo, ".git", "atlas", "enabled"), ""); // as /atlas leaves it
    return repo;
  };
  const a = make("."), link = a + "-link"; fs.symlinkSync(a, link);
  assert.equal(run(a, path.join(link, "src"), () => fs.writeFileSync(path.join(a, "src", "a.js"), "22\n")), 1);
  const b = make("web");
  assert.equal(run(b, b, () => fs.writeFileSync(path.join(b, "src", "a.js"), "22\n")), 1);
  // the hook rebuilds the page in the background, so a folder can get a new file while it goes away
  for (const x of [link, a, b]) fs.rmSync(x, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});
