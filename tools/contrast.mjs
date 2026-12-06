// npm run contrast -- [deck…] [--min 4.5] [--all] [--extras] [--slides ids] [--theme name] [--strict] [--json]
//
// WCAG 2 contrast of every visible text run on every slide, with all steps revealed, at 1920×1080 with reduced
// motion so fades and entrances can't skew a measurement. --min is the ratio normal text needs: 4.5 is AA (the
// default), 7 is AAA, for a bright projector room. Large text (24 px and up, or 18.66 px bold) needs 3, or 4.5 at
// --min 7. An element, or a slide, sets its own with data-contrast-min="3" (decorative watermarks, say).
//
// Each run is measured against the backgrounds behind it: its own colour and every ancestor's opacity and
// background colour are composited down to the first opaque layer. A background image or gradient behind text
// can't be composited, so those runs are listed as "unsure" with the layer underneath: check them by eye. That
// holds anywhere behind the text, under a translucent or faded layer too; only a fully opaque colour hides an image.
// The deck footer is chrome and isn't measured. Exit code is 1 only with --strict, or when a deck won't open.
import { realpath } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { COMMON_OPTIONS, decksFor, openDeck, showSlide, slideList, table, withBrowser } from "./checks-lib.mjs";

// Runs in the page: every text run in the slide with its ratio.
function measure([id, min]) {
  const parse = c => {
    let m = c.match(/rgba?\(([^)]+)\)/);
    if (m) { const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; }
    m = c.match(/color\(srgb ([^)]+)\)/);
    if (m) { const p = m[1].split(/[\s/]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p[3] ?? 1]; }
    return null;
  };
  const over = (top, a, under) => top.map((v, i) => v * a + under[i] * (1 - a));
  const lum = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
  const hex = c => "#" + c.map(v => Math.round(v).toString(16).padStart(2, "0")).join("");
  const page = parse(getComputedStyle(document.body).backgroundColor) || [255, 255, 255, 1];
  const root = parse(getComputedStyle(document.documentElement).backgroundColor);
  const base = root && root[3] > 0 ? root.slice(0, 3) : page[3] > 0 ? page.slice(0, 3) : [255, 255, 255];
  // With no background on <html>, the body's colour is the canvas itself, so it isn't painted a second time.
  const bodyIsCanvas = !(root && root[3] > 0) && page[3] > 0;
  const out = [];
  const walk = document.createTreeWalker(document.getElementById(id), NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) {
    const text = n.textContent.replace(/\s+/g, " ").trim();
    if (!text || /^[·•|—–\-]+$/.test(text)) continue;
    const el = n.parentElement;
    if (!el || el.closest("script,style,noscript,aside.notes,[hidden],.slide-foot")) continue;
    const r = document.createRange(); r.selectNodeContents(n);
    const box = [...r.getClientRects()].find(b => b.width > 1 && b.height > 1);
    if (!box || box.right < 0 || box.bottom < 0 || box.left > innerWidth || box.top > innerHeight) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden") continue;
    const isSvg = el instanceof SVGElement;
    let fg = parse(isSvg ? cs.fill : cs.color);
    if (!fg) continue;
    if (isSvg && cs.fillOpacity) fg[3] *= Number(cs.fillOpacity);
    // Outlined type (transparent fill, a text stroke): the stroke is what reads.
    const stroke = parseFloat(cs.webkitTextStrokeWidth) > 0 ? parse(cs.webkitTextStrokeColor) : null;
    if (fg[3] === 0 && stroke) fg = stroke;
    // Every ancestor, innermost first: its opacity, its background colour, and whether a background image or
    // gradient sits behind the text (an image above the first opaque colour is covered and doesn't count).
    const chain = [];
    let unsure = null, covered = false, hidden = false, opacity = 1;
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.display === "none") { hidden = true; break; }
      const svg = e instanceof SVGElement, bg = svg ? null : parse(s.backgroundColor);
      // An opaque colour only hides what is behind it at full opacity of its own: under a faded layer (opacity below
      // 1 on that very element) the gradient or image above it shows through, so the run stays unsure.
      if (!svg && !covered) {
        if (s.backgroundImage !== "none" && !unsure) unsure = e.tagName.toLowerCase() + (e.className && typeof e.className === "string" ? "." + e.className.split(" ")[0] : "");
        if (bg && bg[3] >= 1 && Number(s.opacity) >= .999) covered = true;
      }
      opacity *= Number(s.opacity);
      chain.push({ opacity: Number(s.opacity), bg: bg && bg[3] > 0 ? bg : null, canvas: e === document.body && bodyIsCanvas });
    }
    if (hidden || opacity < .05) continue;
    // Paint down from the page: each layer's background goes over what is behind it, and a group's opacity then
    // blends everything painted inside it (its own background, its descendants and the text) back over `outer`,
    // what was behind the group. The text and the background it sits on take the same path, so both fade together.
    const outer = [];
    let under = base;
    for (const l of [...chain].reverse()) {
      outer.push(under);
      if (l.bg && !l.canvas) under = over(l.bg.slice(0, 3), l.bg[3], under);
    }
    // SVG text sits on sibling shapes, not ancestors: take the topmost filled shape under its centre.
    if (isSvg) {
      const cx = box.left + box.width / 2, cy = box.top + box.height / 2;
      const shape = document.elementsFromPoint(cx, cy).find(e => e instanceof SVGGeometryElement && !(e instanceof SVGTextContentElement) && !el.contains(e) && getComputedStyle(e).fill !== "none" && Number(getComputedStyle(e).opacity) > 0);
      if (shape) {
        const ss = getComputedStyle(shape), f = parse(ss.fill);
        let a = Number(ss.fillOpacity || 1);
        for (let e = shape; e && !(e instanceof SVGSVGElement); e = e.parentElement) a *= Number(getComputedStyle(e).opacity);
        if (f) under = over(f.slice(0, 3), f[3] * a, under);
      }
    }
    let shown = over(fg.slice(0, 3), fg[3], under);
    chain.forEach((l, i) => {
      const behind = outer[chain.length - 1 - i];
      under = over(under, l.opacity, behind);
      shown = over(shown, l.opacity, behind);
    });
    const px = parseFloat(cs.fontSize) || 16, bold = Number(cs.fontWeight) >= 700;
    const large = px >= 24 || (bold && px >= 18.66);
    const own = Number(el.closest("[data-contrast-min]")?.dataset.contrastMin);
    const need = Number.isFinite(own) && el.closest("[data-contrast-min]") ? own : large ? (min >= 7 ? 4.5 : Math.min(3, min)) : min;
    const got = ratio(shown, under);
    out.push({ text: text.slice(0, 48), tag: el.tagName.toLowerCase(), cls: (typeof el.className === "string" ? el.className : el.className?.baseVal || "").split(" ")[0],
      fg: hex(shown), bg: hex(under), px: Math.round(px), bold, ratio: Math.round(got * 100) / 100, need, ok: got >= need, unsure });
  }
  return out;
}

export async function contrast(browser, index, { min = 4.5, extras = false, slides: selectors, theme } = {}) {
  const { page, context, errors } = await openDeck(browser, index, { theme });
  try {
    const rows = [];
    for (const s of await slideList(page, { extras, selectors })) {
      await showSlide(page, s.id);
      const runs = await page.evaluate(measure, [s.id, min]);
      // A gradient or image behind text can't be composited, so even a fallback colour that passes is only a guess.
      const failing = runs.filter(r => !r.ok && !r.unsure), unsure = runs.filter(r => r.unsure);
      const worst = runs.filter(r => !r.unsure).reduce((m, r) => (!m || r.ratio / r.need < m.ratio / m.need ? r : m), null);
      rows.push({ id: s.id, hidden: s.hidden, runs: runs.length, failing: failing.length, unsure: unsure.length, worst, details: runs });
    }
    const over = rows.flatMap(r => r.details.filter(d => !d.ok && !d.unsure).map(d => ({ where: `#${r.id}`, check: "contrast", message: `${d.ratio}:1 (needs ${d.need}) ${d.fg} on ${d.bg}, ${d.px}px: “${d.text}”` })));
    return { rows, over, errors };
  } finally { await context.close(); }
}

export function printContrast(name, r, { all = false, min = 4.5 } = {}) {
  console.log(`${name}: text contrast with all steps shown, AA needs 4.5:1 (--min ${min}), large text ${min >= 7 ? 4.5 : Math.min(3, min)}:1.\n`);
  console.log(table([
    { title: "slide", get: s => s.id + (s.hidden ? " (extra)" : "") }, { title: "runs", right: true, get: s => s.runs },
    { title: "below", right: true, get: s => s.failing || "" }, { title: "unsure", right: true, get: s => s.unsure || "" },
    { title: "lowest", right: true, get: s => s.worst ? `${s.worst.ratio}:1` : "" },
    { title: "", get: s => s.failing ? "FAIL" : "" }
  ], r.rows));
  for (const s of r.rows) for (const d of s.details) if (all || !d.ok || d.unsure) console.log(`  ${d.unsure ? "??  " : d.ok ? "ok  " : "FAIL"} #${s.id} ${String(d.ratio).padStart(5)}:1 (needs ${d.need}) ${d.fg} on ${d.bg} ${d.px}px${d.bold ? " bold" : ""} ${d.tag}.${d.cls} “${d.text}”${d.unsure ? ` [image behind: ${d.unsure}; check by eye]` : ""}`);
  const runs = r.rows.reduce((n, s) => n + s.runs, 0), unsure = r.rows.reduce((n, s) => n + s.unsure, 0);
  console.log(`\n${runs} text runs on ${r.rows.length} slides · ${r.over.length} below the minimum · ${unsure} over a background image (check by eye)${r.errors.length ? ` · page errors: ${r.errors.join("; ")}` : ""}`);
}

if (process.argv[1] && await realpath(process.argv[1]) === await realpath(fileURLToPath(import.meta.url))) {
  const { values: o, positionals } = parseArgs({ allowPositionals: true, options: { ...COMMON_OPTIONS, min: { type: "string", default: "4.5" }, all: { type: "boolean", default: false } } });
  const min = Number(o.min);
  if (!(min >= 1 && min <= 21)) { console.error("--min is a contrast ratio from 1 to 21, such as 4.5 or 7."); process.exit(1); }
  const decks = await decksFor(positionals);
  let fails = 0;
  const all = [];
  await withBrowser(async browser => {
    for (const d of decks) {
      const r = await contrast(browser, d.index, { min, extras: o.extras, slides: o.slides, theme: o.theme });
      fails += r.over.length;
      all.push({ deck: d.name, ...r, rows: r.rows.map(({ details, ...row }) => ({ ...row, details: o.all ? details : details.filter(x => !x.ok || x.unsure) })) });
      if (!o.json) { printContrast(d.name, r, { all: o.all, min }); console.log(""); }
    }
  });
  if (o.json) console.log(JSON.stringify(all, null, 1));
  if (o.strict && fails) process.exitCode = 1;
}
