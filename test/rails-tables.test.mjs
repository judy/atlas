// ActiveRecord tables: from db/schema.rb (db/<name>_schema.rb for another database), db/structure.sql, annotate
// comments or the migrations. Each model maps its table, associations add foreign keys, and SQL in strings names
// tables.
import { test } from "node:test";
import assert from "node:assert/strict";
import { atlas, lines, oneGroup } from "./ruby-helper.mjs";

const ar = (cls, body = "", sup = "ApplicationRecord") => `class ${cls} < ${sup}\n${body}end\n`;
const schema = (...body) => lines("ActiveRecord::Schema[8.0].define(version: 2026_01_01_000000) do", ...body, "end");
const table = (name, ...cols) => [`  create_table "${name}", force: :cascade do |t|`, ...cols.map((c) => "    " + c), "  end"];

test("schema.rb tables, keys and the models that map them", () => {
  const r = atlas({
    "Gemfile": 'gem "rails"\n',
    "config/initializers/inflections.rb": lines("ActiveSupport::Inflector.inflections(:en) do |inflect|", '  inflect.irregular "cactus", "cacti"', "end"),
    "app/models/application_record.rb": "class ApplicationRecord < ActiveRecord::Base\n  primary_abstract_class\nend\n",
    "app/models/purchase.rb": ar("Purchase", lines("  belongs_to :user", '  belongs_to :customer, class_name: "Person"', "  belongs_to :source, polymorphic: true")),
    "app/models/purchase/line_item.rb": ar("Purchase::LineItem", "  belongs_to :purchase\n"),
    "app/models/line_item.rb": ar("LineItem"),
    "app/models/user.rb": ar("User"),
    "app/models/admin_user.rb": ar("AdminUser", "", "User"),
    "app/models/person.rb": ar("Person", '  self.table_name = "people_records"\n'),
    "app/models/invoice.rb": ar("Invoice", "  belongs_to :purchase\n"),
    "app/models/source.rb": ar("Source"),
    "app/models/cactus.rb": ar("Cactus"),
    "app/models/legacy.rb": "module Legacy\n  def self.table_name_prefix\n    \"legacy_\"\n  end\nend\n",
    "app/models/legacy/order.rb": "module Legacy\n  class Order < ApplicationRecord\n  end\nend\n",
    "app/models/primary_record.rb": "class PrimaryRecord < ActiveRecord::Base\n  primary_abstract_class\nend\n",
    "app/models/post.rb": ar("Post", "", "PrimaryRecord"),
    "db/schema.rb": schema(
      ...table("purchases", 't.bigint "user_id", null: false', 't.bigint "customer_id"', 't.string "source_type"', 't.bigint "source_id"', "t.timestamps", 't.index ["user_id"], name: "index_purchases_on_user_id"'),
      ...table("users", 't.string "email", null: false'),
      ...table("people_records", 't.string "name"'),
      ...table("invoices", 't.references "purchase", type: :uuid, foreign_key: true'),
      ...table("purchase_line_items", 't.uuid "purchase_id"'),
      ...table("line_items"), ...table("sources"), ...table("cacti"), ...table("posts"),
      '  create_table "legacy_orders", id: false, force: :cascade do |t|', '    t.string "code", null: false', "  end",
      '  add_foreign_key "purchases", "users"').replace('"purchases", force: :cascade', '"purchases", id: :uuid, force: :cascade'),
    "db/migrate/20260101000000_create_purchases.rb": "class CreatePurchases < ActiveRecord::Migration[8.0]\n  def change\n    create_table :ignored_because_schema_exists\n  end\nend\n",
  }, { ...oneGroup(["app/**", "config/**"]), exclude: ["db/migrate/**"] });
  const t = (k) => r.node("t:" + k);
  for (const k of ["purchases", "users", "people_records", "invoices", "purchase_line_items", "line_items", "cacti", "legacy_orders"]) assert.ok(t(k), `table ${k}`);
  assert.ok(!t("ignored_because_schema_exists"), "migrations count only when there is no schema");
  const cols = (k) => Object.fromEntries(t(k).columns.map((c) => [c.n, c]));
  assert.equal(cols("purchases").id.k, "pk"); assert.equal(cols("purchases").id.t, "uuid");
  assert.equal(cols("purchases").user_id.k, "fk");
  assert.ok(cols("purchases").created_at);
  assert.equal(cols("invoices").purchase_id.k, "fk");
  assert.ok(!cols("legacy_orders").id, "id: false has no id column");
  r.has("app/models/purchase.rb -> t:purchases [maps]");
  r.has("app/models/purchase/line_item.rb -> t:purchase_line_items [maps]");
  r.has("app/models/line_item.rb -> t:line_items [maps]");
  r.has("app/models/admin_user.rb -> t:users [maps]");        // single-table inheritance
  r.has("app/models/person.rb -> t:people_records [maps]");   // self.table_name
  r.has("app/models/cactus.rb -> t:cacti [maps]");            // the app's own irregular
  r.has("app/models/legacy/order.rb -> t:legacy_orders [maps]"); // table_name_prefix
  r.has("app/models/post.rb -> t:posts [maps]");              // primary_abstract_class: not single-table inheritance
  r.no("app/models/application_record.rb -> t:application_records");
  // foreign keys: add_foreign_key, t.references, and belongs_to without a constraint
  r.has("t:purchases -> t:users");
  r.has("t:invoices -> t:purchases");
  r.has("t:purchases -> t:people_records");
  r.has("t:purchase_line_items -> t:purchases");
  r.no("t:purchases -> t:sources");                           // polymorphic: no one table
  assert.equal(r.node("app/models/purchase.rb").summary, "Model for the purchases table");
});

test("more than one database: db/<name>_schema.rb, connects_to, and a datastore that takes that database", () => {
  const r = atlas({
    "Gemfile": 'gem "rails"\n',
    "app/models/reporting_record.rb": "class ReportingRecord < ActiveRecord::Base\n  self.abstract_class = true\n  connects_to database: { writing: :reporting }\nend\n",
    "app/models/user.rb": ar("User"),
    "app/models/daily_total.rb": lines("# == Schema Information", "#", "# Table name: daily_totals", "#", "#  id :bigint not null, primary key", "#",
      "class DailyTotal < ReportingRecord", "  belongs_to :user", "end"),
    "app/services/report.rb": lines("class Report", '  NOTE = "Please update contacts from customers"', '  SQL = "SELECT day FROM daily_totals JOIN users ON users.id = daily_totals.user_id"', "end"),
    "db/schema.rb": schema(...table("users"), ...table("contacts"), ...table("customers")),
    "db/reporting_schema.rb": schema(...table("daily_totals", 't.bigint "user_id"'), ...table("users")),
  }, { name: "m", root: { id: "w", kind: "world", name: "m", children: [
    { id: "a", name: "App", paths: ["app/**"] },
    { id: "db", kind: "datastore", tables: true, name: "Database" },
    { id: "rdb", kind: "datastore", tables: ["reporting"], name: "Reporting database" }] } });
  assert.equal(r.node("t:reporting.daily_totals").parent, "rdb");
  assert.equal(r.node("t:users").parent, "db");
  assert.ok(r.node("t:reporting.users"));
  assert.ok(!r.node("t:daily_totals"), "no table of that name in the primary database");
  r.has("app/models/daily_total.rb -> t:reporting.daily_totals [maps]");
  r.has("t:reporting.daily_totals -> t:users");               // the model's belongs_to keeps its target's database
  r.no("t:reporting.daily_totals -> t:reporting.users");
  r.has("app/services/report.rb -> t:reporting.daily_totals [SQL]"); // the only database with that table
  r.has("app/services/report.rb -> t:users [SQL]");            // the primary database first
  r.no("app/services/report.rb -> t:contacts");                // English, not SQL
  r.no("app/services/report.rb -> t:customers");
});

test("a tables list takes tables by name, by database or by schema file", () => {
  const store = (id, tables) => ({ id, kind: "datastore", tables, name: id });
  const r = atlas({
    "db/schema.rb": schema(...table("users"), ...table("queue"), ...table("chat_rooms"), ...table("chat_messages", 't.bigint "user_id"'),
      ...table("invoices"), '  add_foreign_key "chat_messages", "users"'),
    "db/queue_schema.rb": schema(...table("jobs"), ...table("chat_jobs")),
    "db/legacy/old.sql": "CREATE TABLE ledgers (id bigint);\n",
    "app/models/chat/message.rb": lines("class Chat::Message < ActiveRecord::Base", '  self.table_name = "chat_messages"', "end"),
  }, { name: "t", root: { id: "w", kind: "world", name: "t", children: [{ id: "a", name: "App", paths: ["**"] },
    store("main", ["primary"]), store("jobs", ["queue"]), store("chat", ["chat_*"]), store("billing", ["invoices"]), store("legacy", ["db/legacy/*.sql"])] } });
  const parent = (t) => r.node("t:" + t).parent;
  assert.equal(parent("users"), "main");
  assert.equal(parent("chat_rooms"), "chat", "a name wins over a database that comes first in the model");
  assert.equal(parent("queue.chat_jobs"), "chat");
  assert.equal(parent("invoices"), "billing");
  assert.equal(parent("queue.jobs"), "jobs");
  assert.equal(parent("queue"), "main", "the name of a database is not a table name");
  assert.equal(parent("ledgers"), "legacy", "a schema file wins over a database");
  assert.equal(r.node("chat").tables, 3);
  r.has("app/models/chat/message.rb -> t:chat_messages [maps]");
  r.has("t:chat_messages -> t:users");                         // arrows cross datastores
});

test("a tables list: the first datastore wins between two names, and true takes the rest", () => {
  const store = (id, tables) => ({ id, kind: "datastore", tables, name: id });
  const r = atlas({ "db/schema.rb": schema(...table("users"), ...table("chat_messages"), ...table("mail_messages")) },
    { name: "t", root: { id: "w", kind: "world", name: "t", children: [{ id: "a", name: "App", paths: ["**"] },
      store("db", true), store("chat", ["chat_*"]), store("messages", ["*_messages"])] } });
  assert.equal(r.node("t:chat_messages").parent, "chat");
  assert.equal(r.node("t:mail_messages").parent, "messages");
  assert.equal(r.node("t:users").parent, "db");
});

test("structure.sql under an excluded db/, annotate comments, and migrations replayed in order", () => {
  const sql = atlas({
    "config/application.rb": "module Blog\nend\n",
    "app/models/post.rb": "class Post < ApplicationRecord\n  belongs_to :author, class_name: 'User'\nend\n",
    "app/models/user.rb": "class User < ApplicationRecord\nend\n",
    "db/structure.sql": lines(
      "CREATE TABLE public.posts (", "    id bigint NOT NULL,", "    author_id bigint", ");",
      "CREATE TABLE public.users (", "    id bigint NOT NULL", ");",
      "ALTER TABLE ONLY public.posts", "    ADD CONSTRAINT fk_rails_1 FOREIGN KEY (author_id) REFERENCES public.users(id);"),
  }, { ...oneGroup(["app/**"]), exclude: ["db/**"] });
  sql.has("t:posts -> t:users");
  assert.equal(sql.node("t:posts").columns.find((c) => c.n === "author_id").k, "fk");
  sql.has("app/models/post.rb -> t:posts [maps]");

  const ann = atlas({
    "Gemfile": "gem 'rails'\n",
    "app/models/topic.rb": lines("class Topic < ActiveRecord::Base", "end", "", "# == Schema Information", "#", "# Table name: topics", "#",
      "#  id      :integer          not null, primary key", "#  user_id :integer", "#  tags    :string           is an Array", "#",
      "# Foreign Keys", "#", "#  fk_rails_x  (user_id => users.id)", "#"),
  }, oneGroup(["app/**"]));
  const cols = Object.fromEntries(ann.node("t:topics").columns.map((c) => [c.n, c]));
  assert.equal(cols.id.k, "pk"); assert.equal(cols.user_id.k, "fk"); assert.equal(cols.tags.t, "string[]");
  ann.has("app/models/topic.rb -> t:topics [maps]");

  const mig = atlas({
    "Gemfile": "gem 'rails'\n",
    "db/migrate/20260101000000_create_posts.rb": "class CreatePosts < ActiveRecord::Migration[7.1]\n  def change\n    create_table :posts do |t|\n      t.string :title\n      t.references :user, foreign_key: true\n    end\n    create_table :users\n  end\nend\n",
    "db/migrate/20260102000000_more.rb": "class More < ActiveRecord::Migration[7.1]\n  def change\n    add_column :posts, :body, :text\n    rename_column :posts, :title, :headline\n    remove_column :posts, :body\n  end\nend\n",
  }, { ...oneGroup(), exclude: ["db/migrate/**"] });
  assert.deepEqual(mig.node("t:posts").columns.map((c) => c.n), ["id", "headline", "user_id"]);
  mig.has("t:posts -> t:users");
});

test("has_and_belongs_to_many: the join table points at both tables", () => {
  const r = atlas({
    "app/models/article.rb": ar("Article", "  has_and_belongs_to_many :tags\n", "ActiveRecord::Base"),
    "app/models/tag.rb": ar("Tag", "  has_and_belongs_to_many :articles\n", "ActiveRecord::Base"),
    "db/schema.rb": schema(...table("articles"), ...table("tags"),
      '  create_table "articles_tags", id: false do |t|', '    t.bigint "article_id"', '    t.bigint "tag_id"', "  end"),
  });
  r.has("t:articles_tags -> t:articles");
  r.has("t:articles_tags -> t:tags");
  assert.equal(r.node("t:articles_tags").columns.find((c) => c.n === "tag_id").k, "fk");
});

test("an engine's isolate_namespace gives its models a table prefix", () => {
  const r = atlas({
    "engines/blog/lib/blog/engine.rb": "module Blog\n  class Engine < ::Rails::Engine\n    isolate_namespace Blog\n  end\nend\n",
    "engines/blog/app/models/blog/post.rb": "module Blog\n  class Post < ActiveRecord::Base\n  end\nend\n",
    "db/schema.rb": schema(...table("blog_posts"), ...table("posts")),
  });
  r.has("engines/blog/app/models/blog/post.rb -> t:blog_posts [maps]");
  r.no("engines/blog/app/models/blog/post.rb -> t:posts");
});

test("SQL in strings and heredocs names tables; a table alias is not a table", () => {
  const r = atlas({
    "app/models/purchase.rb": lines("class Purchase < ActiveRecord::Base", "  def self.busy", "    find_by_sql(<<~SQL)",
      "      SELECT * FROM purchases JOIN invoices ON invoices.purchase_id = purchases.id", "    SQL", "  end", "end"),
    "app/services/sync.rb": lines("class Sync", '  A = "UPDATE posts p SET title = 1 FROM tags g WHERE g.id = p.id"', "end"),
    "db/schema.rb": schema(...table("purchases"), ...table("invoices"), ...table("posts"), ...table("tags"), ...table("p")),
  });
  r.has("app/models/purchase.rb -> t:invoices [SQL]");
  r.has("app/models/purchase.rb -> t:purchases [SQL]");      // the model maps it and reads it
  r.has("app/models/purchase.rb -> t:purchases [maps]");
  r.has("app/services/sync.rb -> t:posts [SQL]");
  r.has("app/services/sync.rb -> t:tags [SQL]");
  r.no("app/services/sync.rb -> t:p");
});

test("SQL in strings: a Postgres schema counts when the table is in it; backticks name another database", () => {
  const r = atlas({
    "Gemfile": "gem 'rails'\n",
    "db/structure.sql": lines("CREATE SCHEMA analytics;", "CREATE TABLE public.users (", "    id bigint NOT NULL", ");",
      "CREATE TABLE analytics.events (", "    id bigint NOT NULL", ");"),
    "app/services/stats.rb": lines("class Stats", '  SQL = "SELECT * FROM analytics.events JOIN public.users ON users.id = events.user_id"', "end"),
    "app/services/archive.rb": lines("class Archive", '  SQL = "SELECT * FROM archive.users WHERE 1 = 1"', "end"),
    "app/services/export.rb": lines("class Export", '  SQL = "SELECT * FROM `warehouse.events` WHERE 1 = 1"', "end"),
  }, oneGroup(["app/**"]));
  r.has("app/services/stats.rb -> t:events [SQL]");
  r.has("app/services/stats.rb -> t:users [SQL]");
  r.no("app/services/archive.rb -> t:users");                 // the archive schema has no tables
  r.no("app/services/export.rb -> t:events");

  const rb = atlas({
    "db/schema.rb": schema(...table("audit.logs")),
    "app/services/audit.rb": lines("class Audit", '  SQL = "INSERT INTO audit.logs (id) VALUES (1)"', "end"),
  }, oneGroup(["app/**"]));
  rb.has("app/services/audit.rb -> t:audit.logs [SQL]");      // schema.rb keeps the schema in the name
});

test("a SQL dump outside db/ in a repo without Ruby keeps plain table keys", () => {
  const r = atlas({
    "sql/schema.sql": lines("CREATE TABLE users (", "  id bigint NOT NULL,", "  account_id bigint", ");"),
    "src/a.ts": 'export const q = (s) => s.from("users").select();\n',
  }, oneGroup(["src/**"]));
  assert.ok(r.node("t:users"));
  r.has("src/a.ts -> t:users [SQL]");
});

test("an excluded db/ of a Rails app in a folder still gives its tables; another tool's db/ stays out", () => {
  const model = { ...oneGroup(), exclude: ["**/db/**"] };
  const schema = 'ActiveRecord::Schema[8.0].define(version: 1) do\n  create_table "users" do |t|\n  end\nend\n';
  const r = atlas({ "web/config/application.rb": "", "web/db/schema.rb": schema, "tool/db/schema.rb": schema.replace("users", "jobs") }, model);
  assert.deepEqual(r.data.nodes.filter((n) => n.kind === "table").map((n) => n.name), ["users"]);
});

test("migrations replay only their forward direction", () => {
  const mig = (name, body) => [`db/migrate/${name}.rb`, `class M${name.slice(0, 14)} < ActiveRecord::Migration[7.1]\n${body}end\n`];
  const r = atlas(Object.fromEntries([
    ["Gemfile", "gem 'rails'\n"],
    mig("20260101000000_create_posts", lines("  def up", "    create_table :posts do |t|", "      t.string :title", "    end", "  end", "", "  def down", "    drop_table :posts", "  end")),
    mig("20260102000000_add_body", lines("  def self.up", "    add_column :posts, :body, :text", "  end", "  def self.down", "    remove_column :posts, :body", "  end")),
    mig("20260103000000_add_slug", lines("  def change", "    add_column :posts, :slug, :string", "    reversible do |dir|", "      dir.up { execute 'UPDATE posts SET slug = id' }",
      "      dir.down { remove_column :posts, :title }", "      dir.down do", "        rename_column :posts, :slug, :old_slug", "      end", "    end", "  end")),
    mig("20260104000000_undo", lines("  def change", "    revert do", "      drop_table :posts", "    end", "  end")),
  ]), { ...oneGroup(), exclude: ["db/migrate/**"] });
  assert.deepEqual(r.node("t:posts").columns.map((c) => c.n), ["id", "title", "body", "slug"]);
});

test("migrations: any block variable, and create_join_table", () => {
  const r = atlas({
    "Gemfile": "gem 'rails'\n",
    "db/migrate/20260101000000_create_users.rb": lines("class CreateUsers < ActiveRecord::Migration[7.1]", "  def change", "    create_table :users do |table|",
      "      table.string :email", "      table.timestamps", "    end", "    change_table :users do |u|", "      u.string :name", "      u.remove :email", "    end",
      "    create_join_table :posts, :tags", "    create_join_table :users, :roles, table_name: :memberships do |t|", "      t.index :user_id", "    end", "  end", "end"),
  }, { ...oneGroup(), exclude: ["db/migrate/**"] });
  assert.deepEqual(r.node("t:users").columns.map((c) => c.n), ["id", "created_at", "updated_at", "name"]);
  assert.deepEqual(r.node("t:posts_tags").columns.map((c) => c.n), ["post_id", "tag_id"]);
  assert.deepEqual(r.node("t:memberships").columns.map((c) => c.n), ["user_id", "role_id"]);
});

test("which migrations replay: db/post_migrate is the primary database, and a stray .sql file or another database's dump does not stop it", () => {
  const r = atlas({
    "Gemfile": "gem 'rails'\n",
    "app/models/post.rb": "class Post < ApplicationRecord\nend\n",
    "db/migrate/20260101000000_create_posts.rb": "class CreatePosts < ActiveRecord::Migration[7.1]\n  def change\n    create_table :posts\n    create_table :drafts\n    create_table :notes\n  end\nend\n",
    "db/post_migrate/20260102000000_drop_drafts.rb": "class DropDrafts < ActiveRecord::Migration[7.1]\n  def change\n    drop_table :drafts\n    drop_table :notes\n  end\nend\n",
    "db/cache_migrate/20260101000000_create_entries.rb": "class CreateEntries < ActiveRecord::Migration[7.1]\n  def change\n    create_table :entries\n  end\nend\n",
    "db/queue_structure.sql": lines("CREATE TABLE jobs (", "  id bigint NOT NULL", ");"),
    "db/queue_migrate/20260101000000_create_ignored.rb": "class CreateIgnored < ActiveRecord::Migration[7.1]\n  def change\n    create_table :ignored\n  end\nend\n",
    "spec/fixtures/files/legacy_dump.sql": lines("CREATE TABLE legacy_imports (", "  id bigint NOT NULL", ");"),
  }, { ...oneGroup(["app/**"]), exclude: ["db/migrate/**"] });
  assert.ok(r.node("t:posts"), "a .sql file outside db/ does not stop the replay");
  assert.ok(!r.node("t:drafts") && !r.node("t:notes"), "db/post_migrate drops them, one line each");
  assert.ok(!r.node("t:post.drafts"), "no database named post");
  assert.ok(r.node("t:cache.entries"));
  assert.ok(r.node("t:queue.jobs") && !r.node("t:queue.ignored"), "a database with a dump does not replay");
  r.has("app/models/post.rb -> t:posts [maps]");
});

test("SQLite virtual tables: create_virtual_table in schema.rb, CREATE VIRTUAL TABLE in SQL", () => {
  const r = atlas({
    "db/schema.rb": schema(...table("posts", 't.text "body"'), '  create_virtual_table "post_search", "fts5", ["body", "tokenize=porter"]'),
    "db/queue_structure.sql": lines("CREATE VIRTUAL TABLE job_search USING fts5(name, args UNINDEXED, tokenize = 'porter');"),
    "app/models/post.rb": lines("class Post < ActiveRecord::Base", "  def self.search(q)", '    find_by_sql(["SELECT posts.* FROM post_search JOIN posts ON posts.id = post_search.rowid WHERE post_search MATCH ?", q])', "  end", "end"),
  });
  assert.deepEqual(r.node("t:post_search").columns.map((c) => c.n), ["body"]);
  assert.deepEqual(r.node("t:queue.job_search").columns.map((c) => c.n), ["name", "args"]);
  r.has("app/models/post.rb -> t:post_search [SQL]");
});

test("a foreign key to its own table says so on its column: schema.rb, annotate, migrations, SQL and Drizzle", () => {
  const type = (tree, table, column) => { const c = atlas(tree).node("t:" + table).columns.find((x) => x.n === column); assert.equal(c.k, "fk"); assert.ok(!("to" in c)); return c.t; };
  const dump = { "db/schema.rb": schema(...table("comments", 't.bigint "reply_to_id"', 't.bigint "post_id"', 't.references "root", foreign_key: { to_table: "comments" }'), ...table("posts"),
    '  add_foreign_key "comments", "comments", column: "reply_to_id"', '  add_foreign_key "comments", "posts"') };
  assert.equal(type(dump, "comments", "reply_to_id"), "→ self");
  assert.equal(type(dump, "comments", "root_id"), "→ self");
  assert.equal(type(dump, "comments", "post_id"), "bigint");   // its arrow shows the table
  assert.equal(type({ "app/models/comment.rb": lines("# == Schema Information", "#", "# Table name: comments", "#", "#  id          :integer  not null, primary key", "#  reply_to_id :integer", "#",
    "# Foreign Keys", "#", "#  fk_rails_x  (reply_to_id => comments.id)", "#", "class Comment < ActiveRecord::Base", "end") }, "comments", "reply_to_id"), "→ self");
  const mig = { "Gemfile": "gem 'rails'\n", "db/migrate/20260101000000_create_comments.rb": lines("class CreateComments < ActiveRecord::Migration[7.1]", "  def change", "    create_table :comments do |t|", "      t.bigint :reply_to_id", "    end",
    "    add_reference :comments, :root, foreign_key: { to_table: :comments }", "    add_foreign_key :comments, :comments, column: :reply_to_id", "  end", "end") };
  assert.equal(type(mig, "comments", "reply_to_id"), "→ self");
  assert.equal(type(mig, "comments", "root_id"), "→ self");
  assert.equal(type({ "a.js": "", "db/a.sql": "CREATE TABLE comments (id int, reply_to_id int REFERENCES comments (id));\n" }, "comments", "reply_to_id"), "→ self");
  assert.equal(type({ "a.js": "", "db/a.sql": "CREATE TABLE comments (id int, reply_to_id int, FOREIGN KEY (reply_to_id) REFERENCES comments (id));\n" }, "comments", "reply_to_id"), "→ self");
  assert.equal(type({ "a.js": "", "db/a.sql": "CREATE TABLE comments (id int, reply_to_id int);\nALTER TABLE comments ADD FOREIGN KEY (reply_to_id) REFERENCES comments (id);\n" }, "comments", "reply_to_id"), "→ self");
  assert.equal(type({ "schema.ts": 'export const comments = pgTable("comments", { id: uuid("id").primaryKey(), replyTo: uuid("reply_to_id").references((): AnyPgColumn => comments.id) });\n' }, "comments", "reply_to_id"), "→ self");
});

test("a self-referencing belongs_to marks its column as a foreign key", () => {
  const r = atlas({
    "app/models/category.rb": ar("Category", '  belongs_to :parent, class_name: "Category"\n', "ActiveRecord::Base"),
    "db/schema.rb": schema(...table("categories", 't.bigint "parent_id"')),
  });
  assert.deepEqual(r.node("t:categories").columns.find((c) => c.n === "parent_id"), { n: "parent_id", t: "→ self", k: "fk" });
  r.no("t:categories -> t:categories");
});

test("an annotate block in a factory or spec goes to the database of the model with that table", () => {
  const block = lines("# == Schema Information", "#", "# Table name: events", "#", "#  id :bigint not null, primary key", "#");
  const r = atlas({
    "app/models/analytics_record.rb": "class AnalyticsRecord < ActiveRecord::Base\n  self.abstract_class = true\n  connects_to database: { writing: :analytics }\nend\n",
    "app/models/event.rb": block + "class Event < AnalyticsRecord\nend\n",
    "spec/factories/events.rb": block + "FactoryBot.define do\n  factory :event do\n  end\nend\n",
  });
  assert.ok(r.node("t:analytics.events"));
  assert.ok(!r.node("t:events"), "no copy in the primary database");
});

test("has_one_attached, has_many_attached and has_rich_text reach the Active Storage and Action Text tables", () => {
  const r = atlas({
    "app/models/post.rb": ar("Post", "  include Post::Cover\n  has_rich_text :body\n  has_many_attached :photos\n", "ActiveRecord::Base"),
    "app/models/post/cover.rb": lines("module Post::Cover", "  extend ActiveSupport::Concern", "  included do", "    has_one_attached :cover", "  end", "end"),
    "db/schema.rb": schema(...table("posts"), ...table("active_storage_attachments"), ...table("action_text_rich_texts")),
  });
  r.has("app/models/post.rb -> t:action_text_rich_texts [stores]");
  r.has("app/models/post.rb -> t:active_storage_attachments [stores]");
  r.has("app/models/post/cover.rb -> t:active_storage_attachments [stores]");
});
