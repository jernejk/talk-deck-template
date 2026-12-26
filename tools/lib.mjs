import { attributes, htmlTags, slideSections as scanSlides } from "./qa-scope.mjs";
import { execFileSync } from "node:child_process";
import { access, cp, mkdir, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_SECTIONS = { Welcome: 1, "The hook": 1, Demo: 2, "How it works": 4, "Push for more": 3, Takeaway: 1, Extras: 0 };
// The shape of each slide pattern: `layout` in slides/index.json and data-layout on its section. docs/slides.md lists them too.
export const LAYOUTS = {
  statement: "One big line or numeral, little else",
  "full-bleed": "An image fills the slide, with the text on top of it",
  media: "Text beside one large picture: a screenshot, video, live frame or portrait",
  split: "Text beside a drawn panel of text: code, a terminal, a chat, an agenda or a QR",
  columns: "The title above equal cards side by side, in one or two rows",
  gallery: "The title above a row of captioned images",
  list: "The title above full-width rows, read top to bottom",
  table: "The title above a table of rows and columns",
  timeline: "Dated or timed entries in order",
  flow: "Stages joined by arrows or lines, left to right"
};

// Components the build cannot spot by class name alone: how it tells that some HTML uses them. qa --changed reads it too.
// The palette also applies to hand-coloured cards with no data-lang attribute.
const codeThemeUse = /(?:^|\s)(?:data-lang(?=[\s=>])|class\s*=\s*(?:["'](?:[^"']*\s)?)?(?:code|diff|hl-on)(?=[\s"'>]))/i;
export const USED_BY = { count: /data-count=/, type: /data-type=/, ghost: /./, highlight: /data-lang=/, morph: /data-morph=/, codetheme: codeThemeUse, rehearse: /./, backstage: /./, tune: /./, cover: /slide--cover/, about: /slide--about/, close: /slide--close/, mascots: /class="mascot\b/, titles: /title--(stack|xl|center|kicker|number)\b/, covers: /cover--(image|photo|center)\b/, presenter: /slide--presenter|presenter-team/ };
export const exists = path => access(path).then(() => true, () => false);
export const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const inside = (path, root) => path === root || path.startsWith(root + sep);
export const fail = msg => { console.error(msg); process.exit(1); };

export async function templates(root = REPO) {
  const dir = join(root, "templates");
  const out = [];
  for (const id of (await readdir(dir)).sort()) {
    if (!await exists(join(dir, id, "theme.css"))) continue;
    const meta = await exists(join(dir, id, "template.json")) ? JSON.parse(await readFile(join(dir, id, "template.json"), "utf8")) : {};
    out.push({ id, name: meta.name || id, description: meta.description || "", extends: meta.extends || null, slides: meta.slides || [] });
  }
  return out;
}

export async function patterns() {
  const index = JSON.parse(await readFile(join(REPO, "slides/index.json"), "utf8"));
  return Promise.all(index.map(async p => ({ ...p, html: (await readFile(join(REPO, "slides", `${p.name}.html`), "utf8")).trim() })));
}

export const slideSections = html => scanSlides(html, { strict: false });

export function uniqueId(id, taken) {
  let next = id;
  for (let n = 2; taken.has(next); n++) next = `${id}-${n}`;
  taken.add(next);
  return next;
}

export function withId(slideHtml, id) {
  return slideHtml.replace(/^(<section\b[^>]*?\sid\s*=\s*)(["']).*?\2/i, (_, a, q) => `${a}${q}${id}${q}`);
}

// Title text: "|" starts a new cover line and *word* is the accent.
export const plainTitle = text => text.replace(/\|/g, " ").replace(/\*/g, "").replace(/\s+/g, " ").trim();
export const coverTitleHtml = text => text.split("|").map(part => {
  const t = part.trim();
  const whole = t.match(/^\*([^*]+)\*$/);
  if (whole) return `<em>${esc(whole[1])}</em>`;
  return `<span>${esc(t).replace(/\*([^*]+)\*/g, "<em>$1</em>")}</span>`;
}).join("");

// The slides' address in the patterns is a sample. This puts the deck's own in its place: href in the links, text where people read it.
// Only the sample itself: my-example.com/slides and example.com/slides-2026 are somebody's.
const SAMPLE = String.raw`(?<![\w.-])example\.com/slides(?![\w-])`;
export const withAddress = (html, { href, text }) => html.replace(new RegExp(`(https://)?${SAMPLE}`, "g"), (_, link) => link ? href : text);
export const addressOf = url => ({ href: esc(url.href), text: esc((url.host + url.pathname).replace(/\/$/, "")) });
export const SAMPLE_ADDRESS = new RegExp(SAMPLE);
const SLIDES_QR = "assets/qr-slides.png";
// Slides with the code to that address need the deck's own, not the sample's. Where it can't be made, none is better than one
// that leads somewhere else. False when it is missing now.
export async function slidesQr(deckDir, html, address) {
  const file = join(deckDir, SLIDES_QR), bytes = path => readFile(path).catch(() => null);
  if (!address || SAMPLE_ADDRESS.test(address.href) || !html.includes(SLIDES_QR)) return true;
  if (!(await bytes(file))?.equals(await readFile(assetSource(SLIDES_QR)))) return true; // somebody made this one
  const url = address.href.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  try {
    if (!/^https?:/.test(url)) throw new Error("not a whole address");
    execFileSync("swift", [join(REPO, "tools/qr.swift"), url, file], { stdio: "inherit" }); // only macOS has it
    return true;
  } catch {
    await rm(file, { force: true });
    console.error(`The QR code wasn't generated, so the sample one was removed. Make ${file} for ${url} with any QR tool and scan it before the talk.`);
    return false;
  }
}
// Where a deck says its slides are, as its HTML has it: on its close, else on another slide with their QR code or a link to them.
export function deckAddress(html) {
  const link = html.match(/<a class="close-qr" href="([^"]*)"/) ?? html.match(/<a class="qr-link" href="([^"]*)"><span class="qr-card"><img src="assets\/qr-slides\.png"/)
    ?? html.match(/<a href="([^"]*)"><b>Slides<\/b>/);
  return link && { href: link[1], text: html.slice(link.index).match(/(?:<span class="qr-(?:url|path)">|<b>Slides<\/b>)([^<]*)/)?.[1] || link[1].replace(/^https?:\/\/|\/$/g, "") };
}

export const toClock = sec => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
// Rewrites the first clock in each main slide's notes so the clocks run on from 0:00.
// A slide keeps the length of its own clock unless seconds[i] gives one.
export function retime(slides, seconds = []) {
  let at = 0;
  return slides.map((html, i) => /^<section\b[^>]*\sdata-hidden\b/.test(html) ? html : html.replace(/(<aside class="notes">[\s\S]*?<b>)(\d+):(\d{2})–(\d+):(\d{2})(\.<\/b>)/, (_, a, m1, s1, m2, s2, b) => {
    const from = at;
    at += seconds[i] ?? Math.max(0, m2 * 60 + +s2 - (m1 * 60 + +s1));
    return a + toClock(from) + "–" + toClock(at) + b;
  }));
}

// Every picture, also one that waits for its slide (loading="lazy"), before a tool draws or measures the deck. QA reports broken ones.
export const loadPictures = page => page.evaluate(() => Promise.race([
  Promise.all([...document.images].map(img => { img.loading = "eager"; return img.decode().catch(() => {}); })),
  new Promise(done => setTimeout(done, 5000))
]));

export function assetRefs(html) {
  return [...new Set([...html.matchAll(/(?:src|poster|href|data-src)="(assets\/[^"#?]+)[^"]*"/g)].map(m => m[1]))];
}

// A scene page's runtime has one source, components/scene/; every deck gets its own copy beside its scenes.
export const SCENE_RUNTIME = "scene-frame.js";
export const assetSource = ref => ref.split("/").pop() === SCENE_RUNTIME ? join(REPO, "components/scene", SCENE_RUNTIME) : join(REPO, "slides", ref);

// The assets a slide needs, with what its HTML assets (scene pages) load in turn: relative src/href that stay in assets/.
export async function assetTree(html) {
  const seen = new Set(), queue = assetRefs(html);
  while (queue.length) {
    const ref = queue.shift();
    if (seen.has(ref)) continue;
    seen.add(ref);
    if (!ref.endsWith(".html") || !await exists(assetSource(ref))) continue;
    const page = await readFile(assetSource(ref), "utf8");
    for (const m of page.matchAll(/\s(?:src|href)="([^"]+)"/g)) {
      const path = m[1].split(/[?#]/)[0];
      if (!path || path.startsWith("/") || /^[a-z][\w+.-]*:/i.test(path)) continue;
      const next = relative(REPO, resolve(REPO, dirname(ref), path)).split(sep).join("/");
      if (next.startsWith("assets/")) queue.push(next);
    }
  }
  return [...seen];
}

export function sectionsOf(slides) {
  const seen = [];
  for (const html of slides) {
    const m = html.match(/data-section="([^"]+)"/);
    if (m && !seen.includes(m[1])) seen.push(m[1]);
  }
  return Object.fromEntries(seen.filter(s => s in DEFAULT_SECTIONS).map(s => [s, DEFAULT_SECTIONS[s]]));
}

export function deckHtml({ title, description = "", brand = "", template, lib, slides, sections, standby, lang = "en-AU", numbers = false }) {
  const main = slides.filter(s => !/^<section[^>]*\bdata-hidden\b/.test(s));
  const extras = slides.filter(s => /^<section[^>]*\bdata-hidden\b/.test(s));
  const config = JSON.stringify({ title, brand, text: "room", standby, sections: sections ?? sectionsOf(slides) }, null, 2).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="icon" href="assets/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${lib}core/deck.css">
<link rel="stylesheet" href="${lib}components/components.css">
<link rel="stylesheet" href="${lib}templates/${template}/theme.css" id="theme">
<script src="${lib}core/theme.js"></script>
<script type="application/json" id="deck-config">
${config}
</script>${numbers ? '\n<script src="data/numbers.js"></script>' : ""}
</head>
<body>

<main id="deck">

${main.join("\n\n")}
${extras.length ? `\n<!-- Presenter extras -->\n\n${extras.join("\n\n")}\n` : ""}
</main>

<script src="${lib}core/deck.js"></script>
<script src="${lib}components/components.js"></script>
</body>
</html>
`;
}

export function parseConfig(text) {
  let config;
  try { config = JSON.parse(text || "{}"); }
  catch (error) { throw new Error(`#deck-config isn't valid JSON, so the deck can't open (${error.message}).`); }
  if (!config || typeof config !== "object" || Array.isArray(config)) throw new Error("#deck-config has to be a JSON object, { … }.");
  return config;
}

export const configTags = html => [...htmlTags(html, { strict: false })].filter(tag => tag.namespace === "html" && !tag.inert && !tag.closing && tag.name === "script" && attributes(tag.tag).get("id") === "deck-config");

export function readDeck(html) {
  const [tag] = configTags(html), config = parseConfig(tag && html.slice(tag.end, tag.contentEnd));
  const theme = html.match(/href="([^"]*?)templates\/([\w-]+)\/theme\.css" id="theme"/);
  return { config, lib: theme?.[1] ?? "", template: theme?.[2] ?? null };
}

export async function deckIndex(path) {
  const abs = resolve(path);
  if (abs.endsWith(".html")) return abs;
  for (const candidate of [join(abs, "index.html"), join(abs, "site/index.html")]) if (await exists(candidate)) return candidate;
  fail(`No deck at ${path}: expected index.html or site/index.html.`);
}

export function routeRows(slides) {
  const main = [], extras = [];
  for (const html of slides) {
    const slide = slideSections(html)[0];
    if (!slide) continue;
    const attrs = attributes(slide.tag);
    const title = routeCell(attrs.get("data-title") ?? "");
    if (slide.hidden) {
      extras.push({ id: slide.id, cells: [title.replace(/^Extra: /, ""), ""] });
    } else {
      const clock = html.match(/<b>(\d+:\d\d–\d+:\d\d)\.<\/b>/)?.[1] ?? "";
      const live = routeCell(attrs.get("data-live") ?? "");
      main.push({ id: slide.id, cells: [main.length + 1, title, clock, live ? '**Live:** ' + live : "Slide", ""] });
    }
  }
  return { main, extras };
}

const routeCell = value => String(value).replace(/\s*[\r\n]+\s*/g, " ").trim();

export function markdownRow(cells) {
  return "| " + cells.map(cell => routeCell(cell).replace(/\|/g, "\\|")).join(" | ") + " |";
}

export function routeTable(slides) {
  const { main, extras } = routeRows(slides);
  return { route: main.map(r => markdownRow(r.cells)).join("\n"), extras: extras.map(r => markdownRow(r.cells)).join("\n"), main: main.length, extraCount: extras.length };
}

export async function copyAssets(html, deckDir, { overwrite = false } = {}) {
  const copied = [];
  for (const ref of await assetTree(html)) {
    const from = assetSource(ref);
    const to = join(deckDir, ref);
    if (!await exists(from) || (!overwrite && await exists(to))) continue;
    await mkdir(dirname(to), { recursive: true });
    await cp(from, to);
    copied.push(ref);
  }
  return copied;
}

export async function vendorLib(siteDir) {
  for (const part of ["core", "components", "templates"]) {
    await cp(join(REPO, part), join(siteDir, "lib", part), { recursive: true, filter: src => !src.endsWith(".DS_Store") });
  }
  await cp(join(REPO, "LICENSE"), join(siteDir, "lib", "LICENSE"));
}

// The skills a standalone deck gets. The others need the template repo.
export const DECK_SKILLS = ["deck-story", "deck-coach", "deck-demo", "deck-slides", "deck-media", "deck-notes", "deck-rehearse", "deck-check", "deck-perf", "deck-publish"];

export async function docsBase() {
  const url = JSON.parse(await readFile(join(REPO, "package.json"), "utf8")).repository?.url;
  return url && `${url.replace(/^git\+/, "").replace(/\.git$/, "")}/blob/main/`;
}

const linkDocs = (text, docs) => docs ? text.replace(/`((?:docs\/[\w-]+\.md)|docs\/showcase\/|examples\/catalog\/index\.html|MAINTAINING\.md)`/g, (_, f) => `[\`${f}\`](${docs}${f})`) : text;

async function standaloneGuide(docs) {
  const guide = (await readFile(join(REPO, "AGENTS.md"), "utf8"))
    .replace(/<!-- repo-only -->[\s\S]*?<!-- \/repo-only -->(?:\r?\n|$)/g, "")
    .replace(/In the template repo, [^\n]*?`examples\/`\. In a standalone deck the library/, "The library")
    .replaceAll("<deck folder>", "site");
  return linkDocs(guide, docs);
}

async function writeSkills(root, docs) {
  for (const name of DECK_SKILLS) {
    const from = join(REPO, "skills", name), to = join(root, "skills", name);
    await mkdir(to, { recursive: true });
    for (const f of await readdir(from)) {
      const text = await readFile(join(from, f), "utf8");
      await writeFile(join(to, f), f.endsWith(".md") ? linkDocs(text, docs) : text);
    }
  }
  for (const agent of [".claude", ".agents"]) {
    await mkdir(join(root, agent), { recursive: true });
    await symlink("../skills", join(root, agent, "skills"));
  }
}

export async function writeTooling(root, name) {
  await mkdir(join(root, "tools"), { recursive: true });
  // inline.mjs and route.mjs import lib.mjs, so it comes too. Its REPO is then the deck folder.
  for (const f of ["tools/qa.mjs", "tools/qa-features.mjs", "tools/qa-scenes.mjs", "tools/stills.mjs", "tools/qa-lock.mjs", "tools/qa-receipt.mjs", "tools/qa-scope.mjs", "tools/accept.mjs", "tools/perf.mjs", "tools/lint.mjs", "tools/numbers.mjs", "tools/numbers-lib.mjs", "tools/checks-lib.mjs", "tools/words.mjs", "tools/contrast.mjs", "tools/textsize.mjs", "tools/inline.mjs", "tools/pdf.mjs", "tools/resource-refs.mjs", "tools/preflight.mjs", "tools/route.mjs", "tools/lib.mjs", "tools/qr.swift", "package-lock.json"]) await cp(join(REPO, f), join(root, f));
  for (const f of ["rehearse.mjs", "rehearse-script.mjs", "rehearse-audio.mjs", "rehearse-video.mjs", "rehearse-mux.swift"]) {
    await cp(join(REPO, "tools", f), join(root, "tools", f));
  }
  const docs = await docsBase();
  await writeFile(join(root, "AGENTS.md"), await standaloneGuide(docs));
  await symlink("AGENTS.md", join(root, "CLAUDE.md"));
  await writeSkills(root, docs);
  const { type, scripts, devDependencies } = JSON.parse(await readFile(join(REPO, "package.json"), "utf8"));
  const pkg = { name: name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "talk-deck", private: true, type, scripts: { qa: scripts.qa, stills: scripts.stills, accept: scripts.accept, perf: scripts.perf, lint: scripts.lint, numbers: scripts.numbers, words: scripts.words, contrast: scripts.contrast, textsize: scripts.textsize, inline: scripts.inline, pdf: scripts.pdf, preflight: scripts.preflight, route: scripts.route, rehearse: scripts.rehearse }, devDependencies };
  await writeFile(join(root, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
  await writeFile(join(root, ".gitignore"), "node_modules/\nqa/\nrehearsal/\n.DS_Store\nstandalone.html\nslides.pdf\nPENDING.json\n**/__pycache__/\n");
}

export function libPrefix(deckDir) {
  return inside(deckDir, REPO) ? relative(deckDir, REPO).split(sep).join("/") + "/" : "lib/";
}
