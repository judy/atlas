// Ruby has few import lines: an arrow goes from the code that names a constant to the file that declares it, found
// the way Ruby looks a constant up (the lexical nesting, then the superclass, then the top level).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { atlas, build, lines, oneGroup } from "./ruby-helper.mjs";

test("constants resolve like Ruby: the nesting, the superclass, then the top level", () => {
  const r = atlas({
    "Gemfile": 'gem "rails"\ngem "stripe"\n',
    "app/controllers/application_controller.rb": "class ApplicationController < ActionController::Base\nend\n",
    "app/controllers/orders_controller.rb": "class OrdersController < ApplicationController\n  def confirm = Orders::Confirm.call(Order.find(params[:id]))\nend\n",
    "app/controllers/admin/users_controller.rb": "module Admin\n  class UsersController < ApplicationController\n    def index; @users = User.all; end\n  end\nend\n",
    "app/models/order.rb": "class Order < ApplicationRecord\nend\n",
    "app/models/user.rb": "class User < ApplicationRecord\nend\n",
    "app/models/admin_user.rb": "class AdminUser < User\nend\n",
    "app/services/orders/confirm.rb": lines(
      "module Orders",
      "  # Confirms an order and charges the card.",
      "  class Confirm",
      "    Result = Struct.new(:ok)",
      "    def self.call(order)",
      "      Payments::Charge.new(order).run",
      "      ::Order.count",
      "      Result.new(true)",
      "    end",
      "  end",
      "end"),
    "app/services/payments/charge.rb": "module Payments\n  class Charge\n    def run = Stripe::Charge.create(amount: 1)\n  end\nend\n",
    "app/services/payments/base.rb": "module Payments\n  class Base\n    TIMEOUT = 5\n  end\nend\n",
    "app/services/payments/refund.rb": "module Payments\n  class Refund < Base\n    def run = TIMEOUT\n  end\nend\n",
    "app/services/media_sync.rb": "class MediaSync\n  def go = Aws::MediaConvert::Client.new\nend\n",
  }, { name: "c", root: { id: "w", kind: "world", name: "c", children: [
    { id: "a", name: "App", paths: ["app/**"] },
    { id: "stripe", kind: "external", name: "Stripe", detect: { packages: ["Stripe"] } },
    { id: "aws", kind: "external", name: "AWS", detect: { packages: ["Aws::MediaConvert"] } }] } });
  r.has("app/controllers/orders_controller.rb -> app/services/orders/confirm.rb");
  r.has("app/controllers/orders_controller.rb -> app/models/order.rb");
  r.has("app/controllers/orders_controller.rb -> app/controllers/application_controller.rb"); // the superclass
  r.has("app/services/orders/confirm.rb -> app/services/payments/charge.rb");
  r.has("app/services/orders/confirm.rb -> app/models/order.rb");                  // ::Order
  r.has("app/services/payments/refund.rb -> app/services/payments/base.rb");       // Base inside Payments; TIMEOUT through the superclass
  r.has("app/controllers/admin/users_controller.rb -> app/models/user.rb");
  r.has("app/models/admin_user.rb -> app/models/user.rb");
  r.has("app/services/payments/charge.rb -> stripe");                              // a constant no file declares names a package
  r.has("app/services/media_sync.rb -> aws");                                      // Aws::MediaConvert::Client counts as Aws::MediaConvert
  assert.equal(r.node("app/services/orders/confirm.rb").summary, "Confirms an order and charges the card."); // under "module Orders"
});

test("a class whose superclass has its own name in an outer scope: module Admin; class User < User", () => {
  const r = atlas({
    "app/models/application_record.rb": "class ApplicationRecord < ActiveRecord::Base\n  primary_abstract_class\nend\n",
    "app/models/user.rb": "class User < ApplicationRecord\nend\n",
    "app/models/admin/user.rb": "module Admin\n  class User < User\n    has_many :posts\n  end\nend\n",
    "app/models/post.rb": 'class Post < ApplicationRecord\n  belongs_to :user, class_name: "Admin::User"\nend\n',
    "lib/admin/error.rb": "module Admin\n  Error = Class.new(Error)\nend\n",
    "lib/error.rb": "class Error < StandardError\nend\n",
    "db/schema.rb": lines("ActiveRecord::Schema[8.0].define(version: 1) do", '  create_table "users", force: :cascade do |t|', "  end", '  create_table "posts", force: :cascade do |t|', '    t.bigint "user_id"', "  end", "end"),
  });
  r.has("app/models/admin/user.rb -> app/models/user.rb");
  r.has("lib/admin/error.rb -> lib/error.rb");
  r.has("app/models/admin/user.rb -> t:users [maps]"); // single-table inheritance
  r.has("t:posts -> t:users");
});

test("constants in strings and comments are not code; code inside #{…}, after regexps and ranges is", () => {
  const r = atlas({
    "app/models/country.rb": "class Country\nend\n",
    "app/models/person.rb": "class Person\nend\n",
    "app/models/region.rb": "class Region\nend\n",
    "app/models/invoice.rb": "class Invoice\nend\n",
    "app/models/limits.rb": "module Limits\n  MAX = 5\nend\n",
    "app/services/notifier.rb": "module Notifier\n  def self.deliver(kind); end\nend\n",
    "app/services/billing/entry.rb": "module Billing\n  class Entry; end\nend\n",
    "app/services/billing/receipt.rb": "module Billing\n  class Receipt; end\nend\n",
    "lib/agents/tool.rb": "module Ai\n  class Tool\n    MAX_BODY = 30\n  end\nend\n",
    "app/models/project.rb": lines(
      "class Project",
      "  # Mentions Invoice in a comment only",
      "  def label = \"Project #{Billing::Receipt.name} #{h(\"a\")}: Invoice\"",
      "  def opts = { Region: 1 }",
      "  def range = (1..Limits::MAX)",
      "  def pattern = /x\"y/ && Ai::Tool",
      "  RE = %r{a#{Person.name}}",
      "  def m(s) = s =~ /",
      "    [\"']  # a quote inside an /x regexp",
      "  /x",
      "  def after_regex = Notifier.deliver(:x)",
      "  def heredoc = <<~TXT",
      "    #{Country.count} countries",
      "    Billing::Entry is only text here",
      "  TXT",
      "end"),
  });
  r.has("app/models/project.rb -> app/services/billing/receipt.rb"); // inside "#{…}"
  r.has("app/models/project.rb -> app/models/limits.rb");            // after a range's ".."
  r.has("app/models/project.rb -> lib/agents/tool.rb");              // after a regexp with a quote in it
  r.has("app/models/project.rb -> app/models/person.rb");            // inside %r{…#{…}}
  r.has("app/models/project.rb -> app/services/notifier.rb");        // after a multi-line /x regexp
  r.has("app/models/project.rb -> app/models/country.rb");           // inside a heredoc's "#{…}"
  r.no("app/models/project.rb -> app/models/region.rb");             // "Region:" is a hash label
  r.no("app/models/project.rb -> app/models/invoice.rb");            // a comment and a string
  r.no("app/models/project.rb -> app/services/billing/entry.rb");    // heredoc text
});

test("patches of Ruby, Rails and gem classes claim no constants; an initializer's own constant does", () => {
  const r = atlas({
    "Gemfile": "gem 'rails'\n",
    "Gemfile.lock": "GEM\n  remote: https://rubygems.org/\n  specs:\n    kaminari (1.2.2)\n    rails (8.0.0)\n",
    "config/initializers/time_patch.rb": "class Time\n  class << self\n    def find_zone!(z) = z\n  end\nend\n",
    "config/initializers/kaminari.rb": "module Kaminari\n  module Helpers\n    def x; end\n  end\nend\n",
    "config/initializers/redis.rb": "::REDIS = Redis.new(url: ENV[\"REDIS_URL\"])\n",
    "app/models/concerns/active_storage/patch.rb": "module ActiveStorage\n  module Patch\n  end\nend\n",
    "app/models/project.rb": lines("class Project", "  def when = Time.current", "  def where = Kaminari::Helpers.x", "  def blob = ActiveStorage::Blob.find(1)", "end"),
    "app/services/cache.rb": "class Cache\n  def get(k) = REDIS.get(k)\nend\n",
  });
  r.no("app/models/project.rb -> config/initializers/time_patch.rb");          // Ruby's Time
  r.no("app/models/project.rb -> config/initializers/kaminari.rb");            // a gem's namespace
  r.no("app/models/project.rb -> app/models/concerns/active_storage/patch.rb"); // the file only wraps a Rails module
  r.has("app/services/cache.rb -> config/initializers/redis.rb");             // ::REDIS = … is the app's own
});

// the default model, with an external box for each of the given packages
const withExternals = (...pkgs) => { const m = oneGroup(); m.root.children.push(...pkgs.map((p) => ({ id: p, kind: "external", name: p, detect: { packages: [p] } }))); return m; };

test("a gem's namespace belongs to the gem: an app file that opens it defines only what its path spells", () => {
  const r = atlas({
    "Gemfile": "gem 'rails'\n",
    "Gemfile.lock": lines("PATH", "  remote: engines/shop", "  specs:", "    shop (0.1.0)", "", "GEM", "  remote: https://rubygems.org/", "  specs:",
      "    aws-sdk-s3 (1.0.0)", "    blog (1.0.0)", "    faraday_middleware (1.2.0)", "    graphql (2.0.0)", "    pg (1.5.0)", "    sidekiq (7.0.0)"),
    "config/initializers/pg_tracing.rb": "class PG::Connection\n  def exec(*) = super\nend\n",
    "config/initializers/aws.rb": "module Aws\n  def self.region = 'x'\nend\n",
    "lib/sidekiq/pausable.rb": lines("module Sidekiq", "  def self.pause! = true", "end", "class Sidekiq::Pausable", "  def call = true", "end"),
    "lib/extensions/faraday_retry.rb": lines("module FaradayMiddleware", "  class Retry", "    def run = true", "  end", "end"),
    "lib/extensions/graphql_schema.rb": lines("module GraphQL", "  class Schema", "    def raw = true", "  end", "end"),
    "lib/blog.rb": "module Blog\n  def self.posts = []\nend\n",
    "engines/shop/lib/shop/engine.rb": lines("module Shop", "  def self.config = {}", "  class Engine < ::Rails::Engine", "  end", "end"),
    "app/services/report.rb": lines("class Report",
      "  def a = [PG::Connection.new, PG::Error, Aws::S3::Client.new, Sidekiq::Web, FaradayMiddleware::Instrumentation.new, GraphQL::Schema.new, GraphQL.parse]",
      "  def b = [Sidekiq::Pausable.new, Blog.posts, Shop.config]", "end"),
  }, withExternals("GraphQL"));
  for (const g of ["config/initializers/pg_tracing.rb", "config/initializers/aws.rb", "lib/extensions/faraday_retry.rb", "lib/extensions/graphql_schema.rb"]) r.no(`app/services/report.rb -> ${g}`);
  r.has("app/services/report.rb -> lib/sidekiq/pausable.rb");       // Sidekiq::Pausable: its path spells it
  r.has("app/services/report.rb -> lib/blog.rb");                   // a gem named blog, but lib/blog.rb is the app's
  r.has("app/services/report.rb -> engines/shop/lib/shop/engine.rb"); // a gem under PATH is the app's own code
  r.has("app/services/report.rb -> GraphQL");
});

test("a call on a module goes to the file that defines the method", () => {
  const r = atlas({
    "Gemfile.lock": lines("GEM", "  specs:", "    sidekiq (7.0.0)", "    i18n (1.14.0)"),
    "lib/blog.rb": lines("module Blog", "  LIMIT = 10", "  def self.version = 1", "end"),
    "config/initializers/search.rb": lines("Blog::INDEX_DIR = \"tmp\"", "module Blog", "  mattr_accessor :search_client", "  class << self", "    attr_reader :pool", "    def warm_search!", "    end", "  end", "end", "Blog.warm_search!"),
    "app/models/post.rb": lines("class Post", "  def find = Blog.search_client", "end"),
    "app/models/page.rb": lines("class Page", "  def find", "    Blog.warm_search!", "    Blog::INDEX_DIR", "  end", "end"),
    "app/models/comment.rb": lines("class Comment", "  def find = Blog.pool", "  def version = Blog.version", "  def other = Blog.unknown", "end"),
    "lib/sidekiq/pausable.rb": lines("module Sidekiq", "  def self.pause!", "  end", "end"), // the app adds to the gem's module
    "lib/patches/i18n.rb": lines("module I18n", "  def self.t(key)", "  end", "end"),            // and replaces a gem's method
    "app/jobs/base_job.rb": lines("class BaseJob", "  def perform", "    Sidekiq.pause!", "    Sidekiq.redis", "    I18n.t(:done)", "  end", "end"),
    "app/jobs/sync_job.rb": lines("class SyncJob", "  def perform = Sidekiq.redis", "end"),
  });
  for (const m of ["post", "page", "comment"]) r.has(`app/models/${m}.rb -> config/initializers/search.rb`);
  r.no("app/models/post.rb -> lib/blog.rb"); r.no("app/models/page.rb -> lib/blog.rb");
  r.no("config/initializers/search.rb -> lib/blog.rb");   // it calls its own method
  r.has("app/models/comment.rb -> lib/blog.rb");          // Blog.version, and Blog.unknown
  r.has("app/jobs/base_job.rb -> lib/sidekiq/pausable.rb");
  r.no("app/jobs/base_job.rb -> lib/patches/i18n.rb"); r.no("app/jobs/sync_job.rb -> lib/sidekiq/pausable.rb");
});

test("with two apps, a call on a class keeps the arrow to this app's class when only the other app defines the method", () => {
  const r = atlas({
    "a/config/application.rb": "", "b/config/application.rb": "",
    "a/app/models/user.rb": "class User\n  extend Searchable\nend\n", "b/app/models/user.rb": "class User\n  def self.search(q); end\nend\n",
    "a/app/controllers/users_controller.rb": "class UsersController\n  def index = User.search(1)\nend\n",
  });
  r.has("a/app/controllers/users_controller.rb -> a/app/models/user.rb");
});

test("an app class under a Rails namespace is the app's; a Rails class it reopens is not", () => {
  const r = atlas({
    "lib/rails_ext/attachables.rb": "class ActionText::Attachment\n  def self.tag = 'x'\nend\n",
    "lib/rails_ext/filter.rb": "class ActionText::Content::Filter\n  def self.apply = 1\nend\n",
    "app/helpers/content_helper.rb": "module ContentHelper\n  def a = [ActionText::Attachment.tag, ActionText::Content::Filter.apply]\nend\n",
  });
  r.no("app/helpers/content_helper.rb -> lib/rails_ext/attachables.rb");
  r.has("app/helpers/content_helper.rb -> lib/rails_ext/filter.rb");
});

test("a file named patch, patches or monkeypatch still defines the class it is named for", () => {
  const r = atlas({
    "app/models/patch.rb": "class Patch < ApplicationRecord\nend\n",
    "app/models/release.rb": "class Release < ApplicationRecord\n  has_many :patches\nend\n",
    "app/controllers/patches_controller.rb": "class PatchesController < ApplicationController\n  def index = Patch.all\nend\n",
    "lib/cops/no_monkeypatch.rb": "class NoMonkeypatch\n  def check = true\nend\n",
    "lib/patches/money_patch.rb": lines("module MoneyPatch", "  def round = 1", "end", "class Money", "  prepend MoneyPatch", "  def cents = 1", "end"),
    "test/cops/no_monkeypatch_test.rb": "class NoMonkeypatchTest\n  def test_a = NoMonkeypatch.new\nend\n",
    "lib/patches/ip_addr.rb": "class IPAddr\n  def self.wildcard = 1\nend\n",
    "app/services/price.rb": "class Price\n  def a = [Money.new, MoneyPatch, IPAddr.wildcard]\nend\n",
    "config/routes.rb": "Rails.application.routes.draw do\n  resources :patches\nend\n",
  }, withExternals("Money"));
  r.has("app/models/release.rb -> app/models/patch.rb");
  r.has("app/controllers/patches_controller.rb -> app/models/patch.rb");
  r.has("config/routes.rb -> app/controllers/patches_controller.rb");
  r.has("test/cops/no_monkeypatch_test.rb -> lib/cops/no_monkeypatch.rb");
  r.has("app/services/price.rb -> lib/patches/money_patch.rb");      // MoneyPatch
  r.has("app/services/price.rb -> Money");                        // the reopened Money is not the app's
  r.no("app/services/price.rb -> lib/patches/ip_addr.rb");          // nor is IPAddr, in the file named for it
});

test("a namespace belongs to the file whose path spells it, else to the files with code of their own", () => {
  const r = atlas({
    "app/models/billing.rb": "module Billing\n  def self.post; end\nend\n",
    "app/services/billing/receipt.rb": "Billing::Receipt = Data.define(:amount)\n",
    "lib/search.rb": "module Search\n  def self.index(n); end\nend\n",
    "lib/search/auto_index.rb": "module Search\n  AutoIndex = OtherIndex\nend\n",
    "lib/payments.rb": "module Payments\n  def self.setup; end\nend\n",
    "lib/payments/result.rb": "module Payments\n  Result =\n    Data.define(:id) do\n      def ok? = true\n    end\nend\n",
    "lib/agents/tool.rb": "module Ai\n  class Tool\n    MAX_BODY = 30\n  end\nend\n",
    "lib/agents/search.rb": "module Ai\n  class Search < Tool\n  end\nend\n",
    "lib/reports/base.rb": "module Reports\n  class Base\n  end\nend\n",
    "lib/reports/cleanup.rb": "module Reports\n  class Cleanup < ::Reports::Base\n  end\nend\n",
    "app/services/user_sync.rb": lines("class UserSync", "  def a = Billing::Receipt.new(amount: 1)", "  def b = Search.index(:x)", "  def c = Payments.setup", "end"),
  });
  r.has("app/services/user_sync.rb -> app/services/billing/receipt.rb"); // Billing::Receipt = Data.define
  r.no("app/services/user_sync.rb -> app/models/billing.rb");
  r.has("app/services/user_sync.rb -> lib/search.rb");
  r.no("app/services/user_sync.rb -> lib/search/auto_index.rb");          // a file that only adds Search::AutoIndex
  r.has("app/services/user_sync.rb -> lib/payments.rb");
  r.no("app/services/user_sync.rb -> lib/payments/result.rb");            // a constant in its own file
  r.has("lib/agents/search.rb -> lib/agents/tool.rb");                   // a class with a constant inside, off the Zeitwerk path
  r.has("lib/reports/cleanup.rb -> lib/reports/base.rb");                // ::Reports::Base
});

test("history in a repo whose model maps no Ruby still reads its Ruby files", (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-rbh-"));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const env = { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "commit.gpgsign", GIT_CONFIG_VALUE_0: "false", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const git = (...a) => assert.equal(spawnSync("git", ["-C", repo, ...a], { env }).status, 0, `git ${a.join(" ")}`);
  git("init", "-q");
  fs.writeFileSync(path.join(repo, "a.js"), "export const a = 1;\n");
  fs.writeFileSync(path.join(repo, "tool.rb"), "class Tool\nend\n");
  git("add", "."); git("commit", "-qm", "one");
  fs.writeFileSync(path.join(repo, "tool.rb"), "class Tool\n  X = 1\nend\n");
  git("commit", "-qam", "two");
  fs.mkdirSync(path.join(repo, ".atlas"));
  fs.writeFileSync(path.join(repo, ".atlas", "model.json"), JSON.stringify({ ...oneGroup(), extensions: [".js"] }));
  const r = spawnSync(process.execPath, [build, path.join(repo, ".atlas", "model.json"), "--out", path.join(repo, "out.html")], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});
