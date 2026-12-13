// Rails views: partials that a template, a Turbo broadcast or a jbuilder view names, and the formats they come in.
import { test } from "node:test";
import { atlas, lines } from "./ruby-helper.mjs";

const ar = (cls, body = "") => `class ${cls} < ApplicationRecord\n${body}end\n`;

test("partials named outside render: Turbo broadcasts, turbo_stream responses and jbuilder", () => {
  const r = atlas({
    "app/models/post.rb": ar("Post", "  broadcasts_to :board\n"),
    "app/models/blog/comment.rb": ar("Blog::Comment", "  after_create_commit -> { broadcast_append_to post, target: \"comments\" }\n"),
    "app/models/board.rb": ar("Board", lines("  def refresh",
      '    Turbo::StreamsChannel.broadcast_prepend_to(self, target: "rows", partial: "boards/row", locals: { board: self })', "  end")),
    "app/models/tag.rb": ar("Tag", '  after_update_commit -> { broadcast_replace_to self, html: "<p></p>" }\n'),
    "app/controllers/posts_controller.rb": lines("class PostsController < ApplicationController", "  def update",
      "    render(", "      turbo_stream: [", "        turbo_stream.replace(", '          "flash",', '          partial: "shared/flash",', "        ),", "      ]", "    )", "  end", "end"),
    "app/views/posts/_post.html.erb": "<li></li>\n",
    "app/views/blog/comments/_comment.html.erb": "<li></li>\n",
    "app/views/boards/_row.html.erb": "<li></li>\n",
    "app/views/tags/_tag.html.erb": "<li></li>\n",
    "app/views/shared/_flash.html.erb": "<p></p>\n",
    "app/views/api/posts/show.json.jbuilder": lines('json.partial! "api/posts/post", post: @post',
      'json.author @post.author, partial: "api/users/user", as: :user', "json.comments do",
      '  json.array! @post.comments, :partial => "api/comments/comment", as: :comment', "end"),
    "app/views/api/posts/_post.json.jbuilder": "json.id post.id\n",
    "app/views/api/users/_user.json.jbuilder": "json.id user.id\n",
    "app/views/api/comments/_comment.json.jbuilder": "json.id comment.id\n",
  });
  r.has("app/models/post.rb -> app/views/posts/_post.html.erb [renders]");                  // broadcasts_to with no partial
  r.has("app/models/blog/comment.rb -> app/views/blog/comments/_comment.html.erb [renders]");
  r.has("app/models/board.rb -> app/views/boards/_row.html.erb [renders]");
  r.no("app/models/tag.rb -> app/views/tags/_tag.html.erb");                                 // html: is not a partial
  r.has("app/controllers/posts_controller.rb -> app/views/shared/_flash.html.erb [renders]"); // over lines that end in "[" and "("
  r.has("app/views/api/posts/show.json.jbuilder -> app/views/api/posts/_post.json.jbuilder [renders]");
  r.has("app/views/api/posts/show.json.jbuilder -> app/views/api/users/_user.json.jbuilder [renders]");
  r.has("app/views/api/posts/show.json.jbuilder -> app/views/api/comments/_comment.json.jbuilder [renders]");
});

test("render @record and render records take the partial of the record's class", () => {
  const r = atlas({
    "app/views/posts/show.html.erb": lines("<%= render @post %>", "<%= render @post.comments %>", "<%= render(current_user) %>"),
    "app/views/posts/_post.html.erb": "<article></article>\n",
    "app/views/comments/_comment.html.erb": "<li></li>\n",
    "app/views/users/_user.html.erb": "<p></p>\n",
    "app/views/admin/posts/index.html.slim": "= render @posts\n",
    "app/views/admin/posts/_post.html.slim": "li\n",
    "app/views/feeds/show.html.haml": "= render entries, cached: true\n",
    "app/views/feeds/entries/_entry.html.haml": "%li\n",
  });
  r.has("app/views/posts/show.html.erb -> app/views/posts/_post.html.erb [renders]");
  r.has("app/views/posts/show.html.erb -> app/views/comments/_comment.html.erb [renders]");
  r.has("app/views/posts/show.html.erb -> app/views/users/_user.html.erb [renders]");               // current_user is a User
  r.has("app/views/admin/posts/index.html.slim -> app/views/admin/posts/_post.html.slim [renders]"); // the view's namespace first
  r.no("app/views/admin/posts/index.html.slim -> app/views/posts/_post.html.erb");
  r.has("app/views/feeds/show.html.haml -> app/views/feeds/entries/_entry.html.haml [renders]");   // the only _entry
});

test("render layout: in a view wraps a block in a partial; in a controller it names a layout", () => {
  const r = atlas({
    "app/views/admin/users/index.html.erb": '<%= render layout: "admin/shell" do %>\n  <p></p>\n<% end %>\n',
    "app/views/admin/_shell.html.erb": "<div><%= yield %></div>\n",
    "app/views/layouts/admin/shell.html.erb": "<%= yield %>\n",
    "app/helpers/cards_helper.rb": 'module CardsHelper\n  def card(&) = render(layout: "card", &)\nend\n',
    "app/views/application/_card.html.erb": "<div><%= yield %></div>\n",
    "app/views/posts/index.html.erb": '<%= render layout: "box" do %><% end %>\n',
    "app/views/layouts/box.html.erb": "<%= yield %>\n",
    "app/controllers/reports_controller.rb": 'class ReportsController < ApplicationController\n  def show = render(layout: "print")\nend\n',
    "app/views/reports/_print.html.erb": "<p></p>\n",
    "app/views/layouts/print.html.erb": "<%= yield %>\n",
  });
  r.has("app/views/admin/users/index.html.erb -> app/views/admin/_shell.html.erb [renders]");
  r.no("app/views/admin/users/index.html.erb -> app/views/layouts/admin/shell.html.erb");
  r.has("app/helpers/cards_helper.rb -> app/views/application/_card.html.erb [renders]");
  r.has("app/views/posts/index.html.erb -> app/views/layouts/box.html.erb [renders]");   // no partial: then app/views/layouts
  r.has("app/controllers/reports_controller.rb -> app/views/layouts/print.html.erb [renders]");
  r.no("app/controllers/reports_controller.rb -> app/views/reports/_print.html.erb");
});

test("a view renders the partials of its own format", () => {
  const r = atlas({
    "app/views/posts/index.html.erb": '<%= render partial: "posts/post", collection: @posts %>\n',
    "app/views/posts/index.json.jbuilder": 'json.array! @posts, partial: "posts/post", as: :post\n',
    "app/views/posts/create.turbo_stream.erb": '<%= turbo_stream.prepend "posts", @post %>\n<%= render "posts/post", post: @post %>\n',
    "app/views/posts/_post.html.erb": "<li></li>\n",
    "app/views/posts/_post.json.jbuilder": "json.id post.id\n",
    "app/views/posts/show.html+phone.erb": '<%= render "posts/post", post: @post %>\n',
    "app/views/posts/feed.erb": '<%= render "posts/post", post: @post %>\n',
    "app/controllers/posts_controller.rb": 'class PostsController < ApplicationController\n  def create = render_to_string(partial: "posts/post", formats: :html)\nend\n',
    "app/controllers/feeds_controller.rb": 'class FeedsController < ApplicationController\n  def show = render(partial: "posts/post")\nend\n',
  });
  r.has("app/views/posts/index.html.erb -> app/views/posts/_post.html.erb [renders]");
  r.no("app/views/posts/index.html.erb -> app/views/posts/_post.json.jbuilder");
  r.has("app/views/posts/index.json.jbuilder -> app/views/posts/_post.json.jbuilder [renders]");
  r.no("app/views/posts/index.json.jbuilder -> app/views/posts/_post.html.erb");
  r.has("app/views/posts/create.turbo_stream.erb -> app/views/posts/_post.html.erb [renders]"); // a turbo_stream view takes html
  r.no("app/views/posts/create.turbo_stream.erb -> app/views/posts/_post.json.jbuilder");
  r.no("app/views/posts/show.html+phone.erb -> app/views/posts/_post.json.jbuilder");          // a variant is still html
  r.has("app/views/posts/feed.erb -> app/views/posts/_post.json.jbuilder");                     // no format: any
  r.has("app/controllers/posts_controller.rb -> app/views/posts/_post.html.erb [renders]");
  r.no("app/controllers/posts_controller.rb -> app/views/posts/_post.json.jbuilder");          // formats: :html
  r.has("app/controllers/feeds_controller.rb -> app/views/posts/_post.html.erb [renders]");    // no format: any
  r.has("app/controllers/feeds_controller.rb -> app/views/posts/_post.json.jbuilder [renders]");
});

test("a partial in two formats: a turbo_stream view takes its own first, a broadcast takes html", () => {
  const tree = { "app/models/post.rb": ar("Post", lines("  def show_typing", "    Turbo::StreamsChannel.broadcast_render_to(", "      self,", '      partial: "posts/typing"', "    )", "  end")),
    "app/models/board.rb": ar("Board", lines("  def show_typing", "    broadcast_append_to self,", '      target: "rows",', '      partial: "posts/typing"', "  end")),
    "app/controllers/posts_controller.rb": lines("class PostsController < ApplicationController", "  def create", "    @post.broadcast_append_to @board, :posts,", '      partial: "posts/row", locals: { post: @post }', "  end", "end"),
    "app/views/posts/show.turbo_stream.erb": '<%= render "posts/typing" %>\n',
    "app/views/posts/update.turbo_stream.erb": '<%= turbo_stream.replace "typing",\n      partial: "posts/typing" %>\n' };
  for (const x of ["_typing.html.erb", "_typing.turbo_stream.erb", "_row.html.erb", "_row.json.jbuilder"]) tree["app/views/posts/" + x] = "x\n";
  const r = atlas(tree), only = (from, yes, not) => { r.has(`${from} -> app/views/posts/${yes} [renders]`); r.no(`${from} -> app/views/posts/${not}`); };
  only("app/views/posts/show.turbo_stream.erb", "_typing.turbo_stream.erb", "_typing.html.erb");
  only("app/views/posts/update.turbo_stream.erb", "_typing.html.erb", "_typing.turbo_stream.erb");
  only("app/models/post.rb", "_typing.turbo_stream.erb", "_typing.html.erb"); // broadcast_render_to
  only("app/models/board.rb", "_typing.html.erb", "_typing.turbo_stream.erb");
  only("app/controllers/posts_controller.rb", "_row.html.erb", "_row.json.jbuilder");
});

test("partials that Rails renders for an object: Action Text's own, and to_partial_path", () => {
  const r = atlas({
    "app/models/post.rb": ar("Post", "  has_rich_text :body\n"),
    "app/models/embed.rb": lines("class Embed", "  def to_partial_path", '    "embeds/card"', "  end", "", '  def to_attachable_partial_path = "embeds/inline"', "end"),
    "app/models/page.rb": lines("class Page", "  def to_partial_path", '    "pages/#{kind}"', "  end", "", "  def kind", '    "embeds/card"', "  end", "end"), // known only at run time
    "app/views/layouts/action_text/contents/_content.html.erb": "x\n",
    "app/views/active_storage/blobs/_blob.html.erb": "x\n",
    "app/views/embeds/_card.html.erb": "x\n",
    "app/views/embeds/_inline.html.erb": "x\n",
  });
  r.has("app/models/post.rb -> app/views/layouts/action_text/contents/_content.html.erb [renders]");
  r.has("app/models/post.rb -> app/views/active_storage/blobs/_blob.html.erb [renders]");
  r.has("app/models/embed.rb -> app/views/embeds/_card.html.erb [renders]");
  r.has("app/models/embed.rb -> app/views/embeds/_inline.html.erb [renders]");
  r.no("app/models/page.rb -> app/views/embeds/_card.html.erb");
});

test("views link to the view helpers they call by name", () => {
  const r = atlas({
    "app/helpers/application_helper.rb": lines("module ApplicationHelper", "  def page_title = @page_title", "  def icon(name) = tag.i(name)",
      "  def avatar_for(user) = image_tag(user.avatar)", "  def format_date(d) = d.to_s", "end"),
    "app/helpers/posts_helper.rb": lines("module PostsHelper", '  def post_title(post) = "#{post.name} - #{page_title}"', "  def recent_posts = Post.last(5)", "end"),
    "app/helpers/admin/users_helper.rb": "module Admin::UsersHelper\n  def format_date(d) = d.iso8601\nend\n",
    "app/helpers/links_helper.rb": lines("module LinksHelper", "  def link_to(*args) = super", "  private", "  def link_class = \"link\"", "end"),
    "app/controllers/concerns/authentication.rb": lines("module Authentication", "  extend ActiveSupport::Concern",
      "  included do", "    helper_method :signed_in?", "  end", "  def signed_in? = Current.user.present?", "end"),
    "app/controllers/posts_controller.rb": "class PostsController < ApplicationController\n  def show = (@title = view_context.post_title(@post))\nend\n",
    "app/components/card_component.rb": "class CardComponent < ViewComponent::Base\n  def title = helpers.page_title\nend\n",
    "app/views/posts/show.html.erb": lines("<%= icon(\"star\") %> <%= avatar_for @post.author %>", "<%= format_date(@post.created_at) %>",
      '<%= link_to "Edit", edit_post_path(@post), class: link_class %>', "<% if signed_in? %><p></p><% end %>"),
    "app/views/posts/_post.html.erb": lines("<%# locals: (post:, page_title: nil) %>", "<h2><%= page_title %></h2>"),
    "app/views/posts/index.html.erb": lines('<%= render "row", post_title: @post.post_title %>', "<% post_title = 1 %><%= post_title %>"),
    "app/views/posts/_row.html.slim": "- recent_posts.each do |page_title|\n  = page_title\n",
    "app/views/posts/show.json.jbuilder": "json.title post_title(@post)\n",
  });
  r.has("app/views/posts/show.html.erb -> app/helpers/application_helper.rb [helpers]");
  r.no("app/views/posts/show.html.erb -> app/helpers/admin/users_helper.rb");        // format_date: two helpers define it
  r.no("app/views/posts/show.html.erb -> app/helpers/links_helper.rb");              // Rails' link_to, and a private method
  r.has("app/views/posts/show.html.erb -> app/controllers/concerns/authentication.rb [helpers]"); // helper_method
  r.has("app/helpers/posts_helper.rb -> app/helpers/application_helper.rb [helpers]");
  r.has("app/controllers/posts_controller.rb -> app/helpers/posts_helper.rb [helpers]");
  r.has("app/components/card_component.rb -> app/helpers/application_helper.rb [helpers]");
  r.has("app/views/posts/show.json.jbuilder -> app/helpers/posts_helper.rb [helpers]");
  r.has("app/views/posts/_row.html.slim -> app/helpers/posts_helper.rb [helpers]");
  r.no("app/views/posts/_row.html.slim -> app/helpers/application_helper.rb");       // a block parameter
  r.no("app/views/posts/_post.html.erb -> app/helpers/application_helper.rb");       // a strict local
  r.no("app/views/posts/index.html.erb -> app/helpers/posts_helper.rb");             // a hash key, a method of @post, a local
});

test("Pundit: a scope through an association takes the policy of its records; views ask policy too", () => {
  const r = atlas({
    "app/models/project.rb": ar("Project", "  has_many :tasks\n"),
    "app/models/task.rb": ar("Task"),
    "app/models/user.rb": ar("User", "  has_many :projects\n"),
    "app/policies/project_policy.rb": "class ProjectPolicy\n  def show? = true\nend\n",
    "app/policies/task_policy.rb": "class TaskPolicy\n  def update? = true\nend\n",
    "app/policies/user_policy.rb": "class UserPolicy\nend\n",
    "app/policies/report_policy.rb": "class ReportPolicy\n  def show? = true\nend\n",
    "app/controllers/tasks_controller.rb": lines("class TasksController < ApplicationController",
      "  def index = (@tasks = policy_scope(@project.tasks.open))", "end"),
    "app/controllers/projects_controller.rb": "class ProjectsController < ApplicationController\n  def index = policy_scope(current_user.projects)\nend\n",
    "app/views/tasks/_task.html.erb": "<% if policy(task).update? %><a></a><% end %>\n",
    "app/views/reports/index.html.erb": "<% if policy(:report).show? %><p></p><% end %>\n",
    "app/helpers/projects_helper.rb": "module ProjectsHelper\n  def can_see?(project) = policy(project).show?\nend\n",
    "app/views/projects/show.html.erb": "<%# authorize @project %>\n<%= authorize_text %>\n",
  });
  r.has("app/controllers/tasks_controller.rb -> app/policies/task_policy.rb [authorizes]");
  r.no("app/controllers/tasks_controller.rb -> app/policies/project_policy.rb");
  r.has("app/controllers/projects_controller.rb -> app/policies/project_policy.rb [authorizes]");
  r.no("app/controllers/projects_controller.rb -> app/policies/user_policy.rb");
  r.has("app/views/tasks/_task.html.erb -> app/policies/task_policy.rb [authorizes]");
  r.has("app/views/reports/index.html.erb -> app/policies/report_policy.rb [authorizes]");
  r.has("app/helpers/projects_helper.rb -> app/policies/project_policy.rb [authorizes]");
  r.no("app/views/projects/show.html.erb -> app/policies/project_policy.rb"); // a comment; views do not authorize
});

test("a controller renders the actions it inherits from another app controller from its own folder", () => {
  const r = atlas({
    "app/controllers/posts_controller.rb": lines("class PostsController < ApplicationController", "  def index; end", "  def show; end",
      "  def update", "    respond_to { |format| format.json { render :edit } }", "  end", "end"),
    "app/controllers/api/posts_controller.rb": "class Api::PostsController < PostsController\n  def index; end\nend\n",
    "app/views/api/posts/index.json.jbuilder": "json.array! @posts\n",
    "app/views/api/posts/show.json.jbuilder": "json.id @post.id\n",
    "app/views/api/posts/edit.json.jbuilder": "json.id @post.id\n",
    "app/views/posts/show.html.erb": "<h1></h1>\n",
  });
  r.has("app/controllers/api/posts_controller.rb -> app/views/api/posts/index.json.jbuilder [renders]");
  r.has("app/controllers/api/posts_controller.rb -> app/views/api/posts/show.json.jbuilder [renders]"); // inherited show
  r.has("app/controllers/api/posts_controller.rb -> app/views/api/posts/edit.json.jbuilder [renders]"); // render :edit in update
  r.no("app/controllers/posts_controller.rb -> app/views/api/posts/show.json.jbuilder");
});

test("controllers and views reach models through the associations of a named record", () => {
  const r = atlas({
    "app/models/project.rb": ar("Project", lines("  has_many :tasks", '  belongs_to :owner, class_name: "User"', "  belongs_to :subject, polymorphic: true")),
    "app/models/user.rb": ar("User", "  has_many :projects\n"),
    "app/models/admin_user.rb": "class AdminUser < User\nend\n",
    "app/models/task.rb": ar("Task"),
    "app/models/subject.rb": ar("Subject"),
    "app/controllers/tasks_controller.rb": "class TasksController < ApplicationController\n  def index = (@tasks = @project.tasks.open)\nend\n",
    "app/controllers/projects_controller.rb": "class ProjectsController < ApplicationController\n  def index = (@projects = current_user.projects)\nend\n",
    "app/views/projects/_project.html.erb": "<%= project.owner.name %> <%= project.subject %> <%= project.errors.messages %>\n",
    "app/views/admin_users/show.html.erb": "<%= admin_user.projects.size %>\n",
    "app/views/reports/index.html.erb": "<%= @report.tasks %> <%= tasks.count %>\n",
  });
  r.has("app/controllers/tasks_controller.rb -> app/models/task.rb");
  r.has("app/controllers/projects_controller.rb -> app/models/project.rb");      // current_user is a User
  r.has("app/views/projects/_project.html.erb -> app/models/user.rb");            // class_name:
  r.no("app/views/projects/_project.html.erb -> app/models/subject.rb");          // polymorphic: any class
  r.has("app/views/admin_users/show.html.erb -> app/models/project.rb");          // an inherited association
  r.no("app/views/reports/index.html.erb -> app/models/task.rb");                 // Report is not a model
});
