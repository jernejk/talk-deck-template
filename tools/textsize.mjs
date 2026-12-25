// npm run textsize -- [deck…] [--min 24] [--drawn] [--all] [--extras] [--slides ids] [--strict] [--json]
//
// The smallest text on each slide as rendered at 1920×1080 with every step revealed, so a caption that was fine
// on a laptop shows up before the back row can't read it. The size is the computed font size times any scale the
// text sits under (a transform, CSS zoom, an SVG viewBox). --min is the smallest size you'll accept, in pixels at 1920×1080:
// 24 (12 pt on a slide) for a deck with "text": "room", otherwise 16.
// A slide, or one element, sets its own with data-min-text="N" (0 exempts it): source credits and legal lines.
// The footer, speaker notes and drawn mock-ups (.mock, .composer, .memo, .threads, .phone) aren't measured;
// --drawn includes the mock-ups. Exit code is 1 only with --strict.
import { realpath } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { COMMON_OPTIONS, decksFor, openDeck, showSlide, slideList, table, withBrowser } from "./checks-lib.mjs";

export const DEFAULT_MIN = 16, ROOM_MIN = 24;

// Runs in the page: every visible text run in the slide with its rendered size.
function sizes([id, min, drawn]) {
  const root = document.getElementById(id);
  // How tall a pixel of text renders: the vertical scale of every transform from the element up to the page
  // (transform and the separate scale property, so scaleY(.5) halves it), or the SVG's screen matrix.
  const verticalScale = el => {
    if (el instanceof SVGElement) { const m = el.getScreenCTM(); return m ? Math.hypot(m.c, m.d) || 1 : 1; }
    if (el.closest("svg")) return el.offsetHeight >= 1 ? el.getBoundingClientRect().height / el.offsetHeight : 1;
    // CSS zoom on the element or any ancestor scales the type too, and the computed font-size doesn't show it.
    let total = new DOMMatrix(), zoom = 1;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const cs = getComputedStyle(e);
      const z = parseFloat(cs.zoom);
      if (z > 0) zoom *= z;
      let m = cs.transform && cs.transform !== "none" ? new DOMMatrix(cs.transform) : new DOMMatrix();
      const s = cs.scale && cs.scale !== "none" ? cs.scale.split(/\s+/).map(Number) : null;
      if (s) m = new DOMMatrix().scale(s[0], s[1] ?? s[0]).multiply(m);
      total = m.multiply(total);
    }
    return (Math.hypot(total.c, total.d) || 1) * zoom;
  };
  const out = [];
  // Drawn mock-ups copy a real app's small labels; they are scenery, so they only count with --drawn.
  const SKIP = "aside.notes, script, style, noscript, template, [hidden], .slide-foot" + (drawn ? "" : ", .mock, .composer, .memo, .threads, .phone");
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) {
    const text = n.textContent.replace(/\s+/g, " ").trim();
    const el = n.parentElement;
    if (!/[\p{L}\p{N}]/u.test(text) || !el || el.closest(SKIP)) continue;
    const r = document.createRange(); r.selectNodeContents(n);
    const box = [...r.getClientRects()].find(b => b.width > 1 && b.height > 1);
    if (!box || box.right < 0 || box.bottom < 0 || box.left > innerWidth || box.top > innerHeight) continue;
    let opacity = 1, shown = true;
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.display === "none" || s.visibility === "hidden") { shown = false; break; }
      opacity *= Number(s.opacity);
    }
    if (!shown || opacity < .15) continue;
    const cs = getComputedStyle(el);
    const px = (parseFloat(cs.fontSize) || 0) * verticalScale(el);
    const owner = el.closest("[data-min-text]");
    const limit = owner && Number.isFinite(Number(owner.dataset.minText)) ? Number(owner.dataset.minText) : min;
    out.push({ text: text.slice(0, 40), px: Math.round(px * 10) / 10, limit, tag: el.tagName.toLowerCase(), cls: (typeof el.className === "string" ? el.className : el.className?.baseVal || "").split(" ")[0] });
  }
  return out;
}

export async function textsize(browser, index, { min, extras = false, slides: selectors, theme, drawn = false } = {}) {
  const { page, context, errors } = await openDeck(browser, index, { theme });
  try {
    min ??= await page.evaluate(() => document.documentElement.dataset.text === "room") ? ROOM_MIN : DEFAULT_MIN;
    const rows = [];
    for (const s of await slideList(page, { extras, selectors })) {
      await showSlide(page, s.id);
      const runs = await page.evaluate(sizes, [s.id, min, drawn]);
      const counted = runs.filter(r => r.limit > 0);
      const smallest = counted.reduce((m, r) => (!m || r.px < m.px ? r : m), null);
      const below = counted.filter(r => r.px < r.limit);
      rows.push({ id: s.id, hidden: s.hidden, runs: runs.length, smallest, below });
    }
    const over = rows.flatMap(r => r.below.map(d => ({ where: `#${r.id}`, check: "textsize", message: `${d.px}px is under ${d.limit}px: ${d.tag}.${d.cls} “${d.text}”` })));
    return { rows, over, errors, min };
  } finally { await context.close(); }
}

export function printTextsize(name, r, { all = false } = {}) {
  console.log(`${name}: smallest rendered text per slide at 1920×1080, all steps shown (limit ${r.min}px; data-min-text overrides).\n`);
  console.log(table([
    { title: "slide", get: s => s.id + (s.hidden ? " (extra)" : "") },
    { title: "smallest", right: true, get: s => s.smallest ? `${s.smallest.px}px` : "" },
    { title: "below", right: true, get: s => s.below.length || "" },
    { title: "where", get: s => s.smallest ? `${s.smallest.tag}.${s.smallest.cls} “${s.smallest.text}”` : "" },
    { title: "", get: s => s.below.length ? "SMALL" : "" }
  ], r.rows));
  if (all) for (const s of r.rows) for (const d of s.below.slice(1)) console.log(`  #${s.id} ${d.px}px ${d.tag}.${d.cls} “${d.text}”`);
  const smallest = r.rows.map(s => s.smallest).filter(Boolean).reduce((m, x) => (!m || x.px < m.px ? x : m), null);
  console.log(`\n${r.over.length ? `${r.over.length} run(s) under their limit on ${r.rows.filter(s => s.below.length).length} slide(s)` : "Nothing under the limit"}${smallest ? ` · smallest on any slide ${smallest.px}px` : ""}${r.errors.length ? ` · page errors: ${r.errors.join("; ")}` : ""}`);
}

if (process.argv[1] && await realpath(process.argv[1]) === await realpath(fileURLToPath(import.meta.url))) {
  const { values: o, positionals } = parseArgs({ allowPositionals: true, options: { ...COMMON_OPTIONS, min: { type: "string" }, all: { type: "boolean", default: false }, drawn: { type: "boolean", default: false } } });
  const min = o.min === undefined ? undefined : Number(o.min);
  if (min !== undefined && !(min >= 0)) { console.error("--min is a size in pixels, such as 16 or 20."); process.exit(1); }
  const decks = await decksFor(positionals);
  let small = 0;
  const all = [];
  await withBrowser(async browser => {
    for (const d of decks) {
      const r = await textsize(browser, d.index, { min, extras: o.extras, slides: o.slides, theme: o.theme, drawn: o.drawn });
      small += r.over.length;
      all.push({ deck: d.name, ...r });
      if (!o.json) { printTextsize(d.name, r, { all: o.all }); console.log(""); }
    }
  });
  if (o.json) console.log(JSON.stringify(all, null, 1));
  if (o.strict && small) process.exitCode = 1;
}
