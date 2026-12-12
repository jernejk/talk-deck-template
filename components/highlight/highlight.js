/* Opt-in syntax colouring for code you type into a slide.
   Put data-lang on a code block (figure.code, figure.diff, pre), or on any ancestor (a slide, <body>) to colour every
   block inside it: csharp (cs), sql, js (ts), json, sh, or auto (SQL, a shell command or JSON when it looks like one,
   else C#). data-lang="off" (or "none", in any case) opts a block out. Colours come from the --code-* tokens of the code theme (components/codetheme);
   data-code-theme="light" on a block, a slide or <html> picks the light set.
   Only bare text is coloured: an element with a class (a token span you wrote, a pin, a badge) and lines with class
   c or cm (a whole-line comment) are left exactly as they are. Tokens: .k keyword, .f call, .s string, .n number or
   parameter, .t type, .c comment.
   Standalone (a proto page in an iframe): load this file and call DeckHighlight.run(root) or DeckHighlight.html(text, lang). */
const KW = {
  csharp: "abstract as async await base bool break byte case catch char checked class const continue decimal default delegate do double dynamic else enum event explicit extern false finally fixed float for foreach goto if implicit in int interface internal is lock long namespace new not null object operator out override params private protected public readonly record ref return sbyte sealed short sizeof stackalloc static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using var virtual void volatile when while with yield nameof",
  js: "as async await break case catch class const continue debugger default delete do else export extends false finally for from function if import in instanceof interface let new null of return static super switch this throw true try type typeof undefined var void while with yield",
  sql: "add all alter and any apply as asc begin between by case clustered column commit constraint create cross declare default delete desc distinct drop else end exec exists fetch first for foreign from full go group having identity if in include index inner insert into is join key left like merge next nocount nolock nonclustered not null offset on only option or order outer over partition primary procedure recompile references right rollback rows select set table then top tran transaction union unique update use values view when where while with",
  json: "true false null",
  sh: "if then else elif fi for in do done case esac while until function return export local"
};
const SETS = Object.fromEntries(Object.entries(KW).map(([k, v]) => [k, new Set(v.split(" "))]));
const ALIAS = { cs: "csharp", "c#": "csharp", csharp: "csharp", ts: "js", typescript: "js", javascript: "js", js: "js", sql: "sql", tsql: "sql", json: "json", sh: "sh", bash: "sh", shell: "sh", zsh: "sh" };

function guess(text) {
  const first = (text.split("\n").find(l => l.trim()) || "").trim();
  if (/^(--|(select|create|insert|update|delete|with|alter|drop|exec|declare|set|use)\b)/i.test(first)) return "sql";
  if (/^\$ |^(dotnet|npm|npx|git|docker|curl|cd|brew|pip|uv|node|az|gh)\b/.test(first)) return "sh";
  if (/^[[{]/.test(first) && /"\s*:/.test(text)) return "json";
  return "csharp";
}

const esc = t => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const span = (cls, t) => `<span class="${cls}">${esc(t)}</span>`;

// Pair generic angle brackets once per run. Looking for a closing ">" after every comparison rescans the same suffix.
function genericCalls(text) {
  const opens = [], calls = new Set();
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "<") opens.push(i);
    else if (c === ">" && opens.length) {
      const start = opens.pop();
      if (i > start + 1 && /^\s*\(/.test(text.slice(i + 1))) calls.add(start);
    } else if (!/[\w\s,?.[\]…]/.test(c)) opens.length = 0;
  }
  return calls;
}

/* One pass over a run of text. state.comment carries a line comment across the text nodes of one line. */
function tokens(text, lang, state = {}, paint = true) {
  const out = [];
  const push = (cls, t) => { if (paint && t) out.push(cls ? span(cls, t) : esc(t)); };
  const kw = SETS[lang] || SETS.csharp;
  const sql = lang === "sql", sh = lang === "sh";
  let i = 0, generics;
  while (i < text.length) {
    const rest = text.slice(i);
    let m;
    if (state.comment) {
      const nl = rest.indexOf("\n");
      if (nl < 0) { push("c", rest); break; }
      push("c", rest.slice(0, nl)); push("", "\n"); state.comment = false; i += nl + 1; continue;
    }
    if (state.block || (!sh && rest.startsWith("/*"))) {
      const end = rest.indexOf("*/", state.block ? 0 : 2);
      state.block = end < 0;
      if (end < 0) { push("c", rest); break; }
      push("c", rest.slice(0, end + 2)); i += end + 2; continue;
    }
    const lineStart = i === 0 ? !state.mid : text[i - 1] === "\n";
    if ((sql && rest.startsWith("--")) || (!sql && !sh && lang !== "json" && rest.startsWith("//")) ||
        (sh && rest[0] === "#" && (i === 0 ? !state.mid || /\s/.test((state.prev || "").slice(-1)) : /\s/.test(text[i - 1])))) {
      state.comment = true; continue;
    }
    const command = sh && (lineStart || state.cmd);
    if (sh) state.cmd = /[|;&]/.test(rest[0]) || (command && /^(?:\s|\$\s)/.test(rest));
    // Strings must close on the same line; an unmatched quote stays plain (a "…" trim can cut one in half).
    const str = (sql ? rest.match(/^N?'(?:[^'\n]|'')*'/) :
      sh ? rest.match(/^"(?:[^"\\\n]|\\.)*"|^'[^'\n]*'/) :
      lang === "csharp" && /^(?:\$?@|@\$)"/.test(rest) ? rest.match(/^(?:\$?@|@\$)"(?:[^"]|"")*"/) :
      rest.match(/^\$?"""[\s\S]*?"""|^\$?"(?:[^"\\\n]|\\.)*"|^'(?:[^'\\\n]|\\.)*'|^`(?:[^`\\]|\\.)*`/))?.[0];
    if (str) { push("s", str); i += str.length; continue; }
    if ((sql && (m = rest.match(/^@@?\w+/))) || (sh && (m = rest.match(/^\$\{[^}]*\}?|^\$\w+/)))) { push("n", m[0]); i += m[0].length; continue; }
    // [bracketed] names may hold "]]" (an escaped bracket) and "--", so they are one plain token.
    if (sql && (m = rest.match(/^\[(?:[^\]\n]|\]\])*\]?/))) { push("", m[0]); i += m[0].length; continue; }
    // C# @identifiers (@class) are names, never keywords.
    if (lang === "csharp" && (m = rest.match(/^@[A-Za-z_]\w*/))) { push("", m[0]); i += m[0].length; continue; }
    if (sh && (m = rest.match(/^--?[A-Za-z][\w-]*/)) && (i === 0 || /\s/.test(text[i - 1]))) { push("k", m[0]); i += m[0].length; continue; }
    if ((m = rest.match(/^\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?[fFdDmMlLuU]{0,2}\b/)) && (i === 0 || !/[\w.]/.test(text[i - 1]))) { push("n", m[0]); i += m[0].length; continue; }
    if ((m = rest.match(sh ? /^[A-Za-z_][\w.-]*/ : /^[A-Za-z_]\w*/))) {
      const w = m[0], before = text.slice(0, i).trimEnd(), after = text.slice(i + w.length);
      const member = before.endsWith(".") && !sql;
      // SQL calls hug their paren (COUNT(…)); "dbo.Orders (Id, …)" is a column list. After new, a call is a type.
      const next = sql ? after : after.trimStart();
      const call = next.startsWith("(") || (!sql && !sh && next.startsWith("<") && (generics ??= genericCalls(text)).has(text.length - next.length));
      const ctor = lang === "csharp" && before.endsWith("new") && !/\w/.test(before.charAt(before.length - 4));
      let cls = "";
      if (sh) cls = command && !kw.has(w) ? "f" : kw.has(w) ? "k" : "";
      else if (!member && kw.has(sql ? w.toLowerCase() : w)) cls = "k";
      else if (ctor) cls = "t";
      else if (call) cls = "f";
      else if (lang === "csharp" && !member && /^[A-Z]/.test(w) && /[a-z]/.test(w) && /^\s*(?:<|\[\]|\?|\s[a-z_@]\w*\s*(?:[=;,)]|$)|>)/.test(after)) cls = "t";
      push(cls, w); i += w.length; continue;
    }
    push("", rest[0]); i += 1;
  }
  state.mid = !text.endsWith("\n");
  state.prev = text;
  return out.join("");
}

const OFF = /^(off|none)$/;
const langOf = value => String(value ?? "").toLowerCase();

function html(text, lang = "auto") {
  const name = langOf(lang);
  if (OFF.test(name)) return esc(text);
  return tokens(text, ALIAS[name] || guess(text), {});
}

const BLOCKS = ".code, .diff, pre";
const SKIP_LINE = /(^|\s)(c|cm)(\s|$)/;
const DISABLED = '[data-lang="off" i], [data-lang="none" i]';

/* One line of a block. `carry` is the state the block hands from line to line: only an open /* comment travels on;
   a // or -- or # comment, a shell command position and "after the previous element" all end with their own line. */
function colourLine(line, lang, carry, paint = true) {
  const state = { block: !!carry.block };
  // Hand-coloured spans share the line's state but keep their markup. Disabled scopes are opaque.
  const walk = (node, colour) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 3) {
        if (!child.data) continue;
        const markup = tokens(child.data, lang, state, colour);
        if (!colour) continue;
        const tpl = document.createElement("template");
        tpl.innerHTML = markup;
        child.replaceWith(tpl.content);
      } else if (child.nodeType === 1) {
        if (child.matches(DISABLED) || /^(svg|script|style)$/i.test(child.tagName)) continue;
        walk(child, colour && !child.classList.length);
      }
    }
  };
  walk(line, paint && !SKIP_LINE.test(line.className));
  carry.block = state.block;
}

/* A diff is two files read at once: a deleted line belongs to the old side, an added line to the new side, and a line
   without either belongs to both. Each side keeps its own open-comment state, so a deleted "/*" never opens a comment
   over the added code that replaces it. */
function colourBlock(block, lang) {
  if (block.dataset.hlDone !== undefined) return;
  const lines = [...block.querySelectorAll("li")].filter(li => !li.querySelector("li"));
  const units = lines.length ? lines.filter(li => !block.contains(li.closest(DISABLED))) : [block];
  if (!units.length) return;
  const l = ALIAS[lang] || guess(units.map(u => {
    if (!u.querySelector(DISABLED)) return u.textContent;
    const copy = u.cloneNode(true);
    copy.querySelectorAll(DISABLED).forEach(el => el.remove());
    return copy.textContent;
  }).join("\n"));
  const diff = block.matches(".diff");
  let file = null, oldSide = {}, newSide = {};
  units.forEach(u => {
    const nextFile = diff ? u.closest(".diff-file") : null;
    if (nextFile !== file) {
      file = nextFile;
      oldSide = {};
      newSide = {};
    }
    const old = diff && u.classList.contains("del");
    const both = diff && !old && !u.classList.contains("add");
    // A context line only needs two scans if the two sides entered it in different states.
    const shared = both && !!oldSide.block === !!newSide.block;
    if (both && !shared) colourLine(u, l, oldSide, false);
    colourLine(u, l, old ? oldSide : newSide);
    if (shared) oldSide.block = newSide.block;
  });
  block.dataset.hlDone = l;
  block.classList.add("hl-on");
}

function run(root = document) {
  const host = root.nodeType === 1 && root.matches?.(BLOCKS) ? [root] : [];
  for (const block of [...host, ...root.querySelectorAll(BLOCKS)]) {
    const own = block.closest("[data-lang]");
    const lang = langOf(own?.dataset.lang);
    if (!own || OFF.test(lang)) continue;
    if (block.parentElement?.closest(BLOCKS)) continue;
    colourBlock(block, lang);
  }
}

window.DeckHighlight = { run, html, guess };
if (window.Deck?.use) Deck.use({ name: "highlight", init(slide) { run(slide); } });
