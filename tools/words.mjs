// npm run words -- [deck…] [--max 40] [--code 8] [--extras] [--slides ids] [--strict] [--json]
//
// Words on screen: the visible prose on each main slide at each Space (step), against a limit, with code lines
// counted separately. Run it after a story rewrite: the slide that grew is the one to cut.
//
// What counts
// - Prose: the words a viewer can see at that step (displayed, on screen, inside every overflow or clip-path clip and
//   the slide, effective opacity above 0.15; a half-clipped paragraph counts only its visible words, and the same
//   holds for each line of code), outside speaker
//   notes, source lines (.srcline, .src), the footer and code. A word is a token with a letter in it. Figures aren't
//   words: "17", "4,000", "87 ms", "×57", "?" don't count, so a number never pushes a slide over.
// - Code: the lines on screen of pre, code, .code, .cli, .diff and .log blocks, counted against their own limit.
// - Presenter extras (data-hidden) are reading material and have no limit; --extras lists them anyway.
// Limits: statement slides 12, cover/speaker/close slides 30, the rest --max (40). A slide sets its own with
// data-words="N" (and data-code-lines="N" for code). Exit code is 1 only with --strict, or when a deck won't open.
import { realpath } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { COMMON_OPTIONS, decksFor, openDeck, settle, slideList, table, withBrowser } from "./checks-lib.mjs";

export const DEFAULTS = { max: 40, statement: 12, bookend: 30, code: 8 };
const UNIT = "ms|s|µs|KiB|KB|kB|MB|MiB|GB|k|M|%|×";
// "87 ms" is one figure; a word is then any token with a letter in it that isn't a figure like ×4.2 or 12k.
export const countWords = text => (String(text).replace(new RegExp(`(\\d)\\s+(${UNIT})(?=\\s|$|[·,.;:)])`, "g"), "$1$2")
  .match(/\S+/g) || []).filter(t => /\p{L}/u.test(t) && !new RegExp(`^[~≈×+−-]?[\\d.,]+(${UNIT})?[),.;:]*$`, "u").test(t)).length;

export function limitFor(slide, { max = DEFAULTS.max, own = 0 } = {}) {
  if (own > 0) return { limit: own, kind: "set" };
  if (/\bslide--(cover|about|presenter|close)\b/.test(slide.cls)) return { limit: DEFAULTS.bookend, kind: "bookend" };
  if (slide.layout === "statement") return { limit: DEFAULTS.statement, kind: "statement" };
  return { limit: max, kind: slide.layout || "slide" };
}

// Runs in the page: the prose and code lines a viewer sees inside the slide.
function visibleText(id) {
  const root = document.getElementById(id);
  const SKIP = "aside.notes, .srcline, .src, script, style, iframe, template, .slide-foot, [hidden]";
  const CODE = "pre, code, .code, .cli, .diff, .log";
  // What can hide a text node's content: a display, visibility or opacity on the way up, and the clip regions of its
  // ancestors (overflow, inset() clip-paths, and the slide itself). Other clip-path shapes are checked per word by a
  // hit test, which a clip-path also clips. Returns null when nothing of it can be seen.
  const ancestry = node => {
    let o = 1;
    const clips = [root.getBoundingClientRect()], shapes = [];
    for (let e = node.parentElement; e && e.nodeType === 1; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === "none" || cs.visibility === "hidden") return null;
      o *= parseFloat(cs.opacity || "1");
      const box = e.getBoundingClientRect();
      if (cs.overflowX !== "visible" || cs.overflowY !== "visible") clips.push(box);
      if (cs.clipPath && cs.clipPath !== "none") {
        const inset = /^inset\(\s*([^)]*?)\s*\)$/.exec(cs.clipPath);
        if (inset) {
          const v = inset[1].replace(/\s+round\s.*$/, "").split(/\s+/).filter(Boolean);
          const [t, r = t, b = t, l = r] = v;
          const len = (x, whole) => (x.endsWith("%") ? parseFloat(x) / 100 * whole : parseFloat(x)) || 0;
          clips.push({ top: box.top + len(t, box.height), right: box.right - len(r, box.width), bottom: box.bottom - len(b, box.height), left: box.left + len(l, box.width) });
        } else shapes.push(e);
      }
      if (e === root) break;
    }
    return o > 0.15 ? { clips, shapes } : null;
  };
  // The rectangles of a range a viewer can see: on screen, inside every clip region, and not shrunk to nothing.
  const visibleRects = (info, range) => [...range.getClientRects()].filter(r => {
    if (r.width <= 2 || r.height <= 2 || r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) return false;
    if (!info.clips.every(c => Math.min(r.right, c.right) - Math.max(r.left, c.left) > 2 && Math.min(r.bottom, c.bottom) - Math.max(r.top, c.top) > 2)) return false;
    if (!info.shapes.length) return true;
    const x = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1), y = Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 1);
    const hit = document.elementsFromPoint(x, y);
    return info.shapes.every(s => hit.includes(s));
  });
  const prose = [];
  const lines = new Map();
  const range = document.createRange();
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const p = n.parentElement;
    if (!p || !n.textContent.trim() || p.closest(SKIP)) continue;
    const block = p.closest(CODE);
    const info = ancestry(n);
    if (!info) continue;
    // Prose is counted a word at a time: a paragraph that is half clipped contributes only the words a viewer sees.
    if (!block) {
      for (const m of n.textContent.matchAll(/\S+/g)) {
        range.setStart(n, m.index);
        range.setEnd(n, m.index + m[0].length);
        if (visibleRects(info, range).length) prose.push(m[0]);
      }
      continue;
    }
    range.selectNodeContents(n);
    const rects = visibleRects(info, range);
    if (!rects.length) continue;
    // Code is counted in lines on screen, per outermost code block: the distinct rows its visible text sits on.
    let outer = block;
    for (let up = outer.parentElement?.closest(CODE); up; up = outer.parentElement?.closest(CODE)) outer = up;
    const rows = lines.get(outer) ?? [];
    for (const r of rects) if (!rows.some(t => Math.abs(t - r.top) < Math.max(3, r.height * 0.5))) rows.push(r.top);
    lines.set(outer, rows);
  }
  let code = 0;
  for (const rows of lines.values()) code += rows.length;
  return { prose: prose.join(" ").replace(/\s+/g, " ").trim(), code };
}

// One row per slide: the words and code lines at every step, and the busiest step.
export async function words(browser, index, { extras = false, slides: selectors, max = DEFAULTS.max, code: codeMax = DEFAULTS.code, theme } = {}) {
  const { page, context, errors } = await openDeck(browser, index, { theme });
  try {
    const rows = [];
    for (const s of await slideList(page, { extras, selectors })) {
      const meta = await page.evaluate(id => { const el = document.getElementById(id); return { steps: Deck.stepGroups(el).length, own: +el.dataset.words || 0, ownCode: +el.dataset.codeLines || 0 }; }, s.id);
      await page.evaluate(id => Deck.goTo(document.getElementById(id), { stepMode: "start" }), s.id);
      const perStep = [];
      for (let k = 0; k <= meta.steps; k++) {
        if (k) await page.evaluate(() => Deck.next());
        await settle(page);
        const t = await page.evaluate(visibleText, s.id);
        perStep.push({ step: k, words: countWords(t.prose), code: t.code, text: t.prose });
      }
      const busiest = perStep.reduce((m, x) => (x.words > m.words ? x : m), perStep[0]);
      const codeBusiest = Math.max(...perStep.map(x => x.code));
      const { limit, kind } = s.hidden ? { limit: null, kind: "extra" } : limitFor(s, { max, own: meta.own });
      const codeLimit = s.hidden ? null : meta.ownCode || codeMax;
      const over = [];
      if (limit !== null && busiest.words > limit) over.push(`${busiest.words} words at step ${busiest.step} (limit ${limit})`);
      if (codeLimit !== null && codeBusiest > codeLimit) over.push(`${codeBusiest} code lines (limit ${codeLimit})`);
      rows.push({ id: s.id, kind, limit, codeLimit, words: busiest.words, step: busiest.step, steps: meta.steps, code: codeBusiest, perStep: perStep.map(x => x.words), over });
    }
    return { rows, over: rows.flatMap(r => r.over.map(message => ({ where: `#${r.id}`, check: "words", message }))), errors };
  } finally { await context.close(); }
}

export function printWords(name, r) {
  console.log(`${name}: visible words per slide at 1920×1080, busiest step. Figures and code don't count as words.\n`);
  console.log(table([
    { title: "slide", get: s => s.id }, { title: "kind", get: s => s.kind },
    { title: "words", right: true, get: s => s.words }, { title: "limit", right: true, get: s => s.limit ?? "–" },
    { title: "per step", get: s => s.perStep.length > 1 ? s.perStep.join(" → ") : "" },
    { title: "code", right: true, get: s => s.code || "" },
    { title: "", get: s => s.over.length ? "OVER" : "" }
  ], r.rows));
  console.log(`\n${r.over.length ? `${r.over.length} over the limit: ${r.over.map(o => o.where).join(", ")}` : "Nothing over the limit."}`);
}

if (process.argv[1] && await realpath(process.argv[1]) === await realpath(fileURLToPath(import.meta.url))) {
  const { values: o, positionals } = parseArgs({ allowPositionals: true, options: { ...COMMON_OPTIONS, max: { type: "string", default: String(DEFAULTS.max) }, code: { type: "string", default: String(DEFAULTS.code) } } });
  const decks = await decksFor(positionals);
  let over = 0;
  const all = [];
  await withBrowser(async browser => {
    for (const d of decks) {
      const r = await words(browser, d.index, { extras: o.extras, slides: o.slides, max: +o.max, code: +o.code, theme: o.theme });
      over += r.over.length;
      all.push({ deck: d.name, ...r });
      if (!o.json) { printWords(d.name, r); console.log(""); }
    }
  });
  if (o.json) console.log(JSON.stringify(all, null, 1));
  if (o.strict && over) process.exitCode = 1;
}
