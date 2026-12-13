// Ruby source read without a Ruby parser: the inflector, the scanner that blanks strings and comments, the
// declarations a file makes, the Ruby inside HAML and Slim templates, and the doc comment a summary comes from.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeInflector, scanRuby, parseRuby, rubyComment } from "../skills/atlas/ruby.mjs";
import { lines } from "./ruby-helper.mjs";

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

test("the inflector reads the app's English rules, not the rules for other locales", (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-inf-"));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  fs.mkdirSync(path.join(repo, "config", "initializers"), { recursive: true });
  fs.writeFileSync(path.join(repo, "config", "initializers", "inflections.rb"), lines(
    "ActiveSupport::Inflector.inflections(:en) do |inflect|", '  inflect.irregular "cactus", "cacti"', "end",
    "ActiveSupport::Inflector.inflections(:es) do |inflect|", "  inflect.plural(/([^aeiou])$/i, '\\1es')", '  inflect.irregular "user", "usuarios"', "end",
    "ActiveSupport::Inflector.inflections(:\"pt-BR\") { |i| i.uncountable 'post' }",
    "ActiveSupport::Inflector.inflections do |inflect|", '  inflect.acronym "API"', "end"));
  const inf = makeInflector(repo);
  assert.equal(inf.tableize("Cactus"), "cacti");
  assert.equal(inf.tableize("User"), "users");
  assert.equal(inf.tableize("Post"), "posts");
  assert.equal(inf.camelize("api_key"), "APIKey");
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
});

test("a division after a method name, or the symbol :/, does not start a regexp", () => {
  const code = scanRuby(lines(
    "offset = index / 2",
    "x = Real1.bar",
    "pct = p / 100.0",
    "total = list.reduce(:/)",
    "y = Real2.find(1) / 3",
    "parts = line.split /,\\s*Fake1/",
    "ok = name.match /Fake2/")).code;
  for (const w of ["Real1", "Real2"]) assert.ok(code.includes(w), `kept ${w}`);
  for (const w of ["Fake1", "Fake2"]) assert.ok(!code.includes(w), `blanked ${w}`);
});

test("declarations nest by indentation, and a superclass can wrap to the next line", () => {
  const p = parseRuby("a.rb", lines("module A", "  module B", "    class C < D", "      E = Struct.new(:x)", "    end", "  end", "  class F::G; end", "end"));
  assert.deepEqual(p.decls.map((d) => d.full), ["A", "A::B", "A::B::C", "A::B::C::E", "A::F::G"]);
  const w = parseRuby("app/controllers/admin/exports_controller.rb", "class Admin::ExportsController <\n  Admin::BaseController\nend\n");
  assert.equal(w.decls[0].sup, "Admin::BaseController");
});

test("private holds for its own class or block; the methods of a nested class are not the file's", () => {
  const defs = (f, ...l) => parseRuby(f, lines(...l)).defs;
  assert.deepEqual(defs("app/controllers/admin/posts_controller.rb", "module Admin", "  class PostsController < ApplicationController",
    "    class NotFound < StandardError", "      def detail", "      end", "", "      private", "", "      def code", "      end", "    end", "",
    "    def index", "    end", "", "    private", "", "    class Row", "      def cells", "      end", "    end", "", "    def secret", "    end", "", "    public", "", "    def show", "    end", "  end", "end"), ["index", "show"]);
  assert.deepEqual(defs("app/models/concerns/taggable.rb", "module Taggable", "  class Tag", "    def name", "    end", "  end", "",
    "  class_methods do", "    def tagged", "    end", "", "    private", "", "    def scan", "    end", "  end", "", "  def tags", "  end", "end"), ["tagged", "tags"]);
  assert.deepEqual(defs("app/models/user/importer.rb", "class User", "  class Importer", "    def run", "    end", "  end", "end"), ["run"]); // the file's own class
});

test("HAML and Slim: code over lines, filters, Slim attributes", () => {
  const refs = (f, t) => [...new Set(parseRuby(f, t).refs.map((x) => x.name))].sort();
  assert.deepEqual(refs("a.html.haml", '= render Cards::Card.new(title: "x",\n  body: Cards::Body.new)\n:markdown\n  - Use Billing\n%p Hi\n'), ["Cards::Body", "Cards::Card"]);
  assert.deepEqual(refs("b.html.slim", "div class=Card.css_class\nmarkdown:\n  - Use Billing\nruby:\n  x = Widget.first\n"), ["Card", "Widget"]);
});

test("Slim: class and id shorthand, unquoted attributes, attributes over lines, text interpolation", () => {
  const refs = (t) => [...new Set(parseRuby("a.html.slim", t).refs.map((x) => x.name))].sort();
  assert.deepEqual(refs(".notice = Notice.message\n"), ["Notice"]);
  assert.deepEqual(refs("#main = render Cards::Card.new\n"), ["Cards::Card"]);
  assert.deepEqual(refs('.legend data-x="y" = Summary.call(x)\n'), ["Summary"]);
  assert.deepEqual(refs(".readout data-bands=Card::BANDS.to_json\n"), ["Card::BANDS"]);
  assert.deepEqual(refs("li: a href=post_path(Post.first) = Link.text\n"), ["Link", "Post"]);
  assert.deepEqual(refs('iframe.frame(\n  allow=Viewer::FEATURES\n  src="x")\np = Other.y\n'), ["Other", "Viewer::FEATURES"]);
  assert.deepEqual(refs('div *{ "data-#{Menu.name}-value" => Feed.to_json } class="a" = Summary.call\n'), ["Feed", "Menu", "Summary"]); // a splat
  assert.deepEqual(refs("body(\n  *Menu.attrs\n  class=Theme.css\n)\n  p Plain\n"), ["Menu", "Theme"]);
  assert.deepEqual(refs("| #{Clock.now}\np\n  | Text\n    more #{Deep.x} and Plain words\n"), ["Clock", "Deep"]);
  assert.deepEqual(refs("javascript:\n  var x = #{Config.json}\n  Chart.draw()\n"), ["Config"]);
  assert.deepEqual(refs("/ Hidden.x\n  = Gone.y\n"), []);
});

test("HAML: attribute hashes with nested braces and over lines, (attrs) with Ruby values", () => {
  const refs = (t) => [...new Set(parseRuby("a.html.haml", t).refs.map((x) => x.name))].sort();
  assert.deepEqual(refs("%p{ data: { x: Foo.y } }= Baz.qux\n"), ["Baz", "Foo"]);
  assert.deepEqual(refs('%a(href=Paths.root title="x") Home\n'), ["Paths"]);
  assert.deepEqual(refs("%div{ a: 1,\n  b: Multi.line }\n.card= Card.x\n"), ["Card", "Multi"]);
});

test("ERB: code after <% # note %> on the same line is a comment, as Rails compiles it", () => {
  assert.deepEqual(parseRuby("a.html.erb", "<% # a note %><%= render Cards::Card.new %>\n").refs, []);
  assert.deepEqual(parseRuby("a.html.erb", "<%# a note %><%= render Cards::Card.new %>\n").refs.map((x) => x.name), ["Cards::Card"]);
});

test("a summary comes from the doc comment, not from magic comments or comments in the class body", () => {
  assert.equal(rubyComment("x.rb", lines("# frozen_string_literal: true", "", "module X", "  # Does the thing.", "  class Y", "  end", "end")), "Does the thing.");
  assert.equal(rubyComment("x.rb", lines("class Y", "  # Associations", "  belongs_to :z", "end")), "");
  assert.equal(rubyComment("r.rb", lines("# If you add a new error, add it to the list below.", "", "# Reads mail that comes in.", "class Receiver", "end")), "Reads mail that comes in.");
});

test("a comment that only credits a source, or a header of fields, is not a summary", () => {
  assert.equal(rubyComment("a.rb", lines("# Adapted from", "#   https://example.com/money.rb", "", "# Formats prices.", "class Money", "end")), "Formats prices.");
  assert.equal(rubyComment("b.rb", lines("# heavily based off https://example.com/x", "# Most of the code here is by someone else.", "", "# Turns text into HTML.", "class Prettify", "end")), "Turns text into HTML.");
  assert.equal(rubyComment("c.rb", lines("# name: blog", "# about: Adds a blog.", "# version: 1.0", "", "# The blog engine.", "module Blog", "end")), "The blog engine.");
  assert.equal(rubyComment("d.rb", lines("# Author:: Jane Doe", "# License:: MIT", "class Parser", "end")), "");
  assert.equal(rubyComment("e.rb", lines("# Note: this runs before the others.", "class First", "end")), "Note: this runs before the others.");
  assert.equal(rubyComment("f.rb", lines("# Based on https://example.com/smarty", "#", "# Available under the MIT license.", "class Smarty", "end")), "");
});

test("template comments: ERB <%# %>, HAML -#, Slim /", () => {
  assert.equal(rubyComment("a.html.erb", "<%# One post in the list. %>\n<li></li>\n"), "One post in the list.");
  assert.equal(rubyComment("b.html.haml", "-# The sidebar.\n%nav\n"), "The sidebar.");
  assert.equal(rubyComment("c.html.slim", "/ The page footer.\nfooter\n"), "The page footer.");
  assert.equal(rubyComment("d.html.erb", "<%# @param post [Post]\n    Shows one post. %>\n"), "Shows one post."); // a doc tag is not a summary
});

test("generator text and commented-out code are not summaries", () => {
  assert.equal(rubyComment("config/initializers/inflections.rb", lines("# Be sure to restart your server when you modify this file.", "",
    "# Add new inflection rules using the following format. Inflections", "# are locale specific.", "# ActiveSupport::Inflector.inflections(:en) do |inflect|",
    "#   inflect.irregular \"person\", \"people\"", "# end")), "");
  assert.equal(rubyComment("db/schema.rb", lines("# This file is auto-generated from the current state of the database. Instead", "# of editing this file, please use the migrations feature.",
    "#", "# This file is the source Rails uses to define your schema.", "", "ActiveRecord::Schema[8.0].define(version: 1) do", "end")), "");
  assert.equal(rubyComment("config/initializers/cache.rb", lines("# Rails.application.config.cache_store = :memory_store", "", "# Sets the cache store.", "Rails.application.config.x = 1")), "Sets the cache store.");
});

test("the generators' lines in config/, and a note to developers, are not summaries", () => {
  assert.equal(rubyComment("config/environment.rb", lines("# Load the Rails application.", "require_relative \"application\"", "", "# Initialize the Rails application.", "Rails.application.initialize!")), "");
  assert.equal(rubyComment("config/ci.rb", lines("# Run using bin/ci", "", "CI.run do", "end")), "");
  assert.equal(rubyComment("a.html.erb", "<%# Be sure to update _row.html.erb when you change this file. %>\n"), "");
  assert.equal(rubyComment("b.rb", lines("# Be sure to keep this in step with Row.", "#", "# One row of the table.", "class Row", "end")), "One row of the table.");
  assert.equal(rubyComment("c.rb", lines("# Used to send mail.", "class Mail", "end")), "Used to send mail.");
});

test("RDoc's +code+ goes also before a slash, an apostrophe or a plural s", () => {
  const s = (t) => rubyComment("a.rb", lines("# " + t, "class A", "end"));
  assert.equal(s("Gives a socket +read+/+write+/+close+."), "Gives a socket read/write/close.");
  assert.equal(s("Keeps the +Audit::Event+s of +now+'s hour."), "Keeps the Audit::Events of now's hour.");
  assert.equal(s("Adds 1 + 2 + 3 in C++ and D++."), "Adds 1 + 2 + 3 in C++ and D++.");
});

test("a summary is one paragraph, without RDoc markup or the code examples after it", () => {
  assert.equal(rubyComment("a.rb", lines("# This is in lib so that a thread pool can use it", "#", "# Keeps the connections open.", "class Pool", "end")), "This is in lib so that a thread pool can use it");
  assert.equal(rubyComment("b.rb", lines("# Records one +send+ call made by +Notifier::Mail+, *once*.", "class Delivery", "end")), "Records one send call made by Notifier::Mail, once.");
  assert.equal(rubyComment("c.rb", lines("# Flags a patch inside config/initializers:", "#   # bad", "#   Foo.prepend(Module.new)", "class PatchCop", "end")), "Flags a patch inside config/initializers.");
  assert.equal(rubyComment("d.rb", lines("# Usage:", "#   Report.call(account)", "#", "# Sends the monthly report.", "class Report", "end")), "Sends the monthly report.");
  assert.equal(rubyComment("e.rb", lines("# = Runner", "#", "# Runs a service and its steps.", "class Runner", "end")), "Runs a service and its steps.");
});

test("a comment right above a constant, or above code after the requires, is about that line", () => {
  assert.equal(rubyComment("config/routes.rb", lines("# frozen_string_literal: true", "", "require \"admin_constraint\"", "", "# The old names, kept for plugins.",
    "OLD_FORMAT = /x/", "", "Rails.application.routes.draw do", "end")), "");
  assert.equal(rubyComment("b.rb", lines("require \"tracker\"", "", "# Starts the tracker", "Tracker.start")), "");
  assert.equal(rubyComment("config/initializers/tracker.rb", lines("# Sends errors to the tracker.", "Tracker.init do |c|", "end")), "Sends errors to the tracker.");
  assert.equal(rubyComment("d.rb", lines("# Limits for uploads.", "MAX = 5", "", "class Upload", "end")), "");
});

test("an indented line that goes on with a sentence is not an example", () => {
  assert.equal(rubyComment("a.rake", lines("# These tasks clear out all the", "#   posts and users of a site.", "task :clear do", "end")), "These tasks clear out all the posts and users of a site.");
  assert.equal(rubyComment("b.rb", lines("# Leaves a channel, in a way that depends on the channel:", "#", "# Public channels - unfollows it", "class Leave", "end")), "Leaves a channel, in a way that depends on the channel.");
});
