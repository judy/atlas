// Input that the Ruby reader must take without a change of the map, a slow build or a crash: CRLF line endings, very
// long templates, strings that never close, and deep nesting.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeRuby } from "../skills/atlas/ruby.mjs";
import { atlas, lines, oneGroup } from "./ruby-helper.mjs";

test("a file with CRLF line endings gives the same map as one with LF", () => {
  const tree = {
    "Gemfile.lock": lines("GEM", "  specs:", "    sidekiq (7.0.0)"),
    "config/initializers/inflections.rb": lines("ActiveSupport::Inflector.inflections(:en) do |inflect|", '  inflect.irregular "cactus", "cacti"', "end"),
    "config/initializers/sidekiq.rb": lines("module Sidekiq", "  LIMIT = 1", "end"),
    "config/routes.rb": lines("Rails.application.routes.draw do", "  resources :posts,", "    only: :index", '  get "feed",', '    to: "feeds#show"', "end"),
    "app/models/application_record.rb": lines("class ApplicationRecord < ActiveRecord::Base", "  primary_abstract_class", "end"),
    "app/models/post.rb": lines("class Post < ApplicationRecord", "  belongs_to :account", "  has_many :comments,", "    dependent: :destroy", "end"),
    "app/models/comment.rb": lines("# A reader's answer", "# to a post.", "class Comment < ApplicationRecord", "  belongs_to :post", "end"),
    "app/models/cactus.rb": lines("class Cactus < ApplicationRecord", "end"),
    "app/models/account.rb": lines("# == Schema Information", "#", "# Table name: accounts", "# Database name: people", "#", "#  id    :bigint           not null, primary key", "#  name  :string", "#",
      "class Account < ApplicationRecord", "  SQL = <<~SQL", "    SELECT * FROM posts", "  SQL", "  def purge_old_posts", "  end", "end"),
    "app/jobs/purge_job.rb": lines("class PurgeJob < ApplicationJob", "  queue_as :low", "  def perform(account)", "    account.purge_old_posts", "  end", "end"),
    "app/controllers/posts_controller.rb": lines("class PostsController < ApplicationController", "  def index", "  end", "", "  private", "", "  def secret", "  end", "end"),
    "app/controllers/feeds_controller.rb": lines("class FeedsController < ApplicationController", "  def show", "    render :index", "  end", "end"),
    "app/views/posts/index.html.erb": lines("<%# Every post, newest first %>", '<% @posts.each do |post| %>', '  <%= render "row",', "    post: post %>", "<% end %>"),
    "app/views/posts/_row.html.slim": lines("h1 Title", '= render "form"', "- if post", "  = render 'note'"),
    "app/views/posts/_form.html.haml": lines("%h1 Title", '= render "note"'),
    "app/views/posts/_note.html.erb": lines("text"),
    "app/views/feeds/index.html.erb": lines("text"),
    "lib/tasks/posts.rake": lines("namespace :posts do", "  task rebuild: :environment do", "  end", "end"),
    "db/schema.rb": lines("ActiveRecord::Schema[8.0].define(version: 1) do", '  create_table "posts", force: :cascade do |t|', '    t.string "title"', '    t.references "account"', "  end",
      '  create_table "comments", force: :cascade do |t|', '    t.bigint "post_id"', "  end", '  create_table "cacti", force: :cascade do |t|', '    t.string "name"', "  end",
      '  add_foreign_key "comments", "posts"', "end"),
    "db/logs_migrate/20260101000000_create_events.rb": lines("class CreateEvents < ActiveRecord::Migration[8.0]", "  def up", "    create_table :events do |t|", "      t.string :name", "    end", "    add_column :events, :kind, :string", "  end", "",
      "  def down", "    drop_table :events", "  end", "end"),
  };
  const map = (end) => { const { nodes, edges } = atlas(Object.fromEntries(Object.entries(tree).map(([f, t]) => [f, t.replaceAll("\n", end)]))).data; return { nodes, edges }; };
  const unix = map("\n");
  assert.deepEqual(map("\r\n"), unix);
  // the fixture reaches each reader: schema.rb, a migration and an annotate comment give columns
  for (const [t, n] of [["posts", 3], ["logs.events", 3], ["people.accounts", 2]]) assert.equal(unix.nodes.find((x) => x.id === "t:" + t)?.columns.length, n, t);
});

// The hooks that build.mjs calls for one file, in milliseconds. A linear reader needs a few, a quadratic one seconds.
const cost = (f, text) => {
  const src = new Map([[f, text], ["app/javascript/controllers/hello_controller.js", ""]]), start = performance.now();
  const ruby = makeRuby({ repo: "/nonexistent", files: [...src.keys()], src });
  ruby.modelTables(new Map()); ruby.imports(f, text); ruby.tableLinks(f, text); ruby.summary(f, text);
  return performance.now() - start;
};

test("the time to read a file grows with its length, not with its square", () => {
  const page = "<p>Some text of the page</p>\n".repeat(8000) + "<%= x %>\n";
  const notes = "# A long note on the class, and what it was before\n".repeat(8000) + "class Post\nend\n";
  const open = `module PostsHelper\n  def title\n    x = "${"#{a}".repeat(26)}\n  end\nend\n`; // the string never closes
  for (const [f, text] of [["app/views/pages/big.html.erb", page], ["app/models/post.rb", notes], ["app/helpers/posts_helper.rb", open]]) {
    const ms = cost(f, text);
    assert.ok(ms < 1500, `${f}: ${Math.round(ms)} ms`);
  }
});

test("deep nesting of #{…} does not stop the build", () => {
  const deep = '"#{'.repeat(5000), r = atlas({
    "app/models/deep.rb": lines("class Deep", "  X = " + deep, "end"),
    "app/views/posts/deep.html.slim": lines("div title=" + deep, "= render 'row'"),
    "app/views/posts/_row.html.slim": lines("p Row"),
    "app/models/post.rb": lines("class Post", '  X = "#{"#{"#{Deep}"}"}"', "end"),
  });
  r.has("app/models/post.rb -> app/models/deep.rb");
});

test("a Gemfile or a stray .rb file does not change the map of a JavaScript or Python repo", () => {
  const model = (paths) => ({ name: "t", exclude: ["db/schema.sql"], root: { id: "w", kind: "world", name: "t", children: [
    { id: "a", name: "App", paths }, { id: "db", kind: "datastore", tables: true, name: "DB" }] } });
  const tree = {
    "app/views/Home.tsx": 'import "../api";\nexport const Home = 1;\n',
    "app/views/Home.test.tsx": 'import { Home } from "./Home";\n',
    "app/api.ts": "// Entry point for the build script in your package.json\nexport const x = 1;\n",
    "tools/load.py": "import os\n",
    "db/schema.sql": "CREATE TABLE users (id int PRIMARY KEY);\n",
    "db/legacy_structure.sql": "CREATE TABLE items (id int PRIMARY KEY);\n",
    "db/migrate/001_items.sql": "CREATE TABLE tags (id int PRIMARY KEY);\n",
  };
  const ruby = { Gemfile: 'gem "cocoapods"\n', "Formula/tool.rb": "class Tool < Formula\nend\n" };
  const map = (t, paths) => { const { nodes, edges } = atlas(t, model(paths)).data; return { nodes, edges }; };
  const plain = map(tree, ["app/**", "tools/**"]);
  assert.deepEqual(plain.nodes.filter((n) => n.id.startsWith("t:")).map((n) => n.id).sort(), ["t:items", "t:tags"]);
  assert.deepEqual(map({ ...tree, ...ruby }, ["app/**", "tools/**"]), plain); // the .rb file is in no group
  const all = map({ ...tree, ...ruby }, ["app/**", "tools/**", "Formula/**"]); // and here it is on the map
  assert.deepEqual(all.nodes.filter((n) => n.id !== "f:Formula/tool.rb" && n.id.includes(":")), plain.nodes.filter((n) => n.id.includes(":")));
  assert.deepEqual(all.edges, plain.edges);
});

test("a Rails repo whose model maps only its scripts and excludes db/ keeps its tables and its importmap", () => {
  const model = { name: "t", extensions: [".js"], exclude: ["db/**"], root: { id: "w", kind: "world", name: "t", children: [
    { id: "a", name: "App", paths: ["app/**"] }, { id: "db", kind: "datastore", tables: true, name: "DB" }] } };
  const r = atlas({
    "config/application.rb": "module Blog\nend\n",
    "config/importmap.rb": 'pin_all_from "app/javascript/lib", under: "lib"\n',
    "app/javascript/application.js": 'import "lib/menu";\n',
    "app/javascript/lib/menu.js": "",
    "app/views/pwa/service-worker.js": "",
    "db/schema.rb": 'ActiveRecord::Schema[8.0].define(version: 1) do\n  create_table "posts", force: :cascade do |t|\n  end\nend\n',
    "db/logs_structure.sql": "CREATE TABLE events (id int PRIMARY KEY);\n",
    "db/reports/totals.sql": "CREATE TABLE totals (id int PRIMARY KEY);\n",
  }, model);
  r.has("app/javascript/application.js -> app/javascript/lib/menu.js");
  assert.deepEqual(r.data.nodes.filter((n) => n.id.startsWith("t:")).map((n) => n.id).sort(), ["t:logs.events", "t:posts"]); // not db/reports/
  assert.equal(r.node("app/views/pwa/service-worker.js").name, "pwa/service-worker"); // a view in Rails 8
});

test("a Rails app in a folder is a Rails repo too, also when the model excludes its config/", () => {
  const r = atlas({
    "web/index.js": "export const x = 1;\n",
    "api/config/application.rb": "module Blog\nend\n",
    "api/app/models/application_record.rb": "class ApplicationRecord < ActiveRecord::Base\n  primary_abstract_class\nend\n",
    "api/db/animals_structure.sql": "CREATE TABLE dogs (id int PRIMARY KEY);\n",
  }, { ...oneGroup(), exclude: ["api/config/**"] });
  assert.ok(r.node("t:animals.dogs"));
});
