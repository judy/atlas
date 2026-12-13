// SQL schema dumps: pg_dump adds keys after the table (ALTER TABLE … ADD CONSTRAINT), keeps whole types and writes
// comments; mysqldump puts index lines (KEY `idx` (…)) between the columns.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const build = fileURLToPath(new URL("../skills/atlas/build.mjs", import.meta.url));

const PG = `-- pg_dump
CREATE TABLE public.users (
    id bigint NOT NULL,
    email character varying(255) NOT NULL, -- sign-in address
    created_at timestamp(6) without time zone NOT NULL
);
CREATE TABLE public.posts (
    id bigint NOT NULL,
    user_id bigint,
    title text DEFAULT ''::text
);
CREATE TABLE public.settings (
    key character varying NOT NULL,
    value character varying,
    index integer
);
ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.posts
    ADD CONSTRAINT posts_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.settings
    ADD CONSTRAINT settings_pkey PRIMARY KEY (key);
ALTER TABLE ONLY public.posts
    ADD CONSTRAINT fk_rails_5b5ddfd518 FOREIGN KEY (user_id) REFERENCES public.users(id);
`;
const MYSQL = "CREATE TABLE `orders` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `key` varchar(64) NOT NULL,\n  `total` decimal(10,2) DEFAULT NULL,\n  `user_id` bigint,\n" +
  "  PRIMARY KEY (`id`),\n  CONSTRAINT `fk_orders_users` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`),\n  KEY `index_orders_on_key` (`key`),\n  UNIQUE KEY `uk` (`total`),\n  FULLTEXT KEY `ft` (`key`)\n) ENGINE=InnoDB;\n";

test("pg_dump keys after the table, whole types, comments, MySQL index lines and columns named key", (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-sql-"));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  fs.mkdirSync(path.join(repo, "db"));
  fs.writeFileSync(path.join(repo, "db", "structure.sql"), PG);
  fs.writeFileSync(path.join(repo, "db", "mysql.sql"), MYSQL);
  fs.writeFileSync(path.join(repo, "model.json"), JSON.stringify({ name: "q", repo: ".", root: { id: "w", kind: "world", name: "q", children: [{ id: "db", kind: "datastore", tables: true, name: "DB", paths: ["db/**"] }] } }));
  execFileSync(process.execPath, [build, path.join(repo, "model.json"), "--no-history", "--out", path.join(repo, "atlas.html")], { encoding: "utf8" });
  const html = fs.readFileSync(path.join(repo, "atlas.html"), "utf8");
  const data = JSON.parse(html.split("const DATA=")[1].split("</script>")[0].trim().replace(/;$/, ""));
  const cols = (name) => Object.fromEntries(data.nodes.find((n) => n.id === "t:" + name).columns.map((c) => [c.n, `${c.t}${c.k ? " " + c.k : ""}`]));
  assert.deepEqual(cols("users"), { id: "bigint pk", email: "character varying(255)", created_at: "timestamp(6) without time zone" });
  assert.deepEqual(cols("posts"), { id: "bigint pk", user_id: "bigint fk", title: "text" });
  assert.deepEqual(cols("settings"), { key: "character varying pk", value: "character varying", index: "integer" });
  assert.deepEqual(cols("orders"), { id: "bigint pk", key: "varchar(64)", total: "decimal(10,2)", user_id: "bigint fk" });
  for (const from of ["posts", "orders"]) assert.ok(data.edges.some((e) => e.s === "t:" + from && e.t === "t:users"), from);
});
