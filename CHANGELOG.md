# Changelog

Atlas follows the `version` in `.claude-plugin/plugin.json`. Claude Code uses it to decide whether there's an
update, so raise it with every release (see "Releasing" in the README).

## Unreleased

- **Ruby and Rails.** Atlas maps Ruby and Rails apps. Rails code names a class and does not import it. Thus the
  arrows come from the constant names, which Atlas resolves the same way as Ruby, and from `require_relative`.
  ERB, HAML and Slim templates are on the map too. Rails conventions add arrows with these labels:
  - `routes`: routes to controllers, also in engines and plugins.
  - `renders`: controllers and mailers to their templates and layouts, partials, ViewComponent templates, and
    `render Card.new`.
  - `stimulus`: markup to Stimulus controllers, also to controllers beside Phlex views.
  - `maps`: each ActiveRecord model to its table.
  - `enqueues`: `perform_later`, `perform_async` and `Jobs.enqueue(:name)` to the job.
  - `authorizes`: Pundit's `authorize` and `policy_scope` to the policy.
  
  A patch of a Ruby, Rails or gem class does not define that class on the map.
- **Rails tables.** The database box reads `db/schema.rb`, `db/structure.sql`, annotate comments, or the migrations
  when there is nothing else. `db/structure.sql` now gives `ALTER TABLE … FOREIGN KEY` and `ALTER TABLE … PRIMARY
  KEY`, and each column keeps its full type (`character varying(255)`). `belongs_to` adds the foreign keys that a
  schema without constraints does not have. `has_and_belongs_to_many` adds arrows from its join table. SQL in strings
  and heredocs that names a table gets an arrow.
- **More than one database.** A datastore can take `"tables": ["reporting"]` (database names or schema-file globs).
  Then each database gets its own box. Tables from `db/<name>_schema.rb` are in database `<name>`.
- **Summaries for Ruby.** Summaries do not use magic comments, annotate blocks or notes to developers (TODO, a bare
  URL). A file without a comment gets a line such as "Model for the bookings table", "Actions: index, show" or
  "Emails: confirmed, cancelled".
- **An app in a folder of a bigger repo** (for example, the `rails/` folder of a monorepo) now gets its own history.
  The history shows only the commits that change the app, with paths from the app's folder. The Claude hook uses the
  nearest `.atlas/model.json`. A session at the top of the repo records the turns for the atlases in its folders.
- **Globs:** `**/` now means whole folders. For example, `app/**/tag*` no longer matches `app/jobs/fix_staged_users.rb`.
- `.gjs` and `.gts` files are JavaScript. An extension in `"extensions"` that has no reader no longer stops the build.
- A label from the builder (`routes`, `renders`) now has priority over a model `labels` rule.
- The build lists only the 40 most connected files that have no summary.
- `--summary` now counts arrows to tables under their database box.
- **`source.json` stays within `--source-kb`.** The limit now counts the outlines and the JSON bytes too. Full files
  use at most half of the limit, so a big repo gets outlines of more files. Ask gives Claude the names of the files
  past the limit, but not their code.

## 0.3.0 (2026-12-10)

- **Ask Claude reads the code.** Answers no longer stop at "I only have the map". The page sends Claude the code under
  the box you ask about, within limits: about 60 KB per question. A file comes with the files it talks to. A group
  comes in full when it fits. Big areas come as outlines of their most connected files.
- **Limits.** Files over 100 KB go as outlines only, and `source.json` stops at 3 MB (`--source-kb N`).
  Secret-looking values (API keys, tokens, passwords, private keys) are masked, in diffs too.
- **Off switch.** `--no-source`, or `"source": false` in the model, leaves the code out of a map you want to share.

## 0.2.0 (2026-12-08)

- **Claude row.** The plugin's hook records what each Claude turn changes. Turns show on a purple row above the
  commits, labelled with your prompt, and the page rebuilds itself after each turn. Prompts stay in `.git/atlas/`.
- **Colour themes.** Auto, Light, Dark, Pastel, Blueprint and Neon. Pick one in the toolbar or press `T`. A
  model can set a default with `"theme"`.
- **Mouse zoom.** The wheel zooms on a mouse, and a trackpad still pans. Also new: `+`/`−` buttons and the
  `+`, `−` and `0` keys.
- The timeline's Now button no longer hides behind the toolbar.

## 0.1.0 (2026-12-07)

First public version: nested boxes you open in place, arrows and gateways, database tables, Ask Claude, and a
commit timeline with diffs.
