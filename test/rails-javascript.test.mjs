// The JavaScript side of a Rails app: importmap pins resolve bare imports, layouts load their entry scripts, and
// scripts and views subscribe to Action Cable channels.
import { test } from "node:test";
import { atlas, lines } from "./ruby-helper.mjs";

const js = "export default class {}\n";

test("importmap pins resolve bare imports; vendored and CDN pins stay packages", () => {
  const model = { name: "t", root: { id: "w", kind: "world", name: "t", children: [
    { id: "a", name: "App", paths: ["**"] },
    { id: "hw", kind: "external", name: "Hotwire", detect: { packages: ["@hotwired/*"] } },
    { id: "cdn", kind: "external", name: "Charts", detect: { packages: ["chart"] } },
    { id: "kit", kind: "external", name: "Kit", detect: { packages: ["kit"] } }] }, exclude: ["app/javascript/kit/**"] };
  const r = atlas({
    "Gemfile": "gem 'importmap-rails'\n",
    "config/importmap.rb": lines(
      'pin "application"',
      'pin "@hotwired/stimulus", to: "stimulus.min.js"',
      'pin "chart", to: "https://cdn.example.com/chart.js"',
      'pin "editor", to: "editor/main.js"',
      'pin_all_from "app/javascript/controllers", under: "controllers"',
      'pin_all_from "app/javascript/lib"',
      'pin_all_from "app/javascript/kit", under: "kit"',
      '# pin "old"'),
    "app/javascript/application.js": lines('import "@hotwired/stimulus"', 'import "controllers"', 'import "editor"', 'import { format } from "format"', 'import "chart"', 'import "old"'),
    "app/javascript/controllers/index.js": 'import { application } from "controllers/application"\n',
    "app/javascript/controllers/application.js": js,
    "app/javascript/controllers/hello_controller.js": 'import { format } from "format"\n',
    "app/javascript/editor/main.js": js,
    "app/javascript/lib/format.js": js,
    "app/javascript/old.js": js,
    "app/javascript/kit/index.js": js,
    "app/javascript/kit/button.js": js,
    "app/javascript/controllers/kit_controller.js": 'import "kit"\nimport "kit/button"\n',
    "frontend/src/main.js": 'import "controllers/application"\n', // not in the Rails app: the importmap does not apply
    "app/views/layouts/application.html.erb": "<head><%= javascript_importmap_tags %></head>\n",
  }, model);
  const J = "app/javascript/";
  r.has(`${J}application.js -> ${J}controllers/index.js`);   // the folder's index.js has the bare name
  r.has(`${J}application.js -> ${J}editor/main.js`);          // to: a file in app/javascript
  r.has(`${J}application.js -> ${J}lib/format.js`);           // pin_all_from without under:
  r.has(`${J}controllers/index.js -> ${J}controllers/application.js`);
  r.has(`${J}controllers/hello_controller.js -> ${J}lib/format.js`);
  r.has(`${J}application.js -> hw`);                          // to: a file that is not in the app
  r.has(`${J}application.js -> cdn`);
  r.no(`${J}application.js -> ${J}old.js`);                   // the pin is a comment
  r.no(`${J}controllers/kit_controller.js -> kit`);           // a pinned folder that the model excludes is not a package
  r.no(`frontend/src/main.js -> ${J}controllers/application.js`);
  r.has(`app/views/layouts/application.html.erb -> ${J}application.js [loads]`);
});

test("layouts load their entry scripts: an importmap entry, javascript_include_tag", () => {
  const r = atlas({
    "Gemfile": "gem 'rails'\n",
    "config/importmap.rb": 'pin "admin", to: "admin/index.js"\n',
    "app/javascript/admin/index.js": js,
    "app/javascript/application.ts": js,
    "app/assets/javascripts/legacy.js": js,
    "app/views/layouts/admin.html.slim": 'head\n  = javascript_importmap_tags "admin"\n',
    "app/views/layouts/application.html.erb": '<%= javascript_include_tag "application", "data-turbo-track": "reload", defer: true %>\n',
    "app/views/layouts/legacy.html.haml": '%head= javascript_include_tag("legacy")\n',
  });
  r.has("app/views/layouts/admin.html.slim -> app/javascript/admin/index.js [loads]");
  r.has("app/views/layouts/application.html.erb -> app/javascript/application.ts [loads]");
  r.has("app/views/layouts/legacy.html.haml -> app/assets/javascripts/legacy.js [loads]");
});

test("Action Cable: scripts and turbo_stream_from subscribe to the channel class they name", () => {
  const ch = (cls) => `class ${cls} < ApplicationCable::Channel\n  def subscribed; end\nend\n`;
  const r = atlas({
    "Gemfile": "gem 'rails'\n",
    "app/channels/application_cable/channel.rb": "module ApplicationCable\n  class Channel < ActionCable::Channel::Base\n  end\nend\n",
    "app/channels/chat_channel.rb": ch("ChatChannel"),
    "app/channels/presence_channel.rb": ch("PresenceChannel"),
    "app/channels/board/updates.rb": "module Board\n  class Updates < ApplicationCable::Channel\n  end\nend\n",
    "app/channels/comments_channel.rb": ch("CommentsChannel"),
    "app/channels/typing_channel.rb": ch("TypingChannel"),
    "app/models/email.rb": "class Email < ApplicationRecord\nend\n",
    "app/javascript/channels/chat.js": 'import consumer from "./consumer"\nconsumer.subscriptions.create("ChatChannel", { received(data) {} })\n',
    "app/javascript/channels/consumer.js": "export default {}\n",
    "app/javascript/controllers/presence_controller.js": 'this.sub = cable.subscribeTo({ channel: "PresenceChannel", room: 1 })\n',
    "app/javascript/controllers/board_controller.js": 'consumer.subscriptions.create({ channel: "Board::Updates" })\n',
    "app/javascript/controllers/settings_controller.js": 'save({ channel: "Email" })\n', // not a channel class
    "app/views/posts/show.html.erb": '<%= turbo_stream_from @post, :comments, channel: "CommentsChannel" %>\n<%= turbo_stream_from @post %>\n',
    "app/views/posts/_typing.html.slim": "= turbo_stream_from @post, channel: TypingChannel\n",
  });
  r.has("app/javascript/channels/chat.js -> app/channels/chat_channel.rb [subscribes]");
  r.has("app/javascript/channels/chat.js -> app/javascript/channels/consumer.js");
  r.has("app/javascript/controllers/presence_controller.js -> app/channels/presence_channel.rb [subscribes]");
  r.has("app/javascript/controllers/board_controller.js -> app/channels/board/updates.rb [subscribes]"); // in app/channels/
  r.no("app/javascript/controllers/settings_controller.js -> app/models/email.rb");
  r.has("app/views/posts/show.html.erb -> app/channels/comments_channel.rb [subscribes]");
  r.has("app/views/posts/_typing.html.slim -> app/channels/typing_channel.rb [subscribes]");
});

test("an app or an engine in a folder resolves in its own folder, whatever the folder's name", () => {
  const app = (root) => ({
    [root + "config/importmap.rb"]: 'pin "application"\npin_all_from "app/javascript/controllers", under: "controllers"\n',
    [root + "app/javascript/application.js"]: 'import "controllers/hello_controller"\n',
    [root + "app/javascript/controllers/hello_controller.js"]: js,
    [root + "app/views/layouts/application.html.erb"]: "<%= javascript_importmap_tags %>\n",
    [root + "app/views/layouts/plain.html.erb"]: '<%= javascript_include_tag "application" %>\n',
    [root + "app/views/posts/index.html.erb"]: '<%= render "shared/row" %>\n',
    [root + "app/views/shared/_row.html.erb"]: "Row\n",
  });
  for (const root of ["webapp/", "my_app/", "packages/app/", "lib/blog/"]) {
    const engine = root === "lib/blog/" ? { "lib/blog/lib/blog/engine.rb": "module Blog\n  class Engine < ::Rails::Engine\n  end\nend\n" } : {};
    const r = atlas({ ...app(""), ...app(root), ...engine });
    for (const at of ["", root]) {
      r.has(`${at}app/javascript/application.js -> ${at}app/javascript/controllers/hello_controller.js`);
      for (const l of ["application", "plain"]) r.has(`${at}app/views/layouts/${l}.html.erb -> ${at}app/javascript/application.js [loads]`);
      r.has(`${at}app/views/posts/index.html.erb -> ${at}app/views/shared/_row.html.erb`);
    }
    r.no(`app/views/posts/index.html.erb -> ${root}app/views/shared/_row.html.erb`);
    r.no(`${root}app/views/posts/index.html.erb -> app/views/shared/_row.html.erb`);
  }
});
