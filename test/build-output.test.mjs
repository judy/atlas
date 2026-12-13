// The build log: files with no summary are all listed in a small repo and only the 40 most connected in a big one,
// --summary counts an arrow to a table under the table's datastore, and a "tables" entry with no table is a warning.
// An outside service is used when the code has its host in an http(s) or ws(s) URL.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const build = fileURLToPath(new URL("../skills/atlas/build.mjs", import.meta.url));

function run(t, files, model, extra = []) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-out-"));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.join(repo, path.dirname(f)), { recursive: true }); fs.writeFileSync(path.join(repo, f), text); }
  fs.writeFileSync(path.join(repo, "model.json"), JSON.stringify({ name: "o", repo: ".", ...model }));
  return execFileSync(process.execPath, [build, path.join(repo, "model.json"), "--no-history", "--out", path.join(repo, "atlas.html"), ...extra], { encoding: "utf8" });
}
const one = { root: { id: "w", kind: "world", name: "o", children: [{ id: "a", name: "A", paths: ["src/**"] }] } };
const listed = (log) => log.split("no summary")[1].split("\n").slice(1).filter((l) => l.startsWith("  ")).length;

test("a small repo lists every file with no summary", (t) => {
  const log = run(t, Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`src/f${i}.js`, "export const x = 1;\n"])), one);
  assert.match(log, /no summary \(add to "notes"\): 50\n/);
  assert.equal(listed(log), 50);
});

test("a big repo lists only the 40 most connected files with no summary", (t) => {
  const files = Object.fromEntries(Array.from({ length: 160 }, (_, i) => [`src/f${i}.js`, "export const x = 1;\n"]));
  files["src/hub.js"] = "export const hub = 1;\n";
  for (let i = 0; i < 5; i++) files[`src/f${i}.js`] = 'import { hub } from "./hub.js";\nexport const x = hub;\n';
  const log = run(t, files, one);
  assert.match(log, /no summary \(add to "notes"\): 161, the 40 most connected:\n {2}src\/hub\.js\n/);
  assert.equal(listed(log), 40);
});

test("a Rails file with only a line from conventions is listed with it, until it has a note", (t) => {
  const files = { "src/app/models/user.rb": "class User < ApplicationRecord\nend\n", "src/app/helpers/x_helper.rb": "module XHelper\n  def x = User.first\nend\n",
    "src/app/models/post.rb": "# One post.\nclass Post < ApplicationRecord\nend\n", "db/schema.rb": 'ActiveRecord::Schema.define do\n  create_table "users" do |t|\n  end\nend\n' };
  const list = (log) => (log.split("only a line from conventions (a note replaces it): ")[1] || "").split("\n").slice(0, 3);
  assert.deepEqual(list(run(t, files, { ...one, root: { ...one.root, children: [...one.root.children, { id: "db", kind: "datastore", tables: true, name: "DB", paths: ["db/**"] }] } })),
    ["3", "  src/app/models/user.rb: Model for the users table", "  src/app/helpers/x_helper.rb: Helpers: x"]); // the most connected first
  assert.deepEqual(list(run(t, files, { ...one, notes: { "models/user.rb": "A person who signs in." } })).slice(0, 2), ["1", "  src/app/helpers/x_helper.rb: Helpers: x"]);
  const log = run(t, Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`src/app/helpers/h${i}_helper.rb`, `module H${i}Helper\n  def h${i}; end\nend\n`])), one);
  assert.match(log, /\(a note replaces it\): 50, the 40 most connected:\n(?: {2}\S+: Helpers: h\d+\n){40}(?! )/);
});

test("--summary counts an arrow to a table under its datastore", (t) => {
  const log = run(t, {
    "src/users.js": 'export const all = (db) => db.from("users").select();\n',
    "db/schema.sql": "CREATE TABLE users (id bigint PRIMARY KEY);\n",
  }, { root: { id: "w", kind: "world", name: "o", children: [
    { id: "a", name: "A", paths: ["src/**"] },
    { id: "db", kind: "datastore", tables: true, name: "DB", paths: ["db/**"] },
  ] } }, ["--summary"]);
  assert.match(log, /connections:\n {2}a -> db {2}\d+/);
});

test("a tables entry that matches no table is a warning", (t) => {
  const log = run(t, { "src/a.js": "export const x = 1;\n", "db/schema.sql": "CREATE TABLE users (id bigint);\nCREATE TABLE chat_rooms (id bigint);\n" },
    { root: { id: "w", kind: "world", name: "o", children: [{ id: "a", name: "A", paths: ["src/**"] },
      { id: "db", kind: "datastore", tables: true, name: "DB" }, { id: "chat", kind: "datastore", tables: ["chat_*", "chats_*"], name: "Chat" }] } });
  assert.match(log, /"tables" entry "chats_\*" of "chat" matches no table/);
  assert.doesNotMatch(log, /entry "chat_\*"/);
  assert.doesNotMatch(log, /in no "tables" list/);
});

test("tables that no list names are a warning when no datastore has tables: true", (t) => {
  const log = run(t, { "src/a.js": "export const x = 1;\n", "db/schema.sql": "CREATE TABLE users (id bigint);\nCREATE TABLE chat_rooms (id bigint);\n" },
    { root: { id: "w", kind: "world", name: "o", children: [{ id: "a", name: "A", paths: ["src/**"] }, { id: "chat", kind: "datastore", tables: ["chat_*"], name: "Chat" }] } });
  assert.match(log, /1 table in no "tables" list went to "chat": users/);
});

test("a WebSocket URL reaches an outside service, as an HTTPS URL does", (t) => {
  const hosts = ["speech", "chat", "maps"].map((h) => ({ id: h, kind: "external", name: h, detect: { hosts: `${h}\\.example\\.com` } }));
  const log = run(t, { "src/a.js": 'new WebSocket("wss://speech.example.com/v1");\nfetch("https://chat.example.com");\nconst host = "maps.example.com";\n' },
    { root: { id: "w", kind: "world", name: "o", children: [{ id: "a", name: "A", paths: ["src/**"] }, ...hosts] } });
  assert.doesNotMatch(log, /"(speech|chat)" is never used/);
  assert.match(log, /"maps" is never used/);
});

test("--summary lists the connections of a quiet group last, with a mark", (t) => {
  const log = run(t, {
    "web/a.js": 'import "../lib/x.js";\nimport "../api/c.js";\n', "web/b.js": 'import "../lib/x.js";\nimport "../lib/y.js";\n',
    "api/c.js": 'import "../lib/y.js";\n', "lib/x.js": "export const x = 1;\n", "lib/y.js": "export const y = 1;\n",
  }, { root: { id: "w", kind: "world", name: "o", children: [
    { id: "web", name: "Web", paths: ["web/**"] }, { id: "api", name: "API", paths: ["api/**"] },
    { id: "shared", quiet: true, name: "Shared", children: [{ id: "lib", name: "Lib", paths: ["lib/**"] }] },
  ] } }, ["--summary"]);
  assert.match(log, /connections:\n {2}web -> api {2}1\n {2}web -> lib {2}3 {2}\(quiet\)\n {2}api -> lib {2}1 {2}\(quiet\)\n/);
});
