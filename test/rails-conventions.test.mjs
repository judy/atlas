// Rails conventions that make arrows without a constant: associations, routes -> controllers, controllers and
// components -> templates, Stimulus controllers named in markup, requires, Pundit policies, enqueued jobs and
// emails. Files without a comment get a summary from the same conventions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { atlas, lines, oneGroup } from "./ruby-helper.mjs";

const ar = (cls, body = "") => `class ${cls} < ApplicationRecord\n${body}end\n`;
const ctrl = (cls, body = "") => `class ${cls} < ApplicationController\n${body}end\n`;

test("associations point at the model they name, as ActiveRecord finds it", () => {
  const r = atlas({
    "app/models/purchase.rb": ar("Purchase", lines(
      "  belongs_to :user",
      "  belongs_to :customer,",
      '    class_name: "Person",',
      "    optional: true",
      "  has_many :line_items",
      "  has_one :invoice",
      "  belongs_to :source, polymorphic: true")),
    "app/models/purchase/line_item.rb": ar("Purchase::LineItem"),
    "app/models/line_item.rb": ar("LineItem"),
    "app/models/user.rb": ar("User"),
    "app/models/person.rb": ar("Person"),
    "app/models/invoice.rb": ar("Invoice"),
    "app/models/source.rb": ar("Source"),
    "app/models/shop/catalog.rb": ar("Shop::Catalog", "  has_many :products\n"),
    "app/models/shop/product.rb": ar("Shop::Product"),
    "app/models/product.rb": ar("Product"),
  });
  r.has("app/models/purchase.rb -> app/models/user.rb");
  r.has("app/models/purchase.rb -> app/models/person.rb");             // class_name: on the next line
  r.has("app/models/purchase.rb -> app/models/purchase/line_item.rb"); // Purchase::LineItem before LineItem
  r.no("app/models/purchase.rb -> app/models/line_item.rb");
  r.has("app/models/purchase.rb -> app/models/invoice.rb");
  r.no("app/models/purchase.rb -> app/models/source.rb");              // polymorphic: any class
  r.has("app/models/shop/catalog.rb -> app/models/shop/product.rb");   // Owner::X, then Shop::X, then X
  r.no("app/models/shop/catalog.rb -> app/models/product.rb");
});

test("association options after a scope over several lines", () => {
  for (const [from, to] of [["-> {", "}"], ["-> do", "end"], ["->(post) do", "end"], ["lambda {", "}"], ["lambda do |post|", "end"]]) {
    const r = atlas({
      "app/models/post.rb": ar("Post", lines(`  has_many :comments, ${from}`, "    where(hidden: false)", "      .order(:created_at)", `  ${to}, class_name: "Note"`)),
      "app/models/account.rb": ar("Account", lines("  has_many :comments do", "    def notes", '      where(class_name: "Note")', "    end", "  end")), // an extension, not a scope
      "app/models/comment.rb": ar("Comment"), "app/models/note.rb": ar("Note"),
    });
    r.has("app/models/post.rb -> app/models/note.rb"); r.no("app/models/post.rb -> app/models/comment.rb");
    r.has("app/models/account.rb -> app/models/comment.rb"); r.no("app/models/account.rb -> app/models/note.rb");
  }
});

test("serializers' has_one and has_many name no model", () => {
  const r = atlas({
    "app/models/post.rb": ar("Post"),
    "app/models/comment.rb": ar("Comment"),
    "app/models/concerns/commentable.rb": lines("module Commentable", "  extend ActiveSupport::Concern", "  included do", "    has_many :comments", "  end", "end"),
    "app/serializers/post_serializer.rb": "class PostSerializer < ActiveModel::Serializer\n  attributes :id\nend\n",
    "app/serializers/feed_serializer.rb": lines("class FeedSerializer < ActiveModel::Serializer", "  has_one :post, serializer: PostSerializer", "  has_many :comments", "end"),
    "app/serializers/comment_serializer.rb": lines("class CommentSerializer", "  include JSONAPI::Serializer", "  belongs_to :post", "end"),
    "app/resources/post_resource.rb": lines("class PostResource < ApplicationResource", "  has_many :comments", "end"),
    "app/documents/note.rb": lines("class Note", "  include Mongoid::Document", "  belongs_to :post", "end"),
  });
  r.no("app/serializers/comment_serializer.rb -> app/models/post.rb");
  r.no("app/resources/post_resource.rb -> app/models/comment.rb");
  r.has("app/documents/note.rb -> app/models/post.rb");               // a Mongoid document
  r.has("app/models/concerns/commentable.rb -> app/models/comment.rb");
  r.has("app/serializers/feed_serializer.rb -> app/serializers/post_serializer.rb");
  r.no("app/serializers/feed_serializer.rb -> app/models/post.rb");
  r.no("app/serializers/feed_serializer.rb -> app/models/comment.rb");
});

test("routes reach their controllers: resources, namespaces, scopes, draw and to:", () => {
  const r = atlas({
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
      '  scope "/api", defaults: {',
      "    format: :json,",
      "  } do",
      '    get "/reports" => "reports#index"',
      "  end",
      "  draw :api",
      "end"),
    "config/routes/api.rb": "namespace :api do\n  resources :purchases, only: [:index]\nend\n",
    "app/controllers/home_controller.rb": ctrl("HomeController"),
    "app/controllers/purchases_controller.rb": ctrl("PurchasesController"),
    "app/controllers/profiles_controller.rb": ctrl("ProfilesController"),
    "app/controllers/health_controller.rb": ctrl("HealthController"),
    "app/controllers/reports_controller.rb": ctrl("ReportsController"),
    "app/controllers/admin/users_controller.rb": ctrl("Admin::UsersController"),
    "app/controllers/admin/dashboard_controller.rb": ctrl("Admin::DashboardController"),
    "app/controllers/api/purchases_controller.rb": ctrl("Api::PurchasesController"),
  });
  for (const c of ["home", "purchases", "profiles", "health", "reports", "admin/users", "admin/dashboard"]) r.has(`config/routes.rb -> app/controllers/${c}_controller.rb [routes]`);
  r.has("config/routes.rb -> config/routes/api.rb [routes]");
  r.has("config/routes/api.rb -> app/controllers/api/purchases_controller.rb [routes]");
  r.no("config/routes.rb -> app/controllers/api/purchases_controller.rb");
});

test("routes: hash-rocket options are not more resources", () => {
  const r = atlas({
    "config/routes.rb": lines(
      "Rails.application.routes.draw do",
      "  resources :posts, :only => [:index, :show] do",
      "    get :preview",
      "  end",
      "  resources :photos, :except => :destroy",
      '  resources :articles, :path => "stories"',
      '  resources :tags, :controller => "labels"',
      "  resources :drafts, :only => []",
      "end"),
    ...Object.fromEntries(["posts", "photos", "articles", "labels", "drafts", "only", "except", "path", "stories", "controller"].map((c) =>
      [`app/controllers/${c}_controller.rb`, ctrl(c[0].toUpperCase() + c.slice(1) + "Controller")])),
  });
  for (const c of ["posts", "photos", "articles", "labels"]) r.has(`config/routes.rb -> app/controllers/${c}_controller.rb [routes]`);
  for (const c of ["drafts", "only", "except", "path", "stories", "controller"]) r.no(`config/routes.rb -> app/controllers/${c}_controller.rb`);
});

test("an engine's routes reach the engine's own controllers; routes.append adds to the app's", () => {
  const r = atlas({
    "app/controllers/application_controller.rb": "class ApplicationController < ActionController::Base\nend\n",
    "app/controllers/posts_controller.rb": ctrl("PostsController"),
    "app/controllers/feeds_controller.rb": ctrl("FeedsController"),
    "config/initializers/blog_routes.rb": "Rails.application.routes.append do\n  mount Blog::Engine, at: \"/blog\"\n  get \"/feed\" => \"feeds#show\"\nend\n",
    "engines/blog/lib/blog/engine.rb": "module Blog\n  class Engine < ::Rails::Engine\n    isolate_namespace Blog\n  end\nend\n",
    "engines/blog/config/routes.rb": "Blog::Engine.routes.draw do\n  get \"/posts\" =>\n    \"posts#index\"\nend\n",
    "engines/blog/app/controllers/blog/posts_controller.rb": "module Blog\n  class PostsController < ::ApplicationController\n  end\nend\n",
    "engines/checklist/lib/checklist/engine.rb": "module ::Checklist\n  class Engine < ::Rails::Engine\n    isolate_namespace Checklist\n  end\nend\n",
    "engines/checklist/config/routes.rb": 'Checklist::Engine.routes.draw { put "/toggle" => "checkboxes#toggle" }\n',
    "engines/checklist/app/controllers/checklist/checkboxes_controller.rb": "module Checklist\n  class CheckboxesController < ::ApplicationController\n  end\nend\n",
    "engines/reports/lib/reports.rb": lines("module ::Reports", "  class Engine < ::Rails::Engine", "    isolate_namespace Reports", "  end", "end",
      "Reports::Engine.routes.draw do", '  get "" => "summaries#index"', "end",
      "Reports::Engine.routes.draw { get '/x' => 'exports#create' }"),
    "engines/reports/app/controllers/reports/summaries_controller.rb": "module Reports\n  class SummariesController < ::ApplicationController\n  end\nend\n",
    "engines/reports/app/controllers/exports_controller.rb": "class Reports::ExportsController < ::ApplicationController\nend\n",
  });
  r.has("config/initializers/blog_routes.rb -> app/controllers/feeds_controller.rb [routes]");
  r.has("engines/blog/config/routes.rb -> engines/blog/app/controllers/blog/posts_controller.rb [routes]");
  r.no("engines/blog/config/routes.rb -> app/controllers/posts_controller.rb");
  r.has("engines/checklist/config/routes.rb -> engines/checklist/app/controllers/checklist/checkboxes_controller.rb [routes]"); // a one-line block
  r.has("engines/reports/lib/reports.rb -> engines/reports/app/controllers/reports/summaries_controller.rb [routes]");
  r.has("engines/reports/lib/reports.rb -> engines/reports/app/controllers/exports_controller.rb [routes]"); // found by its class name
});

test("controllers and mailers render their templates, partials and layouts", () => {
  const r = atlas({
    "app/controllers/application_controller.rb": lines("class ApplicationController < ActionController::Base", "  layout :pick_layout",
      '  def pick_layout = crawler? ? "crawler" : "application"', "  def gone", "    render status: 503,", '           layout: "minimal",', '           template: "errors/gone"', "  end", "end"),
    "app/controllers/purchases_controller.rb": lines("class PurchasesController < ApplicationController", "  def index; end",
      '  def show = (render "shared/notice" if params[:notice])', "  private", "  def helper_only; end", "end"),
    "app/controllers/admin_controller.rb": lines("class AdminController < ApplicationController", '  layout "admin"', "  def index; end", "end"),
    "app/mailers/application_mailer.rb": "class ApplicationMailer < ActionMailer::Base\nend\n",
    "app/mailers/purchase_mailer.rb": "class PurchaseMailer < ApplicationMailer\n  def confirmed(purchase); end\nend\n",
    "app/views/layouts/application.html.erb": "<%= yield %>\n",
    "app/views/layouts/crawler.html.erb": "<%= yield %>\n",
    "app/views/layouts/minimal.html.erb": "<%= yield %>\n",
    "app/views/layouts/admin.html.erb": "<%= yield %>\n",
    "app/views/errors/gone.html.erb": "gone\n",
    "app/views/purchases/index.html.erb": lines("<% @purchases.each do |purchase| %>", '  <%= render "row", purchase: purchase %>', "<% end %>"),
    "app/views/purchases/_row.html.erb": "<li><%= purchase.name %></li>\n",
    "app/views/purchases/show.html.erb": "<h1>Purchase</h1>\n",
    "app/views/purchases/helper_only.html.erb": "private\n",
    "app/views/shared/_notice.html.erb": "<p>Notice</p>\n",
    "app/views/purchase_mailer/confirmed.text.erb": "Confirmed\n",
  });
  r.has("app/controllers/purchases_controller.rb -> app/views/purchases/index.html.erb [renders]");
  r.has("app/controllers/purchases_controller.rb -> app/views/purchases/show.html.erb [renders]");
  r.no("app/controllers/purchases_controller.rb -> app/views/purchases/helper_only.html.erb"); // a private method
  r.has("app/controllers/purchases_controller.rb -> app/views/shared/_notice.html.erb [renders]");
  r.has("app/views/purchases/index.html.erb -> app/views/purchases/_row.html.erb [renders]");
  r.has("app/mailers/purchase_mailer.rb -> app/views/purchase_mailer/confirmed.text.erb [renders]");
  r.has("app/controllers/admin_controller.rb -> app/views/layouts/admin.html.erb [renders]");
  r.no("app/controllers/admin_controller.rb -> app/views/layouts/application.html.erb"); // a fixed layout replaces the default
  r.has("app/controllers/application_controller.rb -> app/views/layouts/application.html.erb [renders]"); // layout :method
  r.has("app/controllers/application_controller.rb -> app/views/layouts/crawler.html.erb [renders]");
  r.has("app/controllers/application_controller.rb -> app/views/layouts/minimal.html.erb [renders]");
  r.has("app/controllers/application_controller.rb -> app/views/errors/gone.html.erb [renders]"); // options over lines
});

test("components: rendered by class, with their own templates, in ERB, Slim and HAML", () => {
  const r = atlas({
    "app/components/ui/button_component.rb": "module UI\n  class ButtonComponent < ViewComponent::Base\n  end\nend\n",
    "app/components/ui/button_component.html.erb": "<button><%= @label %></button>\n",
    "app/components/nav_component.rb": "class NavComponent < ViewComponent::Base\nend\n",
    "app/components/sidebar.rb": "class Sidebar < ViewComponent::Base\nend\n",
    "app/components/old_widget.rb": "class OldWidget < ViewComponent::Base\nend\n",
    "app/models/user.rb": "class User\nend\n",
    "app/models/dashboard.rb": "class Dashboard\nend\n",
    "app/controllers/projects_controller.rb": "class ProjectsController < ApplicationController\n  def show = render(Projects::Show.new(project: @project))\nend\n",
    "app/views/projects/show.rb": "class Projects::Show < Phlex::HTML\nend\n",
    "app/views/purchases/index.html.erb": lines("<%= render UI::ButtonComponent.new(label: \"Buy\") %>", "<p>Signed in as User</p>"),
    "app/views/layouts/application.html.slim": lines("doctype html", "html", "  head",
      '    meta name="viewport" content="width=device-width, initial-scale=1"', '    title = content_for(:title) || "Dashboard"',
      "  body", "    = render NavComponent.new(user: current_user)"),
    "app/views/x/d.html.haml": lines("-#", "  Notes for later:", "  - don't render the old sidebar here", "  = render OldWidget.new", "= render Sidebar.new"),
  }, oneGroup(["app/**"]));
  r.has("app/views/purchases/index.html.erb -> app/components/ui/button_component.rb");
  r.has("app/components/ui/button_component.rb -> app/components/ui/button_component.html.erb [renders]");
  r.no("app/views/purchases/index.html.erb -> app/models/user.rb");                 // "User" in HTML text
  r.has("app/controllers/projects_controller.rb -> app/views/projects/show.rb [renders]");
  r.has("app/views/layouts/application.html.slim -> app/components/nav_component.rb [renders]");
  r.no("app/views/layouts/application.html.slim -> app/models/dashboard.rb");      // "Dashboard" is a string
  r.has("app/views/x/d.html.haml -> app/components/sidebar.rb [renders]");
  r.no("app/views/x/d.html.haml -> app/components/old_widget.rb");                  // commented out under "-#"
});

test("Stimulus controllers named in markup and in view code", () => {
  const r = atlas({
    "app/javascript/controllers/date_picker_controller.js": "export default class {}\n",
    "app/javascript/controllers/purchase/list_controller.js": "export default class {}\n",
    "app/javascript/controllers/dropdown_controller.js": "export default class {}\n",
    "app/javascript/controllers/settings/panel_controller.js": "export default class {}\n",
    "app/javascript/controllers/char_counter_controller.js": "export default class {}\n",
    "app/views/purchases/index.html.erb": '<div data-controller="date-picker purchase--list"></div>\n',
    "app/views/admin/tool.rb": lines("class Admin::Tool < Phlex::HTML", '  SECTION = "settings--panel"',
      '  def view_template = div(data: { :controller => "dropdown" })',
      "  def a = div(data: { controller: SECTION })", '  def b = div(data: { controller: tokens("char-counter", x) })', "end"),
  });
  r.has("app/views/purchases/index.html.erb -> app/javascript/controllers/date_picker_controller.js [stimulus]");
  r.has("app/views/purchases/index.html.erb -> app/javascript/controllers/purchase/list_controller.js [stimulus]");
  r.has("app/views/admin/tool.rb -> app/javascript/controllers/dropdown_controller.js [stimulus]");
  r.has("app/views/admin/tool.rb -> app/javascript/controllers/settings/panel_controller.js [stimulus]"); // through a constant
  r.has("app/views/admin/tool.rb -> app/javascript/controllers/char_counter_controller.js [stimulus]");
});

test("Stimulus names in Ruby values: Slim and HAML expressions, helper hashes, locals set from strings", () => {
  const js = ["menu", "theme", "popover", "tooltip", "search", "copy", "highlight", "auto-submit", "reply", "upload", "toast", "modal", "unused"];
  const tree = Object.fromEntries(js.map((n) => [`app/javascript/controllers/${n.replace(/-/g, "_")}_controller.js`, "export default class {}\n"]));
  const r = atlas({
    ...tree,
    "app/views/layouts/application.html.slim": lines("doctype html",
      '- extra = signed_in? ? "theme" : "popover"',
      'body data-controller=["menu", extra, ("tooltip" if wide?)].compact.join(" ")'),
    "app/views/posts/index.html.slim": lines('- dense = mode == "unused"', 'div data-controller=(dense ? "search" : "search copy")'),
    "app/views/posts/_comment.html.slim": '= form_with model: comment, data: { controller: ["reply", ("upload" if files?)].join(" ") } do |f|\n',
    "app/views/posts/show.html.haml": '%div{ data: { controller: "toast #{Flags.on? ? "modal" : ""}" } }\n%p Use the unused tool.\n',
    "app/helpers/code_helper.rb": lines("module CodeHelper", '  def code_block = tag.pre("x", "data-controller": "copy highlight")', "end"),
    "app/helpers/forms_helper.rb": lines("module FormsHelper", "  def auto_form(**options, &)",
      "    data = options[:data] ||= {}", '    data[:controller] = "auto-submit #{data[:controller]}".strip', "    form_with(**options, &)", "  end", "end"),
  });
  const S = (from, n) => r.has(`${from} -> app/javascript/controllers/${n.replace(/-/g, "_")}_controller.js [stimulus]`);
  for (const n of ["menu", "theme", "popover", "tooltip"]) S("app/views/layouts/application.html.slim", n);
  for (const n of ["search", "copy"]) S("app/views/posts/index.html.slim", n);
  for (const n of ["reply", "upload"]) S("app/views/posts/_comment.html.slim", n);
  for (const n of ["toast", "modal"]) S("app/views/posts/show.html.haml", n);
  for (const n of ["copy", "highlight"]) S("app/helpers/code_helper.rb", n);
  S("app/helpers/forms_helper.rb", "auto-submit");
  r.no("app/views/posts/show.html.haml -> app/javascript/controllers/unused_controller.js"); // a word in text
  r.no("app/views/posts/index.html.slim -> app/javascript/controllers/unused_controller.js"); // compared, not set
});

test("Stimulus names that a helper method returns, and the Ruby shorthand controller:", () => {
  const C = "app/javascript/controllers/", tree = {
    "app/helpers/posts_helper.rb": lines("module PostsHelper", "  def player_controller", '    mode == "hello" ? "video--player" : "audio-player"', "  end", "", '  def menu_controller = "menu"', "", "  def other", '    "tabs"', "  end", "end"),
    "app/helpers/cards_helper.rb": lines("module CardsHelper", "  def card(data = {})", '    controller = ["card", data[:controller]].join(" ")', "    tag.div(data: data.merge(controller:))", "  end", "",
      "  def badge", '    controller = "badge"', "    tag.b(data: { controller: }, title: 1)", "  end", "end"),
    "app/views/posts/show.html.slim": 'div data-controller=["hello", (player_controller if @post)].compact.join(" ")\n',
    "app/views/posts/index.html.erb": '<nav data-controller="<%= menu_controller %> sort" title="<%= other %>"></nav>\n',
  };
  for (const c of ["hello", "video/player", "audio_player", "menu", "tabs", "sort", "card", "badge"]) tree[`${C}${c}_controller.js`] = "export default class {}\n";
  const r = atlas(tree), from = (f) => [...r.labelled].filter((e) => e.startsWith(f) && e.endsWith("[stimulus]")).map((e) => e.match(/controllers\/(.+)_controller/)[1]).sort();
  assert.deepEqual(from("app/views/posts/show.html.slim"), ["audio_player", "hello", "video/player"]);
  assert.deepEqual(from("app/views/posts/index.html.erb"), ["menu", "sort"]);
  assert.deepEqual(from("app/helpers/cards_helper.rb"), ["badge", "card"]);
});

test("Stimulus controllers that ViewComponent puts beside a component, not beside other views", () => {
  const r = atlas({
    "Gemfile": "gem 'rails'\n",
    "app/components/card_component.rb": "class CardComponent < ViewComponent::Base\nend\n",
    "app/components/card_component_controller.js": "export default class {}\n",
    "app/components/alert_component.rb": "class AlertComponent < ViewComponent::Base\nend\n",
    "app/components/alert_component/alert_component_controller.js": "export default class {}\n",
    "app/views/posts/index.html.erb": '<div data-controller="card-component alert-component--alert-component"></div>\n',
    "app/views/ui/list.rb": "class UI::List < Phlex::HTML\n  def view_template = div(data_controller: \"card-component\")\nend\n",
    "app/views/ui/item.rb": "class UI::Item < Phlex::HTML\nend\n",
    "app/views/ui/item_controller.js": "export default class {}\n",
  });
  r.has("app/components/card_component.rb -> app/components/card_component_controller.js [stimulus]");
  r.has("app/components/alert_component.rb -> app/components/alert_component/alert_component_controller.js [stimulus]");
  r.has("app/views/posts/index.html.erb -> app/components/card_component_controller.js [stimulus]");
  r.has("app/views/posts/index.html.erb -> app/components/alert_component/alert_component_controller.js [stimulus]");
  r.has("app/views/ui/list.rb -> app/components/card_component_controller.js [stimulus]");
  r.no("app/views/ui/item.rb -> app/views/ui/item_controller.js");
});

test("require_relative and require reach files, also under lib/", () => {
  const r = atlas({
    "lib/tools/report.rb": "require_relative \"helper\"\nrequire \"tools/format\"\nmodule Tools\n  class Report; end\nend\n",
    "lib/tools/helper.rb": "module Tools\n  module Helper; end\nend\n",
    "lib/tools/format.rb": "module Tools\n  module Format; end\nend\n",
  });
  r.has("lib/tools/report.rb -> lib/tools/helper.rb");
  r.has("lib/tools/report.rb -> lib/tools/format.rb");
});

test("Pundit: authorize, policy_scope and policy_class reach the policy", () => {
  const r = atlas({
    "app/policies/project_policy.rb": "class ProjectPolicy\n  def show? = true\n  def archive? = true\nend\n",
    "app/policies/admin/project_policy.rb": "class Admin::ProjectPolicy\n  def show? = true\nend\n",
    "app/policies/purchase_policy.rb": "class PurchasePolicy\n  def index? = true\nend\n",
    "app/policies/task_policy.rb": "class TaskPolicy\n  def show? = true\nend\n",
    "app/policies/comment_policy.rb": "class CommentPolicy\nend\n",
    "app/policies/posts/post_policy.rb": "class Posts::PostPolicy\n  def comment? = true\nend\n",
    "app/controllers/projects_controller.rb": ctrl("ProjectsController", "  def show = authorize(@project)\n  def index = policy_scope(Purchase)\n"),
    "app/controllers/admin/projects_controller.rb": ctrl("Admin::ProjectsController", "  def show = authorize(@project)\n"),
    "app/controllers/projects/tasks_controller.rb": ctrl("Projects::TasksController", "  def show = authorize(@project, :archive?)\n"),
    "app/controllers/posts/comments_controller.rb": ctrl("Posts::CommentsController", "  def create = authorize(@post, :comment?, policy_class: Posts::PostPolicy)\n"),
  });
  r.has("app/controllers/projects_controller.rb -> app/policies/project_policy.rb [authorizes]");
  r.has("app/controllers/projects_controller.rb -> app/policies/purchase_policy.rb [authorizes]");
  r.has("app/controllers/admin/projects_controller.rb -> app/policies/admin/project_policy.rb [authorizes]");
  r.no("app/controllers/admin/projects_controller.rb -> app/policies/project_policy.rb");
  r.has("app/controllers/projects/tasks_controller.rb -> app/policies/project_policy.rb [authorizes]"); // the record, not the controller
  r.no("app/controllers/projects/tasks_controller.rb -> app/policies/task_policy.rb");
  r.has("app/controllers/posts/comments_controller.rb -> app/policies/posts/post_policy.rb [authorizes]");
  r.no("app/controllers/posts/comments_controller.rb -> app/policies/comment_policy.rb");
});

test("only ActiveJob and Sidekiq calls are enqueues", () => {
  const r = atlas({
    "app/jobs/jobs.rb": "module Jobs\n  def self.enqueue(name, args = {}); end\nend\n",
    "app/jobs/jobs/clean_up.rb": "module Jobs\n  class CleanUp\n    def execute(args); end\n  end\nend\n",
    "app/jobs/sync_job.rb": "class SyncJob < ApplicationJob\n  def perform; end\nend\n",
    "app/workers/mail_worker.rb": "class MailWorker\n  include Sidekiq::Job\n  def perform; end\nend\n",
    "app/models/post.rb": ar("Post", "  def a = Jobs.enqueue(:clean_up)\n  def b = SyncJob.set(wait: 5.minutes).perform_later\n  def c = MailWorker.perform_in(5)\n"),
  });
  r.has("app/models/post.rb -> app/jobs/sync_job.rb [enqueues]");
  r.has("app/models/post.rb -> app/workers/mail_worker.rb [enqueues]");
  r.no("app/models/post.rb -> app/jobs/jobs/clean_up.rb"); // a symbol is not a job class
});

test("a file that delivers a mailer's email emails", () => {
  const r = atlas({
    "app/mailers/user_mailer.rb": "class UserMailer < ApplicationMailer\n  def welcome(user); end\nend\n",
    "app/mailers/admin/report_mailer.rb": "class Admin::ReportMailer < ApplicationMailer\n  def daily; end\nend\n",
    "app/controllers/users_controller.rb": lines("class UsersController < ApplicationController", "  def create", "    UserMailer.with(", "      user: @user", "    ).welcome.deliver_later", "  end", "end"),
    "app/jobs/admin/report_job.rb": lines("module Admin", "  class ReportJob < ApplicationJob", "    def perform", "      mail = ReportMailer.daily", "      mail.deliver_now", "    end", "  end", "end"),
    "spec/mailers/previews/user_mailer_preview.rb": "class UserMailerPreview < ActionMailer::Preview\n  # UserMailer.welcome(user).deliver_later sends it\n  def welcome = UserMailer.welcome(User.first)\nend\n",
  });
  r.has("app/controllers/users_controller.rb -> app/mailers/user_mailer.rb [emails]");
  r.has("app/jobs/admin/report_job.rb -> app/mailers/admin/report_mailer.rb [emails]");
  r.has("spec/mailers/previews/user_mailer_preview.rb -> app/mailers/user_mailer.rb");
  assert.ok(!r.labelled.has("spec/mailers/previews/user_mailer_preview.rb -> app/mailers/user_mailer.rb [emails]"), "a preview sends no email");
});

test("files without a comment get a summary from Rails conventions", () => {
  const acts = ["first_long_action_name", "second_long_action_name", "third_long_action_name", "fourth_long_action_name", "fifth_long_action_name", "sixth_long_action_name"];
  const r = atlas({
    "app/controllers/admin/users_controller.rb": lines("module Admin", "  class UsersController < ApplicationController", "    def self.helper; end",
      "    class << self", "      def build; end", "    end", "    def index; end", "    def can?; end", "  end", "end"),
    "app/controllers/posts_controller.rb": ctrl("PostsController", acts.map((a) => `  def ${a}; end\n`).join("")),
    "app/controllers/orders_controller.rb": "# Lets members place and confirm their orders.\n" + ctrl("OrdersController", "  def index; end\n"),
    "app/mailers/user_mailer.rb": "class UserMailer < ApplicationMailer\n  def welcome; end\n  def reset_password; end\nend\n",
    "app/policies/project_policy.rb": "class ProjectPolicy\n  def show? = true\n  def update? = true\nend\n",
    "app/jobs/sync_job.rb": "class SyncJob < ApplicationJob\n  queue_as :low\n  def perform; end\nend\n",
    "app/workers/mail_worker.rb": "class MailWorker\n  include Sidekiq::Job\n  def perform; end\nend\n",
    "app/jobs/clean_up.rb": "class CleanUp\n  every 1.day\n  def execute; end\nend\n",
    "app/views/posts/_row.html.erb": "<%# One post in the list. %>\n<li></li>\n",
  });
  assert.equal(r.node("app/controllers/admin/users_controller.rb").summary, "Actions: index"); // not class methods or questions
  const long = r.node("app/controllers/posts_controller.rb").summary; // cut like any other summary
  assert.ok(long.startsWith("Actions: first_long_action_name, ") && long.endsWith("…") && long.length <= 120, long);
  assert.equal(r.node("app/controllers/orders_controller.rb").summary, "Lets members place and confirm their orders.");
  assert.equal(r.node("app/mailers/user_mailer.rb").summary, "Emails: welcome, reset_password");
  assert.equal(r.node("app/policies/project_policy.rb").summary, "Allows: show?, update?");
  assert.equal(r.node("app/jobs/sync_job.rb").summary, "Background job on the low queue");
  assert.equal(r.node("app/workers/mail_worker.rb").summary, "Background job");
  assert.equal(r.node("app/jobs/clean_up.rb").summary, "");                         // a job needs perform
  assert.equal(r.node("app/views/posts/_row.html.erb").summary, "One post in the list.");
});

test("text that rails new writes is not a summary, in Ruby or in JavaScript", () => {
  const r = atlas({
    "config/application.rb": "module Blog\nend\n",
    "config/initializers/assets.rb": "# Be sure to restart your server when you modify this file.\n\n# Version of your assets, change this if you want to expire all your assets.\nRails.application.config.assets.version = \"1.0\"\n",
    "app/javascript/application.js": "// Configure your import map in config/importmap.rb. Read more: https://github.com/rails/importmap-rails\nimport \"controllers\"\n",
    "app/javascript/controllers/hello_controller.js": "// Says hello on the home page.\nexport default class {}\n",
  });
  assert.equal(r.node("config/initializers/assets.rb").summary, "");
  assert.equal(r.node("app/javascript/application.js").summary, "");
  assert.equal(r.node("app/javascript/controllers/hello_controller.js").summary, "Says hello on the home page.");
});

test("more Rails files get a summary from conventions", () => {
  const r = atlas({
    "app/controllers/application_controller.rb": ctrl("ApplicationController", "  def current_account; end\n").replace("< ApplicationController", "< ActionController::Base"),
    "app/controllers/posts_controller.rb": ctrl("PostsController", "  def index; end\n  def show; end\n"),
    "app/controllers/admin/base_controller.rb": ctrl("Admin::BaseController", "  def require_admin; end\n"),
    "app/controllers/admin/posts_controller.rb": "class Admin::PostsController < Admin::BaseController\n  def index; end\nend\n",
    "app/jobs/application_job.rb": "class ApplicationJob < ActiveJob::Base\nend\n",
    "app/jobs/cleanup_job.rb": lines("class CleanupJob < ApplicationJob", "  queue_as :low", "  def perform(account)", "    return if account.nil?",
      "    Rails.logger.info(\"cleanup\")", "    days = 30", "    account.purge_old_posts(days: days)", "  end", "end"),
    "app/jobs/ping_job.rb": "class PingJob < ApplicationJob\n  def perform = Pinger.new(url).ping\nend\n",
    "app/jobs/retry_job.rb": "class RetryJob < ApplicationJob\n  def perform(*args)\n    super\n  ensure\n    file.close\n  end\nend\n",
    "app/channels/application_cable/connection.rb": "module ApplicationCable\n  class Connection < ActionCable::Connection::Base\n    identified_by :current_user\n  end\nend\n",
    "app/channels/room_channel.rb": "class RoomChannel < ApplicationCable::Channel\n  def subscribed\n    stream_for room\n  end\n\n  def speak(data); end\nend\n",
    "app/helpers/posts_helper.rb": "module PostsHelper\n  def post_title(post); end\n  def excerpt(post); end\nend\n",
    "app/models/concerns/publishable.rb": "module Publishable\n  extend ActiveSupport::Concern\n  def publish!; end\nend\n",
    "app/models/post.rb": "class Post < ApplicationRecord\n  include Publishable\nend\n",
    "lib/tasks/posts.rake": lines("namespace :posts do", "  desc \"Rebuild\"", "  task rebuild: :environment do", "  end", "  task :prune do", "  end", "end", "task :seed_demo do", "end"),
    "config/routes.rb": "Rails.application.routes.draw do\n  resources :posts\n  namespace :admin do\n    resources :posts\n  end\nend\n",
    "db/schema.rb": "ActiveRecord::Schema[8.0].define(version: 1) do\n  create_table \"posts\" do |t|\n  end\n  create_table \"tags\" do |t|\n  end\nend\n",
    "app/views/posts/show.html.erb": "<h1></h1>\n",
    "app/views/posts/show.json.jbuilder": "json.id 1\n",
    "app/views/posts/create.turbo_stream.erb": "<%= turbo_stream.append \"posts\" %>\n",
    "app/views/posts/_post.html.erb": "<li></li>\n",
    "app/views/posts/_form.html.erb": "<form></form>\n",
    "app/views/layouts/application.html.erb": "<%= yield %>\n",
    "app/components/card_component.rb": "class CardComponent < ViewComponent::Base\nend\n",
    "app/components/card_component.html.erb": "<div></div>\n",
    "app/components/badge_component.html.erb": "<span></span>\n", // no Ruby class beside it
  });
  const s = (f) => r.node(f).summary;
  assert.equal(s("app/controllers/application_controller.rb"), "Base class for 2 controllers"); // not its helper methods as actions
  assert.equal(s("app/controllers/admin/base_controller.rb"), "Base class for 1 controller");
  assert.equal(s("app/controllers/posts_controller.rb"), "Actions: index, show");
  assert.equal(s("app/jobs/application_job.rb"), "Base class for 3 jobs");
  assert.equal(s("app/jobs/cleanup_job.rb"), "Background job on the low queue that calls account.purge_old_posts");
  assert.equal(s("app/jobs/ping_job.rb"), "Background job that calls Pinger.new.ping");
  assert.equal(s("app/jobs/retry_job.rb"), "Background job"); // the work is in the superclass
  assert.equal(s("app/channels/application_cable/connection.rb"), "Connection identified by current_user");
  assert.equal(s("app/channels/room_channel.rb"), "Streams room; actions: speak");
  assert.equal(s("app/helpers/posts_helper.rb"), "Helpers: post_title, excerpt");
  assert.equal(s("app/models/concerns/publishable.rb"), "Adds to Post: publish!");
  assert.equal(s("lib/tasks/posts.rake"), "Tasks: posts:rebuild, posts:prune, seed_demo");
  assert.equal(s("config/routes.rb"), "Routes to 2 controllers");
  assert.equal(s("db/schema.rb"), "Schema of 2 tables");
  assert.equal(s("app/views/posts/show.html.erb"), "Template for posts#show");
  assert.equal(s("app/views/posts/show.json.jbuilder"), "JSON template for posts#show");
  assert.equal(s("app/views/posts/create.turbo_stream.erb"), "Turbo Stream template for posts#create");
  assert.equal(s("app/views/posts/_post.html.erb"), "Partial for one post");
  assert.equal(s("app/views/posts/_form.html.erb"), "Form partial in posts");
  assert.equal(s("app/views/layouts/application.html.erb"), "Application layout");
  assert.equal(s("app/components/card_component.html.erb"), "Template for CardComponent");
  assert.equal(s("app/components/badge_component.html.erb"), "");
});

test("a summary lists the methods of the file's own class or concern, each one time", () => {
  const r = atlas({
    "app/models/concerns/countable.rb": lines("module Countable", "  extend ActiveSupport::Concern", "  class Counter", "    def initialize(x); end", "    def add; end",
      "    private", "    def store; end", "  end", "  if Rails.env.test?", "    def count_views!; end", "  else", "    def count_views!; end", "  end", "  class_methods do", "    def top(n); end", "  end", "end"),
    "app/models/concerns/rankable.rb": lines("module Rankable", "  extend ActiveSupport::Concern", "  module ClassMethods", "    def rank_all!; end", "  end", "end"),
    "app/models/post.rb": ar("Post", "  include Countable\n  include Rankable\n"),
    "app/controllers/posts_controller.rb": ctrl("PostsController", "  class Row\n    def title; end\n  end\n  class << self\n    private\n    def build; end\n  end\n  def index; end\n"),
  });
  assert.equal(r.node("app/models/concerns/countable.rb").summary, "Adds to Post: count_views!, top");
  assert.equal(r.node("app/models/concerns/rankable.rb").summary, "Adds to Post: rank_all!");
  assert.equal(r.node("app/controllers/posts_controller.rb").summary, "Actions: index"); // "private" in Counter or in "class << self" ends there
});

test("\"Base class\" is for abstract classes; a routed controller keeps its actions, with those it inherits", () => {
  const r = atlas({
    "config/routes.rb": lines("Rails.application.routes.draw do", "  resources :posts, except: :destroy do", "    get :preview, on: :member", "  end",
      "  namespace :posts do", "    resources :drafts, only: %i[ index create update ]", "    resource :archive, :only => [:show]", "  end", '  post "pages/hide", to: "pages#hide"', "end"),
    "app/controllers/application_controller.rb": "class ApplicationController < ActionController::Base\n  def locale; end\nend\n",
    "app/controllers/posts_controller.rb": ctrl("PostsController", "  def index; end\n  def update; end\n  def edit; end\n"),
    "app/controllers/posts/drafts_controller.rb": "class Posts::DraftsController < PostsController\n  def create; end\nend\n",
    "app/controllers/posts/archives_controller.rb": "class Posts::ArchivesController < PostsController\nend\n",
    "app/controllers/records_controller.rb": ctrl("RecordsController", "  def hide; end\n  def find_record; end\n"),
    "app/controllers/pages_controller.rb": "class PagesController < RecordsController\nend\n",
    "app/serializers/user_card_serializer.rb": "class UserCardSerializer < ActiveModel::Serializer\nend\n",
    "app/serializers/user_serializer.rb": "class UserSerializer < UserCardSerializer\nend\n",
    "app/services/export.rb": "class Export\nend\n",
    ...Object.fromEntries(["Csv", "Json", "Pdf"].map((x) => [`app/services/${x.toLowerCase()}_export.rb`, `class ${x}Export < Export\nend\n`])),
    "app/jobs/sync_job.rb": "class SyncJob < ApplicationJob\n  def perform(account) = account.sync_posts\nend\n",
    "app/jobs/sync_all_job.rb": "class SyncAllJob < SyncJob\nend\n",
    "lib/client.rb": "class Client\n  X = 1\nend\n",
    "lib/fast_client.rb": "class FastClient < Client\nend\n",
  });
  const s = (f) => r.node(f).summary;
  assert.equal(s("app/controllers/application_controller.rb"), "Base class for 2 controllers");
  assert.equal(s("app/controllers/posts_controller.rb"), "Actions: index, update, edit; base of 2 controllers");
  assert.equal(s("app/controllers/posts/drafts_controller.rb"), "Actions: create, index, update"); // its own first; no route for edit
  assert.equal(s("app/controllers/posts/archives_controller.rb"), "");                            // show is not defined anywhere
  assert.equal(s("app/controllers/records_controller.rb"), "Base class for 1 controller");        // no route reaches it
  assert.equal(s("app/controllers/pages_controller.rb"), "Actions: hide");
  assert.equal(s("app/serializers/user_card_serializer.rb"), "Parent of UserSerializer");
  assert.equal(s("app/services/export.rb"), "Base class for 3 services");
  assert.equal(s("app/jobs/sync_job.rb"), "Background job that calls account.sync_posts; base of 1 job");
  assert.equal(s("lib/client.rb"), "Parent of FastClient");
});

test("a template names its action only when a controller or mailer has it", () => {
  const tpl = ["users/index.html.erb", "users/_user.html.erb", "users/edit.html.erb", "users/card.json.jbuilder", "admin/users/index.html.erb", "default/empty.html.erb",
    "layouts/application.html.erb", "layouts/_head.html.erb", "account_mailer/reset.html.erb", "account_mailer/reset.text.erb", "account_mailer/footer.html.erb"];
  const r = atlas({
    "config/application.rb": "",
    "config/routes.rb": "Rails.application.routes.draw do\n  resources :users, only: :edit\nend\n",
    "app/controllers/users_controller.rb": ctrl("UsersController", "  def index; end\n"),
    "app/controllers/admin/users_controller.rb": "class Admin::UsersController < UsersController\nend\n",
    "app/mailers/account_mailer.rb": "class AccountMailer < ApplicationMailer\n  def reset; end\nend\n",
    "db/cable_schema.rb": "ActiveRecord::Schema[8.0].define(version: 1) do\n  create_table \"messages\" do |t|\n  end\nend\n",
    ...Object.fromEntries(tpl.map((f) => ["app/views/" + f, "x\n"])),
  });
  assert.deepEqual(tpl.map((f) => r.node("app/views/" + f).summary), ["Template for users#index", "Partial for one user", "Template for users#edit", // a route, with no method
    "JSON template users/card", "Template for admin/users#index", "Template default/empty", "Application layout", "Head partial in layouts",
    "Email for AccountMailer#reset", "Text email for AccountMailer#reset", "Template account_mailer/footer"]);
  assert.equal(r.node("db/cable_schema.rb").summary, "Schema of the cable database: 1 table");
});

test("a job's summary names its work, not the block around it, and its schedule", () => {
  const job = (cls, ...body) => lines(`class ${cls} < ApplicationJob`, ...body.map((l) => "  " + l), "end");
  const r = atlas({
    "config/recurring.yml": lines("default: &default", "  # nightly", "  purge:", "    class: PurgeJob", "    queue: low", "    schedule: every day at 4am", "  clean:", "    command: \"Post.clean\"", "    schedule: every hour", "production:", "  <<: *default"),
    "config/schedule.yml": lines("digest:", '  cron: "30 6 * * 1"', '  class: "DigestJob"', "count:", '  cron: "*/5 * * * *"', "  class: CountJob", "close:", '  cron: "0 3 1 * *"', "  class: CloseJob",
      "plan:", '  cron: "*/1 * * * *"', "  class: PlanJob", "paren:", '  cron: "0 */1 * * *"', "  class: ParenJob"),
    "config/sidekiq.yml": lines(":concurrency: 5", ":scheduler:", "  :schedule:", "    badge:", "      every: ['30s', first_in: '5s']", "      class: BadgeJob", "    title:", "      cron: '0 */2 * * *'", "      class: TitleJob"),
    "app/jobs/purge_job.rb": job("PurgeJob", "queue_as :low", "def perform(id)", "  post = Post.find(id)", "  Tracer.span(", '    "purge",', "    attributes: { id: post.id },", "  ) do |span|",
      "    span.set_attribute(:a, 1)", "    post.purge_comments(", "      old: true)", "  end", "end"),
    "app/jobs/digest_job.rb": job("DigestJob", "def perform", '  ActiveSupport::Notifications.instrument "digest", id: 1 do', "    Post.transaction { Digest::Weekly.deliver }", "  end", "end"),
    "app/jobs/count_job.rb": job("CountJob", "def perform", "  count = [Post, Comment].sum(&:recount)", "  log_result(count)", "  count", "end"),
    "app/jobs/badge_job.rb": job("BadgeJob", "def perform(user)", "  run(user)", "  send_badge(", "    user)", "end"),
    "app/jobs/title_job.rb": job("TitleJob", "def perform(id)", "  post = Post.find(id)", "  title = Summarizer.title_for(post)", "  post.update!(title: title)", "end"),
    "app/jobs/close_job.rb": job("CloseJob", "def perform(account)", "  account", "    .posts", "    .close_old", "end"),
    "app/jobs/plan_job.rb": job("PlanJob", "# queue: later", "queue_as do", "  arguments.first.premium? ? :premium : :default", "end", "def perform(post)", "  if post.closed?", "    Tracker.record_attributes(post)", "    return", "  end", "  post.publish!", "end"),
    "app/jobs/paren_job.rb": job("ParenJob", "queue_as(:low)", "def perform(post)", "  post.publish!", "end"),
  });
  const s = (x) => r.node(`app/jobs/${x}_job.rb`).summary;
  assert.equal(s("purge"), "Background job on the low queue that calls post.purge_comments; runs every day at 4am");
  assert.equal(s("digest"), "Background job that calls Digest::Weekly.deliver; runs every Monday at 6:30");
  assert.equal(s("count"), "Background job; runs every 5 minutes"); // a local and a log line are not its work
  assert.equal(s("badge"), "Background job that calls send_badge; runs every 30s");
  assert.equal(s("title"), "Background job that calls Summarizer.title_for; runs every 2 hours");
  assert.equal(s("close"), "Background job that calls account.posts.close_old; runs on cron 0 3 1 * *");
  assert.equal(s("plan"), "Background job that calls post.publish!; runs every minute"); // a block names no one queue
  assert.equal(s("paren"), "Background job on the low queue that calls post.publish!; runs every hour");
});

test("a model links to the app's own validators that it names by key", () => {
  const r = atlas({
    "config/application.rb": "",
    "app/models/post.rb": lines("class Post < ApplicationRecord", "  validates :title, presence: true", "  validates :link, length: { maximum: 9 },", "    safe_url: true", "end"),
    "app/validators/safe_url_validator.rb": "class SafeUrlValidator < ActiveModel::EachValidator\nend\n",
    "app/validators/title_validator.rb": "class TitleValidator < ActiveModel::EachValidator\nend\n",
  });
  r.has("app/models/post.rb -> app/validators/safe_url_validator.rb");
  r.no("app/models/post.rb -> app/validators/title_validator.rb"); // :title is the attribute
});

test("a controller's actions leave out private methods and the methods of a Struct", () => {
  const r = atlas({
    "config/application.rb": "",
    "app/controllers/posts_controller.rb": ctrl("PostsController", lines("  Row = Struct.new(:a) do", "    def to_s; end", "  end", "  def index; end", "  def helper; end", "  private :helper")),
  });
  assert.equal(r.node("app/controllers/posts_controller.rb").summary, "Actions: index");
});
