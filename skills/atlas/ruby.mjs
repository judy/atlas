// Ruby and Rails for the Atlas builder.
//
// Ruby has few import lines: Rails (Zeitwerk) loads a class the first time code names it. So the arrows come from
// constant names, resolved the way Ruby does (the lexical nesting, then the superclass, then the top level), plus
// require/require_relative, ActiveRecord associations, routes -> controllers, controllers and components -> templates,
// template partials, and Stimulus controllers named in markup. Tables come from db/schema.rb (and <name>_schema.rb for
// other databases), annotate comments, or the migrations when there is nothing else; db/structure.sql goes through
// the SQL reader in build.mjs. Each ActiveRecord model is matched to its table.
import fs from "node:fs";
import path from "node:path";

export const RUBY_EXTS = [".rb", ".rake", ".jbuilder", ".builder", ".erb", ".haml", ".slim"];
const TEMPLATE = /\.(erb|haml|slim)$/;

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
  let dir = null;
  try { dir = fs.readdirSync(path.join(repo, "config", "initializers")); } catch {}
  for (const name of dir || []) {
    if (!name.endsWith(".rb")) continue;
    let text; try { text = fs.readFileSync(path.join(repo, "config", "initializers", name), "utf8"); } catch { continue; }
    if (!/inflections/.test(text)) continue;
    text = text.replace(/^\s*#[^\n]*$/gm, "");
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
// friends, regexps), so later regexps see only code. Code inside "#{…}" stays code. Returns three strings of the
// same length as the input, newlines kept: `code` (strings and comments blanked), `bare` (comments blanked) and
// `str` (only string contents), plus `segs`: the [start, end) of each string literal and heredoc body.
const KEYWORD_BEFORE_REGEX = /^(when|if|unless|elsif|while|until|and|or|not|return|then|in|do|case|yield|puts|p|print|raise|split|scan|match|gsub|sub|grep|index|slice|include|start_with|end_with|assert_match|to|expect)$/;
export function scanRuby(text) {
  const n = text.length, mask = new Uint8Array(n); // 0 code, 1 string, 2 comment
  const segs = [], pending = [];
  const mark = (a, b, v) => { for (let k = a; k < b && k < n; k++) if (text.charCodeAt(k) !== 10) mask[k] = v; };
  const eol = (k) => { const e = text.indexOf("\n", k); return e < 0 ? n : e; };
  const CLOSE = { "(": ")", "[": "]", "{": "}", "<": ">" };
  const prevSig = (k) => { let j = k - 1; while (j >= 0 && (text[j] === " " || text[j] === "\t")) j--; return j < 0 || text[j] === "\n" ? "" : text[j]; };
  const prevWord = (k) => { let j = k - 1; while (j >= 0 && (text[j] === " " || text[j] === "\t")) j--; if (text[j] === "?" || text[j] === "!") j--; const e = j + 1; while (j >= 0 && /\w/.test(text[j])) j--; return text.slice(j + 1, e); };
  let i = 0, lineStart = true;
  // "#{": the braces are string, the inside is code (it may hold strings of its own)
  const interpolate = () => { mark(i, i + 2, 1); i += 2; code("}"); };
  // a literal's body from i (just after the opening delimiter) up to `end` (an index) or the closing delimiter
  const body = (close, open, interp, end = -1) => {
    let d = 1;
    while (i < n && (end < 0 || i < end)) {
      const c = text[i];
      if (c === "\\") { mark(i, i + 2, 1); i += 2; continue; }
      if (interp && c === "#" && text[i + 1] === "{") { interpolate(); continue; }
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
  let code_ = "", bare = "", str = "";
  const CH = 1 << 15;
  for (let a = 0; a < n; a += CH) {
    let c1 = "", c2 = "", c3 = "";
    for (let k = a; k < Math.min(n, a + CH); k++) {
      const ch = text[k], m = mask[k];
      c1 += m ? (ch === "\n" ? "\n" : " ") : ch;
      c2 += m === 2 ? " " : ch;
      c3 += m === 1 || ch === "\n" ? ch : " ";
    }
    code_ += c1; bare += c2; str += c3;
  }
  return { code: code_, bare, str, segs };
}

// The Ruby inside a template, at the same line positions: <% … %> in ERB, "- …" and "= …" lines in HAML and Slim.
export function templateRuby(f, text) {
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
  // the next line. The text under a filter (:markdown, javascript:) is not Ruby, except under Slim's "ruby:".
  const slim = /\.slim$/.test(f);
  const lines = text.split("\n"), out = [];
  let cont = false, filter = -1, rubyFilter = false;
  for (const l of lines) {
    const indent = l.match(/^\s*/)[0].length;
    if (filter >= 0) {
      if (!l.trim() || indent > filter) { out.push(rubyFilter ? l : ""); continue; }
      filter = -1;
    }
    if (cont) { out.push(l); cont = /[,|]\s*$/.test(l) && !(slim && /\|\s*$/.test(l)); continue; }
    const fm = slim ? l.match(/^\s*(\w+):\s*$/) : l.match(/^\s*:(\w+)\s*$/);
    if (fm) { filter = indent; rubyFilter = fm[1] === "ruby"; out.push(""); continue; }
    // comments and text blocks: HAML "-#", Slim "/" and "/!", Slim "|" and "'" (their deeper lines are not Ruby)
    if (slim ? /^\s*(?:\/|\||')/.test(l) : /^\s*-#/.test(l)) { filter = indent; rubyFilter = false; out.push(""); continue; }
    const m = l.match(/^\s*(?:[-=~]|!=|&=|==)(?!#)\s?(.*)$/) || l.match(/^\s*[%.#][\w.#-]*(?:[({][^)}]*[)}])?[!&]?=\s?(.*)$/) ||
      (slim && l.match(/^\s*[a-z][\w-]*(?:[.#][\w-]+)*(?:\s+[\w:-]+=(?:"[^"]*"|'[^']*'|[^\s"'=]+))*\s*==?'?\s(.*)$/)); // Slim: tag.cls attr="x" = expr
    const hash = !slim && l.match(/^\s*%[\w.#-]*\{(.*)\}/); // HAML: %a{ href: path(Foo) }
    const attrs = slim && /^\s*[a-z][\w-]*(?:[.#][\w-]+)*\s+[\w:-]+=/.test(l) ? [...l.replace(/"[^"]*"|'[^']*'/g, '""').matchAll(/\s[\w:-]+=([^\s"'=][^\s]*)/g)].map((x) => x[1]) : []; // Slim: class=Theme.css
    const interp = [...l.matchAll(/#\{([^}]*)\}/g)].map((x) => x[1]).join("; ");
    const code = m ? m[1] : "";
    out.push([code, hash ? hash[1] : "", ...attrs, interp].filter(Boolean).join("; "));
    cont = !!code && /[,|]\s*$/.test(code) && !(slim && /\|\s*$/.test(code));
  }
  return out.join("\n");
}

// ---------------------------------------------------------------------------------------------------------------
// One file's structure: the classes and modules it declares (nesting read from indentation, as Ruby style always
// indents), the constants it names and where, associations, requires, renders, and model settings.
const DECL_RE = /^(\s*)(class|module)\s+(::)?([A-Z]\w*(?:::[A-Z]\w*)*)(?:\s*<\s*(::)?([A-Z][\w:]*))?/;
const CONST_ASSIGN = /^(\s*)(::)?([A-Z]\w*(?:::[A-Z]\w*)*)\s*(?:\|\|)?=(?![=~>])\s*(?:(Class|Module|Struct|Data)\s*\.\s*(?:new|define)\b(?:\s*\(\s*(::)?([A-Z][\w:]*))?)?/;
// a constant: not after a word, @, $, "::" or a method-call dot (a range's ".." is fine)
const REF_RE = /(?<![\w@$:])(?<!(?<!\.)\.)(::)?[A-Z]\w*(?:::[A-Z]\w*)*/g;
const ASSOC_RE = /^\s*(belongs_to|has_many|has_one|has_and_belongs_to_many)\b\s*\(?\s*:(\w+)(.*)$/;
const STRING_LINE = /\b(?:require|require_relative|require_dependency|autoload|load|belongs_to|has_many|has_one|has_and_belongs_to_many|table_name|(?:primary_)?abstract_class|connects_to|establish_connection|render|render_to_string|template|partial|table_name_prefix|layout|isolate_namespace|engine_name)\b/;
const snake = (s) => s.replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2").replace(/([a-z\d])([A-Z])/g, "$1_$2").toLowerCase();

export function parseRuby(f, text) {
  const tpl = TEMPLATE.test(f);
  const ruby = tpl ? templateRuby(f, text) : text;
  const { code, bare, str, segs } = scanRuby(ruby);
  const lines = code.split("\n"), bareLines = bare.split("\n");
  const decls = [], refs = [], assocs = [], requires = [], defs = [], renders = [], enqueues = [], renderConsts = [];
  const stack = [];      // { indent, full, frame }
  const singletons = []; // indents of open "class << self" blocks: their methods are not actions
  const frames = [];     // class/module frames, for model settings
  let priv = false;
  let value = -1; // the indent of a constant assignment whose value goes on over the next lines
  const base = f.replace(/^.*\//, "").replace(/\..*$/, "");
  const nest = () => stack.map((s) => s.full).reverse();
  const top = () => stack[stack.length - 1];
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
        const frame = { full, kind: d[2], sup, nest: nest(), file: f, line: li + 1, assocs: [], own: !!sup };
        decls.push(frame); frames.push(frame);
        if (sup) refs.push({ name: sup, nest: frame.nest, line: li + 1 });
        line = line.slice(0, d[1].length) + " ".repeat(d[0].length - d[1].length) + line.slice(d[0].length);
        if (/;\s*end\s*$/.test(line)) frame.own = true; else stack.push({ indent, full, frame });
        priv = false; declared = true;
      } else {
        const a = !tpl && line.match(CONST_ASSIGN);
        if (a && (a[4] || !stack.length || indent > top().indent)) {
          const parent = top();
          const full = a[2] || !parent || indent <= parent.indent ? a[3] : `${parent.full}::${a[3]}`;
          const frame = { full, kind: a[4] ? "class" : "const", sup: a[6] ? (a[5] ? "::" : "") + a[6] : null, nest: nest(), file: f, line: li + 1, assocs: [], own: true };
          decls.push(frame); if (a[4]) frames.push(frame);
          if (frame.sup) refs.push({ name: frame.sup, nest: frame.nest, line: li + 1 });
          // a constant gives its namespace code of its own, unless the file is that constant's file
          // (lib/workflows/published_trigger.rb holding only "module Workflows; PublishedTrigger = Data.define")
          const leaf = a[3].split("::").pop();
          if (parent && snake(leaf) !== base) parent.frame.own = true;
          line = line.slice(0, a[1].length) + " ".repeat(a[0].length - a[1].length) + line.slice(a[0].length);
          declared = true; value = indent;
        }
      }
    }
    const cur = top()?.frame;
    if (cur && !declared && !inValue) cur.own = true; // the frame has code of its own, not only nested classes
    if (/^\s*(private|protected)\s*$/.test(line)) priv = true;
    const dm = line.match(/^\s*def\s+(?!self\.)([a-z_]\w*[?!]?)(?![\w.])/);
    if (dm && !priv && !singletons.length) defs.push(dm[1]);
    const ns = nest();
    for (const m of line.matchAll(REF_RE)) {
      const after = line.slice(m.index + m[0].length, m.index + m[0].length + 2);
      if (after[0] === ":" && after[1] !== ":") continue; // a hash label (Country: x), not a constant
      refs.push({ name: m[0], nest: ns, line: li + 1 });
    }
    // jobs: Foo.perform_later / perform_async (a constant), Jobs.enqueue(:name) (a symbol: Jobs::Name)
    for (const m of line.matchAll(/((?:::)?[A-Z][\w:]*)(?:\.set\b\s*(?:\([^)]*\))?)?\.perform_(?:later|now|async|in|at|bulk)\b/g)) enqueues.push({ name: m[1], nest: ns });
    let eb = b; // "Jobs.enqueue(" with the job on the next lines (a formatter's wrap)
    for (let k = li + 1; k < Math.min(bareLines.length, li + 3) && /\.enqueue(?:_in|_at)?\s*\(\s*$|\.enqueue(?:_in|_at)?\s*\([^)]*,\s*$/.test(eb); k++) eb += " " + bareLines[k].trim();
    for (const m of eb.matchAll(/((?:::)?[A-Z][\w:]*)\.enqueue(?:_in|_at)?\s*\(?\s*(?:[^,():]+,\s*)?:(\w+)/g)) enqueues.push({ name: m[1], sym: m[2], nest: ns });
    // views and components rendered by class: render Posts::Show.new(…), render(Card.with_collection(…))
    for (const m of line.matchAll(/\brender\b\s*\(?\s*((?:::)?[A-Z][\w:]*)\s*(?:\.(?:new|with_collection)\b|\()/g)) renderConsts.push({ name: m[1], nest: ns });
    // ---- lines whose meaning is in their strings
    if (!STRING_LINE.test(b)) continue;
    const rq = b.match(/^\s*(require_relative|require|require_dependency|load)\s*\(?\s*["']([^"'#]+)["']/) || b.match(/\bautoload\s*\(?\s*:\w+\s*,\s*["']([^"'#]+)["']()/);
    if (rq) requires.push(rq[2] === "" ? { path: rq[1], rel: false } : { path: rq[2], rel: rq[1] === "require_relative" });
    const as = b.match(ASSOC_RE);
    if (as) {
      let opts = as[3];
      for (let k = li + 1; k < Math.min(bareLines.length, li + 8) && /[,(\\]\s*$|=>\s*$/.test(opts); k++) opts += " " + bareLines[k].trim(); // options on the next lines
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
    if (/\brender(?:_to_string)?\b/.test(b)) {
      let r = b.slice(b.search(/\brender(?:_to_string)?\b/));
      for (let k = li + 1; k < Math.min(bareLines.length, li + 7) && /[,(]\s*$/.test(r); k++) r += " " + bareLines[k].trim(); // options on the next lines
      r = r.replace(/\bdata:\s*\{[^{}]*\}/g, ""); // Stimulus data: { action: "click->x#y" } is not a render option
      for (const m of r.matchAll(/\brender(?:_to_string)?\b\s*\(?\s*(?:["']\/?([\w/.-]+)["']|:(\w+))/g)) renders.push({ kind: m[2] ? "action" : "", name: m[1] || m[2] });
      for (const m of r.matchAll(/(?<!\w):?(partial|template|layout|action):?\s*(?:=>\s*)?["':]\/?([\w/.-]+)/g)) renders.push({ kind: m[1], name: m[2] });
    }
  }
  return { decls, refs, assocs, requires, defs, renders, enqueues, renderConsts, frames, str, bare, segs, ruby, tpl };
}

// ---------------------------------------------------------------------------------------------------------------
// Summaries: the opening comment, past magic comments, annotate's schema block and requires; a doc comment just
// inside the first module/class line counts too. ERB <%# %>, HAML -# and Slim / comments for templates.
export function rubyComment(f, text) {
  if (TEMPLATE.test(f)) {
    const m = text.replace(/^\s*<%#\s*locals:[\s\S]*?%>\s*/, "").match(/^\s*(?:<%#([\s\S]*?)%>|((?:[ \t]*-#[^\n]*\n?)+)|((?:[ \t]*\/[^!\n][^\n]*\n?)+))/);
    if (!m) return "";
    return (m[1] || m[2] || m[3]).split("\n").map((l) => l.trim().replace(/^(-#|\/)\s?/, "")).join(" ").replace(/\s+/g, " ").trim();
  }
  // Comment blocks before the first statement. One that comes after a module/class line counts only when it sits
  // right above another module/class line (a doc comment); one inside a class body ("# Associations") does not.
  const blocks = []; let cur = null, sawDecl = false;
  const DECL = /^(module|class)\s+[A-Z]/;
  for (const raw of text.split("\n")) {
    const t = raw.trim();
    if (t.startsWith("#")) { if (!cur) blocks.push(cur = { lines: [], afterDecl: sawDecl, next: null }); cur.lines.push(t); continue; }
    if (cur) cur.next = t;
    cur = null;
    if (!t || /^(require(_relative|_dependency)?|load|autoload)\b/.test(t)) continue;
    if (DECL.test(t) && !/;\s*end\s*$/.test(t)) { sawDecl = true; continue; }
    break;
  }
  for (const bl of blocks) {
    if (bl.afterDecl && !DECL.test(bl.next || "")) continue;
    if (bl.lines.some((l) => /==\s*(Schema|Route)\s+(Information|Map)|^#\s*Table name:/.test(l))) continue;
    const ls = bl.lines.map((l) => l.replace(/^#+\s?/, "")).filter((l) => !/^(frozen_string_literal|typed|encoding|coding|warn_indent|shareable_constant_value|rubocop:|-\*-|!\/)/.test(l.trim()));
    if (!ls.join("").trim()) continue;
    // a note to developers is not a summary: TODO, FIXME, a bare link, "If you change this…", "based off https://…"
    const first = ls.find((l) => l.trim())?.trim() || "";
    if (/^(?:TODO|FIXME|HACK|XXX)\b|^https?:\/\/|^see\b|^if you\b|^(?:heavily\s+)?based (?:on|off)\s+https?:/i.test(first)) continue;
    const about = ls.find((l) => /^about:\s*\S/.test(l)); // a Discourse-style plugin header: "# name: …", "# about: …"
    if (about && ls.some((l) => /^name:\s/.test(l))) return about.replace(/^about:\s*/, "");
    // YARD tags (@param …) and their indented continuation lines are not the summary
    const kept = []; let inTag = false;
    for (const l of ls) { if (/^\s*@/.test(l)) { inTag = true; continue; } if (inTag && /^\s{2,}\S/.test(l)) continue; inTag = false; kept.push(l.replace(/:nodoc:/g, "")); }
    const out = kept.join(" ").replace(/\s+/g, " ").trim();
    if (out) return out;
  }
  return "";
}

// ---------------------------------------------------------------------------------------------------------------
// Tables from Ruby sources: ActiveRecord::Schema dumps, annotate comments, and migrations replayed in order.
const COL = /^\s*t\.(\w+)\s*\(?\s*["':](\w+)["']?(.*)$/;
function tableBlocks(text) { // create_table "x", opts do |t| … end (and change_table, for migrations)
  const out = [], lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(\s*)(create_table|change_table)\s*\(?\s*["':]([\w.]+)["']?(.*?)(?:\s+do\s*(?:\|\s*(\w+)\s*\|)?\s*)?$/);
    if (!m) continue;
    const body = [];
    if (/\bdo\b/.test(lines[i])) for (let j = i + 1; j < lines.length; j++) {
      const ind = lines[j].match(/^\s*/)[0].length;
      if (/^\s*end\b/.test(lines[j]) && ind <= m[1].length) { i = j; break; }
      body.push(lines[j]);
    }
    out.push({ kind: m[2], name: m[3], opts: m[4], body, line: i });
  }
  return out;
}
function colsOf(blockLines, inf) {
  const cols = [], refs = [];
  for (const l of blockLines) {
    if (/^\s*t\.timestamps\b/.test(l)) { cols.push({ n: "created_at", t: "datetime", k: "" }, { n: "updated_at", t: "datetime", k: "" }); continue; }
    const c = l.match(COL); if (!c) continue;
    let [, type, name, rest] = c;
    if (/^(index|check_constraint|exclusion_constraint|unique_constraint|remove|remove_index|remove_references|remove_timestamps|rename|change|change_default|change_null)$/.test(type)) continue;
    if (type === "column") type = (rest.match(/^\s*,\s*:(\w+)/) || [])[1] || "column";
    const arr = /array:\s*true/.test(rest) ? "[]" : "";
    if (type === "references" || type === "belongs_to") {
      const to = (rest.match(/to_table:\s*["':]([\w.]+)/) || [])[1] || inf.pluralize(name);
      const fk = /foreign_key:\s*(true|\{)/.test(rest);
      cols.push({ n: name + "_id", t: (rest.match(/type:\s*:(\w+)/) || [])[1] || "bigint", k: fk ? "fk" : "" });
      if (/polymorphic:\s*true/.test(rest)) cols.push({ n: name + "_type", t: "string", k: "" });
      if (fk) refs.push(to);
      continue;
    }
    if (type === "primary_key") { cols.push({ n: name, t: (rest.match(/^\s*,\s*:(\w+)/) || [])[1] || "bigint", k: "pk" }); continue; }
    cols.push({ n: name, t: type + arr, k: "" });
  }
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
export function schemaTables(f, text, db, inf) {
  const tables = [];
  for (const b of tableBlocks(text)) {
    if (b.kind !== "create_table") continue;
    const { cols, refs } = colsOf(b.body, inf);
    pkOf(b.opts, cols);
    tables.push({ name: b.name, columns: cols, refs, file: f, db });
  }
  for (const k of foreignKeys(text, inf)) {
    const t = tables.find((x) => x.name === k.from); if (!t) continue;
    t.refs.push(k.to);
    const c = t.columns.find((x) => x.n === k.column); if (c && c.k !== "pk") c.k = "fk";
  }
  return tables;
}
export function annotateTables(f, text) {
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
        refs.push(fk[2]); const c = cols.find((x) => x.n === fk[1]); if (c && c.k !== "pk") c.k = "fk";
      }
    }
    out.push({ name, columns: cols, refs, file: f, db, annotated: true });
  }
  return out;
}
export function replayMigrations(list, inf) { // [{ f, text, db }] in time order -> tables
  const t = new Map(); // key -> table
  const key = (db, n) => db + "|" + n;
  for (const { f, text, db } of list) {
    for (const b of tableBlocks(text)) {
      if (b.kind === "create_table") {
        const { cols, refs } = colsOf(b.body, inf); pkOf(b.opts, cols);
        t.set(key(db, b.name), { name: b.name, columns: cols, refs, file: f, db });
      } else {
        const tb = t.get(key(db, b.name)); if (!tb) continue;
        const { cols, refs } = colsOf(b.body, inf);
        for (const c of cols) if (!tb.columns.some((x) => x.n === c.n)) tb.columns.push(c);
        tb.refs.push(...refs);
        for (const l of b.body) {
          const rm = l.match(/^\s*t\.remove\s+(.*)$/); if (rm) for (const x of rm[1].matchAll(/["':](\w+)/g)) tb.columns = tb.columns.filter((c) => c.n !== x[1]);
          const rn = l.match(/^\s*t\.rename\s*\(?\s*["':](\w+)["']?\s*,\s*["':](\w+)/); if (rn) { const c = tb.columns.find((x) => x.n === rn[1]); if (c) c.n = rn[2]; }
        }
      }
    }
    for (const m of text.matchAll(/^\s*(drop_table|rename_table|add_column|remove_column|remove_columns|rename_column|add_reference|add_belongs_to|add_timestamps|remove_reference)\s*\(?\s*["':]([\w.]+)["']?\s*,?\s*([^\n]*)$/gm)) {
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
        const fk = /foreign_key:\s*(true|\{)/.test(rest);
        if (!tb.columns.some((c) => c.n === args[0] + "_id")) tb.columns.push({ n: args[0] + "_id", t: "bigint", k: fk ? "fk" : "" });
        if (fk) tb.refs.push((rest.match(/to_table:\s*["':]([\w.]+)/) || [])[1] || inf.pluralize(args[0]));
      }
      if (op === "remove_reference" && args[0]) tb.columns = tb.columns.filter((c) => c.n !== args[0] + "_id" && c.n !== args[0] + "_type");
    }
    for (const k of foreignKeys(text, inf)) {
      const tb = t.get(key(db, k.from)); if (!tb) continue;
      tb.refs.push(k.to); const c = tb.columns.find((x) => x.n === k.column); if (c && c.k !== "pk") c.k = "fk";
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
  "Rack Zeitwerk Bundler Gem").split(" "));
// Files that reopen other people's code: core_ext/, *_patch.rb, freedom_patches/, monkey_patches/… ("patch" as a whole
// word: dispatcher.rb is not one). Initializers are read with care (see definers).
const PATCHY = /(?:^|[/_])(?:patch|patches|monkey|monkey_?patch(?:es)?|core_ext)(?=[/_.]|$)/i;
const INITIALIZER = /(?:^|\/)config\/initializers\//;

// ---------------------------------------------------------------------------------------------------------------
// The Ruby side of a repo: an index of every declared constant, and per-file arrows.
export function makeRuby({ repo, files, src, isRuby, skip, exclude }) {
  const inf = makeInflector(repo);
  // the gems' own namespaces (Gemfile.lock: kaminari -> Kaminari, rack-attack -> Rack): an initializer that opens one patches it
  const gems = new Set();
  try {
    for (const m of fs.readFileSync(path.join(repo, "Gemfile.lock"), "utf8").matchAll(/^ {4}([\w.-]+) \(/gm))
      gems.add(m[1].split("-")[0].split("_").map((w) => w[0].toUpperCase() + w.slice(1)).join(""));
  } catch {}
  const parsed = new Map();
  const parse = (f, text) => {
    const hit = parsed.get(f);
    if (hit && hit.text === text) return hit.p;
    const p = parseRuby(f, text);
    if (src.get(f) === text) parsed.set(f, { text, p });
    return p;
  };
  const rbFiles = files.filter(isRuby);
  const fileSet = new Set(files);
  // Constants -> the files that declare them. A name opened in many files (a namespace module, a reopened class)
  // belongs to the file whose path spells it (Zeitwerk's rule), else to the files whose declaration has code of its
  // own (methods, constants, a superclass). A module opened only to wrap other classes claims nothing, and neither do
  // patches of Ruby, Rails or gem classes.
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
  const stem = (f) => f.replace(/\.[^/]*$/, "");
  const definersCache = new Map();
  const definers = (name) => {
    if (definersCache.has(name)) return definersCache.get(name);
    let out = [];
    if (!CORE.has(name)) {
      // in an initializer, a new constant (::DB = …, a class with a superclass, the app's own module) counts; a
      // namespace a gem owns (module Kaminari) is a patch
      const root = name.split("::")[0];
      const list = (declared.get(name) || []).filter((x) => !PATCHY.test(x.f) && (!INITIALIZER.test(x.f) || x.kind === "const" || x.sup || !gems.has(root)));
      const u = inf.underscore(name);
      const byPath = list.filter((x) => stem(x.f) === u || stem(x.f).endsWith("/" + u));
      out = [...new Set((byPath.length ? byPath : list.filter((x) => x.own)).map((x) => x.f))];
    }
    definersCache.set(name, out);
    return out;
  };
  // Ruby's lookup: each enclosing scope (innermost first), then the superclass chain of the innermost class, then
  // the top level. "::Foo" is top level only. A path that misses is retried without its last part (Foo::BAR).
  const supOf = (full) => { const c = classes.get(full); if (!c || !c.sup) return null; if (c.supFull === undefined) { c.supFull = null; c.supFull = resolveName(c.sup, c.supNest || [], null)?.name || null; } return c.supFull; };
  const resolveName = (ref, nest, self) => {
    if (ref.startsWith("::")) { const n = ref.slice(2), fs_ = definers(n); return fs_.length ? { name: n, files: fs_.filter((x) => x !== self) } : null; }
    const cands = [...nest.map((s) => `${s}::${ref}`)];
    const seen = new Set();
    for (let s = nest[0] ? supOf(nest[0]) : null; s && !seen.has(s); s = supOf(s)) { seen.add(s); cands.push(`${s}::${ref}`); }
    cands.push(ref);
    for (const c of cands) { const fs_ = definers(c); if (fs_.length) return { name: c, files: fs_.filter((x) => x !== self) }; }
    return null;
  };
  const resolve = (ref, nest, self) => {
    let r = ref;
    for (;;) {
      const hit = resolveName(r, nest, self);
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
  // Lookups for conventions.
  const libIndex = new Map(); // "foo/bar" -> [files under some lib/]
  for (const f of rbFiles) { const m = f.match(/(?:^|\/)lib\/(.+)\.rb$/); if (m) (libIndex.get(m[1]) || libIndex.set(m[1], []).get(m[1])).push(f); }
  // the app or engine a file belongs to: what is before app/, config/, lib/ or db/; else its own folder (plugin.rb)
  const appRoot = (f) => { const m = f.match(/^(.*?)(?:app|config|lib|db)\//); return m ? m[1] : f.includes("/") ? f.slice(0, f.lastIndexOf("/") + 1) : ""; };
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
  // Stimulus: app/javascript/controllers/admin/users_controller.js is "admin--users"; a controller kept beside the
  // views (app/views/ui/item_controller.js, loaded with eagerLoadControllersFrom("views")) is "ui--item".
  const stimulus = new Map(), stimulusBeside = new Map(); // name -> [js]; "app/views/ui/item" -> [js]
  for (const f of files) {
    const m = f.match(/(?:^|\/)controllers\/(.+?)[_-]controller\.(?:js|mjs|ts|jsx|tsx)$/) || f.match(/(?:^|\/)app\/(?:views|components)\/(.+?)[_-]controller\.(?:js|mjs|ts|jsx|tsx)$/);
    if (!m) continue;
    const k = m[1].replace(/_/g, "-").replace(/\//g, "--");
    (stimulus.get(k) || stimulus.set(k, []).get(k)).push(f);
    const s = f.replace(/[_-]controller\.\w+$/, "");
    (stimulusBeside.get(s) || stimulusBeside.set(s, []).get(s)).push(f);
  }
  const sidecars = new Map(); // "app/components/card_component" -> its templates (card_component.html.erb, card_component/card_component.html.erb)
  for (const g of files) if (TEMPLATE.test(g)) { const k = g.replace(/\.[^/]*$/, "").replace(/\.[^/]*$/, ""); const k2 = k.replace(/\/([^/]+)\/\1$/, "/$1"); for (const x of new Set([k, k2])) (sidecars.get(x) || sidecars.set(x, []).get(x)).push(g); }
  const viewDirOf = (f) => { // the views folder a controller, mailer or view file renders from
    let m = f.match(/(?:^|\/)app\/controllers\/(.+)_controller\.rb$/); if (m) return m[1];
    m = f.match(/(?:^|\/)app\/mailers\/(.+)\.rb$/); if (m) return m[1];
    m = f.match(/(?:^|\/)app\/views\/(.+)\/[^/]+$/); if (m) return m[1];
    return null;
  };
  const viewHit = (f, key) => { const l = views.get(key); return l ? sameRoot(f, l) : []; };

  // Routes: config/routes.rb, the files it draws, and any routes.draw/append/prepend block (an engine's routes, a
  // plugin's). An engine's block routes inside the engine's namespace (isolate_namespace), to its own controllers.
  const ROUTE_BLOCK = /(?:((?:::)?[A-Z][\w:]*Engine)|(?:::)?[A-Z][\w:]*::Application|Rails\.application)\.routes\.(?:draw|append|prepend)\b/;
  const BLOCK_HEAD = /^\s*(?:[\w:]+\.routes\.(?:draw|append|prepend)|Rails\.application\.routes\.(?:draw|append|prepend)|namespace|scope|resources|resource|controller|constraints|concern|member|collection|defaults|use_doorkeeper)\b/;
  // Controllers also by class name: app/controllers/public_controller.rb that declares Chat::PublicController is "chat/public"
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
  function routes(f, text) {
    const out = new Map();
    const add = (ctrl, mod, strict) => {
      const k = ctrl.startsWith("/") ? ctrl.slice(1) : [...mod, ctrl].filter(Boolean).join("/");
      const hits = [...new Set([...(controllers.get(k) || []), ...(byClass.get(k) || [])])];
      for (const g of sameRoot(f, hits, strict)) out.set(g, (out.get(g) || 0) + 1);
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
      else if ((m = t.match(/^(resources|resource)\s*\(?\s*((?:["':]\w+["']?\s*,?\s*)+)(.*)$/))) {
        const names = [...m[2].matchAll(/["':](\w+)/g)].map((x) => x[1]);
        const md = val(t, "module"), c = val(t, "controller");
        const onlyNone = /only:\s*(\[\s*\]|%i\[\s*\])/.test(t);
        for (const nm of names) {
          const cn = c || (m[1] === "resource" ? inf.pluralize(nm) : nm);
          if (!onlyNone) add(cn, md ? [...mod, md] : mod, strict);
          ctrl = cn;
        }
        if (md) mod = [...mod, md];
      } else if ((m = t.match(/^(get|post|put|patch|delete|match|root|options|head)\b(.*)$/))) {
        const to = (t.match(/\bto:\s*["']([\w/]+)#\w+["']/) || t.match(/=>\s*["']([\w/]+)#\w+["']/) || t.match(/^root\s*\(?\s*["']([\w/]+)#\w+["']/) || [])[1];
        const c = to || val(t, "controller") || ctrl;
        if (c) add(c, mod, strict);
      } else if ((m = t.match(/^draw\s*\(?\s*["':]([\w/]+)/))) {
        const dir = f.match(/^(.*?config\/)/)?.[1] || "config/";
        const g = `${dir}routes/${m[1]}.rb`;
        if (fileSet.has(g)) out.set(g, (out.get(g) || 0) + 1);
      }
      if (opens) stack.push({ indent, mod, ctrl, strict });
    }
    return out;
  }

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

  return {
    inflector: inf,
    parse,
    imports(f, text) {
      const p = parse(f, text);
      const local = new Set(), external = new Set(), labels = new Map();
      const link = (g, label) => { if (g && g !== f && fileSet.has(g)) { local.add(g); if (label && !labels.has(g)) labels.set(g, label); } };
      const seen = new Set();
      for (const r of p.refs) {
        const k = r.name + "|" + r.nest.join(",");
        if (seen.has(k)) continue; seen.add(k);
        const hit = resolve(r.name, r.nest, f);
        if (hit) hit.files.forEach((g) => link(g));
        else { const parts = r.name.replace(/^::/, "").split("::"); for (let k = 1; k <= parts.length; k++) external.add(parts.slice(0, k).join("::")); } // Aws, Aws::S3, Aws::S3::Client
      }
      for (const q of p.enqueues) {
        const hit = q.sym ? resolve(`${q.name}::${inf.camelize(q.sym)}`, q.nest, f) : resolve(q.name, q.nest, f);
        if (hit && (!q.sym || hit.name.endsWith("::" + inf.camelize(q.sym)))) hit.files.forEach((g) => { link(g); labels.set(g, "enqueues"); });
      }
      const controllerish = /(?:^|\/)app\/(controllers|mailers)\//.test(f);
      for (const q of p.renderConsts) { const hit = resolve(q.name, q.nest, f); if (hit) hit.files.forEach((g) => { link(g); labels.set(g, "renders"); }); }
      // Pundit: authorize / policy_scope / policy name a model (or a symbol); a bare record means the controller's own
      if (controllerish && /\b(?:authorize|policy_scope|policy)\b/.test(p.bare)) {
        const ns = p.decls[0]?.nest || [], own = p.decls.find((d) => d.kind === "class")?.full || "";
        const wants = new Map(); // key -> the names to try, first hit wins
        const base = own.replace(/Controller$/, "").split("::"), resource = inf.singularize(base.pop() || "");
        const inNs = (leaf, ns_) => [...ns_.map((_, k) => [...ns_.slice(0, ns_.length - k), leaf].join("::")), leaf].map((x) => x + "Policy");
        for (const m of p.bare.matchAll(/(?<!def\s+)\b(?:authorize|policy_scope|policy)\b\s*\(?\s*(?:\[([^\]]*?),\s*)?(?::(\w+)|((?:::)?[A-Z][\w:]*)|@?([a-z_]\w*))([^\n]*)/g)) {
          const [, arr, sym, cls, rec, rest] = m;
          const pc = rest.match(/\bpolicy_class:\s*((?:::)?[A-Z][\w:]*)/); // policy_class: Admin::PostPolicy
          if (pc) { wants.set("pc:" + pc[1], [pc[1]]); continue; }
          const ns_ = arr ? [...arr.matchAll(/:(\w+)/g)].map((x) => inf.camelize(x[1])) : [];   // [:admin, x] -> Admin::XPolicy
          if (sym) wants.set("s:" + sym, arr ? inNs(inf.camelize(sym), ns_).slice(0, 1) : [inf.camelize(sym) + "Policy"]);
          else if (cls) wants.set("c:" + cls, [(ns_.length ? ns_.join("::") + "::" : "") + cls + "Policy"]);
          else if (rec) { // a record: its variable names its class (@post -> PostPolicy); else the controller's resource
            const leaf = inf.camelize(inf.singularize(rec.replace(/^(?:current_|@)/, "")));
            const tries = ns_.length ? inNs(leaf, ns_).slice(0, 1) : inNs(leaf, base);
            if (resource) tries.push(...inNs(resource, base));
            wants.set("r:" + rec + ns_.join(), tries);
          }
        }
        for (const list of wants.values()) for (const nm of list) {
          const hit = resolveName(nm, [own, ...ns].filter(Boolean), f);
          if (hit) { hit.files.forEach((g) => { link(g); labels.set(g, "authorizes"); }); break; }
        }
      }
      for (const a of p.assocs) {
        if (a.poly) continue;
        const cls = a.className || inf.camelize(/^has_many$|^has_and_belongs_to_many$/.test(a.macro) ? inf.singularize(a.name) : a.name);
        const hit = assocResolve(cls, a, f); if (hit) hit.files.forEach((g) => link(g));
      }
      for (const r of p.requires) {
        if (r.rel) { const base = path.posix.normalize(path.posix.join(path.posix.dirname(f), r.path)); link([base, base + ".rb"].find((x) => fileSet.has(x))); continue; }
        const hits = [r.path + ".rb", r.path].filter((x) => fileSet.has(x)).concat(libIndex.get(r.path.replace(/\.rb$/, "")) || []);
        if (hits.length) sameRoot(f, hits).slice(0, 1).forEach((g) => link(g)); else { external.add(r.path.split("/")[0]); external.add(r.path); }
      }
      // views: explicit renders, layouts, the action templates of a controller or mailer, and component templates
      const dir = viewDirOf(f);
      const controllerLike = /(?:^|\/)app\/(controllers|mailers)\//.test(f);
      for (const r of p.renders) {
        if (!r.name) continue;
        const parts = r.name.split("/"), last = parts.pop();
        if (r.kind === "dynamicLayout") continue;
        if (r.kind === "layout" || r.kind === "classLayout") { viewHit(f, `layouts/${r.name}`).forEach((g) => link(g, "renders")); continue; }
        const folders = parts.length ? [parts.join("/")] : [dir, controllerLike ? null : "application"].filter(Boolean);
        const keys = folders.flatMap((b) => (r.kind === "partial" ? [`${b}/_${last}`] : r.kind === "action" || r.kind === "template" ? [`${b}/${last}`] : [`${b}/_${last}`, `${b}/${last}`]));
        let hit = keys.map((k) => viewHit(f, k)).find((hs) => hs.length);
        if (!hit && !parts.length && r.kind !== "action" && r.kind !== "template") { // a partial named without its folder: take it if only one exists
          const only = partials.get("_" + last);
          if (only && only.size === 1) hit = viewHit(f, [...only][0]);
        }
        (hit || []).forEach((g) => link(g, "renders"));
      }
      if (controllerLike && dir) {
        for (const d of p.defs) viewHit(f, `${dir}/${d}`).forEach((g) => link(g, "renders"));
        const deflt = /(?:^|\/)app\/controllers\/application_controller\.rb$/.test(f) ? "application" : /(?:^|\/)app\/mailers\/application_mailer\.rb$/.test(f) ? "mailer" : dir;
        // only a fixed class-level layout replaces the default; "layout :method" may still pick the default
        if (!p.renders.some((r) => r.kind === "classLayout")) viewHit(f, `layouts/${deflt}`).forEach((g) => link(g, "renders"));
        if (p.renders.some((r) => r.kind === "dynamicLayout")) for (const m of p.ruby.matchAll(/["']([\w/]+)["']/g)) viewHit(f, `layouts/${m[1]}`).forEach((g) => link(g, "renders"));
      }
      if (f.endsWith(".rb")) {
        for (const g of sidecars.get(stem(f)) || []) link(g, "renders");
        for (const g of stimulusBeside.get(stem(f)) || []) link(g, "stimulus");
      }
      // Stimulus controllers named in markup: data-controller="a b", data: { controller: "a" }, data_controller: "a",
      // and in view code any controller: "a" whose name is a Stimulus controller
      if (stimulus.size && (p.tpl || /(?:^|\/)app\/(views|components|helpers)\//.test(f))) {
        const src_ = p.tpl ? text : p.bare;
        const names = [...src_.matchAll(/data-controller\s*=\s*["']?\s*([\w\s-]+)/g)].flatMap((m) => m[1].trim().split(/\s+/));
        // controller: / :controller => / "controller" => / data_controller: / "data-controller" =>, then the value up to
        // the end of the hash entry: every string in it ("a b", tokens("a", x), x && "a") and every CONSTANT naming one
        const consts = new Map();
        for (const m of src_.matchAll(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*["']([\w\s-]+)["']/gm)) consts.set(m[1], m[2]);
        for (const m of src_.matchAll(/(?:(?<![\w-])(?:data[_-])?controller:|:(?:data_)?controller\s*=>|["'](?:data-)?controller["']\s*=>)\s*([^,}\]\n]*(?:\([^)]*\))?[^,}\]\n]*)/g)) {
          const v = m[1];
          for (const q of v.matchAll(/["']([^"']*)["']/g)) names.push(...q[1].replace(/#\{[^}]*\}/g, " ").trim().split(/\s+/));
          for (const c of v.matchAll(/\b[A-Z][A-Z0-9_]*\b/g)) if (consts.has(c[0])) names.push(...consts.get(c[0]).trim().split(/\s+/));
        }
        for (const nm of new Set(names)) for (const g of stimulus.get(nm) || []) link(g, "stimulus");
      }
      if (/(?:^|\/)config\/routes(\.rb|\/)/.test(f) || /\.routes\.(?:draw|append|prepend)\b/.test(text)) for (const [g] of routes(f, text)) link(g, "routes");
      return { local: [...local], external: [...external], labels };
    },
    // Tables: schema dumps for each database (db/schema.rb is "primary", db/<name>_schema.rb is <name>), annotate
    // blocks in the code, and the migrations when nothing else has a table.
    tables(sqlTables) {
      const out = [];
      const sources = [], migrations = [];
      const isRootDb = (rel) => rel === "db" || rel.startsWith("db/");
      (function walk(dir) {
        let ents; try { ents = fs.readdirSync(path.join(repo, dir), { withFileTypes: true }); } catch { return; }
        for (const e of ents) {
          const rel = dir ? `${dir}/${e.name}` : e.name;
          if (e.name.startsWith(".") || skip.includes(e.name)) continue;
          if (!isRootDb(rel) && exclude.some((r) => r.test(rel) || r.test(rel + "/"))) continue;
          if (e.isDirectory()) { if (rel.split("/").length < 8) walk(rel); continue; }
          let m;
          if ((m = rel.match(/(?:^|\/)db\/(?:(\w+)_)?schema\.rb$/))) sources.push({ f: rel, db: m[1] || "primary" });
          else if ((m = rel.match(/(?:^|\/)db\/(?:(\w+)_)?(?:post_)?migrate\/(\d+)_\w+\.rb$/))) migrations.push({ f: rel, db: m[1] || "primary", ts: m[2] });
        }
      })("");
      for (const s of sources) {
        let text; try { text = fs.readFileSync(path.join(repo, s.f), "utf8"); } catch { continue; }
        if (!/ActiveRecord::Schema/.test(text)) continue;
        out.push(...schemaTables(s.f, text, s.db, inf));
      }
      for (const f of rbFiles) {
        const text = src.get(f); if (!text.includes("Schema Information")) continue;
        const model = modelClassesIn(f)[0]; // annotate without "Database name:" belongs to the model's database
        out.push(...annotateTables(f, text).map((t) => ({ ...t, db: t.db || (model && dbOf(model.full)) || "primary" })));
      }
      if (!out.length && !sqlTables && migrations.length) {
        migrations.sort((a, b) => a.ts.localeCompare(b.ts) || a.f.localeCompare(b.f));
        const list = migrations.map((x) => { try { return { ...x, text: fs.readFileSync(path.join(repo, x.f), "utf8") }; } catch { return null; } }).filter(Boolean);
        out.push(...replayMigrations(list, inf).map((t) => ({ ...t, migrated: true })));
      }
      return out;
    },
    // Models and their tables: [{ file, cls, tables: [name, fallbacks…], db, assocs }]. A fallback puts the
    // namespace in front ("Chat::Thread" -> chat_threads), for prefixes the code sets in ways this reader misses.
    models() {
      const out = [];
      const names = (full) => {
        const t = tableName(full); if (!t) return [];
        const parts = full.split("::"), alts = [];
        if (parts.length > 1 && !classes.get(full)?.tableName) for (let k = parts.length - 1; k > 0; k--) alts.push(inf.underscore(parts.slice(0, k).join("::")).replace(/\//g, "_") + "_" + inf.tableize(parts[parts.length - 1]));
        return [t, ...alts.filter((x) => x !== t)];
      };
      for (const [full, c] of classes) {
        if (c.kind !== "class" || !isModel(full) || isAbstract(full)) continue;
        const ts = names(full); if (!ts.length) continue;
        const file = definers(full)[0] || c.files[0];
        // has_and_belongs_to_many: a join table between the two tables (join_table:, else the two names in order,
        // with a shared prefix said once: "chat_channels" + "chat_users" -> "chat_channels_users")
        const habtm = c.assocs.filter((a) => a.macro === "has_and_belongs_to_many").map((a) => {
          const hit = assocResolve(a.className || inf.camelize(inf.singularize(a.name)), a, null);
          if (!hit || !isModel(hit.name)) return null;
          const t1 = tableName(full), t2 = tableName(hit.name); if (!t1 || !t2) return null;
          const join = a.joinTable || [t1, t2].sort().join("\0").replace(/^(.*_)(.+)\0\1(.+)/, "$1$2_$3").replace("\0", "_");
          const fkOf = (cls) => inf.underscore(cls.split("::").pop()) + "_id"; // ActiveRecord's foreign_key
          return { join, ends: [{ cls: full, column: a.fk || fkOf(full) }, { cls: hit.name, column: a.assocFk || fkOf(hit.name) }] };
        }).filter(Boolean);
        out.push({ file, cls: full, tables: ts, db: dbOf(full) || "primary", habtm, assocs: c.assocs.map((a) => {
          if (a.poly || a.through || (a.macro !== "belongs_to")) return null;
          const cls = a.className || inf.camelize(a.name);
          const hit = assocResolve(cls, a, null);
          return hit && isModel(hit.name) ? { cls: hit.name, column: a.fk || a.name + "_id" } : null;
        }).filter(Boolean) });
      }
      return { list: out, tablesOf: (cls) => names(cls), dbOf: (cls) => dbOf(cls) || "primary" };
    },
    // A line for files that have no comment: a controller's actions, a model's table.
    fallback(f, text, modelTable) {
      if (modelTable) return `Model for the ${modelTable} table`;
      const list = (xs) => `${xs.slice(0, 6).join(", ")}${xs.length > 6 ? ", …" : ""}`;
      const defs = () => parse(f, text).defs;
      if (/_controller\.rb$/.test(f)) { const acts = defs().filter((d) => !/[?!]$/.test(d)); if (acts.length) return `Actions: ${list(acts)}`; }
      if (/(?:^|\/)app\/mailers\/.+\.rb$/.test(f)) { const acts = defs().filter((d) => !/[?!]$/.test(d)); if (acts.length) return `Emails: ${list(acts)}`; }
      if (/_policy\.rb$/.test(f)) { const q = defs().filter((d) => /\?$/.test(d)); if (q.length) return `Allows: ${list(q)}`; }
      if (/(?:^|\/)app\/(?:jobs|sidekiq|workers)\/.+\.rb$/.test(f) && /\bdef\s+(?:perform|execute)\b/.test(text)) {
        const every = text.match(/^\s*(?:every|daily)\s+([^\n#]+)/m), queue = text.match(/\b(?:queue_as|sidekiq_options\s+queue:|queue:)\s*:?["']?(\w+)/);
        return every ? `Scheduled job, runs ${every[0].trim().replace(/^every\s+/, "every ")}` : `Background job${queue ? ` on the ${queue[1]} queue` : ""}`;
      }
      return "";
    },
    // Tables named in SQL: only in strings and heredocs that read as SQL (SELECT … FROM, INSERT INTO, UPDATE … SET,
    // DELETE FROM, JOIN … ON), so English text ("update contacts") does not count. `lookup` turns a name into a table key.
    sqlTables(f, text, lookup) {
      const p = parse(f, text), out = new Set();
      for (const [a, b] of p.segs) {
        const s = p.ruby.slice(a, b);
        if (s.length < 10 || !SQLISH.test(s)) continue;
        for (const m of s.matchAll(/\b(?:from|join|into|update|table|using)\s+(?:only\s+)?(["`]?)(?:(\w+)["`]?\.["`]?)?(\w+)/gi)) {
          // `dataset.table` in backticks, or another schema than public, is not this app's database (BigQuery, MySQL)
          if (m[2] && (m[1] === "`" || !/^public$/i.test(m[2]))) continue;
          const k = lookup(m[3]); if (k) out.add(k);
        }
      }
      return out;
    },
  };
}
const SQLISH = /\bselect\b[\s\S]*?\bfrom\b|\binsert\s+into\b|\bupdate\s+["`]?[\w.]+["`]?\s+(?:(?:as\s+)?\w+\s+)?set\b|\bdelete\s+from\b|\bjoin\s+["`]?[\w.]+["`]?\s+(?:(?:as\s+)?\w+\s+)?on\b|^\s*(?:(?:left|right|inner|outer|cross|full)\s+)*join\b|\b(?:create|alter|drop|truncate)\s+table\b|\bwith\s+\w+\s+as\s*\(/i;

// Declarations worth keeping in an outline (for "Ask Claude" when a file is too big to send whole).
export const RUBY_DECL = /^\s*(class|module|def|attr_(reader|writer|accessor)|scope|has_many|has_one|belongs_to|has_and_belongs_to_many|validates?|(before|after|around)_\w+|include|extend|prepend|delegate|enum|resources?|namespace|mount|draw|[A-Z][A-Z0-9_]*\s*=)\b|^\s*<%=?\s*render\b/;
