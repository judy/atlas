// source.json (the code "Ask Claude" reads) stays within --source-kb, counted in real JSON bytes. Full files
// take at most half of it, outlines fill the rest, and the files past the limit are only counted.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { RUBY_DECL } from "../skills/atlas/ruby.mjs";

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

// Builds a one-group map of `tree` and returns source.json.
function sourceOf(t, tree, args = []) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-source-"));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  for (const [f, text] of Object.entries(tree)) { fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true }); fs.writeFileSync(path.join(repo, f), text); }
  fs.writeFileSync(path.join(repo, "model.json"), JSON.stringify({ name: "s", repo: ".", root: { id: "w", kind: "world", name: "s", children: [{ id: "a", name: "A", paths: ["**"] }] } }));
  execFileSync(process.execPath, [build, path.join(repo, "model.json"), "--no-history", ...args, "--out", path.join(repo, "atlas.html")], { encoding: "utf8" });
  return JSON.parse(fs.readFileSync(path.join(repo, "source.json"), "utf8"));
}

test("secret values in Ruby hashes are masked, route targets are not", (t) => {
  const s = sourceOf(t, {
    "config/routes.rb": 'Rails.application.routes.draw do\n  get "password/:token" => "passwords#edit"\n  get "password-reset" => "passwords#new"\n  get "login-and-authentication" => "static#show"\nend\n',
    "config/keys.rb": 'KEYS = { "api_key" => "abcdef123456", :password => "hunter2hunter2", token: "zyxwvu987654" }\n',
    "src/a.js": 'export const f = (token) => "Bearer-placeholder";\n',
  });
  const routes = s["config/routes.rb"].t, keys = s["config/keys.rb"].t;
  for (const v of ["passwords#edit", "passwords#new", "static#show"]) assert.ok(routes.includes(`"${v}"`), routes);
  for (const v of ["abcdef123456", "hunter2hunter2", "zyxwvu987654"]) assert.ok(!keys.includes(v), keys);
  assert.ok(s["src/a.js"].t.includes("Bearer-placeholder")); // an arrow function is not a hash
});

const keeps = (re, text) => text.split("\n").filter((l) => re.test(l));

test("a Ruby outline keeps declarations and macro calls, not keyword arguments, variables or receivers", () => {
  const model = [
    "module Billing", "  class Invoice < ApplicationRecord", "    belongs_to :account", "    has_many :lines,",
    "      class_name: \"InvoiceLine\",", "      inverse_of: :invoice", "    scope :open, -> { where(paid: false) }",
    "    validates :number, presence: true", "    before_save :recalc", "    MAX_LINES = 50", "    class << self",
    "    def pay!", "      scope = account.invoices", "      scope.where(paid: false).update_all(paid: true)", "    end", "  end", "end",
  ].join("\n");
  assert.deepEqual(keeps(RUBY_DECL, model).map((l) => l.trim()), ["module Billing", "class Invoice < ApplicationRecord", "belongs_to :account",
    "has_many :lines,", "scope :open, -> { where(paid: false) }", "validates :number, presence: true", "before_save :recalc", "MAX_LINES = 50", "class << self", "def pay!"]);
  const erb = ['<%= form_with model: @post, class: "form" do |f| %>', '  <%= f.text_field :title,', '        class: "input input--title" %>', '  <%= render "fields", f: f %>', "<% end %>"].join("\n");
  assert.deepEqual(keeps(RUBY_DECL, erb).map((l) => l.trim()), ['<%= form_with model: @post, class: "form" do |f| %>', '<%= render "fields", f: f %>']);
  assert.deepEqual(keeps(RUBY_DECL, "= render \"form\"\n.card\n  == render partial: \"row\"\n  div data-controller=\"menu\"\n    p Hello\n"), ['= render "form"', '  == render partial: "row"', '  div data-controller="menu"']);
});

test("a Ruby file or template with no declarations gives its first lines as its outline", (t) => {
  const pad = "x".repeat(500), s = sourceOf(t, {
    "a.rb": "A = 1\n", "b.rb": "def b; end\n" + `# ${pad}\n`.repeat(40),
    "config/initializers/mail.rb": `# Sends mail.\n\nMailer.setup do |c|\n  c.host = "x"\nend\n` + `# ${pad}\n`.repeat(40),
    "app/views/posts/_menu.html.erb": `<%# The menu. %>\n<nav>\n  <%= menu_items %>\n</nav>\n` + `<%# ${pad} %>\n`.repeat(40),
    "app/views/posts/_side.html.haml": `-# The side.\n#sidebar\n  #menu= items\n` + `-# ${pad}\n`.repeat(40),
    "src/run.js": `go();\n` + `// ${pad}\n`.repeat(40),
  }, ["--source-kb", "3"]);
  assert.equal(s["b.rb"].o, "def b; end");
  assert.equal(s["config/initializers/mail.rb"].o, 'Mailer.setup do |c|\n  c.host = "x"\nend');
  assert.equal(s["app/views/posts/_menu.html.erb"].o, "<nav>\n  <%= menu_items %>\n</nav>");
  assert.equal(s["app/views/posts/_side.html.haml"].o, "#sidebar\n  #menu= items"); // an element with an id, not a comment
  assert.equal(s["src/run.js"].o, ""); // other languages as before
  assert.deepEqual(keeps(RUBY_DECL, ["json.partial! \"post\", post: @post", '<%= turbo_stream.replace @post do %>', '<%= turbo_stream.append "posts",', '      partial: "posts/row" %>', '<a data-action="menu#open">', "<p>partial: text</p>"].join("\n")).length, 5);
});

test("the page's own outline, for a full file that does not fit, keeps Ruby modules and macros", () => {
  const viewer = fs.readFileSync(fileURLToPath(new URL("../skills/atlas/viewer.html", import.meta.url)), "utf8");
  const OUTLINE = new Function(`return ${viewer.match(/const OUTLINE = (\/.*\/);/)[1]}`)();
  const text = ["module Billing", "  class Invoice", "    has_many :lines", "    scope :open, -> { x }", "    validates :n, presence: true", "    def pay!; end", "    tag.div(", '      class: "x",', "    )", "  end", "end"].join("\n");
  assert.deepEqual(keeps(OUTLINE, text).map((l) => l.trim()), ["module Billing", "class Invoice", "has_many :lines", "scope :open, -> { x }", "validates :n, presence: true", "def pay!; end"]);
  for (const l of keeps(OUTLINE, text)) assert.ok(RUBY_DECL.test(l), `the build's outline also keeps ${l.trim()}`); // the page's copy does not drift
});
