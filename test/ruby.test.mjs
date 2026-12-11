// Ruby and Rails: constants resolved like Ruby, Rails conventions (routes, renders, Stimulus, associations), and
// ActiveRecord tables from schema.rb, structure.sql, annotate comments and migrations.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { makeInflector, scanRuby, parseRuby, rubyComment } from "../skills/atlas/ruby.mjs";

const build = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "skills", "atlas", "build.mjs");

function atlas(tree, model, extra = []) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-rb-"));
  for (const [f, text] of Object.entries(tree)) {
    fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true });
    fs.writeFileSync(path.join(repo, f), text);
  }
  fs.mkdirSync(path.join(repo, ".atlas"));
  fs.writeFileSync(path.join(repo, ".atlas", "model.json"), JSON.stringify(model));
  const r = spawnSync(process.execPath, [build, path.join(repo, ".atlas", "model.json"), "--no-history", "--out", path.join(repo, "out.html"), ...extra], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const data = JSON.parse(fs.readFileSync(path.join(repo, "out.html"), "utf8").match(/const DATA=(.*?)<\/script>/s)[1].trim().replace(/;$/, ""));
  if (process.env.ATLAS_KEEP) console.error("kept", repo); else fs.rmSync(repo, { recursive: true, force: true });
  const strip = (x) => x.replace(/^f:/, "");
  const edges = new Set(data.edges.map((e) => `${strip(e.s)} -> ${strip(e.t)}`));
  // "a -> b [label]" for each label an arrow carries (an arrow can carry several, such as maps and SQL)
  const labelled = new Set(data.edges.flatMap((e) => e.l.map((l) => `${strip(e.s)} -> ${strip(e.t)} [${l}]`)));
  const node = (id) => data.nodes.find((n) => n.id === id || n.id === "f:" + id);
  return { data, edges, labelled, node, out: r.stdout };
}

const lines = (...l) => l.join("\n") + "\n";
const app = {
  "Gemfile": 'source "https://rubygems.org"\ngem "rails"\ngem "stripe"\n',
  "config/initializers/inflections.rb": lines(
    "ActiveSupport::Inflector.inflections(:en) do |inflect|",
    '  inflect.acronym "UI"',
    '  inflect.irregular "cactus", "cacti"',
    "end"),
  "config/routes.rb": lines(
    "Rails.application.routes.draw do",
    '  root "home#index"',
    "  resources :purchases do",
    "    member do",
    "      post :confirm",
    "    end",
    "  end",
    "  resource :profile, only: [:show]",
    "  namespace :admin do",
    "    resources :users",
    '    get "stats", to: "dashboard#stats"',
    "  end",
    '  get "/health" => "health#show"',
    "  draw :api",
    "end"),
  "config/routes/api.rb": lines(
    "namespace :api do",
    "  resources :purchases, only: [:index]",
    "end"),
  "app/controllers/application_controller.rb": "class ApplicationController < ActionController::Base\nend\n",
  "app/controllers/home_controller.rb": "class HomeController < ApplicationController\n  def index; end\nend\n",
  "app/controllers/purchases_controller.rb": lines(
    "# Lets members place, change and confirm their orders.",
    "class PurchasesController < ApplicationController",
    "  def index",
    "    @purchases = Purchase.all",
    "  end",
    "",
    "  def show",
    '    render "shared/notice" if params[:notice]',
    "  end",
    "",
    "  def confirm",
    "    Purchases::Confirm.call(Purchase.find(params[:id]))",
    "    PurchaseMailer.confirmed(@purchase).deliver_later",
    "  end",
    "",
    "  private",
    "",
    "  def helper_only; end",
    "end"),
  "app/controllers/profiles_controller.rb": "class ProfilesController < ApplicationController\n  def show; end\nend\n",
  "app/controllers/health_controller.rb": "class HealthController < ApplicationController\n  def show; end\nend\n",
  "app/controllers/admin/users_controller.rb": "module Admin\n  class UsersController < ApplicationController\n    def index; @users = User.all; end\n  end\nend\n",
  "app/controllers/admin/dashboard_controller.rb": "class Admin::DashboardController < ApplicationController\n  def stats; end\nend\n",
  "app/controllers/api/purchases_controller.rb": "module Api\n  class PurchasesController < ApplicationController\n    def index; render json: Purchase.all; end\n  end\nend\n",
  "app/views/purchases/index.html.erb": lines(
    '<div data-controller="date-picker purchase--list">',
    "  <% @purchases.each do |b| %>",
    '    <%= render "row", purchase: b %>',
    "  <% end %>",
    "  <%= render UI::ButtonComponent.new(label: \"Book\") %>",
    "  <p>Checkout happens in User time.</p>",
    "</div>"),
  "app/views/purchases/_row.html.erb": "<%# One purchase in the list. %>\n<li><%= purchase.name %></li>\n",
  "app/views/purchases/show.html.erb": "<h1>Purchase</h1>\n",
  "app/views/shared/_notice.html.erb": "<p>Notice</p>\n",
  "app/views/purchase_mailer/confirmed.text.erb": "Confirmed\n",
  "app/mailers/purchase_mailer.rb": "class PurchaseMailer < ApplicationMailer\n  def confirmed(purchase); end\nend\n",
  "app/mailers/application_mailer.rb": "class ApplicationMailer < ActionMailer::Base\nend\n",
  "app/components/ui/button_component.rb": "module UI\n  class ButtonComponent < ViewComponent::Base\n  end\nend\n",
  "app/components/ui/button_component.html.erb": "<button><%= @label %></button>\n",
  "app/javascript/controllers/date_picker_controller.js": "import { Controller } from \"@hotwired/stimulus\";\nexport default class extends Controller {}\n",
  "app/javascript/controllers/purchase/list_controller.js": "import { Controller } from \"@hotwired/stimulus\";\nexport default class extends Controller {}\n",
  "app/models/application_record.rb": "class ApplicationRecord < ActiveRecord::Base\n  primary_abstract_class\nend\n",
  "app/models/reporting_record.rb": "class ReportingRecord < ApplicationRecord\n  self.abstract_class = true\n  connects_to database: { writing: :reporting }\nend\n",
  "app/models/purchase.rb": lines(
    "# frozen_string_literal: true",
    "",
    "# == Schema Information",
    "#",
    "# Table name: purchases",
    "#",
    "#  id :uuid not null, primary key",
    "#",
    "class Purchase < ApplicationRecord",
    "  # Associations",
    "  belongs_to :user",
    "  belongs_to :customer, class_name: \"Person\"",
    "  has_many :line_items",
    "  has_one :invoice",
    "  belongs_to :bookable, polymorphic: true",
    "",
    "  def self.busy",
    "    find_by_sql(<<~SQL)",
    "      SELECT * FROM purchases JOIN invoices ON invoices.purchase_id = purchases.id",
    "      -- Billing::Entry is not code here",
    "    SQL",
    "  end",
    "",
    "  # Status mentions Invoice in a comment only",
    "  def label = \"User #{id}: Invoice\"",
    "end"),
  "app/models/purchase/line_item.rb": "class Purchase::LineItem < ApplicationRecord\n  belongs_to :purchase\nend\n",
  "app/models/line_item.rb": "class LineItem < ApplicationRecord\nend\n",
  "app/models/user.rb": "class User < ApplicationRecord\n  has_many :purchases\nend\n",
  "app/models/admin_user.rb": "class AdminUser < User\nend\n",
  "app/models/person.rb": "class Person < ApplicationRecord\n  self.table_name = \"people_records\"\nend\n",
  "app/models/invoice.rb": "class Invoice < ApplicationRecord\n  belongs_to :purchase\nend\n",
  "app/models/cactus.rb": "class Cactus < ApplicationRecord\nend\n",
  "app/models/legacy.rb": "module Legacy\n  def self.table_name_prefix\n    \"legacy_\"\n  end\nend\n",
  "app/models/legacy/order.rb": "module Legacy\n  class Order < ApplicationRecord\n  end\nend\n",
  "app/models/daily_total.rb": "class DailyTotal < ReportingRecord\nend\n",
  "app/models/concerns/active_storage/patch.rb": "module ActiveStorage\n  module Patch\n  end\nend\n",
  "app/services/purchases/confirm.rb": lines(
    "module Purchases",
    "  # Confirms a purchase and charges the card.",
    "  class Confirm",
    "    Result = Struct.new(:ok)",
    "    def self.call(purchase)",
    "      Payments::Charge.new(purchase).run",
    "      ActiveStorage::Blob.find(1)",
    "      ::Purchase.count",
    "      Result.new(true)",
    "    end",
    "  end",
    "end"),
  "app/services/billing/entry.rb": "module Billing\n  class Entry; end\nend\n",
  "app/services/payments/charge.rb": "module Payments\n  class Charge\n    def run = Stripe::Charge.create(amount: 1)\n  end\nend\n",
  "app/services/payments/base.rb": "module Payments\n  class Base\n    TIMEOUT = 5\n  end\nend\n",
  "app/services/payments/refund.rb": "module Payments\n  class Refund < Base\n    def run = TIMEOUT\n  end\nend\n",
  "lib/tools/report.rb": "require_relative \"helper\"\nrequire \"tools/format\"\nmodule Tools\n  class Report; end\nend\n",
  "lib/tools/helper.rb": "module Tools\n  module Helper; end\nend\n",
  "lib/tools/format.rb": "module Tools\n  module Format; end\nend\n",
  "db/schema.rb": lines(
    "ActiveRecord::Schema[8.0].define(version: 2026_01_01_000000) do",
    '  create_table "purchases", id: :uuid, force: :cascade do |t|',
    '    t.bigint "user_id", null: false',
    '    t.bigint "customer_id"',
    '    t.string "bookable_type"',
    '    t.bigint "bookable_id"',
    "    t.timestamps",
    '    t.index ["user_id"], name: "index_purchases_on_user_id"',
    "  end",
    "",
    '  create_table "users", force: :cascade do |t|',
    '    t.string "email", null: false',
    "  end",
    "",
    '  create_table "people_records", force: :cascade do |t|',
    '    t.string "name"',
    "  end",
    "",
    '  create_table "invoices", force: :cascade do |t|',
    '    t.references "purchase", type: :uuid, foreign_key: true',
    "  end",
    "",
    '  create_table "purchase_line_items", force: :cascade do |t|',
    '    t.uuid "purchase_id"',
    "  end",
    "",
    '  create_table "line_items", force: :cascade do |t|',
    "  end",
    "",
    '  create_table "cacti", force: :cascade do |t|',
    "  end",
    "",
    '  create_table "legacy_orders", id: false, force: :cascade do |t|',
    '    t.string "code", null: false',
    "  end",
    "",
    '  add_foreign_key "purchases", "users"',
    "end"),
  "db/reporting_schema.rb": lines(
    "ActiveRecord::Schema[8.0].define(version: 2026_01_01_000000) do",
    '  create_table "daily_totals", force: :cascade do |t|',
    '    t.date "day"',
    "  end",
    '  create_table "users", force: :cascade do |t|',
    "  end",
    "end"),
  "db/migrate/20260101000000_create_purchases.rb": "class CreatePurchases < ActiveRecord::Migration[8.0]\n  def change\n    create_table :ignored_because_schema_exists\n  end\nend\n",
};
const model = { name: "Projects", exclude: ["db/migrate/**"], root: { id: "w", kind: "world", name: "Projects", children: [
  { id: "web", kind: "container", name: "Web", children: [
    { id: "routes", name: "Routes", paths: ["config/routes.rb", "config/routes/**"] },
    { id: "controllers", name: "Controllers", paths: ["app/controllers/**", "app/mailers/**"] },
    { id: "views", name: "Views", paths: ["app/views/**", "app/components/**"] },
    { id: "js", name: "Stimulus", paths: ["app/javascript/**"] } ] },
  { id: "server", kind: "container", name: "Server", children: [
    { id: "models", name: "Models", paths: ["app/models/**"] },
    { id: "services", name: "Services", paths: ["app/services/**", "lib/**"] },
    { id: "config", name: "Config", paths: ["config/**"] } ] },
  { id: "db", kind: "datastore", tables: true, name: "Database", paths: ["db/**"] },
  { id: "rdb", kind: "datastore", tables: ["reporting"], name: "Reporting database" },
  { id: "outside", kind: "outside", name: "Outside", children: [
    { id: "stripe", kind: "external", name: "Stripe", detect: { packages: ["Stripe"] } } ] },
] } };

const r = atlas(app, model);

test("constants resolve like Ruby: nesting, superclass, top level, no wrapper-only namespaces", () => {
  const has = (e) => assert.ok(r.edges.has(e), `missing ${e}`);
  const no = (e) => assert.ok(!r.edges.has(e), `unexpected ${e}`);
  has("app/controllers/purchases_controller.rb -> app/services/purchases/confirm.rb");
  has("app/controllers/purchases_controller.rb -> app/models/purchase.rb");
  has("app/controllers/purchases_controller.rb -> app/controllers/application_controller.rb");
  has("app/services/purchases/confirm.rb -> app/services/payments/charge.rb");
  has("app/services/purchases/confirm.rb -> app/models/purchase.rb"); // ::Purchase
  has("app/services/payments/refund.rb -> app/services/payments/base.rb"); // superclass Base inside module Payments, TIMEOUT via superclass
  has("app/controllers/admin/users_controller.rb -> app/models/user.rb");
  has("app/models/admin_user.rb -> app/models/user.rb");
  // the patch file only wraps ActiveStorage: ActiveStorage::Blob is Rails, not this file
  no("app/services/purchases/confirm.rb -> app/models/concerns/active_storage/patch.rb");
  // words in strings, comments and heredocs are not code
  no("app/models/purchase.rb -> app/services/billing/entry.rb"); // Billing::Entry is only named inside a heredoc
});

test("Rails conventions: associations, routes, renders, Stimulus, components, requires", () => {
  const has = (e) => assert.ok(r.labelled.has(e) || r.edges.has(e), `missing ${e}`);
  const no = (e) => assert.ok(!r.edges.has(e), `unexpected ${e}`);
  has("app/models/purchase.rb -> app/models/user.rb");
  has("app/models/purchase.rb -> app/models/person.rb"); // class_name: "Person"
  has("app/models/purchase.rb -> app/models/purchase/line_item.rb"); // has_many :line_items: Rails tries Purchase::LineItem first
  has("app/models/purchase.rb -> app/models/invoice.rb");
  has("config/routes.rb -> app/controllers/home_controller.rb [routes]");
  has("config/routes.rb -> app/controllers/purchases_controller.rb [routes]");
  has("config/routes.rb -> app/controllers/profiles_controller.rb [routes]"); // resource :profile -> ProfilesController
  has("config/routes.rb -> app/controllers/admin/users_controller.rb [routes]");
  has("config/routes.rb -> app/controllers/admin/dashboard_controller.rb [routes]");
  has("config/routes.rb -> app/controllers/health_controller.rb [routes]");
  has("config/routes.rb -> config/routes/api.rb [routes]");
  has("config/routes/api.rb -> app/controllers/api/purchases_controller.rb [routes]");
  no("config/routes.rb -> app/controllers/api/purchases_controller.rb");
  has("app/controllers/purchases_controller.rb -> app/views/purchases/index.html.erb [renders]");
  has("app/controllers/purchases_controller.rb -> app/views/purchases/show.html.erb [renders]");
  has("app/controllers/purchases_controller.rb -> app/views/shared/_notice.html.erb [renders]");
  has("app/mailers/purchase_mailer.rb -> app/views/purchase_mailer/confirmed.text.erb [renders]");
  has("app/views/purchases/index.html.erb -> app/views/purchases/_row.html.erb [renders]");
  has("app/views/purchases/index.html.erb -> app/components/ui/button_component.rb");
  has("app/components/ui/button_component.rb -> app/components/ui/button_component.html.erb [renders]");
  has("app/views/purchases/index.html.erb -> app/javascript/controllers/date_picker_controller.js [stimulus]");
  has("app/views/purchases/index.html.erb -> app/javascript/controllers/purchase/list_controller.js [stimulus]");
  no("app/views/purchases/index.html.erb -> app/models/user.rb"); // "User" in HTML text
  has("lib/tools/report.rb -> lib/tools/helper.rb");
  has("lib/tools/report.rb -> lib/tools/format.rb");
  has("app/services/payments/charge.rb -> stripe");
});

test("tables: schema.rb per database, keys, models mapped with STI, table_name, prefixes and inflections", () => {
  const t = (k) => r.node("t:" + k);
  for (const k of ["purchases", "users", "people_records", "invoices", "purchase_line_items", "line_items", "cacti", "legacy_orders", "reporting.daily_totals", "reporting.users"]) assert.ok(t(k), `table ${k}`);
  assert.ok(!t("ignored_because_schema_exists"), "migrations are read only when there is no schema");
  assert.equal(t("reporting.daily_totals").parent, "rdb");
  assert.equal(t("purchases").parent, "db");
  const cols = (k) => Object.fromEntries(t(k).columns.map((c) => [c.n, c]));
  assert.equal(cols("purchases").id.k, "pk"); assert.equal(cols("purchases").id.t, "uuid");
  assert.equal(cols("purchases").user_id.k, "fk");
  assert.ok(cols("purchases").created_at);
  assert.equal(cols("invoices").purchase_id.k, "fk");
  assert.ok(!cols("legacy_orders").id, "id: false has no id column");
  const maps = (f, k) => assert.ok(r.labelled.has(`${f} -> t:${k} [maps]`), `${f} maps ${k}`);
  maps("app/models/purchase.rb", "purchases");
  maps("app/models/purchase/line_item.rb", "purchase_line_items");
  maps("app/models/line_item.rb", "line_items");
  maps("app/models/admin_user.rb", "users"); // single-table inheritance
  maps("app/models/person.rb", "people_records");
  maps("app/models/cactus.rb", "cacti"); // the app's own irregular
  maps("app/models/legacy/order.rb", "legacy_orders");
  maps("app/models/daily_total.rb", "reporting.daily_totals"); // connects_to the reporting database
  assert.ok(!r.edges.has("app/models/application_record.rb -> t:application_records"));
  // foreign keys: add_foreign_key, t.references, and belongs_to without a constraint
  assert.ok(r.edges.has("t:purchases -> t:users"));
  assert.ok(r.edges.has("t:invoices -> t:purchases"));
  assert.ok(r.edges.has("t:purchases -> t:people_records"));
  assert.ok(r.edges.has("t:purchase_line_items -> t:purchases"));
  assert.ok(r.labelled.has("app/models/purchase.rb -> t:invoices [SQL]"));
});

test("summaries: doc comments, not magic comments, annotate blocks or section comments", () => {
  assert.equal(r.node("app/controllers/purchases_controller.rb").summary, "Lets members place, change and confirm their orders.");
  assert.equal(r.node("app/services/purchases/confirm.rb").summary, "Confirms a purchase and charges the card.");
  assert.equal(r.node("app/models/purchase.rb").summary, "Model for the purchases table");
  assert.equal(r.node("app/controllers/admin/users_controller.rb").summary, "Actions: index");
  assert.equal(r.node("app/views/purchases/_row.html.erb").summary, "One purchase in the list.");
});

test("structure.sql with ALTER TABLE foreign keys, annotate-only and migration-only apps", () => {
  const sql = atlas({
    "Gemfile": "gem 'rails'\n",
    "app/models/post.rb": "class Post < ApplicationRecord\n  belongs_to :author, class_name: 'User'\nend\n",
    "app/models/user.rb": "class User < ApplicationRecord\nend\n",
    "db/structure.sql": lines(
      "CREATE TABLE public.posts (", "    id bigint NOT NULL,", "    author_id bigint", ");",
      "CREATE TABLE public.users (", "    id bigint NOT NULL", ");",
      "ALTER TABLE ONLY public.posts", "    ADD CONSTRAINT fk_rails_1 FOREIGN KEY (author_id) REFERENCES public.users(id);"),
  }, { name: "s", exclude: ["db/**"], root: { id: "w", kind: "world", name: "s", children: [
    { id: "m", name: "Models", paths: ["app/**"] }, { id: "db", kind: "datastore", tables: true, name: "DB" }] } });
  assert.ok(sql.edges.has("t:posts -> t:users"));
  assert.equal(sql.node("t:posts").columns.find((c) => c.n === "author_id").k, "fk");
  assert.ok(sql.labelled.has("app/models/post.rb -> t:posts [maps]"));

  const ann = atlas({
    "Gemfile": "gem 'rails'\n",
    "app/models/topic.rb": lines("class Topic < ActiveRecord::Base", "end", "", "# == Schema Information", "#", "# Table name: topics", "#",
      "#  id      :integer          not null, primary key", "#  user_id :integer", "#  tags    :string           is an Array", "#",
      "# Foreign Keys", "#", "#  fk_rails_x  (user_id => users.id)", "#"),
  }, { name: "a", root: { id: "w", kind: "world", name: "a", children: [
    { id: "m", name: "Models", paths: ["app/**"] }, { id: "db", kind: "datastore", tables: true, name: "DB" }] } });
  const cols = Object.fromEntries(ann.node("t:topics").columns.map((c) => [c.n, c]));
  assert.equal(cols.id.k, "pk"); assert.equal(cols.user_id.k, "fk"); assert.equal(cols.tags.t, "string[]");
  assert.ok(ann.labelled.has("app/models/topic.rb -> t:topics [maps]"));

  const mig = atlas({
    "Gemfile": "gem 'rails'\n",
    "db/migrate/20260101000000_create_posts.rb": "class CreatePosts < ActiveRecord::Migration[7.1]\n  def change\n    create_table :posts do |t|\n      t.string :title\n      t.references :user, foreign_key: true\n    end\n    create_table :users\n  end\nend\n",
    "db/migrate/20260102000000_more.rb": "class More < ActiveRecord::Migration[7.1]\n  def change\n    add_column :posts, :body, :text\n    rename_column :posts, :title, :headline\n    remove_column :posts, :body\n  end\nend\n",
  }, { name: "m", exclude: ["db/migrate/**"], root: { id: "w", kind: "world", name: "m", children: [
    { id: "x", name: "X", paths: ["**"] }, { id: "db", kind: "datastore", tables: true, name: "DB" }] } });
  assert.deepEqual(mig.node("t:posts").columns.map((c) => c.n), ["id", "headline", "user_id"]);
  assert.ok(mig.edges.has("t:posts -> t:users"));
});

test("the inflector follows ActiveSupport", () => {
  const inf = makeInflector("/nonexistent");
  for (const [s, p] of [["person", "people"], ["category", "categories"], ["status", "statuses"], ["address", "addresses"], ["analysis", "analyses"], ["mouse", "mice"], ["equipment", "equipment"], ["team_membership", "team_memberships"], ["quiz", "quizzes"], ["matrix", "matrices"], ["sheep", "sheep"]]) {
    assert.equal(inf.pluralize(s), p, `pluralize ${s}`);
    assert.equal(inf.singularize(p), s, `singularize ${p}`);
  }
  assert.equal(inf.camelize("admin/api_keys"), "Admin::ApiKeys");
  assert.equal(inf.underscore("Admin::APIKeys"), "admin/api_keys");
  assert.equal(inf.underscore("HTMLParser"), "html_parser");
  assert.equal(inf.tableize("Admin::LineItem"), "line_items");
});

test("the scanner blanks strings, heredocs, %-literals, regexps and comments, and keeps code", () => {
  const src = lines(
    "x = \"Foo #{Bar.new(\"Baz\")} Qux\"",
    "y = <<~SQL.squish + Real1",
    "  SELECT Fake1 FROM t",
    "SQL",
    "z = %w[Fake2 Fake3] + [Real2]",
    "w = str =~ /Fake4 \"#/ && Real3",
    "=begin",
    "Fake5",
    "=end",
    "v = a / b / Real4 # Fake6",
    "__END__",
    "Fake7");
  const code = scanRuby(src).code;
  for (const w of ["Real1", "Real2", "Real3", "Real4"]) assert.ok(code.includes(w), `kept ${w}`);
  for (const w of ["Fake1", "Fake2", "Fake3", "Fake4", "Fake5", "Fake6", "Fake7", "Qux"]) assert.ok(!code.includes(w), `blanked ${w}`);
  assert.equal(code.split("\n").length, src.split("\n").length);
  const p = parseRuby("a.rb", lines("module A", "  module B", "    class C < D", "      E = Struct.new(:x)", "    end", "  end", "  class F::G; end", "end"));
  assert.deepEqual(p.decls.map((d) => d.full), ["A", "A::B", "A::B::C", "A::B::C::E", "A::F::G"]);
  assert.equal(rubyComment("x.rb", lines("# frozen_string_literal: true", "", "module X", "  # Does the thing.", "  class Y", "  end", "end")), "Does the thing.");
  assert.equal(rubyComment("x.rb", lines("class Y", "  # Associations", "  belongs_to :z", "end")), "");
});

test("found on real apps: patches, own code, interpolation, Data.define, multi-line options, engines, Stimulus beside views", () => {
  const r2 = atlas({
    "Gemfile": "gem 'rails'\n",
    "config/initializers/time_patch.rb": "class Time\n  class << self\n    def find_zone!(z) = z\n  end\nend\n",
    "Gemfile.lock": "GEM\n  remote: https://rubygems.org/\n  specs:\n    kaminari (1.2.2)\n    rails (8.0.0)\n",
    "config/initializers/kaminari.rb": "module Kaminari\n  module Helpers\n    def x; end\n  end\nend\n",
    "config/initializers/mini_sql.rb": "::DB = MiniSql::Connection.get(nil)\n",
    "app/services/dispatcher.rb": "class Dispatcher\n  def call = DB.exec('x')\nend\n",
    "app/models/country.rb": "class Country < ApplicationRecord\nend\n",
    "app/models/person.rb": "class Person < ApplicationRecord\nend\n",
    "app/models/region.rb": "class Region < ApplicationRecord\nend\n",
    "app/models/limits.rb": "module Limits\n  MAX = 5\nend\n",
    "app/models/project.rb": lines(
      "class Project < ApplicationRecord",
      "  belongs_to :owner,",
      '    class_name: "Person",',
      "    optional: true",
      "  def when = Time.current",
      "  def where = Kaminari::Helpers.x",
      "  def label = \"Project #{Billing::Receipt.name} #{h(\"a\")}\"",
      "  def opts = { Region: 1 }",
      "  def range = (1..Limits::MAX)",
      "  def pattern = /x\"y/ && Ai::Tool",
      "  RE = %r{a#{Person.name}}",
      "  def m(s) = s =~ /",
      "    [\"']  # a quote inside an /x regexp",
      "  /x",
      "  def after_regex = Jobs.enqueue(:x)",
      "  def heredoc = <<~TXT",
      "    #{Country.count} countries",
      "  TXT",
      "end"),
    "app/services/billing/receipt.rb": "Billing::Receipt = Data.define(:amount)\n",
    "app/models/billing.rb": "module Billing\n  def self.post; end\nend\n",
    "lib/agents/tool.rb": "module Ai\n  class Tool\n    MAX_BODY = 30\n  end\nend\n",
    "lib/agents/search.rb": "module Ai\n  class Search < Tool\n  end\nend\n",
    "app/jobs/base.rb": "module Jobs\n  def self.enqueue(name); end\n  class Base\n  end\nend\n",
    "app/jobs/regular/cleanup.rb": "module Jobs\n  class Cleanup < ::Jobs::Base\n    def execute = Jobs.enqueue(:again)\n  end\nend\n",
    "app/controllers/application_controller.rb": "class ApplicationController < ActionController::Base\nend\n",
    "app/controllers/admin_controller.rb": lines("class AdminController < ApplicationController", '  layout "admin"', "  def self.helper; end", "  class << self", "    def build; end", "  end", "  def index; end", "end"),
    "app/views/layouts/application.html.erb": "<%= yield %>\n",
    "app/views/layouts/admin.html.erb": "<%= yield %>\n",
    "app/views/ui/item.rb": "class UI::Item < Phlex::HTML\nend\n",
    "app/views/ui/item_controller.js": "export default class {}\n",
    "app/views/ui/list.rb": "class UI::List < Phlex::HTML\n  def view_template = div(data_controller: \"ui--item\")\nend\n",
    "app/controllers/channels_controller.rb": "class ChannelsController < ApplicationController\nend\n",
    "plugins/chat/plugin.rb": "# name: chat\n# about: Adds chat to the forum.\nDiscourse::Application.routes.append do\n  mount ::Chat::Engine, at: \"/chat\"\nend\n",
    "plugins/chat/lib/chat/engine.rb": "module ::Chat\n  class Engine < ::Rails::Engine\n    isolate_namespace Chat\n  end\nend\n",
    "plugins/chat/config/routes.rb": "Chat::Engine.routes.draw do\n  get \"/channels\" =>\n    \"channels#index\"\nend\n",
    "plugins/chat/app/controllers/chat/channels_controller.rb": "module Chat\n  class ChannelsController < ::ApplicationController\n  end\nend\n",
    "plugins/chat/app/models/chat/channel.rb": "module Chat\n  class Channel < ActiveRecord::Base\n  end\nend\n",
    "app/services/report.rb": lines("class Report", '  NOTE = "Please update contacts from customers"', '  SQL = "SELECT day FROM daily_totals JOIN people ON people.id = daily_totals.person_id"', "end"),
    "db/schema.rb": lines("ActiveRecord::Schema[8.0].define(version: 1) do", '  create_table "projects" do |t|', '    t.bigint "owner_id"', "  end",
      '  create_table "people" do |t|', "  end", '  create_table "contacts" do |t|', "  end", '  create_table "customers" do |t|', "  end",
      '  create_table "countries" do |t|', "  end", '  create_table "chat_channels" do |t|', "  end", "end"),
    "db/reporting_schema.rb": "ActiveRecord::Schema[8.0].define(version: 1) do\n  create_table \"daily_totals\" do |t|\n  end\nend\n",
  }, { name: "t", root: { id: "w", kind: "world", name: "t", children: [
    { id: "a", name: "App", paths: ["app/**", "lib/**", "config/**", "plugins/**"] },
    { id: "db", kind: "datastore", tables: true, name: "DB" }] } });
  const has = (e) => assert.ok(r2.edges.has(e) || r2.labelled.has(e), `missing ${e}`);
  const no = (e) => assert.ok(!r2.edges.has(e), `unexpected ${e}`);
  no("app/models/project.rb -> config/initializers/time_patch.rb"); // patches of Ruby's Time claim nothing
  no("app/models/project.rb -> config/initializers/kaminari.rb");      // nor patches of a gem
  no("app/models/project.rb -> app/models/region.rb");              // "Region:" is a hash label, not a constant
  has("app/models/project.rb -> app/models/person.rb");             // class_name: on the next line
  has("app/services/dispatcher.rb -> config/initializers/mini_sql.rb"); // ::DB = … in an initializer is the app's own
  has("app/models/project.rb -> app/services/billing/receipt.rb");   // inside "#{…}", and Billing::Receipt = Data.define
  no("app/models/project.rb -> app/models/billing.rb");
  has("app/models/project.rb -> app/models/limits.rb");             // after a range's ".."
  has("app/models/project.rb -> lib/agents/tool.rb");               // after a regexp with a quote in it
  has("app/models/project.rb -> app/jobs/base.rb");                 // after a multi-line /x regexp; Jobs has methods of its own
  has("app/models/project.rb -> app/models/country.rb");            // inside a heredoc's "#{…}"
  has("lib/agents/search.rb -> lib/agents/tool.rb");             // a class with a constant inside, off the Zeitwerk path
  has("app/jobs/regular/cleanup.rb -> app/jobs/base.rb");
  has("app/controllers/admin_controller.rb -> app/views/layouts/admin.html.erb [renders]");
  has("app/controllers/application_controller.rb -> app/views/layouts/application.html.erb [renders]");
  has("app/views/ui/item.rb -> app/views/ui/item_controller.js [stimulus]");
  has("app/views/ui/list.rb -> app/views/ui/item_controller.js [stimulus]");
  has("plugins/chat/config/routes.rb -> plugins/chat/app/controllers/chat/channels_controller.rb [routes]");
  no("plugins/chat/config/routes.rb -> app/controllers/channels_controller.rb");
  has("plugins/chat/app/models/chat/channel.rb -> t:chat_channels [maps]"); // isolate_namespace Chat: chat_ prefix
  has("app/services/report.rb -> t:reporting.daily_totals [SQL]");
  has("app/services/report.rb -> t:people [SQL]");
  no("app/services/report.rb -> t:contacts");
  no("app/services/report.rb -> t:customers");
  assert.equal(r2.node("app/controllers/admin_controller.rb").summary, "Actions: index");
  assert.equal(r2.node("plugins/chat/plugin.rb").summary, "Adds chat to the forum.");
});

test("cross-database foreign keys keep their target; annotate without a database name follows its model", () => {
  const r3 = atlas({
    "Gemfile": "gem 'rails'\n",
    "app/models/user.rb": "class User < ApplicationRecord\nend\n",
    "app/models/reporting_record.rb": "class ReportingRecord < ActiveRecord::Base\n  self.abstract_class = true\n  connects_to database: { writing: :reporting }\nend\n",
    "app/models/daily_total.rb": lines("# == Schema Information", "#", "# Table name: daily_totals", "#", "#  id :bigint not null, primary key", "#",
      "class DailyTotal < ReportingRecord", "  belongs_to :user", "end"),
    "db/schema.rb": "ActiveRecord::Schema[8.0].define(version: 1) do\n  create_table \"users\" do |t|\n  end\nend\n",
    "db/reporting_schema.rb": "ActiveRecord::Schema[8.0].define(version: 1) do\n  create_table \"daily_totals\" do |t|\n    t.bigint \"user_id\"\n  end\n  create_table \"users\" do |t|\n  end\nend\n",
  }, { name: "x", root: { id: "w", kind: "world", name: "x", children: [
    { id: "a", name: "App", paths: ["app/**"] }, { id: "db", kind: "datastore", tables: true, name: "DB" }] } });
  assert.ok(r3.edges.has("t:reporting.daily_totals -> t:users"));
  assert.ok(!r3.edges.has("t:reporting.daily_totals -> t:reporting.users"));
  assert.ok(!r3.node("t:daily_totals"), "no phantom primary table");
});

test("structure.sql keeps whole types and ALTER TABLE primary keys", () => {
  const r4 = atlas({
    "db/structure.sql": lines("CREATE TABLE public.posts (", "    id bigint NOT NULL,", "    title character varying(255) NOT NULL,", "    created_at timestamp without time zone", ");",
      "ALTER TABLE ONLY public.posts", "    ADD CONSTRAINT posts_pkey PRIMARY KEY (id);"),
    "app/x.rb": "class X\nend\n",
  }, { name: "s", root: { id: "w", kind: "world", name: "s", children: [{ id: "a", name: "A", paths: ["app/**"] }, { id: "db", kind: "datastore", tables: true, name: "DB" }] } });
  const cols = Object.fromEntries(r4.node("t:posts").columns.map((c) => [c.n, c]));
  assert.equal(cols.title.t, "character varying(255)");
  assert.equal(cols.created_at.t, "timestamp without time zone");
  assert.equal(cols.id.k, "pk");
});

test("history in a repo without Ruby code does not crash on a Ruby file", () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-rbh-"));
  const env = { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "commit.gpgsign", GIT_CONFIG_VALUE_0: "false", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const git = (...a) => assert.equal(spawnSync("git", ["-C", repo, ...a], { env }).status, 0, `git ${a.join(" ")}`);
  git("init", "-q");
  fs.writeFileSync(path.join(repo, "a.js"), "export const a = 1;\n");
  fs.writeFileSync(path.join(repo, "tool.rb"), "class Tool\nend\n");
  git("add", "."); git("commit", "-qm", "one");
  fs.writeFileSync(path.join(repo, "tool.rb"), "class Tool\n  X = 1\nend\n");
  git("commit", "-qam", "two");
  fs.mkdirSync(path.join(repo, ".atlas"));
  fs.writeFileSync(path.join(repo, ".atlas", "model.json"), JSON.stringify({ name: "h", extensions: [".js"], root: { id: "w", kind: "world", name: "h", children: [{ id: "a", name: "A", paths: ["**"] }] } }));
  const r = spawnSync(process.execPath, [build, path.join(repo, ".atlas", "model.json"), "--out", path.join(repo, "out.html")], { encoding: "utf8" });
  fs.rmSync(repo, { recursive: true, force: true });
  assert.equal(r.status, 0, r.stderr);
});

test("second review: renders over lines, layouts, engine routes, Stimulus forms, alias constants, associations, HABTM, SQL", () => {
  const r = atlas({
    "Gemfile": "gem 'rails'\n",
    "app/models/application_record.rb": "class ApplicationRecord < ActiveRecord::Base\n  primary_abstract_class\nend\n",
    "app/models/primary_record.rb": "class PrimaryRecord < ActiveRecord::Base\n  primary_abstract_class\nend\n",
    "app/models/post.rb": "class Post < PrimaryRecord\nend\n",
    "app/models/web_hook.rb": "class WebHook < ApplicationRecord\n  has_and_belongs_to_many :groups\nend\n",
    "app/models/group.rb": "class Group < ApplicationRecord\n  has_and_belongs_to_many :web_hooks\nend\n",
    "app/models/shop/catalog.rb": "class Shop::Catalog < ApplicationRecord\n  has_many :products\nend\n",
    "app/models/shop/product.rb": "class Shop::Product < ApplicationRecord\nend\n",
    "app/models/product.rb": "class Product < ApplicationRecord\nend\n",
    "app/jobs/base.rb": "module Jobs\n  def self.enqueue(n); end\nend\n",
    "app/jobs/regular/auto_index.rb": "module Jobs\n  AutoIndex = OtherIndex\nend\n",
    "lib/flows/published_trigger.rb": "module Flows\n  PublishedTrigger =\n    Data.define(:id) do\n      def go = 1\n    end\nend\n",
    "lib/flows.rb": "module Flows\n  def self.setup; end\nend\n",
    "app/services/user.rb": "class UserThing\n  def a = Jobs.enqueue(:x)\n  def b = Flows.setup\n  def c = Product\nend\n",
    "app/services/sync.rb": lines("class Sync",
      '  A = "UPDATE posts p SET title = 1 FROM groups g WHERE g.id = p.id"',
      '  B = "SELECT purchase_id FROM `analytics.web_hooks` WHERE 1 = 1"', "end"),
    "app/controllers/application_controller.rb": lines("class ApplicationController < ActionController::Base", "  layout :set_layout",
      "  def set_layout = crawler? ? \"crawler\" : \"application\"",
      "  def gone", "    render status: 503,", '           layout: "no_ember",', '           template: "exceptions/gone"', "  end", "end"),
    "app/controllers/admin/exports_controller.rb": "class Admin::ExportsController <\n  Admin::BaseController\nend\n",
    "app/controllers/admin/base_controller.rb": "class Admin::BaseController < ApplicationController\nend\n",
    "app/views/layouts/application.html.erb": "<%= yield %>\n",
    "app/views/layouts/crawler.html.erb": "<%= yield %>\n",
    "app/views/layouts/no_ember.html.erb": "<%= yield %>\n",
    "app/views/exceptions/gone.html.erb": "gone\n",
    "app/javascript/controllers/dropdown_controller.js": "export default class {}\n",
    "app/javascript/controllers/settings/panel_controller.js": "export default class {}\n",
    "app/javascript/controllers/char_counter_controller.js": "export default class {}\n",
    "app/views/admin/tool.rb": lines("class Admin::Tool < Phlex::HTML", '  SECTION = "settings--panel"',
      '  def view_template = div(data: { :controller => "dropdown" })',
      "  def a = div(data: { controller: SECTION })", '  def b = div(data: { controller: tokens("char-counter", x) })', "end"),
    "plugins/checklist/lib/checklist/engine.rb": "module ::Checklist\n  class Engine < ::Rails::Engine\n    isolate_namespace Checklist\n  end\nend\n",
    "plugins/checklist/config/routes.rb": 'Checklist::Engine.routes.draw { put "/toggle" => "checkboxes#toggle" }\n',
    "plugins/checklist/app/controllers/checklist/checkboxes_controller.rb": "module Checklist\n  class CheckboxesController < ::ApplicationController\n  end\nend\n",
    "plugins/chat_int/plugin.rb": lines("module ::ChatInt", "  class AdminEngine < ::Rails::Engine", "    isolate_namespace ChatInt", "  end", "end",
      "ChatInt::AdminEngine.routes.draw do", '  get "" => "chat#respond"', "end",
      "ChatInt::AdminEngine.routes.draw { get '/x' => 'public#post' }"),
    "plugins/chat_int/app/controllers/chat_int/chat_controller.rb": "module ChatInt\n  class ChatController < ::ApplicationController\n  end\nend\n",
    "plugins/chat_int/app/controllers/public_controller.rb": "class ChatInt::PublicController < ::ApplicationController\nend\n",
    "config/routes.rb": lines("Rails.application.routes.draw do",
      '  scope "/ai", defaults: {', "    format: :json,", "  } do", '    get "/c" => "classifications#index"', "  end", "end"),
    "app/controllers/classifications_controller.rb": "class ClassificationsController < ApplicationController\nend\n",
    "db/schema.rb": lines("ActiveRecord::Schema[8.0].define(version: 1) do", '  create_table "posts" do |t|', "  end",
      '  create_table "web_hooks" do |t|', "  end", '  create_table "groups" do |t|', "  end",
      '  create_table "groups_web_hooks", id: false do |t|', '    t.bigint "web_hook_id"', '    t.bigint "group_id"', "  end", "end"),
  }, { name: "r", root: { id: "w", kind: "world", name: "r", children: [
    { id: "a", name: "App", paths: ["app/**", "lib/**", "config/**", "plugins/**"] },
    { id: "db", kind: "datastore", tables: true, name: "DB" }] } });
  const has = (e) => assert.ok(r.edges.has(e) || r.labelled.has(e), `missing ${e}`);
  const no = (e) => assert.ok(!r.edges.has(e), `unexpected ${e}`);
  has("app/models/post.rb -> t:posts [maps]");                       // primary_abstract_class: no single-table inheritance
  has("t:groups_web_hooks -> t:web_hooks");                          // has_and_belongs_to_many
  has("t:groups_web_hooks -> t:groups");
  has("app/models/shop/catalog.rb -> app/models/shop/product.rb"); // Owner::X, then Shop::X, then X
  no("app/models/shop/catalog.rb -> app/models/product.rb");
  has("app/services/user.rb -> app/jobs/base.rb");
  no("app/services/user.rb -> app/jobs/regular/auto_index.rb");      // a file that only adds Jobs::AutoIndex
  has("app/services/user.rb -> lib/flows.rb");
  no("app/services/user.rb -> lib/flows/published_trigger.rb");
  has("app/services/sync.rb -> t:posts [SQL]");                      // UPDATE posts p SET … FROM groups g
  has("app/services/sync.rb -> t:groups [SQL]");
  no("app/services/sync.rb -> t:web_hooks");                         // `analytics.web_hooks` is BigQuery
  has("app/controllers/application_controller.rb -> app/views/layouts/application.html.erb [renders]"); // layout :set_layout
  has("app/controllers/application_controller.rb -> app/views/layouts/crawler.html.erb [renders]");
  has("app/controllers/application_controller.rb -> app/views/layouts/no_ember.html.erb [renders]");
  has("app/controllers/application_controller.rb -> app/views/exceptions/gone.html.erb [renders]");  // options over lines
  has("app/views/admin/tool.rb -> app/javascript/controllers/dropdown_controller.js [stimulus]");
  has("app/views/admin/tool.rb -> app/javascript/controllers/settings/panel_controller.js [stimulus]");
  has("app/views/admin/tool.rb -> app/javascript/controllers/char_counter_controller.js [stimulus]");
  has("plugins/checklist/config/routes.rb -> plugins/checklist/app/controllers/checklist/checkboxes_controller.rb [routes]");
  has("plugins/chat_int/plugin.rb -> plugins/chat_int/app/controllers/chat_int/chat_controller.rb [routes]");
  has("plugins/chat_int/plugin.rb -> plugins/chat_int/app/controllers/public_controller.rb [routes]");
  has("config/routes.rb -> app/controllers/classifications_controller.rb [routes]");
  has("app/controllers/admin/exports_controller.rb -> app/controllers/admin/base_controller.rb");
  const p = parseRuby("app/controllers/admin/exports_controller.rb", "class Admin::ExportsController <\n  Admin::BaseController\nend\n");
  assert.equal(p.decls[0].sup, "Admin::BaseController");
});

test("HAML and Slim: code over lines, filters, Slim attributes", () => {
  const refs = (f, t) => [...new Set(parseRuby(f, t).refs.map((x) => x.name))].sort();
  assert.deepEqual(refs("a.html.haml", '= render Cards::Card.new(title: "x",\n  body: Cards::Body.new)\n:markdown\n  - Use Billing\n%p Hi\n'), ["Cards::Body", "Cards::Card"]);
  assert.deepEqual(refs("b.html.slim", "div class=Theme.css_class\nmarkdown:\n  - Use Billing\nruby:\n  x = Widget.first\n"), ["Theme", "Widget"]);
});

test("history of an app in a folder of a bigger repo: its own commits, with paths from its folder", () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-mono-"));
  const env = { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "commit.gpgsign", GIT_CONFIG_VALUE_0: "false", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const git = (...a) => assert.equal(spawnSync("git", ["-C", repo, ...a], { env }).status, 0, `git ${a.join(" ")}`);
  const put = (f, t) => { fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true }); fs.writeFileSync(path.join(repo, f), t); };
  git("init", "-q");
  put("rails/app/models/project.rb", "class Project < ApplicationRecord\nend\n");
  put("rails/app/models/purchase.rb", "class Purchase < ApplicationRecord\nend\n");
  put("web/index.js", "export const a = 1;\n");
  git("add", "."); git("commit", "-qm", "one");
  put("rails/app/models/purchase.rb", "class Purchase < ApplicationRecord\n  belongs_to :project\nend\n");
  git("commit", "-qam", "purchase knows its project");
  put("web/index.js", "export const a = 2;\n");
  git("commit", "-qam", "web only");
  put("rails/.atlas/model.json", JSON.stringify({ name: "m", root: { id: "w", kind: "world", name: "m", children: [{ id: "a", name: "A", paths: ["app/**"] }] } }));
  const out = path.join(repo, "rails", ".atlas", "atlas.html");
  const r = spawnSync(process.execPath, [build, path.join(repo, "rails", ".atlas", "model.json"), "--out", out], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const d = JSON.parse(fs.readFileSync(out, "utf8").match(/const DATA=(.*?)<\/script>/s)[1].trim().replace(/;$/, ""));
  fs.rmSync(repo, { recursive: true, force: true });
  assert.deepEqual(d.history.commits[0].files.map((f) => f.st).sort(), ["A", "A"]); // new files stay new with --relative
  const subjects = d.history.commits.map((c) => c.s);
  assert.deepEqual(subjects, ["one", "purchase knows its project"]); // "web only" is not this app's
  const c = d.history.commits[1];
  assert.deepEqual(c.files.map((f) => f.p), ["app/models/purchase.rb"]);
  assert.deepEqual(c.edges.add, [["f:app/models/purchase.rb", "f:app/models/project.rb"]]);
});

test("model trials: enqueued jobs, Pundit, renders by class, fallbacks, developer notes, globs, constant prefixes", () => {
  const r = atlas({
    "Gemfile": "gem 'rails'\n",
    "app/jobs/base.rb": "module Jobs\n  def self.enqueue(n, a = {}); end\n  class Base\n  end\nend\n",
    "app/jobs/regular/process_post.rb": "module Jobs\n  class ProcessPost < ::Jobs::Base\n    def execute(args); end\n  end\nend\n",
    "app/jobs/scheduled/clean_up.rb": "module Jobs\n  class CleanUp < ::Jobs::Base\n    every 1.day\n    def execute(args); end\n  end\nend\n",
    "app/sidekiq/sync_job.rb": "class SyncJob\n  include Sidekiq::Job\n  sidekiq_options queue: :low\n  def perform; end\nend\n",
    "app/models/post.rb": "class Post < ApplicationRecord\n  def later = Jobs.enqueue(:process_post, id: 1)\n  def sync = SyncJob.perform_async\nend\n",
    "app/policies/project_policy.rb": "class ProjectPolicy\n  def show? = true\n  def update? = true\nend\n",
    "app/policies/admin/project_policy.rb": "class Admin::ProjectPolicy\n  def show? = true\nend\n",
    "app/policies/purchase_policy.rb": "class PurchasePolicy\n  def index? = true\nend\n",
    "app/controllers/projects_controller.rb": "class ProjectsController < ApplicationController\n  def show\n    authorize @project\n    render Projects::Show.new(project: @project)\n  end\n  def index = policy_scope(Purchase)\nend\n",
    "app/controllers/admin/projects_controller.rb": "class Admin::ProjectsController < ApplicationController\n  def show = authorize(@project)\nend\n",
    "app/views/projects/show.rb": "class Projects::Show < Phlex::HTML\nend\n",
    "app/mailers/project_mailer.rb": "class ProjectMailer < ApplicationMailer\n  def confirmed; end\n  def cancelled; end\nend\n",
    "lib/email/receiver.rb": "# If you add a new error, add it to the list below.\n\n# Reads mail that comes in.\nclass Receiver\nend\n",
    "app/services/stripe_sync.rb": "class StripeSync\n  def go = Aws::MediaConvert::Client.new\nend\n",
    "app/jobs/onceoff/fix_staged_users.rb": "class FixStagedUsers\nend\n",
    "app/models/tag.rb": "class Tag < ApplicationRecord\nend\n",
  }, { name: "j", root: { id: "w", kind: "world", name: "j", children: [
    { id: "tags", name: "Tags", paths: ["app/**/tag*"] },
    { id: "a", name: "App", paths: ["app/**", "lib/**"] },
    { id: "aws", kind: "external", name: "AWS", detect: { packages: ["Aws::MediaConvert"] } }] } });
  const has = (e) => assert.ok(r.edges.has(e) || r.labelled.has(e), `missing ${e}`);
  const no = (e) => assert.ok(!r.edges.has(e), `unexpected ${e}`);
  has("app/models/post.rb -> app/jobs/regular/process_post.rb [enqueues]");
  has("app/models/post.rb -> app/sidekiq/sync_job.rb [enqueues]");
  has("app/controllers/projects_controller.rb -> app/policies/project_policy.rb [authorizes]");
  has("app/controllers/projects_controller.rb -> app/policies/purchase_policy.rb [authorizes]");
  has("app/controllers/admin/projects_controller.rb -> app/policies/admin/project_policy.rb [authorizes]");
  no("app/controllers/admin/projects_controller.rb -> app/policies/project_policy.rb");
  has("app/controllers/projects_controller.rb -> app/views/projects/show.rb [renders]");
  assert.equal(r.node("app/mailers/project_mailer.rb").summary, "Emails: confirmed, cancelled");
  assert.equal(r.node("app/policies/project_policy.rb").summary, "Allows: show?, update?");
  assert.equal(r.node("app/sidekiq/sync_job.rb").summary, "Background job on the low queue");
  assert.equal(r.node("app/jobs/scheduled/clean_up.rb").summary, "Scheduled job, runs every 1.day");
  assert.equal(r.node("lib/email/receiver.rb").summary, "Reads mail that comes in.");
  assert.equal(r.node("app/models/tag.rb").parent, "tags");
  assert.equal(r.node("app/jobs/onceoff/fix_staged_users.rb").parent, "a"); // "app/**/tag*" stops at a folder boundary
  has("app/services/stripe_sync.rb -> aws");                                  // Aws::MediaConvert::Client counts as Aws::MediaConvert
});

test("final review: SQL file names and MySQL keys, wrapped enqueues, Pundit records, Slim and HAML blocks", () => {
  // a JS repo's sql/database_structure.sql is not a Rails database, and MySQL KEY lines are not columns
  const js = atlas({
    "sql/database_structure.sql": lines("CREATE TABLE users (", "  id bigint NOT NULL,", "  body text, -- the body", "  account_id bigint,",
      "  KEY `index_users_on_account_id` (`account_id`),", "  FULLTEXT KEY `ft` (`body`)", ");"),
    "src/a.ts": 'export const q = (s) => s.from("users").select();\n',
  }, { name: "s", root: { id: "w", kind: "world", name: "s", children: [{ id: "a", name: "A", paths: ["src/**"] }, { id: "db", kind: "datastore", tables: true, name: "DB" }] } });
  assert.ok(js.node("t:users"), "users keeps its plain id");
  assert.ok(js.labelled.has("src/a.ts -> t:users [SQL]"));
  assert.deepEqual(js.node("t:users").columns.map((c) => `${c.n}:${c.t}`), ["id:bigint", "body:text", "account_id:bigint"]);

  const r = atlas({
    "Gemfile": "gem 'rails'\n",
    "app/jobs/base.rb": "module Jobs\n  def self.enqueue(n, a = {}); end\nend\n",
    "app/jobs/regular/export_user_archive.rb": "module Jobs\n  class ExportUserArchive\n    def execute(a); end\n  end\nend\n",
    "app/controllers/exports_controller.rb": lines("class ExportsController < ApplicationController", "  def create",
      "    Jobs.enqueue(", "      :export_user_archive,", "      user_id: 1,", "    )", "  end", "end"),
    "app/policies/project_policy.rb": "class ProjectPolicy\n  def archive? = true\nend\n",
    "app/policies/task_policy.rb": "class TaskPolicy\n  def show? = true\nend\n",
    "app/policies/boards/board_policy.rb": "class Boards::BoardPolicy\n  def reply? = true\nend\n",
    "app/policies/reply_policy.rb": "class ReplyPolicy\nend\n",
    "app/controllers/projects/tasks_controller.rb": "class Projects::TasksController < ApplicationController\n  def show = authorize(@project, :archive?)\nend\n",
    "app/controllers/boards/replies_controller.rb": "class Boards::RepliesController < ApplicationController\n  def update = authorize(@board, :reply?, policy_class: Boards::BoardPolicy)\nend\n",
    "app/views/layouts/application.html.slim": lines("doctype html", "html", "  head",
      '    meta name="viewport" content="width=device-width, initial-scale=1"', '    title = content_for(:title) || "Admin Console"',
      "  body", "    = render NavComponent.new(user: current_user)"),
    "app/components/nav_component.rb": "class NavComponent < ViewComponent::Base\nend\n",
    "app/models/admin.rb": "class Admin < ApplicationRecord\nend\n",
    "app/views/x/d.html.haml": lines("-#", "  Notes for later:", "  - don't render the old sidebar here", "  = render OldWidget.new", "= render Sidebar.new"),
    "app/components/sidebar.rb": "class Sidebar < ViewComponent::Base\nend\n",
    "app/components/old_widget.rb": "class OldWidget < ViewComponent::Base\nend\n",
  }, { name: "f", root: { id: "w", kind: "world", name: "f", children: [{ id: "a", name: "A", paths: ["app/**"] }] } });
  const has = (e) => assert.ok(r.edges.has(e) || r.labelled.has(e), `missing ${e}`);
  const no = (e) => assert.ok(!r.edges.has(e), `unexpected ${e}`);
  has("app/controllers/exports_controller.rb -> app/jobs/regular/export_user_archive.rb [enqueues]");
  has("app/controllers/projects/tasks_controller.rb -> app/policies/project_policy.rb [authorizes]");
  no("app/controllers/projects/tasks_controller.rb -> app/policies/task_policy.rb");
  has("app/controllers/boards/replies_controller.rb -> app/policies/boards/board_policy.rb [authorizes]");
  no("app/controllers/boards/replies_controller.rb -> app/policies/reply_policy.rb");
  has("app/views/layouts/application.html.slim -> app/components/nav_component.rb [renders]");
  no("app/views/layouts/application.html.slim -> app/models/admin.rb");      // "Admin Console" is a string
  has("app/views/x/d.html.haml -> app/components/sidebar.rb [renders]");
  no("app/views/x/d.html.haml -> app/components/old_widget.rb");             // commented out under "-#"
});

test("the turn hook finds the atlas through a symlinked path, and from the top of a monorepo", () => {
  const hook = path.join(path.dirname(build), "turn-hook.mjs");
  const env = { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "commit.gpgsign", GIT_CONFIG_VALUE_0: "false", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const run = (repo, cwd, ev, edit) => {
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
    return repo;
  };
  const a = make("."), link = a + "-link"; fs.symlinkSync(a, link);
  assert.equal(run(a, path.join(link, "src"), "x", () => fs.writeFileSync(path.join(a, "src", "a.js"), "2\n")), 1);
  const b = make("rails");
  assert.equal(run(b, b, "x", () => fs.writeFileSync(path.join(b, "src", "a.js"), "2\n")), 1);
  for (const x of [link, a, b]) fs.rmSync(x, { recursive: true, force: true });
});
