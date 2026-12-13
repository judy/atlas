// The turn hook snapshots the working tree through a copy of the real index. A same-size edit in the same second
// as the last index write must still count as a change (git's "racy clean" check needs the index's own mtime).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const hook = fileURLToPath(new URL("../skills/atlas/turn-hook.mjs", import.meta.url));
const env = { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "commit.gpgsign", GIT_CONFIG_VALUE_0: "false", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };

test("a same-size edit in the same second as the last index write is recorded", (t) => {
  const repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "atlas-racy-")));
  // the hook rebuilds the page in the background, so the folder can get a new file while it goes away
  t.after(() => fs.rmSync(repo, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  const git = (...a) => spawnSync("git", ["-C", repo, ...a], { env, encoding: "utf8" });
  const file = path.join(repo, "a.js"), index = path.join(repo, ".git", "index");
  const then = new Date(Math.floor(Date.now() / 1000) * 1000 - 60_000); // one whole second, a minute ago
  git("init", "-q");
  fs.mkdirSync(path.join(repo, ".atlas"));
  fs.writeFileSync(path.join(repo, ".atlas", "model.json"), JSON.stringify({ name: "r", root: { id: "w", kind: "world", name: "r", children: [] } }));
  fs.writeFileSync(file, "1\n"); fs.utimesSync(file, then, then);
  git("add", "."); git("commit", "-qm", "one");
  fs.mkdirSync(path.join(repo, ".git", "atlas")); fs.writeFileSync(path.join(repo, ".git", "atlas", "enabled"), ""); // as /atlas leaves it
  fs.utimesSync(index, then, then); // the index and the file were written in the same second

  const input = JSON.stringify({ cwd: repo, session_id: "s1", prompt: "edit a.js" });
  assert.equal(spawnSync(process.execPath, [hook, "start"], { input, env }).status, 0);
  fs.writeFileSync(file, "2\n"); fs.utimesSync(file, then, then); // same size, same second
  assert.equal(spawnSync(process.execPath, [hook, "stop"], { input, env }).status, 0);

  const log = path.join(repo, ".git", "atlas", "turns.jsonl");
  assert.ok(fs.existsSync(log), "the turn was not recorded");
  const [turn] = fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.match(git("diff", "--stat", turn.a, turn.b).stdout, /a\.js/);
});
