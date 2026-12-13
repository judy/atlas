// Ruby and Rails for the Atlas builder.
//
// Ruby has few import lines: Rails (Zeitwerk) loads a class the first time code names it. So the arrows come from
// constant names, resolved the way Ruby does (the lexical nesting, then the superclass, then the top level), plus
// require/require_relative, ActiveRecord associations, routes -> controllers, controllers and components -> templates,
// template partials, Stimulus controllers named in markup, importmap pins and Action Cable subscriptions. Tables come
// from db/schema.rb (and <name>_schema.rb for other databases), annotate comments, or the migrations when there is
// nothing else; db/structure.sql goes through the SQL reader in build.mjs. Each ActiveRecord model is matched to its table.
//
// build.mjs uses RUBY_EXTS (the LANG entries), RUBY_DECL (the outline), isRails (does the repo need this file?) and
// makeRuby(), which returns imports (as importsOf), jsModule and jsLinks (importmap pins and Action Cable channels,
// for JS files), dbWalk, dbFile, tables and modelTables (the tables stage), tableLinks (code -> table), names (box
// names), summary (a file's own line), stockLine (is that line only from conventions?) and boilerplate (stock
// comments). makeInflector, scanRuby, parseRuby and rubyComment are exported for the tests.
import fs from "node:fs";
import path from "node:path";

export const RUBY_EXTS = [".rb", ".rake", ".jbuilder", ".builder", ".erb", ".haml", ".slim"];
const TEMPLATE = /\.(erb|haml|slim)$/;
// A Windows checkout ends its lines in "\r\n". The readers here see "\n" only: makeRuby normalizes all text it takes in.
const lf = (text) => (text.includes("\r") ? text.replace(/\r\n?/g, "\n") : text);
const readText = (...at) => lf(fs.readFileSync(path.join(...at), "utf8"));
// A repo with a Rails app (at the top, or in a folder that the scan reads), or with the db/ folder that ActiveRecord
// keeps. A Gemfile says less: a React Native app has one for CocoaPods. A folder db/migrate with no Ruby in it belongs
// to another tool.
const RAILS_FILE = /(?:^|\/)(?:config\/application|db\/schema|app\/(?:models\/application_record|controllers\/application_controller))\.rb$/;
export function isRails(repo, files) {
  if (files.some((f) => RAILS_FILE.test(f)) || ["config/application.rb", "db/schema.rb"].some((f) => fs.existsSync(path.join(repo, f)))) return true;
  try { return fs.readdirSync(path.join(repo, "db/migrate")).some((f) => /^\d+_\w+\.rb$/.test(f)); } catch { return false; }
}

// ---------------------------------------------------------------------------------------------------------------
// Inflector: ActiveSupport's English rules, plus the app's own config/initializers inflections (acronyms,
// irregulars, uncountables, plural and singular rules).
export function makeInflector(repo) {
  const plurals = [], singulars = [], uncountable = [], acronyms = new Map();
  const plural = (re, to) => plurals.unshift([re, to]), singular = (re, to) => singulars.unshift([re, to]);
  [[/$/, "s"], [/s$/i, "s"], [/^(ax|test)is$/i, "$1es"], [/(octop|vir)us$/i, "$1i"], [/(octop|vir)i$/i, "$1i"],
    [/(alias|status)$/i, "$1es"], [/(bu)s$/i, "$1ses"], [/(buffal|tomat)o$/i, "$1oes"], [/([ti])um$/i, "$1a"],
    [/([ti])a$/i, "$1a"], [/sis$/i, "ses"], [/(?:([^f])fe|([lr])f)$/i, "$1$2ves"], [/(hive)$/i, "$1s"],
    [/([^aeiouy]|qu)y$/i, "$1ies"], [/(x|ch|ss|sh)$/i, "$1es"], [/(matr|vert|ind)(?:ix|ex)$/i, "$1ices"],
    [/^(m|l)ouse$/i, "$1ice"], [/^(m|l)ice$/i, "$1ice"], [/^(ox)$/i, "$1en"], [/^(oxen)$/i, "$1"], [/(quiz)$/i, "$1zes"],
  ].forEach(([r, t]) => plural(r, t));
  [[/s$/i, ""], [/(ss)$/i, "$1"], [/(n)ews$/i, "$1ews"], [/([ti])a$/i, "$1um"],
    [/((a)naly|(b)a|(d)iagno|(p)arenthe|(p)rogno|(s)ynop|(t)he)(sis|ses)$/i, "$1sis"], [/(^analy)(sis|ses)$/i, "$1sis"],
    [/([^f])ves$/i, "$1fe"], [/(hive)s$/i, "$1"], [/(tive)s$/i, "$1"], [/([lr])ves$/i, "$1f"],
    [/([^aeiouy]|qu)ies$/i, "$1y"], [/(s)eries$/i, "$1eries"], [/(m)ovies$/i, "$1ovie"], [/(x|ch|ss|sh)es$/i, "$1"],
    [/^(m|l)ice$/i, "$1ouse"], [/(bus)(es)?$/i, "$1"], [/(o)es$/i, "$1"], [/(shoe)s$/i, "$1"],
    [/(cris|test)(is|es)$/i, "$1is"], [/^(a)x[ie]s$/i, "$1xis"], [/(octop|vir)(us|i)$/i, "$1us"],
    [/(alias|status)(es)?$/i, "$1"], [/^(ox)en/i, "$1"], [/(vert|ind)ices$/i, "$1ex"], [/(matr)ices$/i, "$1ix"],
    [/(quiz)zes$/i, "$1"], [/(database)s$/i, "$1"],
  ].forEach(([r, t]) => singular(r, t));
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const unc = (w) => { if (!uncountable.some((x) => x.w === w.toLowerCase())) uncountable.push({ w: w.toLowerCase(), re: new RegExp(`(?:^|[^A-Za-z0-9_])${esc(w)}$`, "i") }); };
  const dropUnc = (w) => { const i = uncountable.findIndex((x) => x.w === w.toLowerCase()); if (i > -1) uncountable.splice(i, 1); };
  const irregular = (s, p) => {
    dropUnc(s); dropUnc(p);
    const s0 = s[0], sr = esc(s.slice(1)), p0 = p[0], pr = esc(p.slice(1));
    if (s0.toUpperCase() === p0.toUpperCase()) {
      plural(new RegExp(`(${esc(s0)})${sr}$`, "i"), "$1" + p.slice(1)); plural(new RegExp(`(${esc(p0)})${pr}$`, "i"), "$1" + p.slice(1));
      singular(new RegExp(`(${esc(s0)})${sr}$`, "i"), "$1" + s.slice(1)); singular(new RegExp(`(${esc(p0)})${pr}$`, "i"), "$1" + s.slice(1));
    } else {
      for (const [a, b] of [[s0.toUpperCase(), p0.toUpperCase()], [s0.toLowerCase(), p0.toLowerCase()]]) {
        plural(new RegExp(`${a}${sr}$`), b + p.slice(1)); plural(new RegExp(`${b}${pr}$`), b + p.slice(1));
        singular(new RegExp(`${a}${sr}$`), a + s.slice(1)); singular(new RegExp(`${b}${pr}$`), a + s.slice(1));
      }
    }
  };
  [["person", "people"], ["man", "men"], ["child", "children"], ["sex", "sexes"], ["move", "moves"], ["zombie", "zombies"]].forEach(([s, p]) => irregular(s, p));
  "equipment information rice money species series fish sheep jeans police".split(" ").forEach(unc);
  // The app's own rules. A Ruby regexp literal becomes a JS one (\A, \z and \Z become ^ and $).
  const rubyRe = (src, flags) => { try { return new RegExp(src.replace(/\\A/g, "^").replace(/\\[zZ]/g, "$"), flags.includes("i") ? "i" : ""); } catch { return null; } };
  const words = (s) => [...s.matchAll(/["':](\w+)["']?|(?<=^|\s)(\w+)(?=\s|$)/g)].map((m) => m[1] || m[2]).filter(Boolean);
  // Rails names tables and classes with the :en rules, so drop the blocks and lines for other locales
  // (inflections(:es) do … end).
  const english = (text) => {
    let skip = -1;
    return text.split("\n").map((l) => {
      const ind = l.match(/^\s*/)[0].length;
      if (skip >= 0) { if (!l.trim() || ind > skip) return ""; const close = /^\s*(end\b|\})/.test(l); skip = -1; if (close) return ""; }
      const loc = (l.match(/\binflections\b\s*\(?\s*(?::["']?|["'])([\w-]+)/) || [])[1];
      if (!loc || loc === "en") return l;
      if (/(\bdo\b|\{)\s*(\|[^|]*\|)?\s*$/.test(l)) skip = ind;
      return "";
    }).join("\n");
  };
  let dir = null;
  try { dir = fs.readdirSync(path.join(repo, "config", "initializers")); } catch {}
  for (const name of dir || []) {
    if (!name.endsWith(".rb")) continue;
    let text; try { text = readText(repo, "config", "initializers", name); } catch { continue; }
    if (!/inflections/.test(text)) continue;
    text = english(text.replace(/^\s*#[^\n]*$/gm, ""));
    for (const m of text.matchAll(/\.(acronym|irregular|uncountable|plural|singular|human)\b\s*\(?\s*((?:%[wi][[(][^\])]*[\])]|\/(?:\\.|[^/\n])+\/[a-z]*|["':][\w ]+["']?)(?:\s*,\s*(?:%[wi][[(][^\])]*[\])]|\/(?:\\.|[^/\n])+\/[a-z]*|["'][^"'\n]*["']|:\w+))*)/g)) {
      const [, kind, argsText] = m;
      if (kind === "acronym") { const w = (argsText.match(/["':](\w+)/) || [])[1]; if (w) acronyms.set(w.toLowerCase(), w); continue; }
      if (kind === "irregular") { const [s, p] = [...argsText.matchAll(/["':](\w+)/g)].map((x) => x[1]); if (s && p) irregular(s, p); continue; }
      if (kind === "uncountable") { for (const lit of argsText.split(/,(?![^[(]*[\])])/)) { const pct = lit.match(/%[wi][[(]([^\])]*)[\])]/); (pct ? pct[1].trim().split(/\s+/) : words(lit)).forEach(unc); } continue; }
      if (kind === "plural" || kind === "singular") {
        const re = argsText.match(/^\/((?:\\.|[^/\n])+)\/([a-z]*)\s*,\s*["']([^"'\n]*)["']/) || argsText.match(/^["']([^"']+)["']()\s*,\s*["']([^"'\n]*)["']/);
        if (!re) continue;
        const r = argsText.startsWith("/") ? rubyRe(re[1], re[2]) : new RegExp(esc(re[1]));
        if (r) (kind === "plural" ? plural : singular)(r, re[3].replace(/\\(\d)/g, "$$$1"));
      }
    }
  }
  const apply = (w, rules) => {
    if (!w || uncountable.some((x) => x.re.test(w))) return w;
    for (const [re, to] of rules) if (re.test(w)) return w.replace(re, (...a) => to.replace(/\$(\d)/g, (_, d) => a[+d] ?? ""));
    return w;
  };
  const acronymRe = acronyms.size ? new RegExp(`(?:(?<=([A-Za-z\\d]))|\\b)(${[...acronyms.values()].sort((a, b) => b.length - a.length).map(esc).join("|")})(?=\\b|[^a-z])`, "g") : null;
  const cap = (w) => acronyms.get(w.toLowerCase()) ?? (w ? w[0].toUpperCase() + w.slice(1) : w);
  // "admin/api_keys" -> "Admin::APIKeys"; "Admin::APIKeys" -> "admin/api_keys"
  const camelize = (s) => s.replace(/^[a-z\d]*/, (w) => cap(w)).replace(/(?:_|(\/))([a-z\d]*)/gi, (_, sl, w) => (sl ? "::" : "") + cap(w));
  const underscore = (s) => {
    let w = s.replace(/::/g, "/");
    if (acronymRe) w = w.replace(acronymRe, (_, before, a) => (before ? "_" : "") + a.toLowerCase());
    return w.replace(/([A-Z\d]+)(?=[A-Z][a-z])|([a-z\d])(?=[A-Z])/g, (m) => m + "_").replace(/-/g, "_").toLowerCase();
  };
  const pluralize = (w) => apply(w, plurals), singularize = (w) => apply(w, singulars);
  return {
    pluralize, singularize, camelize, underscore,
    classify: (table) => camelize(singularize(table.replace(/^.*\./, ""))),
    tableize: (cls) => pluralize(underscore(cls.replace(/^.*::/, ""))),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Scanner: one pass over Ruby source that marks comments and string-like literals (quotes, heredocs, %w[] and
// friends, regexps), so later regexps see only code. Code inside "#{…}" stays code. Returns two strings of the
// same length as the input, newlines kept: `code` (strings and comments blanked) and `bare` (comments blanked), plus
// `segs`: the [start, end) of each string literal and heredoc body.
// After a keyword a "/" starts a regexp. After a method name (split /,/ or index / 2) the spacing decides, as in Ruby.
// "#{…}" can hold strings with "#{…}" of their own. Below MAX_NEST levels it is plain text: only generated files nest
// so deep, and the readers here call themselves for each level.
const MAX_NEST = 200;
const KEYWORD_BEFORE_REGEX = /^(when|if|unless|elsif|while|until|and|or|not|return|then|in|do|case|yield)$/;
export function scanRuby(text) {
  const n = text.length, mask = new Uint8Array(n); // 0 code, 1 string, 2 comment
  const segs = [], pending = [];
  const mark = (a, b, v) => { for (let k = a; k < b && k < n; k++) if (text.charCodeAt(k) !== 10) mask[k] = v; };
  const eol = (k) => { const e = text.indexOf("\n", k); return e < 0 ? n : e; };
  const CLOSE = { "(": ")", "[": "]", "{": "}", "<": ">" };
  const prevSig = (k) => { let j = k - 1; while (j >= 0 && (text[j] === " " || text[j] === "\t")) j--; return j < 0 || text[j] === "\n" ? "" : text[j]; };
  const prevWord = (k) => { let j = k - 1; while (j >= 0 && (text[j] === " " || text[j] === "\t")) j--; if (text[j] === "?" || text[j] === "!") j--; const e = j + 1; while (j >= 0 && /\w/.test(text[j])) j--; return text.slice(j + 1, e); };
  let i = 0, lineStart = true, nested = 0;
  // "#{": the braces are string, the inside is code (it can hold strings of its own)
  const interpolate = () => { mark(i, i + 2, 1); i += 2; nested++; code("}"); nested--; };
  // a literal's body from i (just after the opening delimiter) up to `end` (an index) or the closing delimiter
  const body = (close, open, interp, end = -1) => {
    let d = 1;
    while (i < n && (end < 0 || i < end)) {
      const c = text[i];
      if (c === "\\") { mark(i, i + 2, 1); i += 2; continue; }
      if (interp && c === "#" && text[i + 1] === "{" && nested < MAX_NEST) { interpolate(); continue; }
      if (end < 0) {
        if (open && c === open && open !== close) d++;
        else if (c === close && --d === 0) { mark(i, i + 1, 1); i++; return; }
      }
      mark(i, i + 1, 1); i++;
    }
  };
  const literal = (close, open, interp) => { const a = i; body(close, open, interp); segs.push([a, i]); };
  const flushHeredocs = () => {
    while (pending.length) { // bodies follow the line that opened them, in order
      const h = pending.shift(), start = i;
      let k = i, endAt = n, after = n;
      while (k < n) {
        const e = eol(k), line = text.slice(k, e).replace(/\r$/, "");
        if ((h.indented ? line.trim() : line) === h.id) { endAt = k; after = Math.min(n, e + 1); break; }
        k = Math.min(n, e + 1);
        if (e >= n) break;
      }
      i = start; body(null, null, h.interp, endAt);
      mark(endAt, after, 1); segs.push([start, endAt]); i = after;
    }
  };
  function code(stop) { // with stop "}", return after the brace that closes an interpolation
    let d = 0;
    while (i < n) {
      const c = text[i];
      if (c === "\n") { i++; lineStart = true; flushHeredocs(); continue; }
      if (lineStart) {
        lineStart = false;
        if (!stop && text.startsWith("=begin", i) && /\s|$/.test(text[i + 6] || "")) { const m = text.slice(i).search(/\n=end\b/); const e = m < 0 ? n : eol(i + m + 1); mark(i, e, 2); i = e; continue; }
        if (!stop && text.startsWith("__END__", i) && /^(\r?\n|$)/.test(text.slice(i + 7, i + 9))) { mark(i, n, 2); i = n; return; }
      }
      if (c === " " || c === "\t" || c === "\r") { i++; continue; }
      if (stop) { if (c === "{") d++; else if (c === "}") { if (d === 0) { mark(i, i + 1, 1); i++; return; } d--; } }
      if (c === "#") { const e = eol(i); mark(i, e, 2); i = e; continue; }
      if (c === '"' || c === "`") { mark(i, i + 1, 1); i++; literal(c, null, true); continue; }
      if (c === "'") { mark(i, i + 1, 1); i++; literal("'", null, false); continue; }
      if (c === "$" && /[^\w\s{]/.test(text[i + 1] || " ")) { i += 2; continue; } // $' $" $/ and friends
      if (c === "?" && !/[\w)\]}]/.test(prevSig(i)) && text[i + 1] && !/\s/.test(text[i + 1])) { // ?a ?" ?\n
        const len = text[i + 1] === "\\" ? 3 : 2;
        if (!/\w/.test(text[i + len] || "")) { mark(i, i + len, 1); i += len; continue; }
      }
      if (c === "<" && text[i + 1] === "<") {
        const m = text.slice(i, i + 80).match(/^<<([~-]?)(["'`]?)([A-Za-z_]\w*)\2/);
        // <<~ID, <<-ID and quoted ids are always heredocs; a bare <<ID only when ID is upper case after a space or "(,=[{"
        if (m && (m[1] || m[2] || (/^[A-Z_][A-Z0-9_]*$/.test(m[3]) && (i === 0 || /[\s(,=[{]/.test(text[i - 1]))))) {
          pending.push({ id: m[3], indented: !!m[1], interp: m[2] !== "'" }); mark(i, i + m[0].length, 1); i += m[0].length; continue;
        }
        i += 2; continue;
      }
      if (c === "%") {
        const m = text.slice(i, i + 3).match(/^%([qQwWiIrsx]?)([^\w\s])/), p = i ? text[i - 1] : "\n";
        if (m && /[\s(,=\[{|&!:>]/.test(p) && (m[1] || "([{<|!/^".includes(m[2]))) {
          const open = m[2], close = CLOSE[open] || open;
          mark(i, i + m[0].length, 1); i += m[0].length;
          literal(close, close !== open ? open : null, !/[qwis]/.test(m[1]));
          continue;
        }
        i++; continue;
      }
      if (c === "/") {
        const p = prevSig(i), w = prevWord(i), next = text[i + 1] || "";
        if (text[i - 1] === ":" && /^[),\s]|^$/.test(next)) { i++; continue; } // the symbol :/ (reduce(:/))
        const sure = p === "" || "(,=~!|&{[;?:<>+-*%^".includes(p) || KEYWORD_BEFORE_REGEX.test(w);
        const ambiguous = !sure && /[\w)]/.test(p) && /\s/.test(text[i - 1] || "") && next && !/[\s=]/.test(next); // foo /x/
        if (sure || ambiguous) {
          let k = i + 1, cls = false, ok = false;
          while (k < n && k < i + 4000) {
            const ch = text[k];
            if (ch === "\n" && !sure) break;
            if (ch === "\\") { k += 2; continue; }
            if (ch === "#" && text[k + 1] === "{") { let dd = 1; k += 2; while (k < n && dd) { if (text[k] === "{") dd++; else if (text[k] === "}") dd--; k++; } continue; }
            if (ch === "[") cls = true; else if (ch === "]") cls = false; else if (ch === "/" && !cls) { ok = true; break; }
            k++;
          }
          if (ok) {
            const a = i; mark(i, i + 1, 1); i++;
            body(null, null, true, k);
            i = k + 1; while (/[a-z]/.test(text[i] || "")) i++;
            mark(k, i, 1); segs.push([a, i]); continue;
          }
        }
        i++; continue;
      }
      i++;
    }
  }
  code(null);
  // Fill char codes and decode them in slices. A string built one character at a time is a long rope that keeps
  // many times its size in memory, and the parse cache holds these strings for every file.
  const SP = 32, flat = (keep) => {
    const u = new Uint16Array(n), parts = [];
    for (let k = 0; k < n; k++) u[k] = keep(mask[k]) ? text.charCodeAt(k) : SP; // mark() never sets a newline
    for (let a = 0; a < n; a += 8192) parts.push(String.fromCharCode.apply(null, u.subarray(a, a + 8192)));
    return parts.join("");
  };
  return { code: flat((m) => !m), bare: flat((m) => m !== 2), segs };
}

// The Ruby inside a template, at the same line positions: <% … %> in ERB, "- …" and "= …" lines in HAML and Slim.
function templateRuby(f, text) {
  if (/\.erb$/.test(f)) {
    const blank = (s) => s.replace(/[^\n]/g, " ");
    let out = "", last = 0;
    for (const m of text.matchAll(/<%(?!%)(#?)(=*)(-?)([\s\S]*?)-?%>/g)) {
      const head = 2 + m[1].length + m[2].length + m[3].length;
      out += blank(text.slice(last, m.index)) + " ".repeat(head) + (m[1] ? blank(m[4]) : m[4]) + blank(m[0].slice(head + m[4].length));
      last = m.index + m[0].length;
    }
    return out + blank(text.slice(last));
  }
  // HAML and Slim: one output line for each input line. A code line that ends in "," (or "|" in HAML) goes on to
  // the next line, and so does a tag whose attribute brackets stay open (its Ruby goes on its first line). Text
  // blocks (Slim "|" and "'") and filters (:markdown, javascript:) give only their "#{…}", except under "ruby:".
  const slim = /\.slim$/.test(f);
  const lines = text.split("\n"), out = [];
  const interp = (s) => [...s.matchAll(/#\{([^}]*)\}/g)].map((x) => x[1]);
  let cont = false, filter = -1, mode = "";
  for (let li = 0; li < lines.length; li++) {
    const l = lines[li], indent = l.match(/^\s*/)[0].length;
    if (filter >= 0) {
      if (!l.trim() || indent > filter) { out.push(mode === "ruby" ? l : mode === "text" ? interp(l).join("; ") : ""); continue; }
      filter = -1;
    }
    if (cont) { out.push(l); cont = /[,|]\s*$/.test(l) && !(slim && /\|\s*$/.test(l)); continue; }
    const fm = slim ? l.match(/^\s*(\w+):\s*$/) : l.match(/^\s*:(\w+)\s*$/);
    if (fm) { filter = indent; mode = fm[1] === "ruby" ? "ruby" : "text"; out.push(""); continue; }
    // comments (HAML "-#", Slim "/" and "/!") hide their deeper lines; Slim text blocks ("|", "'") interpolate
    if (slim ? /^\s*(?:\/|\||')/.test(l) : /^\s*-#/.test(l)) {
      filter = indent; mode = /^\s*\//.test(l) || !slim ? "" : "text"; out.push(mode ? interp(l).join("; ") : ""); continue;
    }
    let s = l, k = li, tag = null;
    if (slim ? /^\s*(?:[A-Za-z]|[.#][\w-])/.test(l) : /^\s*(?:%|[.#][\w-])/.test(l)) {
      while (!(tag = (slim ? slimTag : hamlTag)(s)) && k + 1 < lines.length && k - li < 20) s += "\n" + lines[++k];
      if (!tag) { s = l; k = li; }
    }
    const m = !tag && l.match(/^\s*(?:-|[!&]?==?['<>]*|~)(?!#)\s?(.*)$/); // "- code", "= code", "== code", "!= code"
    const code = tag ? tag.out : m ? m[1] : "";
    out.push([...(tag ? tag.attrs : []), code, ...interp(s)].filter(Boolean).join("; "));
    while (li < k) { out.push(""); li++; }
    cont = !!code && /[,|]\s*$/.test(code) && !(slim && /\|\s*$/.test(code));
  }
  return out.join("\n");
}
// The index just after the string that opens at s[i]. "#{…}" inside it can hold quotes of its own. A string ends at
// the end of its line: a lone apostrophe in template text must not take the rest of the file.
const quoteEnd = (s, i, nested = 0) => {
  for (let k = i + 1; k < s.length; k++) {
    if (s[k] === "\\") k++;
    else if (s[k] === s[i]) return k + 1;
    else if (s[k] === "\n") return k;
    else if (s[i] === '"' && s[k] === "#" && s[k + 1] === "{" && nested < MAX_NEST) k = exprEnd(s, k + 2, "", nested + 1);
  }
  return s.length;
};
// The end of the Ruby expression that starts at s[i]: the first `stops` character at depth 0, or the bracket that
// closes an outer one. Strings are skipped whole. s.length when neither comes.
const exprEnd = (s, i, stops, nested = 0) => {
  let d = 0;
  for (let k = i; k < s.length; k++) {
    const c = s[k];
    if (c === '"' || c === "'") { k = quoteEnd(s, k, nested) - 1; continue; }
    if (d === 0 && stops.includes(c)) return k;
    if ("([{".includes(c)) d++; else if (")]}".includes(c) && --d < 0) return k;
  }
  return s.length;
};
// Attributes as Slim and HAML's (…) read them: name=value, name="text", and in brackets also a bare name. A value
// that is not quoted is Ruby, up to a space at depth 0, and so is a Slim splat (*attrs, *{ "data-x" => y }). Pushes the
// Ruby to `code`; returns the length it read.
function tagAttrs(t, code, wrapped) {
  let i = 0;
  for (;;) {
    const splat = t.slice(i).match(/^\s*\*\*?(?=[\w@:[({])/);
    if (splat) { const at = i + splat[0].length; i = exprEnd(t, at, " \t\n"); code.push(t.slice(at, i)); continue; }
    const a = t.slice(i).match(/^\s*[^\s"'=<>/()[\]{}]+\s*==?\s*/) || (wrapped && t.slice(i).match(/^\s*[^\s"'=<>/]+/));
    if (!a) return i;
    i += a[0].length;
    if (!/=\s*$/.test(a[0])) continue; // a bare name: checked, disabled
    if (t[i] === '"' || t[i] === "'") { i = quoteEnd(t, i); continue; }
    const e = exprEnd(t, i, " \t\n");
    code.push(t.slice(i, e)); i = e;
  }
}
// The parts of a tag line, or null while its attribute brackets are still open.
// Slim: [tag][.cls#id…][(attrs) | [attrs] | {attrs} | attrs][: tag …][= | == code]
function slimTag(s) {
  const attrs = [];
  let i = s.match(/^\s*/)[0].length;
  for (;;) {
    const head = s.slice(i).match(/^(?:[A-Za-z](?:[\w:-]*\w)?)?(?:[.#][\w-]+)*/)[0];
    i += head.length;
    if ("([{".includes(s[i] || "x")) {
      const e = exprEnd(s, i + 1, ""); if (e >= s.length) return null;
      tagAttrs(s.slice(i + 1, e), attrs, true); i = e + 1;
    } else i += tagAttrs(s.slice(i), attrs, false);
    const nest = head && s.slice(i).match(/^\s*:\s+(?=[A-Za-z.#])/); // "li: a href=x" puts a tag inside a tag
    if (!nest) break;
    i += nest[0].length;
  }
  const out = s.slice(i).match(/^\s*==?['<>]*\s?([\s\S]*)$/);
  return { attrs, out: out ? out[1] : "" };
}
// HAML: [%tag][.cls#id…] then {ruby hash}, (attrs) and [object] in any order, then [!&]= or ~ code
function hamlTag(s) {
  const attrs = [];
  let i = s.match(/^\s*(?:%[\w:-]+)?(?:[.#][\w-]+)*/)[0].length;
  while ("({[".includes(s[i] || "x")) {
    const e = exprEnd(s, i + 1, ""); if (e >= s.length) return null;
    if (s[i] === "(") tagAttrs(s.slice(i + 1, e), attrs, true); else attrs.push(s.slice(i + 1, e));
    i = e + 1;
  }
  const out = s.slice(i).match(/^[<>/]*\s*(?:[!&]?=|~)\s?([\s\S]*)$/);
  return { attrs, out: out ? out[1] : "" };
}

// ---------------------------------------------------------------------------------------------------------------
// One file's structure: the classes and modules it declares (nesting read from indentation, as Ruby style always
// indents), the constants it names and where, associations, requires, renders, and model settings.
const DECL_RE = /^(\s*)(class|module)\s+(::)?([A-Z]\w*(?:::[A-Z]\w*)*)(?:\s*<\s*(::)?([A-Z][\w:]*))?/;
const CONST_ASSIGN = /^(\s*)(::)?([A-Z]\w*(?:::[A-Z]\w*)*)\s*(?:\|\|)?=(?![=~>])\s*(?:(Class|Module|Struct|Data)\s*\.\s*(?:new|define)\b(?:\s*\(\s*(::)?([A-Z][\w:]*))?)?/;
// a constant: not after a word, @, $, "::" or a method-call dot (a range's ".." is fine)
const REF_RE = /(?<![\w@$:])(?<!(?<!\.)\.)(::)?[A-Z]\w*(?:::[A-Z]\w*)*/g;
const ASSOC_RE = /^\s*(belongs_to|has_many|has_one|has_and_belongs_to_many)\b\s*\(?\s*:(\w+)(.*)$/;
// How many brackets and lambda blocks a line of code leaves open ("do" of an association extension is not an option)
const opened = (l) => (l.match(/[([{]/g) || []).length + (l.match(/(?:->|\blambda\b)[^{]*\bdo\b/g) || []).length - (l.match(/[)\]}]|^\s*end\b/g) || []).length;
const STRING_LINE = /\b(?:require|require_relative|require_dependency|autoload|load|belongs_to|has_many|has_one|has_and_belongs_to_many|table_name|(?:primary_)?abstract_class|connects_to|establish_connection|render|render_to_string|template|partial|table_name_prefix|layout|isolate_namespace|engine_name)\b/;
// parseRuby reads one file with no inflector, so it has its own underscore, without the app's acronyms
const snake = (s) => s.replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2").replace(/([a-z\d])([A-Z])/g, "$1_$2").toLowerCase();

export function parseRuby(f, text) {
  const tpl = TEMPLATE.test(f);
  const ruby = tpl ? templateRuby(f, text) : text;
  const { code, bare, segs } = scanRuby(ruby);
  const lines = code.split("\n"), bareLines = bare.split("\n");
  const decls = [], refs = [], assocs = [], requires = [], defs = [], renders = [], enqueues = [], mails = [], renderConsts = [];
  const moduleDefs = [], helperMethods = []; // a module's public methods (a view helper's); helper_method :x
  const ownMethods = []; // { full, name }: what a class or module answers itself (Blog.client), not its instances
  const stack = [];      // { indent, full, frame, inner, priv }: inner when it is a class inside the file's own class
  const file = { priv: -1 }; // priv: the indent of a "private" line that hides the methods after it, else -1
  const singletons = []; // indents of open "class << self" blocks: their methods are not actions
  let value = -1; // the indent of a constant assignment whose value goes on over the next lines
  let joined = -1; // the last line that a render statement took in
  const base = f.replace(/^.*\//, "").replace(/\..*$/, "");
  const nest = () => stack.map((s) => s.full).reverse();
  const top = () => stack[stack.length - 1], scope = () => top() || file;
  const named = (full) => snake(full.split("::").pop()) === base;
  const pop = (indent) => {
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    while (singletons.length && singletons[singletons.length - 1] >= indent) singletons.pop();
  };
  for (let li = 0; li < lines.length; li++) {
    let line = lines[li];
    const b = bareLines[li];
    if (!line.trim()) continue;
    const indent = line.match(/^\s*/)[0].length;
    let declared = false;
    // "class Foo <" with the superclass on the next line (a formatter's wrap)
    if (!tpl && /^\s*class\s+(::)?[A-Z][\w:]*\s*<\s*$/.test(line) && li + 1 < lines.length && /^\s*(::)?[A-Z][\w:]*/.test(lines[li + 1])) {
      line = line + " " + lines[li + 1].trim(); lines[li + 1] = ""; bareLines[li + 1] = "";
    }
    const inValue = value >= 0 && (indent > value || (indent === value && /^\s*(end|[)\]}])/.test(line)));
    if (!inValue) value = -1;
    if (/^\s*end\b/.test(line)) { // "end" closes; what follows it on the line ("end.map { Foo }") is still code
      pop(indent);
      if (scope().priv > indent) scope().priv = -1; // the end of a block (class_methods do) that had its own "private"
      line = line.replace(/^(\s*)end\b/, (m, s) => s + "   ");
      if (!line.trim()) continue;
    } else if (!tpl && /^\s*class\s*<<\s*self\b/.test(line)) {
      if (top()) top().frame.own = true;
      singletons.push(indent);
      continue;
    } else {
      const d = !tpl && line.match(DECL_RE);
      if (d) {
        pop(indent);
        const parent = top();
        const full = d[3] || !parent ? d[4] : `${parent.full}::${d[4]}`;
        const sup = d[6] ? (d[5] ? "::" : "") + d[6] : null;
        const frame = { full, kind: d[2], sup, nest: nest(), file: f, line: li + 1, assocs: [], defs: [], own: !!sup };
        decls.push(frame);
        if (sup) refs.push({ name: sup, nest: frame.nest, line: li + 1, not: full });
        line = line.slice(0, d[1].length) + " ".repeat(d[0].length - d[1].length) + line.slice(d[0].length);
        if (/;\s*end\s*$/.test(line)) frame.own = true; else stack.push({ indent, full, frame, priv: -1,
          inner: !named(full) && stack.some((s) => s.inner || s.frame.kind === "class" || (d[2] === "class" && named(s.full))) });
        declared = true;
      } else {
        const a = !tpl && line.match(CONST_ASSIGN);
        if (a && (a[4] || !stack.length || indent > top().indent)) {
          const parent = top();
          const full = a[2] || !parent || indent <= parent.indent ? a[3] : `${parent.full}::${a[3]}`;
          const frame = { full, kind: a[4] ? "class" : "const", sup: a[6] ? (a[5] ? "::" : "") + a[6] : null, nest: nest(), file: f, line: li + 1, assocs: [], defs: [], own: true };
          decls.push(frame);
          if (frame.sup) refs.push({ name: frame.sup, nest: frame.nest, line: li + 1, not: full });
          // a constant gives its namespace code of its own, unless the file is that constant's file
          // (lib/payments/result.rb holding only "module Payments; Result = Data.define")
          const leaf = a[3].split("::").pop();
          if (parent && !named(leaf)) parent.frame.own = true;
          line = line.slice(0, a[1].length) + " ".repeat(a[0].length - a[1].length) + line.slice(a[0].length);
          declared = true; value = indent;
        }
      }
    }
    const cur = top()?.frame;
    if (cur && !declared && !inValue) cur.own = true; // the frame has code of its own, not only nested classes
    const vis = line.match(/^\s*(private|protected|public)\s*$/);
    if (vis && !singletons.length && (vis[1] === "public" || scope().priv < 0 || indent <= scope().priv)) scope().priv = vis[1] === "public" ? -1 : indent;
    const hid = !singletons.length && line.match(/^\s*(?:private|protected)\s*\(?\s*(:\w.*)/); // private :a, :b
    if (hid) for (const m of hid[1].matchAll(/:(\w+[?!]?)/g)) for (const l of [defs, moduleDefs, cur?.defs || []]) { const i = l.lastIndexOf(m[1]); if (i >= 0) l.splice(i, 1); }
    const dm = line.match(/^\s*def\s+(?!self\.)([a-z_]\w*[?!]?)(?![\w.])/);
    if (dm && scope().priv < 0 && !singletons.length && !(inValue && cur)) { // not a method of Row = Struct.new do … end
      cur?.defs.push(dm[1]);
      if (!top()?.inner) { defs.push(dm[1]); if (cur?.kind === "module") moduleDefs.push(dm[1]); }
    }
    if (cur) { // def self.x, def x and attr_reader :x in class << self, mattr_accessor :x
      const own = line.match(singletons.length ? /^\s*def\s+(?:self\.)?([a-z_]\w*[?!]?)/ : /^\s*def\s+self\.([a-z_]\w*[?!]?)/);
      const attrs = line.match(singletons.length ? /^\s*attr_(?:reader|accessor)\b(.*)/ : /^\s*(?:thread_)?[mc]attr_(?:reader|accessor)\b(.*)/);
      for (const name of own ? [own[1]] : attrs ? [...attrs[1].matchAll(/(?<![\w:]):(\w+)/g)].map((x) => x[1]) : []) ownMethods.push({ full: cur.full, name });
    }
    const hm = b.match(/^\s*helper_method\b\s*\(?\s*(:[\s\S]*)/); if (hm) for (const x of hm[1].matchAll(/:(\w+[?!]?)/g)) helperMethods.push(x[1]);
    const ns = nest();
    for (const m of line.matchAll(REF_RE)) {
      const after = line.slice(m.index + m[0].length);
      if (after[0] === ":" && after[1] !== ":") continue; // a hash label (Country: x), not a constant
      refs.push({ name: m[0], nest: ns, line: li + 1, call: after.match(/^&?\.([a-z_]\w*[?!]?)/)?.[1] });
    }
    // jobs: ActiveJob's Foo.perform_later (also after .set(wait: …)), Sidekiq's Foo.perform_async / perform_in
    for (const m of line.matchAll(/((?:::)?[A-Z][\w:]*)(?:\.set\b\s*(?:\([^)]*\))?)?\.perform_(?:later|now|async|in|at|bulk)\b/g)) enqueues.push({ name: m[1], nest: ns });
    // mailers: UserMailer.welcome(user), UserMailer.with(user: user).welcome
    for (const m of line.matchAll(/((?:::)?[A-Z][\w:]*Mailer)\s*\.\s*[a-z_]/g)) mails.push({ name: m[1], nest: ns });
    // views and components rendered by class: render Posts::Show.new(…), render(Card.with_collection(…))
    for (const m of line.matchAll(/\brender\b\s*\(?\s*((?:::)?[A-Z][\w:]*)\s*(?:\.(?:new|with_collection)\b|\()/g)) renderConsts.push({ name: m[1], nest: ns });
    // Turbo: a model that broadcasts with no partial renders its own (posts/_post)
    if (!tpl && /^\s*broadcasts(?:_to)?\b|(?<![\w.]|def\s+)broadcast_(?:append|prepend|replace|update|before|after)(?:_later)?(?:_to)?\b/.test(b) && !/\b(?:partial|html|renderable|template|content|inline):/.test(b + (bareLines[li + 1] || ""))) renders.push({ kind: "model" });
    // Action Text renders these two partials for each rich text, and the app can have its own (action_text:install)
    if (cur && /^\s*has_rich_text\b/.test(line)) for (const name of ["layouts/action_text/contents/content", "active_storage/blobs/blob"]) renders.push({ kind: "partial", name, fmt: "html" });
    // to_partial_path, to_attachable_partial_path: the partial an object renders as
    const pp = /^\s*def\s+to_(?:\w+_)?partial_path\b/.test(line) && (/=\s*["']|;/.test(b) ? b : bareLines[li + 1] || "").match(/(?:^|[=;])\s*["']([\w/]+)["']\s*(?:;\s*end\s*)?$/);
    if (pp) renders.push({ kind: "partial", name: pp[1] });
    // ---- lines whose meaning is in their strings
    if (!STRING_LINE.test(b)) continue;
    const rq = b.match(/^\s*(require_relative|require|require_dependency|load)\s*\(?\s*["']([^"'#]+)["']/) || b.match(/\bautoload\s*\(?\s*:\w+\s*,\s*["']([^"'#]+)["']()/);
    if (rq) requires.push(rq[2] === "" ? { path: rq[1], rel: false } : { path: rq[2], rel: rq[1] === "require_relative" });
    const as = b.match(ASSOC_RE);
    if (as) {
      // options on the next lines: after "," and the like, and after the end of a scope: -> { … }, -> do … end
      let opts = as[3], open = opened(lines[li]);
      for (let k = li + 1; k < Math.min(bareLines.length, li + 12) && (open > 0 || /[,(\\]\s*$|=>\s*$/.test(opts)); k++) { opts += " " + bareLines[k].trim(); open += opened(lines[k]); }
      const cn = (opts.match(/:?class_name:?\s*(?:=>\s*)?(?:["']:{0,2}([\w:]+)["']|(::)?([A-Z][\w:]*)(?:\.(?:name|to_s))?)/) || []);
      const fk = (opts.match(/:?foreign_key:?\s*(?:=>\s*)?["':](\w+)/) || [])[1];
      const joinTable = (opts.match(/:?join_table:?\s*(?:=>\s*)?["':](\w+)/) || [])[1];
      const assocFk = (opts.match(/:?association_foreign_key:?\s*(?:=>\s*)?["':](\w+)/) || [])[1];
      const a = { macro: as[1], name: as[2], className: cn[1] || cn[3] || null, fk, joinTable, assocFk, poly: /polymorphic:\s*true|:polymorphic\s*=>\s*true/.test(opts), through: /\bthrough:|:through\s*=>/.test(opts), nest: ns, line: li + 1 };
      assocs.push(a); if (cur) cur.assocs.push(a);
    }
    if (cur) {
      const tn = b.match(/self\.table_name\s*=\s*["':]([\w.]+)/); if (tn) cur.tableName = tn[1];
      if (/self\.abstract_class\s*=\s*true|^\s*primary_abstract_class\b/.test(b)) cur.abstract = true;
      const db = b.match(/connects_to\b[^\n]*?writing:\s*:?["']?(\w+)/) || b.match(/establish_connection\s*\(?\s*:(\w+)/);
      if (db) cur.db = db[1];
      let tp = b.match(/self\.table_name_prefix\s*=\s*["'](\w*)["']/);
      if (!tp && /def\s+self\.table_name_prefix\b/.test(b)) tp = b.match(/table_name_prefix\b[^"']*["'](\w*)["']/) || (bareLines[li + 1] || "").match(/^\s*["'](\w*)["']/);
      if (tp) cur.prefix = tp[1];
      const iso = b.match(/\bisolate_namespace\s*\(?\s*((?:::)?[A-Z][\w:]*)/); if (iso) cur.isolate = { name: iso[1], nest: ns };
      const en = b.match(/\bengine_name\s*\(?\s*["':]([\w-]+)/); if (en) cur.engineName = en[1];
      // a class-level layout: a string names it; a symbol or a lambda picks it at run time
      const lay = b.match(/^\s*layout\s*\(?\s*(?:["']([\w/]+)["']|(:\w+|->|lambda|proc))/);
      if (lay) renders.push(lay[1] ? { kind: "classLayout", name: lay[1] } : { kind: "dynamicLayout" });
    }
    // renders, and partials named outside a render: Turbo broadcasts and turbo_stream.* (partial: "x"), jbuilder
    // (json.partial! "x"). A statement goes on over lines that end in "," "(" "[" "{" or "=>".
    const at = li > joined ? b.search(/\brender(?:_to_string)?\b|(?<![\w.]):?partial(?::|\s*=>)|\.partial!/) : -1;
    if (at >= 0) {
      let r = b.slice(at); const n0 = renders.length;
      for (let k = li + 1; k < Math.min(bareLines.length, li + 7) && /(?:[,([{]|=>)\s*$/.test(r); k++) { r += " " + bareLines[k].trim(); joined = k; }
      r = r.replace(/\bdata:\s*\{[^{}]*\}/g, ""); // Stimulus data: { action: "click->x#y" } is not a render option
      for (const m of r.matchAll(/\brender(?:_to_string)?\b\s*\(?\s*(?:["']\/?([\w/.-]+)["']|:(\w+))/g)) renders.push({ kind: m[2] ? "action" : "", name: m[1] || m[2] });
      for (const m of r.matchAll(/(?<![\w.]):?(partial|template|layout|action):?\s*(?:=>\s*)?["':]\/?([\w/.-]+)/g)) if (m[1] === "partial" || /\brender/.test(r)) renders.push({ kind: m[1], name: m[2] });
      for (const m of r.matchAll(/\.partial!\s*\(?\s*["']\/?([\w/.-]+)/g)) renders.push({ kind: "partial", name: m[1] });
      // render @post, render @posts, render posts, render @post.comments: the partial of the record's class, guessed
      // from the last name (Rails takes it from the class: posts/_post)
      for (const m of r.matchAll(/\brender(?:_to_string)?\b\s*\(?\s*@?(?:[a-z_]\w*&?\.)*([a-z_]\w*)\s*(?=$|[,)}]|\bdo\b)/g)) renders.push({ kind: "record", name: m[1].replace(/^current_/, "") });
      // The format, when formats: names it. Turbo streams and broadcasts render html partials, but broadcast_render
      // renders a turbo_stream view. For a partial: option, the call can be on an earlier line of the statement.
      let call = r;
      if (!/^render/.test(r)) { call = b.slice(0, at) + r; for (let k = li - 1; k >= Math.max(0, li - 7) && /(?:[,([{]|=>)\s*$/.test(bareLines[k]); k--) call = bareLines[k] + call; }
      const fmt = (call.match(/\bformats:\s*\[?\s*:(\w+)/) || [])[1] || (/\bbroadcast_render/.test(call) ? "turbo_stream" : /\bturbo_stream\b|\bbroadcast_/.test(call) ? "html" : null);
      if (fmt) for (let k = n0; k < renders.length; k++) renders[k].fmt = fmt;
    }
  }
  return { decls, refs, assocs, requires, defs, moduleDefs, ownMethods, helperMethods, renders, enqueues, mails, renderConsts, code, bare, segs, ruby, tpl };
}

// ---------------------------------------------------------------------------------------------------------------
// Summaries: the opening comment, past magic comments, annotate's schema block and requires; a doc comment just
// inside the first module/class line counts too. ERB <%# %>, HAML -# and Slim / comments for templates.
// Comments that `rails new` and well-known gem generators write. They do not say what the file does.
const STOCK = /^(?:Be sure to restart your server|Load the Rails application\.|Run using bin\/ci|This file is auto-generated (?:from the current state of the database|by \.\/bin\/rails stimulus)|This file should (?:ensure the existence of records|contain all the record creation)|This file eases your Rails|This configuration file will be evaluated by Puma|The test environment is used exclusively|Settings specified here will take precedence|Add new (?:inflection rules|mime types)|These inflection rules are supported but not enabled|Version of your assets|Configure (?:sensitive )?parameters (?:to be|which will be)|Define an application-wide (?:content security|HTTP permissions) policy|Pin npm packages by running|Use this file to easily define all of your cron jobs|Use this hook to configure devise|This file (?:is copied to spec\/ when you run|was generated by the `rails generate rspec:install`)|Configure your import map in|Import and register all your controllers|Entry point for the build script in your package\.json|Add a service worker for processing Web Push)/i;
// A commented-out line of code: "# config.x = 1", "# Foo.bar do", "# end"
const CODE_LINE = /^\s*(?:end\b|(?:[A-Z]\w*(?:::\w+)*|[a-z_]\w*)(?:\.\w+[!?]?)+\s*(?:[({=]|do\b|$)|[\w.:@[\]]+\s*(?:\|\||[-+*/])?=\s*\S|(?:require|include|extend)\s+\S)|(?:[{(]|\bdo(?:\s*\|[^|]*\|)?)\s*$/;
// One paragraph of a comment as a summary; "" to try the next one, null when the rest of the block is a header too.
// Not a summary: a note to developers (TODO, a bare link, "If you change this…", "Be sure to…"), an RDoc heading, or
// commented-out code; nor, with the rest of its block, generator text, a credit such as "Adapted from https://…"
// (the link can be on the next line) or a header of fields ("# Author:: …", "# name: …" with "# version: …").
// YARD tags (@param …) and the code examples (indented lines) after the first words are left out, and RDoc markup
// (+code+, *bold*, _em_, <tt>) is taken off.
const NOTE = /^(?:TODO|FIXME|HACK|XXX)\b|^https?:\/\/|^see\b|^if you\b|^be sure to\b|^=+\s/i;
function paragraph(ls) {
  const text = ls.join(" ").trim(), filled = ls.map((l) => l.trim()).filter(Boolean);
  if (!filled.length) return "";
  if (STOCK.test(text) || /^(?:\w+\s+)?(?:based|adapted|ported|copied|taken)\s+(?:on|off|from)\b[\s\S]{0,40}?https?:/i.test(text)) return null;
  if (filled.length > 1 && filled.every((l) => /^[A-Za-z][\w-]*(?: [\w-]+)?::?\s+\S/.test(l))) return null;
  if (NOTE.test(text) || CODE_LINE.test(filled[0])) return "";
  const kept = [];
  let inTag = false;
  for (const l of ls) {
    if (/^\s*@/.test(l)) { inTag = true; continue; }
    // an indented line after a sentence or a ":", or one that reads as code, starts an example
    if (/^\s{2,}\S/.test(l) && (inTag || !kept.length || /[.:!?]\s*$/.test(kept[kept.length - 1]) || CODE_LINE.test(l) || /^\s*[#$<]/.test(l))) { if (inTag) continue; if (kept.length) break; return ""; }
    inTag = false; kept.push(l.replace(/:nodoc:/g, ""));
  }
  const out = kept.join(" ").replace(/<\/?(?:tt|code|b|i|em)>/g, "").replace(/(?<![\w+])\+([^\s+](?:[^+\n]*?[^\s+])?)\+(?=s\b|[^\w+]|$)/g, "$1") // +read+/+write+, +Event+s
    .replace(/(^|[\s(])([*_])(\S(?:[^*\n]*?\S)?)\2(?=[\s.,;:)!?]|$)/g, "$1$3").replace(/\s+/g, " ").trim();
  // a line that leads into a list or an example ends there; "Usage:" alone says nothing
  return !out.endsWith(":") ? out : out.split(" ").length < 3 ? "" : out.slice(0, -1) + ".";
}
// `skip` is the build's own test for a comment that is no summary: a legal banner, a tool directive, summaryIgnore.
export function rubyComment(f, text, skip = () => false) {
  if (TEMPLATE.test(f)) {
    const m = text.replace(/^\s*<%#\s*locals:[\s\S]*?%>\s*/, "").match(/^\s*(?:<%#([\s\S]*?)%>|((?:[ \t]*-#[^\n]*\n?)+)|((?:[ \t]*\/[^!\n][^\n]*\n?)+))/);
    if (!m) return "";
    const s = (m[1] || m[2] || m[3]).split("\n").map((l) => l.trim().replace(/^(-#|\/)\s?/, "")).filter((l) => !l.startsWith("@")).join(" ").replace(/\s+/g, " ").trim();
    return NOTE.test(s) || skip(s) ? "" : s;
  }
  // Comment blocks before the first statement. One that comes after a module/class line counts only when it sits
  // right above another module/class line (a doc comment); one inside a class body ("# Associations") does not.
  // One right above a constant, or above other code after the requires, is about that line, not the file.
  const blocks = []; let cur = null, sawDecl = false, sawRequire = false;
  const DECL = /^(module|class)\s+[A-Z]/, REQUIRE = /^(require(_relative|_dependency)?|load|autoload)\b/;
  for (const raw of text.split("\n")) {
    const t = raw.trim();
    if (t.startsWith("#")) { if (!cur) blocks.push(cur = { lines: [], afterDecl: sawDecl, afterRequire: sawRequire, next: "" }); cur.lines.push(t); continue; }
    if (cur) cur.next = t;
    cur = null;
    if (!t) continue;
    if (REQUIRE.test(t)) { sawRequire = true; continue; }
    if (DECL.test(t) && !/;\s*end\s*$/.test(t)) { sawDecl = true; continue; }
    break;
  }
  for (const bl of blocks) {
    const n = bl.next, code = n && !DECL.test(n) && !REQUIRE.test(n);
    if ((bl.afterDecl && !DECL.test(n)) || (code && (bl.afterRequire || /^(?:::)?[A-Z]\w*(?:::\w+)*\s*(?:\|\|)?=(?![=~])/.test(n)))) continue;
    if (bl.lines.some((l) => /==\s*(Schema|Route)\s+(Information|Map)|^#\s*Table name:/.test(l))) continue;
    const ls = bl.lines.map((l) => l.replace(/^#+\s?/, "")).filter((l) => !/^(frozen_string_literal|typed|encoding|coding|warn_indent|shareable_constant_value|rubocop:|-\*-|!\/)/.test(l.trim()));
    if (skip(ls.join(" ").replace(/\s+/g, " ").trim())) continue; // a legal header, with all its paragraphs
    // each paragraph (lines up to a blank "#" line) in turn
    for (let i = 0; i < ls.length; i++) {
      let j = i; while (j < ls.length && ls[j].trim()) j++;
      const out = paragraph(ls.slice(i, j)); if (out && !skip(out)) return out;
      if (out === null) break;
      i = j;
    }
  }
  return "";
}

// ---------------------------------------------------------------------------------------------------------------
// Tables from Ruby sources: ActiveRecord::Schema dumps, annotate comments, and migrations replayed in order.
// create_table "x", opts do |t| … end, create_virtual_table "x", "fts5", ["body"] (SQLite), and in migrations
// change_table and create_join_table. `v` is the block's variable (t, table, …). A join table's name comes from the
// two table names, as Rails derives it.
const joinName = (a, b) => [a, b].sort().join("\0").replace(/^(.*_)(.+)\0\1(.+)/, "$1$2_$3").replace("\0", "_");
function tableBlocks(text) {
  const out = [], lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const vt = lines[i].match(/^\s*create_virtual_table\s*\(?\s*["':]([\w.]+)["']?\s*,\s*["':]\w+["']?\s*,\s*\[([^\]]*)\]/);
    if (vt) { out.push({ kind: "create_virtual_table", name: vt[1], opts: "", v: "t", body: [], args: [...vt[2].matchAll(/["']([^"'=]+)["']/g)].map((x) => x[1]) }); continue; }
    const m = lines[i].match(/^(\s*)(create_table|change_table|create_join_table)\s*\(?\s*["':]([\w.]+)["']?(.*?)(?:\s+do\s*(?:\|\s*(\w+)\s*\|)?\s*)?$/);
    if (!m) continue;
    const body = [];
    if (/\bdo\b/.test(lines[i])) for (let j = i + 1; j < lines.length; j++) {
      const ind = lines[j].match(/^\s*/)[0].length;
      if (/^\s*end\b/.test(lines[j]) && ind <= m[1].length) { i = j; break; }
      body.push(lines[j]);
    }
    const b = { kind: m[2], name: m[3], opts: m[4], v: m[5] || "t", body };
    if (b.kind === "create_join_table") {
      const other = (m[4].match(/^\s*,\s*["':]([\w.]+)/) || [])[1]; if (!other) continue;
      b.ends = [b.name, other]; b.name = (m[4].match(/table_name:\s*["':]([\w.]+)/) || [])[1] || joinName(b.name, other);
    }
    out.push(b);
  }
  return out;
}
function colsOf(blockLines, inf, v = "t") {
  const cols = [], refs = [];
  const COL = new RegExp(`^\\s*${v}\\.(\\w+)\\s*\\(?\\s*["':](\\w+)["']?(.*)$`);
  for (const l of blockLines) {
    if (new RegExp(`^\\s*${v}\\.timestamps\\b`).test(l)) { cols.push({ n: "created_at", t: "datetime", k: "" }, { n: "updated_at", t: "datetime", k: "" }); continue; }
    const c = l.match(COL); if (!c) continue;
    let [, type, name, rest] = c;
    if (/^(index|check_constraint|exclusion_constraint|unique_constraint|remove|remove_index|remove_references|remove_timestamps|rename|change|change_default|change_null)$/.test(type)) continue;
    if (type === "column") type = (rest.match(/^\s*,\s*:(\w+)/) || [])[1] || "column";
    const arr = /array:\s*true/.test(rest) ? "[]" : "";
    if (type === "references" || type === "belongs_to") {
      const to = (rest.match(/to_table:\s*["':]([\w.]+)/) || [])[1] || inf.pluralize(name);
      const fk = /foreign_key:\s*(true|\{)/.test(rest);
      cols.push({ n: name + "_id", t: (rest.match(/type:\s*:(\w+)/) || [])[1] || "bigint", k: fk ? "fk" : "", to });
      if (/polymorphic:\s*true/.test(rest)) cols.push({ n: name + "_type", t: "string", k: "" });
      if (fk) refs.push(to);
      continue;
    }
    if (type === "primary_key") { cols.push({ n: name, t: (rest.match(/^\s*,\s*:(\w+)/) || [])[1] || "bigint", k: "pk" }); continue; }
    cols.push({ n: name, t: type + arr, k: "" });
  }
  return { cols, refs };
}
// A new table's columns: a join table's two ids, a virtual table's columns, else the block's and the key.
function newTable(b, inf) {
  const { cols, refs } = colsOf(b.body, inf, b.v);
  if (b.ends) cols.unshift(...b.ends.map((e) => ({ n: inf.singularize(e.replace(/^.*\./, "")) + "_id", t: "bigint", k: "" })));
  else if (b.args) cols.push(...b.args.map((n) => ({ n, t: "", k: "" })));
  else pkOf(b.opts, cols);
  return { cols, refs };
}
function pkOf(opts, cols) {
  if (/\bid:\s*false\b/.test(opts) && !/primary_key:/.test(opts)) return;
  const many = opts.match(/primary_key:\s*\[([^\]]*)\]/);
  const names = many ? [...many[1].matchAll(/["':](\w+)/g)].map((m) => m[1]) : [(opts.match(/primary_key:\s*["':](\w+)/) || [])[1] || "id"];
  const type = (opts.match(/\bid:\s*:(\w+)/) || [])[1] || "bigint";
  for (const nm of names.reverse()) {
    const c = cols.find((x) => x.n === nm);
    if (c) c.k = "pk"; else cols.unshift({ n: nm, t: many ? "" : type, k: "pk" });
  }
}
function foreignKeys(text, inf) { // add_foreign_key "from", "to", column: "x"
  const out = [];
  for (const m of text.matchAll(/add_foreign_key\s*\(?\s*["':]([\w.]+)["']?\s*,\s*["':]([\w.]+)["']?([^\n]*)/g))
    out.push({ from: m[1], to: m[2], column: (m[3].match(/column:\s*["':](\w+)/) || [])[1] || inf.singularize(m[2].replace(/^.*\./, "")) + "_id" });
  return out;
}
function schemaTables(f, text, db, inf) {
  const tables = [];
  for (const b of tableBlocks(text)) {
    if (b.kind === "change_table") continue;
    const { cols, refs } = newTable(b, inf);
    tables.push({ name: b.name, columns: cols, refs, file: f, db });
  }
  for (const k of foreignKeys(text, inf)) {
    const t = tables.find((x) => x.name === k.from); if (!t) continue;
    t.refs.push(k.to);
    const c = t.columns.find((x) => x.n === k.column); if (c && c.k !== "pk") Object.assign(c, { k: "fk", to: k.to });
  }
  return tables;
}
function annotateTables(f, text) {
  const out = [];
  for (const m of text.matchAll(/^#\s*==\s*Schema Information\s*\n((?:#[^\n]*\n?)+)/gm)) {
    const block = m[1];
    const name = (block.match(/^#\s*Table name:\s*([\w.]+)/m) || [])[1]; if (!name) continue;
    const db = (block.match(/^#\s*Database name:\s*(\w+)/m) || [])[1];
    const cols = [], refs = [];
    let section = "cols";
    for (const l of block.split("\n")) {
      const t = l.replace(/^#/, "");
      if (/^\s*(Indexes|Foreign Keys|Check Constraints|Triggers)\s*$/i.test(t)) { section = t.trim().toLowerCase(); continue; }
      if (section === "cols") {
        const c = t.match(/^\s+(\w+)\s+:(\w+)(\([^)]*\))?\s*(.*)$/); if (!c) continue;
        cols.push({ n: c[1], t: c[2] + (/is an Array/.test(c[4]) ? "[]" : ""), k: /primary key/.test(c[4]) ? "pk" : "" });
      } else if (section === "foreign keys") {
        const fk = t.match(/\((\w+)\s*=>\s*([\w.]+?)\.\w+\)/); if (!fk) continue;
        refs.push(fk[2]); const c = cols.find((x) => x.n === fk[1]); if (c && c.k !== "pk") Object.assign(c, { k: "fk", to: fk[2] });
      }
    }
    out.push({ name, columns: cols, refs, file: f, db, annotated: true });
  }
  return out;
}
// A migration's forward direction: without "def down", "dir.down { … }" in a reversible block, and "revert do … end".
function forward(text) {
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(\s*)(?:def\s+(?:self\.)?down\b|\w+\.down\s*(?:\{|do\b)|revert\s*(?:\{|do\b))/);
    if (!m) continue;
    const oneLine = /\bend\s*$|\}\s*$/.test(lines[i]) && !/\bdo\s*(\|[^|]*\|)?\s*$/.test(lines[i]);
    lines[i] = "";
    if (oneLine) continue;
    for (i++; i < lines.length; i++) {
      const done = /^\s*(?:end\b|\})/.test(lines[i]) && lines[i].match(/^\s*/)[0].length <= m[1].length;
      lines[i] = "";
      if (done) break;
    }
  }
  return lines.join("\n");
}
function replayMigrations(list, inf) { // [{ f, text, db }] in time order -> tables
  const t = new Map(); // key -> table
  const key = (db, n) => db + "|" + n;
  for (const { f, text: all, db } of list) {
    const text = forward(all);
    for (const b of tableBlocks(text)) {
      if (b.kind !== "change_table") {
        const { cols, refs } = newTable(b, inf);
        t.set(key(db, b.name), { name: b.name, columns: cols, refs, file: f, db });
      } else {
        const tb = t.get(key(db, b.name)); if (!tb) continue;
        const { cols, refs } = colsOf(b.body, inf, b.v);
        for (const c of cols) if (!tb.columns.some((x) => x.n === c.n)) tb.columns.push(c);
        tb.refs.push(...refs);
        for (const l of b.body) {
          const rm = l.match(new RegExp(`^\\s*${b.v}\\.remove\\s+(.*)$`)); if (rm) for (const x of rm[1].matchAll(/["':](\w+)/g)) tb.columns = tb.columns.filter((c) => c.n !== x[1]);
          const rn = l.match(new RegExp(`^\\s*${b.v}\\.rename\\s*\\(?\\s*["':](\\w+)["']?\\s*,\\s*["':](\\w+)`)); if (rn) { const c = tb.columns.find((x) => x.n === rn[1]); if (c) c.n = rn[2]; }
        }
      }
    }
    for (const m of text.matchAll(/^[ \t]*(drop_table|rename_table|add_column|remove_column|remove_columns|rename_column|add_reference|add_belongs_to|add_timestamps|remove_reference)[ \t]*\(?[ \t]*["':]([\w.]+)["']?[ \t]*,?[ \t]*([^\n]*)$/gm)) { // one line each
      const [, op, name, rest] = m, k = key(db, name), tb = t.get(k);
      if (op === "drop_table") { t.delete(k); continue; }
      if (op === "rename_table") { const to = (rest.match(/^["':]([\w.]+)/) || [])[1]; if (tb && to) { t.delete(k); tb.name = to; t.set(key(db, to), tb); } continue; }
      if (!tb) continue;
      const args = [...rest.matchAll(/(?<![\w:])["':](\w+)["']?/g)].map((x) => x[1]);
      if (op === "add_column" && args[0] && !tb.columns.some((c) => c.n === args[0])) tb.columns.push({ n: args[0], t: (args[1] || "") + (/array:\s*true/.test(rest) ? "[]" : ""), k: "" });
      if (op === "remove_column" || op === "remove_columns") tb.columns = tb.columns.filter((c) => !args.slice(0, op === "remove_column" ? 1 : args.length).includes(c.n));
      if (op === "rename_column" && args[1]) { const c = tb.columns.find((x) => x.n === args[0]); if (c) c.n = args[1]; }
      if (op === "add_timestamps") for (const n of ["created_at", "updated_at"]) if (!tb.columns.some((c) => c.n === n)) tb.columns.push({ n, t: "datetime", k: "" });
      if ((op === "add_reference" || op === "add_belongs_to") && args[0]) {
        const fk = /foreign_key:\s*(true|\{)/.test(rest), to = (rest.match(/to_table:\s*["':]([\w.]+)/) || [])[1] || inf.pluralize(args[0]);
        if (!tb.columns.some((c) => c.n === args[0] + "_id")) tb.columns.push({ n: args[0] + "_id", t: "bigint", k: fk ? "fk" : "", to });
        if (fk) tb.refs.push(to);
      }
      if (op === "remove_reference" && args[0]) tb.columns = tb.columns.filter((c) => c.n !== args[0] + "_id" && c.n !== args[0] + "_type");
    }
    for (const k of foreignKeys(text, inf)) {
      const tb = t.get(key(db, k.from)); if (!tb) continue;
      tb.refs.push(k.to); const c = tb.columns.find((x) => x.n === k.column); if (c && c.k !== "pk") Object.assign(c, { k: "fk", to: k.to });
    }
  }
  return [...t.values()];
}

// Names Ruby and Rails own: an app that reopens them (a patch) does not define them.
const CORE = new Set(("Object BasicObject Kernel Module Class Comparable Enumerable Enumerator String Symbol Integer Float Numeric " +
  "Rational Complex BigDecimal Array Hash Range Regexp MatchData Proc Method NilClass TrueClass FalseClass Time Date DateTime " +
  "File Dir IO Struct Data Set Exception StandardError RuntimeError ArgumentError NoMethodError NameError TypeError KeyError " +
  "IndexError NotImplementedError Thread Mutex Process Signal Marshal Math GC ObjectSpace Random URI Net JSON YAML Psych CSV " +
  "Logger OpenStruct Digest Base64 SecureRandom ERB Pathname Tempfile StringIO Rails ActiveRecord ActiveSupport ActiveModel " +
  "ActiveJob ActionController ActionDispatch ActionView ActionMailer ActionMailbox ActionCable ActionText ActiveStorage Arel " +
  "Rack Zeitwerk Bundler Gem " +
  // Rails classes that apps reopen by their full name (a new class under ActionText is still the app's)
  "ActiveRecord::Base ActiveRecord::Relation ActiveRecord::Migration ActionController::Base ActionController::API " +
  "ActionController::Parameters ActionDispatch::Request ActionDispatch::Response ActionView::Base ActionMailer::Base " +
  "ActiveJob::Base ActionText::Attachment ActionText::Content ActionText::RichText ActiveStorage::Blob " +
  "ActiveStorage::Attachment ActiveStorage::Variant ActiveStorage::Analyzer ActiveStorage::Previewer " +
  "ActionCable::Channel::Base ActionCable::Connection::Base ActiveSupport::TimeWithZone ActiveSupport::Duration " +
  "ActiveModel::Errors Rails::Application Rails::Engine").split(" "));
// Rails' own view helpers: an app helper that redefines one (link_to, title) does not take every view's calls.
const VIEW_HELPERS = new Set(("link_to link_to_if link_to_unless button_to mail_to url_for form_with form_for form_tag fields_for " +
  "content_tag tag capture concat content_for provide image_tag image_path asset_path javascript_include_tag stylesheet_link_tag " +
  "favicon_link_tag render t translate l localize number_to_currency number_with_delimiter number_to_human number_to_human_size " +
  "number_to_percentage time_ago_in_words distance_of_time_in_words pluralize truncate simple_format sanitize strip_tags raw h j " +
  "escape_javascript safe_join cycle excerpt highlight word_wrap dom_id dom_class cache current_page? options_for_select " +
  "select_tag text_field_tag hidden_field_tag label_tag check_box_tag submit_tag button_tag turbo_frame_tag turbo_stream_from " +
  "params request session cookies flash controller_name action_name").split(" "));
// Files that reopen other people's code: core_ext/, *_patch.rb, patches/, monkey_patches/… ("patch" as a whole
// word: dispatcher.rb is not one). Initializers are read with care (see definers).
const PATCHY = /(?:^|[/_])(?:patch|patches|monkey|monkey_?patch(?:es)?|core_ext)(?=[/_.]|$)/i;
const INITIALIZER = /(?:^|\/)config\/initializers\//;

// ---------------------------------------------------------------------------------------------------------------
// What a job's perform does: its first call, past guards, assignments, logging, bookkeeping (update!, touch), a
// local's name and a bare run or call. A block that only wraps the work (transaction do, Tracer.span("x") do) is read
// from the inside. With no such call, a class method whose result perform keeps: topic = Summarizer.call(post).
const WRAPPER = /^(?:transaction|with_(?:advisory_)?lock|synchronize|(?:in_|with_)?span|trace|instrument|measure|benchmark|realtime|tagged|silence|handle|record|timeout|with_connection|uncached|no_touching|with_locale|use_zone|set|unscoped)$/;
const NOT_WORK = /^(?:return|raise|next|break|if|unless|case|when|while|until|begin|end|else|elsif|def|private|protected|public|yield|loop|sleep|puts|pp?|log\w*|(?:Rails\.)?logger)\b|^[\w@.[\]]+\s*(?:\|\||&&|[-+*/])?=[^=~]/;
const FINDER = /\.(?:new|find\w*|where|includes|preload|joins|all|order|first|last|fetch|current|now)\b/;
function jobCall(code) { // code from scanRuby: no strings, no comments
  const m = code.match(/^([ \t]*)def\s+perform\b(?:\([^)]*\))?\s*(?:=\s*(.+))?\n((?:(?!\1end\b).*\n)*)/m); if (!m) return null;
  const open = (l) => (l.match(/[([]/g) || []).length - (l.match(/[)\]]/g) || []).length;
  const ls = [m[2] || "", ...m[3].split("\n")].map((x) => x.trim()).filter(Boolean);
  const locals = new Set(), spans = new Set(); // spans: what a wrapper gives its block
  let kept = null;
  for (let i = 0; i < ls.length; i++) {
    let l = ls[i];
    while (i + 1 < ls.length && (open(l) > 0 || /^&?\.\w/.test(ls[i + 1]))) l += (/^&?\./.test(ls[i + 1]) ? "" : " ") + ls[++i]; // arguments and chains over lines
    for (let t; (t = l.replace(/\([^()]*\)/g, "")) !== l; ) l = t;
    if (/^(?:super|rescue|ensure)\b/.test(l)) break; // perform hands the work on
    const w = l.match(/^(?:::)?([\w:.&@]+)(?:\s[^{|]*?)?\s*(?:\bdo\b|\{)\s*(?:\|([^|]*)\|)?\s*(.*?)\s*\}?$/);
    if (w && WRAPPER.test(w[1].split(/[.&]+/).pop())) { (w[2] || "").match(/\w+/g)?.forEach((x) => spans.add(x)); if (!w[3]) continue; l = w[3]; }
    const set = l.match(/^@?([a-z_]\w*)\s*(?:\|\|)?=(?![=~>])\s*(.*)/);
    if (set) {
      locals.add(set[1]);
      const [value, cls] = set[2].match(/^(?:::)?([A-Z][\w:]*)(?:\.\w+[!?]?)+/) || [];
      if (!kept && value && !CORE.has(cls) && cls !== "ENV" && !FINDER.test(value)) kept = value;
      continue;
    }
    const call = (l.match(/^(?:(?:::)?[A-Z][\w:]*(?=\.)|@?[a-z_]\w*[!?]?)(?:&?\.\w+[!?]?)*/) || [])[0];
    if (!call || NOT_WORK.test(l)) continue;
    const parts = call.split(/&?\./), last = parts[parts.length - 1];
    const skip = parts.length === 1 ? locals.has(last) || /^(?:run|call|execute|process|perform|start|work)!?$/.test(last)
      : spans.has(parts[0]) || /^(?:update(?:_columns?|_attributes)?|touch|reload|lock)!?$/.test(last);
    if (!skip && !/^return\b/.test(ls[i + 1] || "")) return call; // a call right before "return" is how a guard leaves
  }
  return kept;
}
// A schedule in words: "*/5 * * * *" is "every 5 minutes". Solid Queue's "every day at 4am" is words already.
function cronText(c) {
  if (/^[@a-z]/i.test(c)) return c;
  const f = c.replace(/\*\/1(?!\d)/g, "*").split(/\s+/); if (f.length === 6 && f[0] === "0") f.shift(); // sidekiq-scheduler: the seconds first
  const [m, h, d, mo, w] = f, step = (x) => (x.match(/^\*\/(\d+)$/) || [])[1], at = /^\d+$/.test(m) && /^\d+$/.test(h) && `at ${h}:${m.padStart(2, "0")}`;
  if (f.length === 5 && d === "*" && mo === "*") {
    if (w === "*" && h === "*" && (m === "*" || step(m))) return m === "*" ? "every minute" : `every ${step(m)} minutes`;
    if (w === "*" && /^\d+$/.test(m) && (h === "*" || step(h))) return h === "*" ? "every hour" : `every ${step(h)} hours`;
    if (at && (w === "*" || /^[0-7]$/.test(w))) return `every ${w === "*" ? "day" : ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][w % 7]} ${at}`;
  }
  return `on cron ${c}`;
}

// ---------------------------------------------------------------------------------------------------------------
// The Ruby side of a repo: an index of every declared constant, and per-file arrows.
export function makeRuby({ repo, files, src: all }) {
  const inf = makeInflector(repo), rails = isRails(repo, files);
  const rbFiles = files.filter((f) => RUBY_EXTS.includes(path.extname(f)));
  const src = new Map(rbFiles.map((f) => [f, lf(all.get(f))]));
  // The gems' namespaces, from Gemfile.lock. The case is not known (pg is PG, graphql is GraphQL), so compare lower
  // case without "_". A gem owns the namespace of its own name (sidekiq: Sidekiq). A "-" is a "::" (rack-attack is
  // Rack::Attack), so rack-attack only adds to Rack, which can be the app's own namespace (blog-theme in Blog). A gem
  // under PATH is the app's own code.
  const gems = new Set(), families = new Set();
  try {
    let section = "";
    for (const l of readText(repo, "Gemfile.lock").split("\n")) {
      if (/^\S/.test(l)) section = l.trim();
      const m = l.match(/^ {4}([\w.-]+) \(/); if (!m || section === "PATH") continue;
      const [head, ...rest] = m[1].replace(/_/g, "").toLowerCase().split("-");
      (rest.length ? families : gems).add(head);
    }
  } catch {}
  const parsed = new Map();
  const parse = (f, text) => {
    const hit = parsed.get(f);
    if (hit && hit.text === text) return hit.p;
    const p = parseRuby(f, text);
    if (src.get(f) === text) parsed.set(f, { text, p });
    return p;
  };
  const fileSet = new Set(files);
  // Constants -> the files that declare them. Many files can open one name (a namespace module, a reopened class).
  // The name belongs to the file whose path spells it (Zeitwerk's rule). Else it belongs to the files whose
  // declaration has code of its own (methods, constants, a superclass). A module opened only to wrap other classes
  // claims nothing, and neither do patches of Ruby, Rails or gem classes.
  const declared = new Map(); // full name -> [{ f, own }]
  const classes = new Map();  // full name -> merged frame (sup, tableName, abstract, db, prefix, assocs, files)
  for (const f of rbFiles) {
    const p = parse(f, src.get(f));
    for (const d of p.decls) {
      (declared.get(d.full) || declared.set(d.full, []).get(d.full)).push({ f, own: !!d.own, kind: d.kind, sup: !!d.sup });
      if (d.kind === "class" || d.kind === "module") {
        const c = classes.get(d.full) || classes.set(d.full, { full: d.full, kind: d.kind, files: [], assocs: [] }).get(d.full);
        c.files.push(f);
        for (const k of ["sup", "tableName", "abstract", "db", "prefix", "isolate", "engineName"]) if (d[k] !== undefined && d[k] !== null && c[k] === undefined) { c[k] = d[k]; if (k === "sup") c.supNest = d.nest; }
        c.assocs.push(...d.assocs.map((a) => ({ ...a, file: f })));
      }
    }
  }
  // A class's or module's own methods: "Blog.client" -> [files]. An initializer often adds one to the app's module. A
  // patch replaces a method that is defined elsewhere, so it does not count.
  const gemName = (name) => { const lc = name.split("::")[0].toLowerCase(); return gems.has(lc) || families.has(lc); };
  const ownMethods = new Map();
  for (const f of rbFiles) for (const { full, name } of PATCHY.test(f) ? [] : parse(f, src.get(f)).ownMethods) {
    if (CORE.has(full) || (INITIALIZER.test(f) && gemName(full))) continue;
    const k = `${full}.${name}`, l = ownMethods.get(k) || ownMethods.set(k, []).get(k); if (!l.includes(f)) l.push(f);
  }
  // View helpers: the public methods of app/helpers/**/*_helper.rb (Rails gives every view every helper) and the
  // controller methods that helper_method shares with views. name -> [files]
  const helperIndex = new Map();
  for (const f of rbFiles) {
    const p = parse(f, src.get(f));
    const names = /(?:^|\/)app\/helpers\/.+_helper\.rb$/.test(f) ? p.moduleDefs : /(?:^|\/)app\/controllers\//.test(f) ? p.helperMethods : [];
    for (const n of names) { const l = helperIndex.get(n) || helperIndex.set(n, []).get(n); if (!l.includes(f)) l.push(f); }
  }
  const stem = (f) => f.replace(/\.[^/]*$/, "");
  // a path that spells the name under an autoload root: lib/, app/<kind>/ or app/<kind>/concerns/
  const spells = (f, u) => { const s = stem(f); return s.endsWith("/" + u) && /(?:^|\/)(?:lib|app\/[^/]+(?:\/concerns)?)\/$/.test(s.slice(0, -u.length)); };
  // A gem's namespace (module Sidekiq, class PG::Connection) that an app file opens is a patch: only a file whose path
  // spells the name, a constant, or a class with a superclass defines one. A root that an app file spells
  // (lib/blog.rb) is the app's own, even when a gem has its name.
  const gemRoot = new Map();
  const ownedByGem = (root) => {
    if (!gemRoot.has(root)) gemRoot.set(root, gems.has(root.toLowerCase()) && !CORE.has(root) && !(declared.get(root) || []).some((x) => spells(x.f, inf.underscore(root))));
    return gemRoot.get(root);
  };
  const definersCache = new Map();
  const definers = (name) => {
    if (definersCache.has(name)) return definersCache.get(name);
    let out = [];
    if (!CORE.has(name)) {
      // A class whose own name reads as a patch is the app's, in the file named for it (Patch in app/models/patch.rb,
      // MoneyPatch in lib/patches/money_patch.rb); IPAddr in lib/patches/ip_addr.rb is not. An initializer that opens
      // any gem's namespace (module Kaminari, module Aws) patches it.
      const u = inf.underscore(name), root = name.split("::")[0], leaf = u.split("/").pop();
      const namedPatch = PATCHY.test(leaf);
      const list = (declared.get(name) || []).filter((x) => (!PATCHY.test(x.f) || (namedPatch && ("/" + stem(x.f)).endsWith("/" + leaf))) && (x.kind === "const" || x.sup ||
        (ownedByGem(root) ? spells(x.f, u) : !(INITIALIZER.test(x.f) && gemName(root)))));
      const byPath = list.filter((x) => stem(x.f) === u || stem(x.f).endsWith("/" + u));
      out = [...new Set((byPath.length ? byPath : list.filter((x) => x.own)).map((x) => x.f))];
    }
    definersCache.set(name, out);
    return out;
  };
  // Ruby's lookup: each enclosing scope (innermost first), then the superclass chain of the innermost class, then
  // the top level. "::Foo" is top level only. A path that misses is retried without its last part (Foo::BAR). `not` is
  // the class whose superclass the name is: Ruby reads "< User" in module Admin before Admin::User exists.
  const supOf = (full) => { const c = classes.get(full); if (!c || !c.sup) return null; if (c.supFull === undefined) { c.supFull = null; c.supFull = resolveName(c.sup, c.supNest || [], null, full)?.name || null; } return c.supFull; };
  const resolveName = (ref, nest, self, not) => {
    if (ref.startsWith("::")) { const n = ref.slice(2), fs_ = definers(n); return fs_.length ? { name: n, files: fs_.filter((x) => x !== self) } : null; }
    const cands = [...nest.map((s) => `${s}::${ref}`)];
    const seen = new Set();
    for (let s = nest[0] ? supOf(nest[0]) : null; s && !seen.has(s); s = supOf(s)) { seen.add(s); cands.push(`${s}::${ref}`); }
    cands.push(ref);
    for (const c of cands) if (c !== not) { const fs_ = definers(c); if (fs_.length) return { name: c, files: fs_.filter((x) => x !== self) }; }
    return null;
  };
  const resolve = (ref, nest, self, not) => {
    let r = ref;
    for (;;) {
      const hit = resolveName(r, nest, self, not);
      if (hit) return hit;
      const k = r.lastIndexOf("::"); if (k <= 0) return null;
      r = r.slice(0, k);
    }
  };
  // An association's class, as ActiveRecord finds it: from the owner class's full name (Owner::X, then each outer
  // namespace's ::X, then X), not from the lexical nesting. "::X" is top level only.
  const assocResolve = (cls, a, self) => {
    if (cls.startsWith("::")) return resolveName(cls, [], self);
    const parts = (a.nest[0] || "").split("::").filter(Boolean);
    for (let k = parts.length; k >= 0; k--) {
      const c = [...parts.slice(0, k), cls].join("::"), fs_ = definers(c);
      if (fs_.length) return { name: c, files: fs_.filter((x) => x !== self) };
    }
    return null;
  };
  // the class an association names, and a class's associations with those it inherits
  const assocClass = (a) => a.className || inf.camelize(/^has_many$|^has_and_belongs_to_many$/.test(a.macro) ? inf.singularize(a.name) : a.name);
  const assocsOf = (full, seen = new Set()) => { if (!full || seen.has(full)) return []; seen.add(full); return [...(classes.get(full)?.assocs || []), ...assocsOf(supOf(full), seen)]; };
  // Lookups for conventions.
  const libIndex = new Map(); // "foo/bar" -> [files under some lib/]
  for (const f of rbFiles) { const m = f.match(/(?:^|\/)lib\/(.+)\.rb$/); if (m) (libIndex.get(m[1]) || libIndex.set(m[1], []).get(m[1])).push(f); }
  // The app or engine a file belongs to: what is before the first folder app/, config/, lib/ or db/, or a deeper folder
  // that is known to hold an app (packages/app/app/…) or an engine (lib/blog/app/…); else the file's own folder.
  const roots = new Set();
  for (const f of rbFiles) { const m = f.match(/^(.+\/)config\/(?:application|routes|importmap)\.rb$/); if (m) roots.add(m[1]); }
  for (const c of classes.values()) if (/^(::)?Rails::Engine$/.test(c.sup)) for (const f of c.files) { const m = f.match(/^(.+\/)lib\//); if (m) roots.add(m[1]); }
  const rootCache = new Map();
  const appRoot = (f) => {
    if (rootCache.has(f)) return rootCache.get(f);
    const m = f.match(/^((?:[^/]+\/)*?)(?:app|config|lib|db)\//);
    let root = m ? m[1] : f.slice(0, f.lastIndexOf("/") + 1);
    if (m) for (const r of roots) if (r.length > root.length && f.startsWith(r)) root = r;
    rootCache.set(f, root);
    return root;
  };
  const sameRoot = (f, list, strict) => { const r = appRoot(f), same = list.filter((x) => appRoot(x) === r); return same.length || strict ? same : list; };
  const views = new Map(); // "posts/show", "posts/_form" -> [files] (any app/views root)
  const partials = new Map(); // "_form" -> ["posts/_form", …]
  for (const f of files) {
    const m = f.match(/(?:^|\/)app\/views\/(.+?)(?:\.[^/]*)?$/); if (!m) continue;
    (views.get(m[1]) || views.set(m[1], []).get(m[1])).push(f);
    const base = m[1].split("/").pop();
    if (base.startsWith("_")) { const l = partials.get(base) || partials.set(base, new Set()).get(base); l.add(m[1]); }
  }
  const controllers = new Map(); // "admin/posts" -> [files]
  for (const f of rbFiles) { const m = f.match(/(?:^|\/)app\/controllers\/(.+)_controller\.rb$/); if (m) (controllers.get(m[1]) || controllers.set(m[1], []).get(m[1])).push(f); }
  // Stimulus: app/javascript/controllers/admin/users_controller.js is "admin--users". ViewComponent's generator puts
  // a component's controller beside it: app/components/card_component_controller.js is "card-component", and
  // card_component/card_component_controller.js (a sidecar folder) is "card-component--card-component".
  const stimulus = new Map(), stimulusBeside = new Map(); // name -> [js]; "app/components/card_component" -> [js]
  for (const f of files) {
    const m = f.match(/(?:^|\/)controllers\/(.+?)[_-]controller\.(?:js|mjs|ts|jsx|tsx)$/) || f.match(/(?:^|\/)app\/(?:views\/)?components\/(.+?)[_-]controller\.(?:js|mjs|ts|jsx|tsx)$/);
    if (!m) continue;
    const k = m[1].replace(/_/g, "-").replace(/\//g, "--");
    (stimulus.get(k) || stimulus.set(k, []).get(k)).push(f);
    const s = f.replace(/[_-]controller\.\w+$/, "");
    for (const x of new Set([s, s.replace(/\/([^/]+)\/\1$/, "/$1")])) (stimulusBeside.get(x) || stimulusBeside.set(x, []).get(x)).push(f);
  }
  // importmap-rails: config/importmap.rb gives module names to files. pin "x" is app/javascript/x.js (to: names another
  // file in the asset folders); pin_all_from "dir", under: "p" names dir/a/b.js "p/a/b" and dir/index.js "p", and wins
  // over a pin of the same name. A pin to vendor/, a CDN or a gem's file is a package (null). A file uses the
  // importmap of its own app, so a subfolder app or an engine with its own importmap resolves through that one.
  const importmaps = new Map(); // app root -> { pins: Map(name -> file, "" if not scanned, or null), unders: [prefix] }
  const imFiles = rbFiles.filter((x) => /(?:^|\/)config\/importmap\.rb$/.test(x));
  if (!imFiles.includes("config/importmap.rb") && fs.existsSync(path.join(repo, "config/importmap.rb"))) imFiles.push("config/importmap.rb");
  for (const f of imFiles) {
    const root = f.slice(0, -"config/importmap.rb".length), pins = new Map(), dirs = new Map(), unders = [];
    const asset = (p) => ["app/javascript/", "app/assets/javascripts/"].map((d) => root + d + p).map((x) => (fileSet.has(x) ? x : fs.existsSync(path.join(repo, x)) ? "" : null)).find((x) => x !== null) ?? null;
    let text; try { text = src.get(f) ?? readText(repo, f); } catch { continue; }
    for (const m of scanRuby(text).bare.matchAll(/^\s*(pin|pin_all_from)\b\s*\(?\s*["']([^"']+)["']([^\n]*)/gm)) {
      const opt = (k) => (m[3].match(new RegExp(`\\b${k}:\\s*["']([^"']+)["']`)) || [])[1];
      if (m[1] === "pin") { const to = opt("to") || m[2] + ".js"; pins.set(m[2], /^(?:[a-z]+:)?\/\//.test(to) ? null : asset(to)); continue; }
      const dir = root + m[2].replace(/^\.?\/|\/+$/g, "") + "/", under = opt("under");
      if (under) unders.push(under);
      for (const g of files) if (g.startsWith(dir) && /\.jsm?$/.test(g)) {
        const name = [under, g.slice(dir.length).replace(/\.\w+$/, "").replace(/(?:^|\/)index$/, "")].filter(Boolean).join("/");
        if (name) dirs.set(name, g);
      }
    }
    importmaps.set(root, { pins: new Map([...pins, ...dirs]), unders });
  }
  // The file an importmap names; "" for a name under a pinned folder with no scanned file; undefined otherwise.
  const importmapFile = (f, name) => {
    const im = importmaps.get(appRoot(f)); if (!im) return undefined;
    if (im.pins.has(name)) return im.pins.get(name) ?? undefined;
    return im.unders.some((u) => name === u || name.startsWith(u + "/")) ? "" : undefined;
  };
  // Action Cable: a subscription names its channel class, in JS (consumer.subscriptions.create("ChatChannel"), or
  // { channel: "ChatChannel" }) or in a view (turbo_stream_from @room, channel: ChatChannel). Without channel:,
  // turbo_stream_from uses Turbo's own channel. The class must end in Channel or live in app/channels/.
  const channelFiles = (name) => definers(name.replace(/^::/, "")).filter((g) => /Channel$/.test(name) || /(?:^|\/)app\/channels\//.test(g));
  const sidecars = new Map(); // "app/components/card_component" -> its templates (card_component.html.erb, card_component/card_component.html.erb)
  for (const g of files) if (TEMPLATE.test(g)) { const k = g.replace(/\.[^/]*$/, "").replace(/\.[^/]*$/, ""); const k2 = k.replace(/\/([^/]+)\/\1$/, "/$1"); for (const x of new Set([k, k2])) (sidecars.get(x) || sidecars.set(x, []).get(x)).push(g); }
  const viewDirOf = (f) => { // the views folder a controller, mailer or view file renders from
    let m = f.match(/(?:^|\/)app\/controllers\/(.+)_controller\.rb$/); if (m) return m[1];
    m = f.match(/(?:^|\/)app\/mailers\/(.+)\.rb$/); if (m) return m[1];
    m = f.match(/(?:^|\/)app\/views\/(.+)\/[^/]+$/); if (m) return m[1];
    return null;
  };
  // a view's format: show.html.erb is html, _post.json.jbuilder json; null for any (show.erb, a Phlex view)
  const fmtOf = (g) => { const x = g.slice(g.lastIndexOf("/") + 1).split("."); return x.length > 2 ? x[x.length - 2].replace(/\+.*/, "") : { jbuilder: "json", builder: "xml" }[x[1]] || null; };
  const viewHit = (f, key) => { const l = views.get(key); return l ? sameRoot(f, l) : []; };

  // Routes: config/routes.rb, the files it draws, and any routes.draw/append/prepend block (an engine's routes, or
  // routes an engine adds to the app). An engine's block routes inside the engine's namespace (isolate_namespace),
  // to its own controllers.
  const ROUTE_BLOCK = /(?:((?:::)?[A-Z][\w:]*Engine)|(?:::)?[A-Z][\w:]*::Application|Rails\.application)\.routes\.(?:draw|append|prepend)\b/;
  const BLOCK_HEAD = /^\s*(?:[\w:]+\.routes\.(?:draw|append|prepend)|Rails\.application\.routes\.(?:draw|append|prepend)|namespace|scope|resources|resource|controller|constraints|concern|member|collection|defaults|use_doorkeeper)\b/;
  // Controllers also by class name: app/controllers/posts_controller.rb that declares Blog::PostsController is "blog/posts"
  const byClass = new Map();
  for (const c of classes.values()) {
    if (!/Controller$/.test(c.full)) continue;
    const k = inf.underscore(c.full).replace(/_controller$/, "");
    for (const f of c.files) if (/(?:^|\/)app\/controllers\//.test(f)) (byClass.get(k) || byClass.set(k, []).get(k)).push(f);
  }
  // The module an engine's routes live in: its isolate_namespace, else the module around the engine class
  const engineModule = (name) => {
    const n = name.replace(/^::/, "");
    const c = classes.get(n) || [...classes.values()].find((x) => x.full.endsWith("::" + n));
    let ns = c?.isolate ? resolveName(c.isolate.name, c.isolate.nest, null)?.name || c.isolate.name.replace(/^::/, "") : null;
    if (!ns) { const full = c ? c.full : n; ns = full.includes("::") ? full.slice(0, full.lastIndexOf("::")) : null; }
    return ns ? inf.underscore(ns).split("/") : [];
  };
  const RESTFUL = ["index", "show", "new", "create", "edit", "update", "destroy"];
  function routes(f, text) { // controller file (or a drawn routes file) -> the actions that its routes name
    const out = new Map(), at = (g) => out.get(g) || out.set(g, new Set()).get(g);
    const add = (ctrl, mod, strict, acts = []) => {
      const k = ctrl.startsWith("/") ? ctrl.slice(1) : [...mod, ctrl].filter(Boolean).join("/");
      const hits = [...new Set([...(controllers.get(k) || []), ...(byClass.get(k) || [])])];
      for (const g of sameRoot(f, hits, strict)) acts.forEach((a) => at(g).add(a)), at(g);
    };
    const { bare } = scanRuby(text);
    const raw = bare.split("\n"), logical = [];
    const depth = (l) => { const c = l.replace(/"[^"]*"|'[^']*'/g, ""); return (c.match(/[([{]/g) || []).length - (c.match(/[)\]}]/g) || []).length; };
    for (let i = 0; i < raw.length; i++) {
      // join continued lines ("get 'x',\n  to: 'a#b'", "get 'x' =>\n 'a#b'", "defaults: {\n a: 1 } do") but not block braces
      let l = raw[i];
      const opensBlock = (x) => BLOCK_HEAD.test(x) && /\{\s*(\|[^|]*\|)?\s*$/.test(x);
      for (let n = 0; i + 1 < raw.length && n < 12 && ((/(?:[,(\\]|=>)\s*$/.test(l)) || (depth(l) > 0 && !opensBlock(l))); n++) l = l.replace(/\\\s*$/, "") + " " + raw[++i].trim();
      // a one-line block: "X::Engine.routes.draw { put '/a' => 'b#c' }" becomes a head line and body lines
      const ob = BLOCK_HEAD.test(l) && l.match(/^(\s*)(.*?)\s*(?:\{|\bdo\b)\s*(?:\|[^|]*\|)?\s*(\S.*?)\s*(?:\}|\bend)\s*$/);
      if (ob && !/^\s*(?:resources?|scope|namespace)\b[^{]*\w:\s*\{/.test(l.slice(0, l.indexOf(ob[3])))) {
        logical.push(`${ob[1]}${ob[2]} do`);
        for (const part of ob[3].split(/\s*;\s*/)) logical.push(`${ob[1]}  ${part}`);
        continue;
      }
      logical.push(l);
    }
    const stack = []; // { indent, mod: [..], ctrl, strict }
    const val = (s, k) => (s.match(new RegExp(`\\b${k}:\\s*["':]([\\w/]+)`)) || s.match(new RegExp(`:${k}\\s*=>\\s*["':]([\\w/]+)`)) || [])[1];
    for (const l of logical) {
      if (!l.trim()) continue;
      const indent = l.match(/^\s*/)[0].length;
      while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
      const ctx = stack[stack.length - 1] || { mod: [], ctrl: null, strict: false };
      const opens = /\bdo\s*(\|[^|]*\|)?\s*$/.test(l) || (BLOCK_HEAD.test(l) && /\{\s*(\|[^|]*\|)?\s*$/.test(l));
      let mod = ctx.mod, ctrl = ctx.ctrl, strict = ctx.strict;
      const t = l.trim();
      let m;
      if ((m = t.match(ROUTE_BLOCK))) { mod = m[1] ? engineModule(m[1]) : []; ctrl = null; strict = !!m[1]; }
      else if ((m = t.match(/^namespace\s*\(?\s*["':](\w+)/))) { mod = [...mod, val(t, "module") || m[1]]; ctrl = null; }
      else if (/^scope\b/.test(t)) { const md = val(t, "module"); if (md) mod = [...mod, md]; const c = val(t, "controller"); if (c) ctrl = c; }
      else if ((m = t.match(/^controller\s*\(?\s*["':]([\w/]+)/))) ctrl = m[1];
      else if ((m = t.match(/^controllers\s+(.+)$/))) { for (const x of m[1].matchAll(/\w+:\s*["']([\w/]+)["']/g)) add("/" + x[1], [], strict); } // use_doorkeeper do controllers …
      else if ((m = t.match(/^(resources|resource)\s*\(?\s*((?:["':]\w+\b["']?(?!\s*=>)\s*,?\s*)+)(.*)$/))) { // the names end at the options (:only => …)
        const names = [...m[2].matchAll(/["':](\w+)/g)].map((x) => x[1]);
        const md = val(t, "module"), c = val(t, "controller");
        const opt = (k) => { const x = t.match(new RegExp(`(?:\\b${k}:|:${k}\\s*=>)\\s*(?:%[iw])?(\\[[^\\]]*\\]|\\([^)]*\\)|["':]\\w+)`)); return x && (x[1].match(/\w+/g) || []); };
        const only = opt("only"), except = opt("except") || [];
        const acts = (only || RESTFUL).filter((a) => !except.includes(a) && !(m[1] === "resource" && a === "index"));
        for (const nm of names) {
          const cn = c || (m[1] === "resource" ? inf.pluralize(nm) : nm);
          if (!only || only.length) add(cn, md ? [...mod, md] : mod, strict, acts);
          ctrl = cn;
        }
        if (md) mod = [...mod, md];
      } else if ((m = t.match(/^(get|post|put|patch|delete|match|root|options|head)\b(.*)$/))) {
        const [, to, act] = t.match(/\bto:\s*["']([\w/]+)#(\w+)["']/) || t.match(/=>\s*["']([\w/]+)#(\w+)["']/) || t.match(/^root\s*\(?\s*["']([\w/]+)#(\w+)["']/) || [];
        const c = to || val(t, "controller") || ctrl;
        // get :preview, post :hide, :show, get "stats": the path names the action
        const one = act || val(t, "action"), paths = m[2].split(/,\s*:?\w+:|=>|\bdo\b/)[0].matchAll(/["':](\w+)["']?(?=\s*(?:[,)]|$))/g);
        const named = one ? [one] : [...paths].map((x) => x[1]);
        if (c) add(c, mod, strict, named);
      } else if ((m = t.match(/^draw\s*\(?\s*["':]([\w/]+)/))) {
        const dir = f.match(/^(.*?config\/)/)?.[1] || "config/";
        const g = `${dir}routes/${m[1]}.rb`;
        if (fileSet.has(g)) at(g);
      }
      if (opens) stack.push({ indent, mod, ctrl, strict });
    }
    return out;
  }
  const isRoutes = (f, text) => /(?:^|\/)config\/routes(\.rb|\/)/.test(f) || /\.routes\.(?:draw|append|prepend)\b/.test(text);
  const routeCache = new Map(); // file -> { text, out }: the summary and the arrows both read a routes file
  const routesOf = (f, text) => { const hit = routeCache.get(f); if (hit?.text === text) return hit.out; const out = routes(f, text); routeCache.set(f, { text, out }); return out; };
  let routedTo = null; // controller file -> the actions that any routes file gives it
  const routed = () => {
    if (!routedTo) { routedTo = new Map(); for (const f of rbFiles) if (isRoutes(f, src.get(f))) for (const [g, acts] of routesOf(f, src.get(f))) routedTo.set(g, new Set([...(routedTo.get(g) || []), ...acts])); }
    return routedTo;
  };

  // ActiveRecord: a class is a model when its superclass chain reaches ActiveRecord::Base (ApplicationRecord counts
  // even when the app does not declare it).
  const AR = /^(::)?ActiveRecord::Base$/;
  const isModel = (full, seen = new Set()) => {
    if (!full || seen.has(full)) return false; seen.add(full);
    const c = classes.get(full); if (!c) return false;
    if (c.sup && AR.test(c.sup)) return true;
    const s = supOf(full);
    if (s) return isModel(s, seen) || (s === "ApplicationRecord");
    return !!c.sup && /^(::)?ApplicationRecord$/.test(c.sup);
  };
  const isAbstract = (full) => !!classes.get(full)?.abstract;
  const serializer = (full, seen = new Set()) => {
    if (!full || seen.has(full)) return false; seen.add(full);
    const c = classes.get(full);
    return /(?:Serializer|Resource)$/.test(full) || /(?:Serializer|Resource)$/.test(c?.sup || "") || serializer(supOf(full), seen);
  };
  const dbOf = (full, seen = new Set()) => { if (!full || seen.has(full)) return null; seen.add(full); const c = classes.get(full); return c?.db || dbOf(supOf(full), seen); };
  // An engine's isolate_namespace gives its models the table prefix "<engine name>_".
  for (const c of classes.values()) {
    if (!c.isolate) continue;
    const ns = resolveName(c.isolate.name, c.isolate.nest, null)?.name || c.isolate.name.replace(/^::/, "");
    const nc = classes.get(ns) || classes.set(ns, { full: ns, kind: "module", files: [], assocs: [] }).get(ns);
    if (nc.prefix === undefined) nc.prefix = (c.engineName || inf.underscore(ns).replace(/\//g, "_")).replace(/-/g, "_") + "_";
  }
  const tableName = (full, seen = new Set()) => {
    if (seen.has(full)) return null; seen.add(full);
    const c = classes.get(full); if (!c) return null;
    if (c.tableName) return c.tableName;
    if (c.abstract) return null;
    const s = supOf(full);
    if (s && isModel(s) && !isAbstract(s) && s !== "ApplicationRecord") return tableName(s, seen); // single-table inheritance
    const parts = full.split("::"), base = inf.tableize(parts[parts.length - 1]);
    for (let k = parts.length - 1; k > 0; k--) {
      const outer = parts.slice(0, k).join("::"), oc = classes.get(outer);
      if (!oc) continue;
      if (k === parts.length - 1 && oc.kind === "class" && isModel(outer) && !isAbstract(outer)) { const t = tableName(outer, seen); if (t) return inf.singularize(t) + "_" + base; }
      if (oc.prefix !== undefined) return oc.prefix + base;
    }
    return base;
  };
  const modelClassesIn = (f) => [...classes.values()].filter((c) => c.kind === "class" && c.files.includes(f) && isModel(c.full));
  // A model's table names: its own, then fallbacks with the namespace in front ("Blog::Post" -> blog_posts), for
  // prefixes the code sets in ways this reader misses.
  const modelNames = (full) => {
    const t = tableName(full); if (!t) return [];
    const parts = full.split("::"), alts = [];
    if (parts.length > 1 && !classes.get(full)?.tableName) for (let k = parts.length - 1; k > 0; k--) alts.push(inf.underscore(parts.slice(0, k).join("::")).replace(/\//g, "_") + "_" + inf.tableize(parts[parts.length - 1]));
    return [t, ...alts.filter((x) => x !== t)];
  };
  // The models: [{ file, tables: [name, fallbacks…], db, assocs: [{ cls, column }], habtm: [{ join, ends }] }]
  const models = () => {
    const out = [];
    for (const [full, c] of classes) {
      if (c.kind !== "class" || !isModel(full) || isAbstract(full)) continue;
      const ts = modelNames(full); if (!ts.length) continue;
      const file = definers(full)[0] || c.files[0];
      // has_and_belongs_to_many: a join table between the two tables (join_table:, else joinName: the two names in
      // order, with a shared prefix said once: "blog_posts" + "blog_tags" -> "blog_posts_tags")
      const habtm = c.assocs.filter((a) => a.macro === "has_and_belongs_to_many").map((a) => {
        const hit = assocResolve(a.className || inf.camelize(inf.singularize(a.name)), a, null);
        if (!hit || !isModel(hit.name)) return null;
        const t1 = tableName(full), t2 = tableName(hit.name); if (!t1 || !t2) return null;
        const join = a.joinTable || joinName(t1, t2);
        const fkOf = (cls) => inf.underscore(cls.split("::").pop()) + "_id"; // ActiveRecord's foreign_key
        return { join, ends: [{ cls: full, column: a.fk || fkOf(full) }, { cls: hit.name, column: a.assocFk || fkOf(hit.name) }] };
      }).filter(Boolean);
      out.push({ file, tables: ts, db: dbOf(full) || "primary", habtm, assocs: c.assocs.map((a) => {
        if (a.poly || a.through || (a.macro !== "belongs_to")) return null;
        const cls = a.className || inf.camelize(a.name);
        const hit = assocResolve(cls, a, null);
        return hit && isModel(hit.name) ? { cls: hit.name, column: a.fk || a.name + "_id" } : null;
      }).filter(Boolean) });
    }
    return out;
  };
  const maps = new Map(); // model file -> its tables, set by modelTables
  let known = new Map(); // all the tables, set by modelTables
  // A table name in SQL text: the primary database's table, else the only database that has one by that name. The
  // index waits for the first call, when build.mjs has added every table.
  let keysByName = null;
  const lookup = (name) => {
    if (!keysByName) { keysByName = new Map(); for (const t of known.values()) (keysByName.get(t.name) || keysByName.set(t.name, []).get(t.name)).push(t.key); }
    return known.has(name) ? name : keysByName.get(name)?.length === 1 ? keysByName.get(name)[0] : null;
  };
  // the public methods of the file's own class (and a concern's ClassMethods), without those of a class inside it
  const ownDefs = (f, p) => { const c = constOf(f), ds = c ? p.decls.filter((d) => d.full === c || d.full === c + "::ClassMethods").flatMap((d) => d.defs) : p.defs; return [...new Set(ds)].filter((d) => d !== "initialize"); };
  const stock = new Set(); // files whose summary is a line from conventions
  let subclasses = null, mixins = null; // class -> the classes it is the superclass of; module -> who includes it
  const BASE = /(?:^|::)(?:Application[A-Z]|(?:Abstract|Base)(?:[A-Z]\w*)?$)|Base$/; // ApplicationJob, Admin::BaseController, Jobs::Base
  const list = (xs) => (xs.length > 7 ? [...xs.slice(0, 6), "…"] : xs).join(", "); // seven: all of a resource's actions
  // When the app runs a job: the class: and schedule: / cron: / every: keys of config/recurring.yml (Solid Queue),
  // config/schedule.yml (sidekiq-cron) and config/sidekiq.yml (sidekiq-scheduler). class -> "every 5 minutes"
  const scheduled = new Map();
  const schedules = (root) => {
    if (scheduled.has(root)) return scheduled.get(root);
    const out = new Map(); scheduled.set(root, out);
    for (const y of ["recurring", "schedule", "sidekiq"]) {
      let text; try { text = fs.readFileSync(path.join(repo, root, "config", y + ".yml"), "utf8"); } catch { continue; }
      const ls = text.split("\n").filter((l) => /^\s*[^\s#]/.test(l)), ind = (l) => l.match(/^\s*/)[0].length;
      ls.forEach((l, i) => {
        const cls = (l.match(/^\s*:?class:\s*["']?(?:::)?([A-Z][\w:]*)/) || [])[1]; if (!cls || out.has(cls)) return;
        let a = i, b = i; while (a > 0 && ind(ls[a - 1]) >= ind(l)) a--; while (b + 1 < ls.length && ind(ls[b + 1]) >= ind(l)) b++; // the same entry
        const m = ls.slice(a, b + 1).join("\n").match(/^\s*:?(schedule|cron|every):\s*\[?\s*(?:"([^"\n]+)"|'([^'\n]+)'|([^"'\s#][^#\n]*))/m);
        if (m) out.set(cls, m[1] === "every" ? `every ${m[2] || m[3] || m[4].trim()}` : cronText((m[2] || m[3] || m[4]).trim()));
      });
    }
    return out;
  };
  // what a controller, mailer, policy, job or channel does
  const classLine = (f, text, p, defs, kind, cls) => {
    const acts = defs.filter((d) => !/[?!]$/.test(d));
    if (/_controller\.rb$/.test(f)) { // its own actions, then those a route gives it and an app superclass defines
      const theirs = new Set(supersOf(cls).flatMap((q) => q.defs)), more = [...(routed().get(f) || [])].filter((a) => theirs.has(a) && !acts.includes(a));
      if (acts.length || more.length) return `Actions: ${list([...acts, ...more])}`;
    }
    if (kind === "mailers" && acts.length) return `Emails: ${list(acts)}`;
    if (/_policy\.rb$/.test(f)) { const q = defs.filter((d) => /\?$/.test(d)); if (q.length) return `Allows: ${list(q)}`; }
    if (/^(?:jobs|sidekiq|workers)$/.test(kind) && /\bdef\s+perform\b/.test(text)) {
      const queue = p.bare.match(/\b(?:queue_as\s*\(?|queue:)\s*[:"'](\w+)/); // not a block or a constant
      const what = jobCall(p.code), when = cls && schedules(appRoot(f)).get(cls);
      return `Background job${queue ? ` on the ${queue[1]} queue` : ""}${what ? ` that calls ${what}` : ""}${when ? `; runs ${when}` : ""}`;
    }
    if (kind === "channels") {
      const id = p.bare.match(/^\s*identified_by\s+(.+)$/m);
      if (id) return `Connection identified by ${id[1].replace(/:/g, "").trim()}`;
      const streams = [...p.bare.matchAll(/\bstream_(for|from)\s*\(?\s*(@?\w+)/g)].map((m) => m[2].replace(/^@/, ""));
      const strs = [...text.matchAll(/\bstream_from\s*\(?\s*["']([^"'#]*)/g)].map((m) => m[1] + "…");
      const what = [...new Set([...streams.filter((x) => !/^stream_from$/.test(x)), ...strs])], a = acts.filter((d) => !/^(?:un)?subscribed$/.test(d));
      if (what.length || a.length) return [what.length && `Streams ${list(what)}`, a.length && `actions: ${list(a)}`].filter(Boolean).join("; ").replace(/^a/, "A");
    }
    return "";
  };
  const FORMAT_WORD = { "": "", html: "", json: "JSON ", turbo_stream: "Turbo Stream ", text: "Text ", xml: "XML ", rss: "RSS ", atom: "Atom ", csv: "CSV ", js: "JavaScript " };
  // what a template is: a component's, a partial, a layout, an action's page or email
  const templateLine = (f, v) => {
    const name = v.parts[v.parts.length - 1], dir = v.parts.slice(0, -1).join("/"), words = name.replace(/^_/, "").replace(/_/g, " "), human = words[0]?.toUpperCase() + words.slice(1);
    if (!/(?:^|\/)app\/views\//.test(f)) { const c = constOf(f.replace(/\.[^/]*$/, ".rb")) || constOf(f.replace(/(\/[^/]+)\/[^/]+$/, "$1.rb")); return c ? `Template for ${c}` : ""; }
    if (name.startsWith("_")) return inf.singularize(dir.split("/").pop()) === words.replace(/ /g, "_") ? `Partial for one ${words}` : `${human} partial in ${dir}`;
    if (dir === "layouts") return `${human} layout`;
    if (!dir) return "";
    const fmt = v.format.slice(1).split(/[.+]/)[0], word = FORMAT_WORD[fmt] ?? fmt.toUpperCase() + " ", as = (x) => (word ? word + x.toLowerCase() : x);
    // an action only when the controller or mailer, an app superclass or a route has it: others render default/empty
    const acts = (g) => { const p = parse(g, src.get(g)); return [...p.defs, ...supersOf(p.decls.find((d) => d.kind === "class")?.full).flatMap((q) => q.defs), ...(routed().get(g) || [])]; };
    const of = (gs) => sameRoot(f, gs).some((g) => acts(g).includes(name));
    if (of([...(controllers.get(dir) || []), ...(byClass.get(dir) || [])])) return `${as("Template")} for ${dir}#${name}`;
    const mailer = rbFiles.filter((g) => g.endsWith(`/mailers/${dir}.rb`) || g === `mailers/${dir}.rb`);
    return of(mailer) ? `${as("Email")} for ${constOf(sameRoot(f, mailer)[0])}#${name}` : `${as("Template")} ${dir}/${name}`;
  };
  // A line for files that have no comment, from Rails conventions: a model's table, a schema's tables, the routes'
  // controllers, a base class's subclasses, the actions of a controller or mailer, a policy's questions, a job's
  // queue, work and schedule, a channel's streams, a helper's or concern's methods, rake tasks, and what a template is.
  const fallback = (f, text, modelTable) => {
    if (modelTable) return `Model for the ${modelTable} table`;
    const p = parse(f, text), defs = ownDefs(f, p), acts = defs.filter((d) => !/[?!]$/.test(d)), kind = (f.match(/(?:^|\/)app\/(\w+)\//) || [])[1];
    const own = [...known.values()].filter((t) => t.file === f);
    if (own.length && /(?:^|\/)db\/(?:\w+_)?schema\.rb$/.test(f)) return `Schema of ${own[0].db && own[0].db !== "primary" ? `the ${own[0].db} database: ` : ""}${own.length} table${own.length === 1 ? "" : "s"}`;
    if (isRoutes(f, text)) {
      const n = [...routesOf(f, text).keys()].filter((g) => /(?:^|\/)app\/controllers\//.test(g)).length;
      if (n) return `Routes to ${n} controller${n === 1 ? "" : "s"}`;
    }
    const cls = constOf(f);
    if (!cls || classes.get(cls)?.kind === "class") {
      if (!subclasses) { subclasses = new Map(); for (const c of classes.keys()) { const s_ = supOf(c); if (s_) (subclasses.get(s_) || subclasses.set(s_, []).get(s_)).push(c); } }
      const subs = subclasses.get(cls) || [], n = subs.length, one = inf.singularize(kind || ""), [a, b] = one === (kind || "") ? ["class", "classes"] : [one, kind];
      const all = `${n} ${n === 1 ? a : b}`;
      // A base class by its name, or a controller that no route reaches: its public methods are helpers, not actions.
      if (n && (BASE.test(cls) || isAbstract(cls) || (/_controller\.rb$/.test(f) && routed().size && !routed().has(f)))) return `Base class for ${all}`;
      const line = classLine(f, text, p, defs, kind, cls);
      if (line) return line + (n ? `; base of ${all}` : "");
      if (n) return n > 2 ? `Base class for ${all}` : `Parent of ${subs.join(" and ")}`;
    }
    if (kind === "helpers" && acts.length) return `Helpers: ${list(acts)}`;
    if (cls && (/\bextend\s+ActiveSupport::Concern\b/.test(text) || /\/concerns\//.test(f))) {
      if (!mixins) {
        mixins = new Map();
        for (const g of rbFiles) {
          const q = parse(g, src.get(g)), ls = q.bare.split("\n");
          for (const r of q.refs) if (r.nest[0] && /^\s*(?:include|extend|prepend)\b/.test(ls[r.line - 1] || "")) { const hit = resolveName(r.name, r.nest, null); if (hit) (mixins.get(hit.name) || mixins.set(hit.name, new Set()).get(hit.name)).add(r.nest[0]); }
        }
      }
      const by = [...(mixins.get(cls) || [])];
      const to = by.length > 4 ? `${by.slice(0, 3).join(", ")} and ${by.length - 3} more` : by.join(", ");
      // the methods go last: build.mjs ends a summary at the first "! "
      if (by.length || defs.length) return !by.length ? `Concern: ${list(defs)}` : defs.length ? `Adds to ${to}: ${list(defs)}` : `Included in ${to}`;
    }
    if (f.endsWith(".rake")) { // namespaces by indent: "posts:rebuild"
      const ns = [], tasks = [];
      for (const l of p.bare.split("\n")) {
        if (!l.trim()) continue;
        const ind = l.match(/^\s*/)[0].length; while (ns.length && ns[ns.length - 1].ind >= ind) ns.pop();
        const m = l.match(/^\s*(namespace|task)\s*\(?\s*(?::(\w+)|["']([\w:]+)["']|(\w+):)/);
        if (m && m[1] === "namespace") ns.push({ ind, name: m[2] || m[3] || m[4] }); else if (m) tasks.push([...ns.map((x) => x.name), m[2] || m[3] || m[4]].join(":"));
      }
      if (tasks.length) return `Tasks: ${list(tasks)}`;
    }
    return viewOf(f) ? templateLine(f, viewOf(f)) : "";
  };
  // Tables named in SQL: only in strings and heredocs that read as SQL (SELECT … FROM, INSERT INTO, UPDATE … SET,
  // DELETE FROM, JOIN … ON), so English text ("update contacts") does not count.
  const sqlTables = (f, text) => {
    const p = parse(f, text), out = new Set();
    for (const [a, b] of p.segs) {
      const s = p.ruby.slice(a, b);
      if (s.length < 10 || !SQLISH.test(s)) continue;
      for (const m of s.matchAll(/\b(?:from|join|into|update|table|using)\s+(?:only\s+)?(["`]?)(?:(\w+)["`]?\.["`]?)?(\w+)/gi)) {
        const [, quote, schema, name] = m;
        if (!schema) { const k = lookup(name); if (k) out.add(k); continue; }
        if (quote === "`") continue; // `dataset.table` names another database (BigQuery, MySQL), not a schema
        // a Postgres schema: schema.rb keeps "schema.table" as the name; a SQL dump gives the table its schema
        const whole = lookup(`${schema}.${name}`), k = whole && known.get(whole)?.name === `${schema}.${name}` ? whole : lookup(name);
        if (k && (k === whole || /^public$/i.test(schema) || known.get(k)?.schema === schema)) out.add(k);
      }
    }
    return out;
  };

  // Box names. A class file under app/ or lib/ goes by the constant it declares for its path, as Zeitwerk loads it
  // (app/models/admin/user.rb is Admin::User). A collapsed folder such as app/jobs/scheduled/ can sit between, and an
  // inflection the app sets can join words (ips.rb is IPs). A template goes by its view path without format and
  // handler (posts/show, posts/_form, layouts/application).
  const constOf = (f) => {
    if (!f.endsWith(".rb") || !src.has(f) || !/(?:^|\/)(?:app|lib)\//.test(f)) return null;
    const flat = (x) => x.toLowerCase().replace(/_/g, ""), s = flat(stem(f)).split("/");
    let best = null, most = 0;
    for (const d of parse(f, src.get(f)).decls) {
      const u = flat(d.full).split("::");
      let k = 0; while (k < u.length && u[u.length - 1 - k] === s[s.length - 1 - k]) k++;
      if (k > most) { best = d.full; most = k; }
    }
    return best;
  };
  const viewOf = (f) => { // ["posts", "show"] and ".html" for app/views/posts/show.html.erb
    const m = ((rails || RUBY_EXTS.includes(path.extname(f))) && !f.endsWith(".rb") && f.match(/(?:^|\/)app\/views\/(.+)$/)) || f.match(/(?:^|\/)app\/[^/]+\/(.+\.(?:erb|haml|slim))$/);
    if (!m) return null;
    const parts = m[1].split("/"), last = parts.pop(), base = last.replace(/\..*$/, "");
    return { parts: [...parts, base], format: last.slice(base.length).replace(/\.[^.]*$/, "") };
  };
  // Within a group, as build.mjs does for paths, the namespace or view folder that all share is left out. So is a
  // module that most share: one controller in the group does not keep "Blog::" on all the others. A class stays
  // (Import::Row beside Import). A long name goes by its last two parts. A name that says little alone (Engine, Base)
  // keeps the part before it. Names that clash reach further up, and templates take their format (posts/show.html,
  // posts/show.json). Two files that declare one constant (User in app/models/ and in an engine) keep their full
  // paths, as build.mjs does for any name that still clashes. A file that only reopens a class of Ruby, Rails or a gem
  // goes by its path (ext/string).
  const PLAIN = /^(?:Engine|Railtie|Plugin|Base|Version|VERSION|Application|Connection|Channel|Error|Configuration|Config)$/;
  const reopens = (f, c) => CORE.has(c) || (ownedByGem(c.split("::")[0]) && !definers(c).includes(f));
  const names = (list) => {
    const box = (f, p, sep, more, keep) => ({ f, p, sep, more, keep, from: 0 }), name = (x) => x.p.slice(x.from).join(x.sep);
    const cs = list.map((f) => [f, constOf(f)]).filter(([f, c]) => c && !reopens(f, c)).map(([f, c]) => box(f, c.split("::"), "::", "", 1));
    const vs = list.map((f) => [f, viewOf(f)]).filter(([, v]) => v).map(([f, v]) => box(f, v.parts, "/", v.format, 2));
    for (const all of [cs, vs]) for (let k = 0, at = all; at.length; k++) { // one more part at a time, while enough names have it
      const n = new Map(); for (const x of at) if (x.p.length > k + x.keep) n.set(x.p[k], (n.get(x.p[k]) || 0) + 1);
      const [part, c] = [...n].sort((a, b) => b[1] - a[1])[0] || [];
      at = at.filter((x) => x.p.length > k + x.keep && x.p[k] === part);
      if (c !== all.length && !(all === cs && c * 2 > all.length && classes.get(at[0].p.slice(0, k + 1).join("::"))?.kind !== "class")) break;
      for (const x of at) x.from = k + 1;
    }
    const boxes = [...cs, ...vs];
    for (const x of boxes) {
      const n = x.p.length - x.from;
      if (n > 4 || (n > 2 && name(x).length > 32)) x.from = x.p.length - 2;
      if (x.from === x.p.length - 1 && x.from && PLAIN.test(name(x))) x.from--;
    }
    for (let again = true; again; ) { // one constant or view in two files: no part tells them apart
      again = false;
      const same = new Map(); for (const x of boxes) (same.get(name(x)) || same.set(name(x), []).get(name(x))).push(x);
      for (const l of same.values()) if (new Set(l.map((x) => x.p.join(x.sep))).size > 1) for (const x of l) if (x.from) { x.from--; again = true; }
    }
    const count = new Map(); for (const x of boxes) count.set(name(x), (count.get(name(x)) || 0) + 1);
    return new Map(boxes.map((x) => [x.f, count.get(name(x)) > 1 ? name(x) + x.more : name(x)]));
  };

  // Arrows from one Ruby file: one rule for each convention, in this order. Each rule gets { f, p, text, link,
  // external }: the file, its parse, its text, link(file, label, force) and the names of outside code. A file keeps
  // the first label a rule gives it; a forced label (a job it enqueues, a policy it asks) replaces an earlier one.
  const CONTROLLERISH = /(?:^|\/)app\/(?:controllers|mailers)\//;
  // constants, resolved as Ruby does; a name that no file declares is outside code (Aws, Aws::S3, Aws::S3::Client). A
  // call (Blog.client) goes to the file that defines the method, also when the app adds it to a gem's module.
  const constantLinks = ({ f, p, link, external }) => {
    const seen = new Set();
    for (const r of p.refs) {
      const full = r.call && (resolveName(r.name, r.nest, null)?.name || r.name.replace(/^::/, ""));
      const defined = full && ownMethods.get(`${full}.${r.call}`);
      const k = r.name + "|" + r.nest.join(",") + "|" + (r.not || "") + "|" + (defined ? r.call : "");
      if (seen.has(k)) continue; seen.add(k);
      if (defined && !defined.includes(f)) sameRoot(f, defined).forEach((g) => link(g));
      const hit = resolve(r.name, r.nest, f, r.not);
      // when only another app defines the method, the class of this app still gets its arrow
      if (hit && defined && (sameRoot(f, defined, true).length || !sameRoot(f, hit.files, true).length)) continue;
      if (hit) hit.files.forEach((g) => link(g));
      else { const parts = r.name.replace(/^::/, "").split("::"); for (let k = 1; k <= parts.length; k++) external.add(parts.slice(0, k).join("::")); }
    }
  };
  // jobs it enqueues: Foo.perform_later, Foo.perform_async
  const jobLinks = ({ f, p, link }) => { for (const q of p.enqueues) resolve(q.name, q.nest, f)?.files.forEach((g) => link(g, "enqueues", true)); };
  // mailers it sends from. The deliver_later can be on another line, or on a variable; a preview only builds the email.
  const mailerLinks = ({ f, p, link }) => { if (/\bdeliver(?:_all)?_(?:later|now)\b/.test(p.bare)) for (const q of p.mails) resolve(q.name, q.nest, f)?.files.forEach((g) => link(g, "emails", true)); };
  // views and components it renders by class: render Card.new(…)
  const componentLinks = ({ f, p, link }) => { for (const q of p.renderConsts) resolve(q.name, q.nest, f)?.files.forEach((g) => link(g, "renders", true)); };
  // Pundit: authorize / policy_scope / policy name a model (or a symbol); a bare record means the controller's own.
  // Views and helpers ask policy(…) and policy_scope(…).
  const policyLinks = ({ f, p, link }) => {
    const controllerish = CONTROLLERISH.test(f), viewish = p.tpl || /(?:^|\/)app\/(?:views|helpers|components)\//.test(f);
    if (!(controllerish || viewish) || !/\b(?:authorize|policy_scope|policy)\b/.test(p.bare)) return;
    const ns = p.decls[0]?.nest || [], own = p.decls.find((d) => d.kind === "class")?.full || "";
    const wants = new Map(); // key -> the names to try, first hit wins
    const base = own.replace(/Controller$/, "").split("::"), resource = inf.singularize(base.pop() || "");
    const inNs = (leaf, ns_) => [...ns_.map((_, k) => [...ns_.slice(0, ns_.length - k), leaf].join("::")), leaf].map((x) => x + "Policy");
    const verb = controllerish ? "authorize|policy_scope|policy" : "policy_scope|policy";
    for (const m of p.bare.matchAll(new RegExp(`(?<!def\\s+)\\b(?:${verb})\\b\\s*\\(?\\s*(?:\\[([^\\]]*?),\\s*)?(?::(\\w+)|((?:::)?[A-Z][\\w:]*)|@?([a-z_]\\w*(?:&?\\.[a-z_]\\w*)*))([^\\n]*)`, "g"))) {
      const [, arr, sym, cls, rec, rest] = m;
      const pc = rest.match(/\bpolicy_class:\s*((?:::)?[A-Z][\w:]*)/); // policy_class: Admin::PostPolicy
      if (pc) { wants.set("pc:" + pc[1], [pc[1]]); continue; }
      const ns_ = arr ? [...arr.matchAll(/:(\w+)/g)].map((x) => inf.camelize(x[1])) : [];   // [:admin, x] -> Admin::XPolicy
      if (sym) wants.set("s:" + sym, arr ? inNs(inf.camelize(sym), ns_).slice(0, 1) : [inf.camelize(sym) + "Policy"]);
      else if (cls) wants.set("c:" + cls, [(ns_.length ? ns_.join("::") + "::" : "") + cls + "Policy"]);
      else if (rec) { // a record: its variable names its class (@post -> PostPolicy); else the controller's resource
        // a chain is the records of its last part that names a model: @project.tasks.open -> Task
        const chain = rec.split(/&?\./).map((x) => inf.camelize(inf.singularize(x.replace(/^current_/, ""))));
        const leaf = chain.slice(1).reverse().find((c) => isModel(resolve(c, [own, ...ns].filter(Boolean), null)?.name)) || chain[0];
        const tries = ns_.length ? inNs(leaf, ns_).slice(0, 1) : inNs(leaf, base);
        if (resource) tries.push(...inNs(resource, base));
        wants.set("r:" + rec + ns_.join(), tries);
      }
    }
    for (const list of wants.values()) for (const nm of list) {
      const hit = resolveName(nm, [own, ...ns].filter(Boolean), f);
      if (hit) { hit.files.forEach((g) => link(g, "authorizes", true)); break; }
    }
  };
  // Models reached through an association, outside the models: @post.comments, current_user.posts. The receiver's
  // name gives its model (post -> Post), and the call links only when that model declares the association.
  const chainLinks = ({ f, p, link }) => {
    if (/(?:^|\/)app\/models\//.test(f) || !(p.tpl || /(?:^|\/)app\//.test(f))) return;
    const nest = [p.decls.find((d) => d.kind === "class")?.full, ...(p.decls[0]?.nest || [])].filter(Boolean), seen = new Set();
    for (const m of p.code.matchAll(/(?<![\w@$])@?([a-z_]\w*)(?=\s*&?\.\s*([a-z_]\w*)\b(?![?!]))/g)) {
      if (seen.has(m[1] + "." + m[2])) continue; seen.add(m[1] + "." + m[2]);
      const owner = resolve(inf.camelize(m[1].replace(/^current_/, "")), nest, null)?.name;
      const a = isModel(owner) && assocsOf(owner).find((x) => x.name === m[2]);
      if (a && !a.poly) assocResolve(assocClass(a), a, f)?.files.forEach((g) => link(g));
    }
  };
  // associations; a serializer's has_one :post (ActiveModel::Serializer, JSONAPI::Serializer, a Graphiti resource)
  // names no model
  const associationLinks = ({ f, p, link }) => {
    for (const a of p.assocs) if (!a.poly && !serializer(a.nest[0])) assocResolve(assocClass(a), a, f)?.files.forEach((g) => link(g));
  };
  // The app's own validators, which a model names by key: validates :link, safe_url: true is SafeUrlValidator. The keys
  // of Rails (presence, length) find no class of the app.
  const validatorLinks = ({ f, p, link }) => {
    const d = p.decls.find((x) => x.kind === "class") || p.decls[0], nest = d ? [d.full, ...d.nest] : [];
    for (const m of p.code.matchAll(/^[ \t]*validates!?(?=[ \t(])((?:[^\n]*[,({[\\][ \t]*\n)*[^\n]*)/gm))
      for (const [, key] of m[1].matchAll(/(?<![\w:])([a-z]\w*):(?!:)/g)) resolve(inf.camelize(key) + "Validator", nest, f)?.files.forEach((g) => link(g));
  };
  // require_relative from the file's folder; require from the repo root or a lib/ folder, else a gem
  const requireLinks = ({ f, p, link, external }) => {
    for (const r of p.requires) {
      if (r.rel) { const base = path.posix.normalize(path.posix.join(path.posix.dirname(f), r.path)); link([base, base + ".rb"].find((x) => fileSet.has(x))); continue; }
      const hits = [r.path + ".rb", r.path].filter((x) => fileSet.has(x)).concat(libIndex.get(r.path.replace(/\.rb$/, "")) || []);
      if (hits.length) sameRoot(f, hits).slice(0, 1).forEach((g) => link(g)); else { external.add(r.path.split("/")[0]); external.add(r.path); }
    }
  };
  // Views it renders: render "x", partial: "x", layout "x", render @post. A view renders the partials of its own
  // format (show.html.erb takes _post.html.erb, not _post.json.jbuilder); a turbo_stream or js view takes html when
  // there is none, as Rails does. Other files only when formats: or Turbo says which.
  const renderLinks = ({ f, p, link }) => {
    const dir = viewDirOf(f), controllerLike = CONTROLLERISH.test(f);
    const viewFormat = p.tpl || /\.(?:jbuilder|builder)$/.test(f) ? fmtOf(f) : null;
    const inFormat = (hs, fmt = viewFormat) => {
      if (!fmt) return hs;
      const kept = [fmt, ...(fmt === "turbo_stream" || fmt === "js" ? ["html"] : [])].map((x) => hs.filter((g) => !fmtOf(g) || fmtOf(g) === x)).find((l) => l.length);
      return kept || hs;
    };
    // a partial named without its folder: take it if only one exists
    const onlyPartial = (name) => { const only = partials.get("_" + name); return only && only.size === 1 ? viewHit(f, [...only][0]) : []; };
    for (const r of p.renders) {
      if (r.kind === "model") { // the model's own partial: Blog::Post -> blog/posts/_post
        for (const c of modelClassesIn(f)) inFormat(viewHit(f, `${inf.pluralize(inf.underscore(c.full))}/_${inf.underscore(c.full.split("::").pop())}`), "html").forEach((g) => link(g, "renders"));
        continue;
      }
      if (!r.name) continue;
      const parts = r.name.split("/"), last = parts.pop();
      if (r.kind === "dynamicLayout") continue;
      if (r.kind === "record") { // posts/_post, first in the namespace of the view (admin/posts/_post), as Rails does
        const sing = inf.singularize(r.name), key = `${inf.pluralize(sing)}/_${sing}`;
        const ns = (dir || "").split("/").slice(0, -1);
        const keys = ns.map((_, k) => ns.slice(0, ns.length - k).join("/") + "/" + key).concat(key);
        inFormat(keys.map((k) => viewHit(f, k)).find((hs) => hs.length) || onlyPartial(sing), r.fmt).forEach((g) => link(g, "renders"));
        continue;
      }
      // a layout: in a controller or mailer, a file in app/views/layouts; in a view or helper, a partial that wraps a block
      const layout = r.kind === "layout" || r.kind === "classLayout";
      if (layout && (controllerLike || r.kind === "classLayout")) { viewHit(f, `layouts/${r.name}`).forEach((g) => link(g, "renders")); continue; }
      const folders = parts.length ? [parts.join("/")] : [dir, controllerLike ? null : "application"].filter(Boolean);
      const keys = folders.flatMap((b) => (r.kind === "partial" || layout ? [`${b}/_${last}`] : r.kind === "action" || r.kind === "template" ? [`${b}/${last}`] : [`${b}/_${last}`, `${b}/${last}`]));
      if (layout) keys.push(`layouts/${r.name}`);
      let hit = keys.map((k) => viewHit(f, k)).find((hs) => hs.length);
      if (!hit && !parts.length && r.kind !== "action" && r.kind !== "template") hit = onlyPartial(last);
      inFormat(hit || [], r.fmt).forEach((g) => link(g, "renders"));
    }
  };
  // the parsed files of a controller's or mailer's app superclasses, nearest first
  const supersOf = (cls) => {
    const out = [];
    for (let s = cls && supOf(cls), seen = new Set(); s && !seen.has(s); s = supOf(s)) { seen.add(s); for (const g of definers(s)) if (CONTROLLERISH.test(g)) out.push(parse(g, src.get(g))); }
    return out;
  };
  // A controller's or mailer's action templates and layout. Actions of app superclasses count too: an inherited
  // action renders from this controller's folder.
  const actionLinks = ({ f, p, link }) => {
    const dir = viewDirOf(f);
    if (!CONTROLLERISH.test(f) || !dir) return;
    const acts = new Set(p.defs), cls = p.decls.find((d) => d.kind === "class")?.full;
    for (const q of supersOf(cls)) { q.defs.forEach((d) => acts.add(d)); q.renders.forEach((r) => r.kind === "action" && acts.add(r.name)); }
    for (const d of acts) viewHit(f, `${dir}/${d}`).forEach((g) => link(g, "renders"));
    const deflt = /(?:^|\/)app\/controllers\/application_controller\.rb$/.test(f) ? "application" : /(?:^|\/)app\/mailers\/application_mailer\.rb$/.test(f) ? "mailer" : dir;
    // only a fixed class-level layout replaces the default; "layout :method" can still pick the default
    if (!p.renders.some((r) => r.kind === "classLayout")) viewHit(f, `layouts/${deflt}`).forEach((g) => link(g, "renders"));
    if (p.renders.some((r) => r.kind === "dynamicLayout")) for (const m of p.ruby.matchAll(/["']([\w/]+)["']/g)) viewHit(f, `layouts/${m[1]}`).forEach((g) => link(g, "renders"));
  };
  // a component's template and Stimulus controller beside it
  const sidecarLinks = ({ f, link }) => {
    if (!f.endsWith(".rb")) return;
    for (const g of sidecars.get(stem(f)) || []) link(g, "renders");
    for (const g of stimulusBeside.get(stem(f)) || []) link(g, "stimulus");
  };
  // The scripts a layout loads: javascript_importmap_tags (the entry "application" by default) and
  // javascript_import_module_tag through the importmap. javascript_include_tag "a" is app/javascript/a.* (jsbundling)
  // or app/assets/javascripts/a.js (Sprockets).
  const scriptLinks = ({ f, p, link }) => {
    for (const m of (p.tpl ? p.ruby : p.bare).matchAll(/\bjavascript_(importmap_tags|import_module_tag|include_tag)\b\s*\(?\s*((?:["'][^"'\n]+["']\s*,\s*)*["'][^"'\n]+["'](?!\s*(?::|=>)))?/g)) {
      const names = m[2] ? [...m[2].matchAll(/["']([^"']+)["']/g)].map((x) => x[1]) : m[1] === "importmap_tags" ? ["application"] : [];
      for (const n of names) {
        if (m[1] !== "include_tag") { link(importmapFile(f, n), "loads"); continue; }
        const base = appRoot(f) + "app/", hit = ["javascript/", "assets/javascripts/"].flatMap((d) => ["", ".js", ".ts", ".jsx", ".tsx", ".mjs"].map((x) => base + d + n + x)).find((x) => fileSet.has(x));
        link(hit, "loads");
      }
    }
  };
  // Action Cable channels a view subscribes to: turbo_stream_from @room, channel: ChatChannel
  const channelLinks = ({ p, link }) => {
    for (const m of (p.tpl ? p.ruby : p.bare).matchAll(/\bturbo_stream_from\b[^\n]*?\bchannel:\s*(?:["']([\w:]+)["']|((?:::)?[A-Z][\w:]*))/g)) for (const g of channelFiles(m[1] ?? m[2])) link(g, "subscribes", true);
  };
  // View helpers that a view, a helper (bare name) or other code (helpers.x, view_context.x) calls. A name links to
  // the one file that defines it. Not a local variable, a method of the same file, or a one-word name with no "(".
  const helperFile = (f, name) => { const l = helperIndex.get(name) || [], one = l.length === 1 ? l : sameRoot(f, l, true); return one.length === 1 ? one[0] : null; };
  const helperLinks = ({ f, p, text, link }) => {
    if (!helperIndex.size) return;
    const names = new Set([...p.code.matchAll(/\b(?:helpers|view_context)\s*&?\.\s*([a-z_]\w*[?!]?)/g)].map((m) => m[1]));
    if (p.tpl || /\.(?:jbuilder|builder)$/.test(f) || /(?:^|\/)app\/helpers\//.test(f)) {
      const mine = new Set([...p.code.matchAll(/\bdef\s+(?:self\.)?([a-z_]\w*[?!]?)/g)].map((m) => m[1]));
      const ids = (s) => [...s.matchAll(/(?:^|,)\s*[*&]{0,2}([a-z_]\w*)/g)].map((m) => m[1]);
      for (const m of p.code.matchAll(/(?<![\w@$.:])([a-z_]\w*)\s*(?:\|\||&&|[-+*\/%]|<<|>>)?=(?![=~>])/g)) mine.add(m[1]); // a = …
      for (const m of p.code.matchAll(/\|([^|\n]*)\|/g)) ids(m[1]).forEach((x) => mine.add(x));                   // |a, b|
      for (const m of p.code.matchAll(/\bdef\s+[\w.]+[?!]?\s*\(([^)]*)\)/g)) ids(m[1]).forEach((x) => mine.add(x)); // def x(a, b:)
      for (const m of text.matchAll(/\blocals:\s*\(([^)]*)\)/g)) ids(m[1]).forEach((x) => mine.add(x));             // strict locals
      for (const m of p.code.matchAll(/(?<![\w@$:]|(?<!\.)\.|&\.|def\s+)([a-z_]\w*[?!]?)(?![\w:]|\s*=[^=~>])(\()?/g))
        if (!mine.has(m[1]) && (m[2] || /[_?!]/.test(m[1]))) names.add(m[1]);
    }
    for (const nm of names) if (!VIEW_HELPERS.has(nm)) link(helperFile(f, nm), "helpers");
  };
  // Stimulus controllers named in markup and view code: data-controller="a b", data: { controller: "a" },
  // data_controller:, "data-controller" =>, data[:controller] =, and any controller: "a" that names a Stimulus
  // controller. A value can be Ruby (Slim's data-controller=[…], tokens("a", x), x ? "a" : "b"). Then each string in
  // it counts, and so do the strings that a local or CONSTANT in it is set to, or that a helper method in it holds.
  const stimulusLinks = ({ f, p, text, link }) => {
    if (!stimulus.size || !(p.tpl || /(?:^|\/)app\/(views|components|helpers)\//.test(f))) return;
    const src_ = p.tpl ? text : p.bare, names = [], sets = new Map();
    const strings = (s) => [...s.replace(/(?:[!=]==?|=~)\s*(?:"[^"]*"|'[^']*')/g, "").matchAll(STR)].map((q) => q[1] ?? q[2]); // not x == "a"
    const helperStrings = (name) => { // the strings between "def name" and its "end"
      const g = VIEW_HELPERS.has(name) ? null : helperFile(f, name), ls = g ? parse(g, src.get(g)).bare.split("\n") : [];
      const a = ls.findIndex((l) => (l.match(/^\s*def\s+(\w+[?!]?)/) || [])[1] === name); if (a < 0) return [];
      const ind = ls[a].match(/^\s*/)[0].length, oneLine = /\bend\s*$|def\s+[\w?!]+\s*(?:\([^)]*\))?\s*=/.test(ls[a]);
      const z = oneLine ? a : ls.findIndex((l, k) => k > a && l.search(/\S/) === ind && /^\s*end\b/.test(l));
      return strings(ls.slice(a, z + 1).join("\n"));
    };
    // [ \t], not \s: a template is blank lines here outside its Ruby, and \s would read all of them again from each line
    for (const m of (p.tpl ? p.ruby : p.bare).matchAll(/^[ \t]*([A-Za-z_]\w*)[ \t]*(?:\|\|)?=(?![=~>])([^\n]*)/gm)) (sets.get(m[1]) || sets.set(m[1], []).get(m[1])).push(...strings(m[2])); // two methods can use one name
    const words = (s, d = 0) => names.push(...s.replace(/#\{([^}]*)\}|<%=?([\s\S]*?)%>/g, (_, a, b) => { ruby(a ?? b, d + 1); return " "; }).trim().split(/\s+/));
    const ruby = (s, d = 0) => {
      if (d > 3) return; // x = "#{y}", y = "#{x}"
      for (const [w, dot] of s.replace(STR, " ").matchAll(/(?<=([.:@]?))\b\w+/g)) for (const x of sets.get(w) || (dot ? [] : helperStrings(w))) words(x, d + 1);
      for (const x of strings(s)) words(x, d);
    };
    for (const m of src_.matchAll(/(?<![\w-])data-controller\s*=(?![=~>])\s*|(?:(?<![\w-])(?:data[_-])?controller:(?!:)|:(?:data_)?controller\s*=>|["'](?:data[_-])?controller["']\s*(?::|=>)|\[\s*(?::(?:data_)?controller|["'](?:data[_-])?controller["'])\s*\]\s*(?:\|\|)?=(?![=~>]))\s*/g)) {
      const i = m.index + m[0].length, q = src_[i];
      if (!/^data-controller\s*=/.test(m[0])) { // to the end of the hash entry; "controller:" alone is the local of that name
        const v = src_.slice(i, exprEnd(src_, i, ",\n")).split("%>")[0];
        ruby(v.trim() ? v : "controller");
      }
      else if (q === '"' || q === "'") { // an HTML value, with <%= %> or #{} in it
        let k = i + 1;
        const erb = (j) => { const z = src_.indexOf("%>", j); return z < 0 ? src_.length : z + 2; };
        while (k < src_.length && src_[k] !== q) k = src_.startsWith("<%", k) ? erb(k) : src_.startsWith("#{", k) ? exprEnd(src_, k + 2, "") + 1 : k + 1;
        words(src_.slice(i + 1, k));
      } else if (/\.(slim|haml)$/.test(f)) ruby(src_.slice(i, exprEnd(src_, i, " \t\n"))); // Slim and HAML: Ruby
      else words((src_.slice(i).match(/^[\w-]+/) || [""])[0]);
    }
    for (const nm of new Set(names)) for (const g of stimulus.get(nm) || []) link(g, "stimulus");
  };
  // routes -> controllers, and the route files that config/routes.rb draws
  const routeLinks = ({ f, text, link }) => { if (isRoutes(f, text)) for (const [g] of routesOf(f, text)) link(g, "routes"); };
  const RULES = [constantLinks, jobLinks, mailerLinks, componentLinks, policyLinks, chainLinks, associationLinks, validatorLinks, requireLinks, renderLinks,
    actionLinks, sidecarLinks, scriptLinks, channelLinks, helperLinks, stimulusLinks, routeLinks];

  return {
    names,
    boilerplate: (s) => rails && STOCK.test(s),
    imports(f, raw) {
      const text = lf(raw);
      const local = new Set(), external = new Set(), labels = new Map();
      const link = (g, label, force) => { if (g && g !== f && fileSet.has(g)) { local.add(g); if (label && (force || !labels.has(g))) labels.set(g, label); } };
      const x = { f, p: parse(f, text), text, link, external };
      for (const rule of RULES) rule(x);
      return { local: [...local], external: [...external], labels };
    },
    // The db/ files for the tables stage, in a Rails repo. dbWalk picks what the walk reads from a db/ folder that the
    // model excludes: the schema dumps and the migrations. dbFile gives { db } for a .rb or .sql file in a db/ folder
    // (db is the <name> of db/<name>_structure.sql), else null.
    dbWalk(rel) {
      const m = rails && rel.match(/^((?:.+\/)?)db(?:\/(?:\w+_)?(?:schema\.rb|structure\.sql|migrate(?:\/\d+_\w+\.rb)?))?$/);
      return !!m && (!m[1] || roots.has(m[1])); // db/ at the top, or of an app in a folder
    },
    dbFile: (rel) => (rails && /(^|\/)db\/.+\.(rb|sql)$/.test(rel) ? { db: (rel.match(/(?:^|\/)db\/(\w+)_structure\.sql$/) || [])[1] } : null),
    // Tables: schema dumps for each database (db/schema.rb is "primary", db/<name>_schema.rb is <name>), annotate
    // blocks in the code, and the migrations of each database that has no dump. `dbFiles` are the .rb and .sql files
    // in db/ folders (build.mjs reads the .sql ones). A table's refs are table names in its own database, as a schema
    // dump gives them.
    tables(dbFiles) {
      const out = [], migrations = [], dumped = new Set();
      for (const f of dbFiles) {
        let m;
        if ((m = f.match(/(?:^|\/)db\/(?:(\w+)_)?structure\.sql$/))) dumped.add(m[1] || "primary");
        else if ((m = f.match(/(?:^|\/)db\/(?:(\w+)_)?schema\.rb$/))) {
          let text; try { text = readText(repo, f); } catch { continue; }
          if (/ActiveRecord::Schema/.test(text)) { out.push(...schemaTables(f, text, m[1] || "primary", inf)); dumped.add(m[1] || "primary"); }
        } // db/<name>_migrate, and db/post_migrate (migrations to run after a deploy) in the primary database
        else if ((m = f.match(/(?:^|\/)db\/(?:(?!post_)(\w+?)_)?(?:post_)?migrate\/(\d+)_\w+\.rb$/))) migrations.push({ f, db: m[1] || "primary", ts: m[2] });
      }
      // annotate without "Database name:" belongs to the file's model's database; in a spec or factory, to the
      // database of the model that has that table
      let dbOfTable;
      for (const f of rbFiles) {
        const text = src.get(f); if (!text.includes("Schema Information")) continue;
        const model = modelClassesIn(f)[0];
        if (!model && !dbOfTable) { dbOfTable = new Map(); for (const m of models()) for (const t of m.tables) if (!dbOfTable.has(t)) dbOfTable.set(t, m.db); }
        out.push(...annotateTables(f, text).map((t) => ({ ...t, db: t.db || (model ? dbOf(model.full) : dbOfTable.get(t.name)) || "primary" })));
      }
      const todo = migrations.filter((x) => !dumped.has(x.db)).sort((a, b) => a.ts.localeCompare(b.ts) || a.f.localeCompare(b.f));
      const list = todo.map((x) => { try { return { ...x, text: readText(repo, x.f) }; } catch { return null; } }).filter(Boolean);
      out.push(...replayMigrations(list, inf).map((t) => ({ ...t, migrated: true })));
      return out;
    },
    // Each ActiveRecord model's table, among all the tables (key -> { key, name, db, columns }). Returns the foreign
    // keys that belongs_to and has_and_belongs_to_many add, which a schema without constraints leaves out, as table
    // parts whose refs are table keys. Call it before tableLinks and summary.
    modelTables(tables) {
      known = tables;
      const byName = new Map([...tables.values()].map((t) => [`${t.db || "primary"}|${t.name}`, t]));
      // the first of the names that has a table, in the given database, else in the primary one
      const find = (db, names) => { for (const nm of names) { const t = byName.get(`${db}|${nm}`) || byName.get(`primary|${nm}`); if (t) return t; } return null; };
      const out = [];
      const fk = (t, column, to) => { // a self-reference (belongs_to :parent, class_name: "Category") marks its column "→ self", with no arrow
        if (!to) return;
        const c = t.columns.find((x) => x.n === column);
        if (c && !c.k && to === t) c.t = "→ self";
        out.push({ name: t.name, db: t.db, columns: c ? [{ ...c, k: "fk" }] : [], refs: to === t ? [] : [to.key] });
      };
      const tableOf = (cls) => find(dbOf(cls) || "primary", modelNames(cls));
      for (const m of models()) {
        const t = find(m.db, m.tables); if (!t) continue;
        (maps.get(m.file) || maps.set(m.file, []).get(m.file)).push(t);
        for (const a of m.assocs) fk(t, a.column, tableOf(a.cls));
        for (const h of m.habtm) { const j = find(m.db, [h.join]); if (j) for (const e of h.ends) fk(j, e.column, tableOf(e.cls)); } // a join table points at both tables
      }
      return out;
    },
    // Code -> table: [key, label] for a model's own table ("maps"), for the Active Storage and Action Text tables that
    // keep its files and rich text ("stores"), and for tables named in SQL ("SQL").
    tableLinks(f, raw) {
      const text = lf(raw), bare = TEMPLATE.test(f) ? "" : parse(f, text).bare;
      const stores = FRAMEWORK_TABLES.filter(([re]) => re.test(bare)).map(([, t]) => lookup(t)).filter(Boolean);
      return [...(maps.get(f) || []).map((t) => [t.key, "maps"]), ...stores.map((k) => [k, "stores"]), ...[...sqlTables(f, text)].map((k) => [k, "SQL"])];
    },
    // A bare JS import that config/importmap.rb names: its file, "" when the file is not scanned, else undefined.
    jsModule: importmapFile,
    // The Action Cable channels a JS file subscribes to: file -> "subscribes".
    jsLinks(f, text) {
      const out = new Map();
      for (const m of text.matchAll(/\bsubscriptions\.create\(\s*["']([\w:]+)["']|(?<![\w$])["']?channel["']?\s*:\s*["']([\w:]+)["']/g)) for (const g of channelFiles(m[1] ?? m[2])) out.set(g, "subscribes");
      return out;
    },
    // A file's summary: its doc comment, else a line from Rails conventions. build.mjs applies its shared rules.
    summary(f, raw, skip) {
      const text = lf(raw), comment = rubyComment(f, text, skip); if (comment) return comment;
      stock.add(f);
      return fallback(f, text, (maps.get(f) || []).map((t) => t.name).join(", "));
    },
    // Is the summary only a line from conventions? It says what the file is, not why, so a note can still replace it.
    stockLine: (f) => stock.has(f),
  };
}
const FRAMEWORK_TABLES = [[/^[ \t]*has_(?:one|many)_attached\b/m, "active_storage_attachments"], [/^[ \t]*has_rich_text\b/m, "action_text_rich_texts"]];
// A one-line Ruby string. A "#" has one way to match, or a string that never closes takes 2^n steps for n "#{…}".
const STR = /"((?:\\.|#\{[^}\n]*\}|#(?!\{)|[^"\\\n#])*)"|'((?:\\.|[^'\\\n])*)'/g;
const SQLISH = /\bselect\b[\s\S]*?\bfrom\b|\binsert\s+into\b|\bupdate\s+["`]?[\w.]+["`]?\s+(?:(?:as\s+)?\w+\s+)?set\b|\bdelete\s+from\b|\bjoin\s+["`]?[\w.]+["`]?\s+(?:(?:as\s+)?\w+\s+)?on\b|^\s*(?:(?:left|right|inner|outer|cross|full)\s+)*join\b|\b(?:create|alter|drop|truncate)\s+table\b|\bwith\s+\w+\s+as\s*\(/i;

// Declarations worth keeping in an outline (for "Ask Claude" when a file is too big to send whole). A macro counts
// only as a call: not as a keyword argument (class:, scope:), a local variable (scope = x) or a receiver (scope.where).
// Templates keep their render, form, frame and Turbo Stream lines, jbuilder partials, and Stimulus controllers and actions.
export const RUBY_DECL = /^\s*(?:(?:class|module)\s+(?:::)?(?:[A-Z]|<<)|def\s|(?:attr_(?:reader|writer|accessor)|scope|has_many|has_one|belongs_to|has_and_belongs_to_many|validates?|(?:before|after|around)_\w+|include|extend|prepend|delegate|enum|resources?|namespace|mount|draw)\b(?!:|\s*(?:[-+*/|&]*=(?![=~>])|&?\.|[,)\]}?]|$))|[A-Z][A-Z0-9_]*\s*=(?![=~]))|^\s*(?:<%[=-]?|[-=~]|==|!=)\s*(?:render|form_with|form_for|turbo_frame_tag|turbo_stream_from|turbo_stream\.\w+)\b|^\s*json\.(?:partial!|array!)|(?<![\w.]):?partial(?::|\s*=>)\s*["']|\bdata-(?:controller|action)=/;
