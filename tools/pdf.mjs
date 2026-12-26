// Save a deck as a PDF for organisers and handouts: a picture of each slide as the room sees it, with every step shown.
// Its text and links lie behind the picture, so search, copy and screen readers work. (The browser's own "Save as PDF"
// draws shadows, glows and gradients in a way that Preview and Safari show as solid boxes.)
// usage: npm run pdf -- [deck folder or index.html] [out.pdf] [--steps] [--extras] [--slides <id,…>] [--theme <name>]
//                       [--size 1920x1080] [--scale 1.5]
//   --steps   a page for every press, so a slide that builds up or a scene can be followed
//   --extras  the presenter extras too
// The exit code is 1 when a picture, a scene or a script failed; the PDF is written all the same.
import { realpath, rename, rm, stat } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { REPO, deckIndex, esc, exists, fail } from "./lib.mjs";
import { openDeck, slideList, withBrowser } from "./checks-lib.mjs";

// The text of the open slide, line by line, the descriptions of its pictures, and its links, where they stand. Only what is
// in view: a listing that scrolls has more lines than the picture shows.
async function readSlide() {
  const slide = Deck.current(), lines = [], range = document.createRange();
  const box = el => { const { x, y, width, height } = el.getBoundingClientRect(); return { x, y, width, height }; };
  const boxless = el => getComputedStyle(el).display === "contents";
  const visible = el => {
    if (getComputedStyle(el).visibility !== "visible") return false;
    while (boxless(el)) el = el.parentElement; // the one that can be faded or taken away
    return !el.closest("aside.notes") && el.checkVisibility({ opacityProperty: true });
  };
  const place = el => { if (boxless(el)) range.selectNodeContents(el); return box(boxless(el) ? range : el); };
  // The part of a box that everything around it leaves in view, or null.
  const inView = (el, { x, y, width, height }) => {
    let left = x, top = y, right = x + width, bottom = y + height;
    for (; el; el = el.parentElement) {
      const { display, overflowX, overflowY } = getComputedStyle(el), edge = el.getBoundingClientRect();
      if (display === "contents") continue;
      if (overflowX !== "visible") [left, right] = [Math.max(left, edge.left), Math.min(right, edge.right)];
      if (overflowY !== "visible") [top, bottom] = [Math.max(top, edge.top), Math.min(bottom, edge.bottom)];
    }
    return right > left && bottom > top ? { x: left, y: top, width: right - left, height: bottom - top } : null;
  };
  const walk = document.createTreeWalker(slide, NodeFilter.SHOW_TEXT);
  for (let node; (node = walk.nextNode());) {
    if (!node.data.trim() || !visible(node.parentElement)) continue;
    const { font, letterSpacing, textTransform } = getComputedStyle(node.parentElement);
    let line;
    for (const { 0: word, index } of node.data.matchAll(/\S+/g)) {
      range.setStart(node, index);
      range.setEnd(node, index + word.length);
      const { x, y, width, height } = box(range), part = inView(node.parentElement, { x, y, width, height });
      if (!part || part.width * part.height < width * height / 2) continue;
      if (line && Math.abs(line.y - y) < 2) line.text += ` ${word}`;
      else lines.push(line = { x, y, height, text: word, style: `font:${font};letter-spacing:${letterSpacing};text-transform:${textTransform}` });
    }
  }
  const seen = selector => [...slide.querySelectorAll(selector)].filter(visible);
  const parts = selector => seen(selector).map(el => ({ el, ...inView(el, place(el)) })).filter(p => p.width);
  parts("img[alt], [aria-label]:is([role=img], video), iframe[title]").forEach(({ el, x, y }) => {
    const text = el.alt || el.getAttribute("aria-label") || el.title;
    if (text) lines.push({ x, y, height: 20, width: 0, text, style: "font-size:12px" });
  });
  // To the web, to a mail address, or to another slide. A file on this computer means nothing to the reader.
  const links = parts("a[href]").map(({ el, ...at }) => ({ ...at, href: el.getAttribute("href") })).filter(l => /^(https?:|mailto:|tel:|#.)/i.test(l.href));
  const loads = src => new Promise(done => Object.assign(new Image(), { onload: () => done(true), onerror: () => done(false), src }));
  // The browser picks one file from src, srcset and <source>: that one is missing, whatever else the slide names.
  const chosen = img => img.currentSrc.replace(new URL(".", document.baseURI), "") || img.getAttribute("src") || img.getAttribute("srcset");
  const lost = seen("img").filter(img => !img.naturalWidth && chosen(img)).map(img => `${chosen(img)} didn't load`);
  for (const video of seen("video[poster]")) if (!await loads(video.poster)) lost.push(`${video.getAttribute("poster")} didn't load`);
  if (slide.querySelector('.scene[data-state="failed"]')) lost.push("a scene didn't load, so its page shows a fallback");
  return { id: slide.id, title: slide.dataset.title || slide.id, lines, links, lost, visits };
}

const at = ({ x, y, width, height }) => `left:${x}px;top:${y}px;${width ? `width:${width}px;` : ""}${height ? `height:${height}px;line-height:${height}px;` : ""}`;
const section = p => `<section${p.tag === "h1" ? ` id="${esc(p.id)}"` : ""}><${p.tag}>${esc(p.title)}</${p.tag}>${
  p.lines.map(l => `<p style="${esc(l.style + ";" + at(l))}">${esc(l.text)}</p>`).join("")}${
  p.links.map(l => `<a href="${esc(l.href)}" style="${at(l)}"></a>`).join("")}<img alt="" src="data:image/jpeg;base64,${p.picture}"></section>`;

// Writes the PDF. Returns its pages with their text and links, the extras left out, and what went wrong.
export async function pdf(browser, index, out, { steps, extras, slides: selectors, theme, size: [width, height] = [1920, 1080], scale = 1.5 } = {}) {
  const { page, context, errors } = await openDeck(browser, index, { theme, size: [width, height], scale });
  try {
    await page.addStyleTag({ content: ".deck-nav,.progress,.badge,.deck-hint{visibility:hidden!important}" });
    await page.evaluate(() => document.documentElement.classList.add("is-paper")); // a break shows its length, not the time of this run
    const picked = await slideList(page, { extras: true, selectors }), slides = picked.filter(s => extras || !s.hidden), pages = [];
    // Every slide that opens, by us or by a step that leads away. goTo returns how many that were.
    await page.evaluate(() => { window.visits = []; Deck.use({ name: "pdf", enter: slide => { visits.push(slide.id); } }); });
    const goTo = (id, stepMode) => page.evaluate(([id, stepMode]) => { Deck.goTo(document.getElementById(id), { stepMode }); return visits.length; }, [id, stepMode]);
    // Opening an extra puts the extras in the flow. Do it first, so that every footer counts the same slides.
    const extra = slides.find(s => s.hidden);
    if (extra) await goTo(extra.id, "start");
    for (const { id } of slides) {
      const opened = await goTo(id, steps ? "start" : "end");
      // Press by press while the slide has steps left: a scene that doesn't load takes its own away.
      const press = () => page.evaluate(() => { const s = Deck.current(), more = Number(s.dataset.shown) < Deck.stepGroups(s).length; if (more) Deck.next(); return more; });
      for (let tag = "h1"; tag === "h1" || await press(); tag = "p") {
        // A scene draws its step in its own frame; the rest settles within a few frames.
        await page.waitForFunction(() => [...Deck.current().querySelectorAll(".scene")].every(f => f.dataset.state === "failed" || f.dataset.sceneAt === String(f.querySelectorAll(".scene-step.is-shown").length)), null, { timeout: 15000 })
          .catch(() => errors.push(`#${id}: a scene never drew its step, so the page shows what was there`));
        await page.waitForTimeout(150);
        const picture = await page.screenshot({ type: "jpeg", quality: 80 }), { lost, visits, ...read } = await page.evaluate(readSlide);
        // A step can lead away, even to an extra nobody asked for, and it may be back by now.
        const away = read.id === id ? visits[opened] : read.id;
        if (away !== undefined) { errors.push(`#${id}: a step went on to #${away}, so there is no page for it`); break; }
        errors.push(...lost.map(what => `#${id}: ${what}`));
        pages.push({ ...read, tag, picture: picture.toString("base64") });
      }
    }
    for (const p of pages) p.links = p.links.filter(l => l.href[0] !== "#" || slides.some(s => `#${s.id}` === l.href));
    if (pages.length) {
      await page.setContent(`<!doctype html><title>${esc(await page.title())}</title><style>
@page{size:${width}px ${height}px;margin:0}
body{margin:0}section{position:relative;width:${width}px;height:${height}px;overflow:hidden;break-inside:avoid}section + section{break-before:page}
section > *{position:absolute;left:0;top:0;margin:0;white-space:pre;font-size:12px}img{width:100%;height:100%}
</style>${pages.map(section).join("")}`, { waitUntil: "load" });
      // Beside its place first: `out` may be a link to the deck itself, and a run that fails leaves the PDF you had.
      const draft = `${out}.${process.pid}.tmp`;
      try { await page.pdf({ path: draft, preferCSSPageSize: true, printBackground: true, tagged: true, outline: true }); await rename(draft, out); }
      finally { await rm(draft, { force: true }); }
    }
    return { pages, left: picked.filter(s => !slides.includes(s)).map(s => s.id), problems: [...new Set(errors)] };
  } finally { await context.close(); }
}

if (process.argv[1] && await realpath(process.argv[1]) === await realpath(fileURLToPath(import.meta.url))) {
  const { values: opt, positionals } = parseArgs({ allowPositionals: true, options: {
    steps: { type: "boolean" }, extras: { type: "boolean" }, slides: { type: "string" }, theme: { type: "string" },
    size: { type: "string", default: "1920x1080" }, scale: { type: "string", default: "1.5" }, help: { type: "boolean", short: "h" }
  } });
  const [deckArg = await exists(join(REPO, "examples")) ? undefined : REPO, outArg] = positionals;
  if (opt.help || !deckArg) fail("Usage: npm run pdf -- <deck> [out.pdf] [--steps] [--extras] [--slides ids] [--theme name] [--size WxH] [--scale n]");
  const size = opt.size.split("x").map(Number), scale = Number(opt.scale);
  if (!(size[0] >= 320 && size[1] >= 240) || !(scale >= 1 && scale <= 3)) fail("--size needs WIDTHxHEIGHT and --scale 1 to 3.");
  const index = await deckIndex(deckArg), out = resolve(outArg || join(dirname(index), "slides.pdf"));
  if (!/\.pdf$/i.test(out)) fail(`${outArg}: the PDF needs a name that ends in .pdf.`);
  const { pages, left, problems } = await withBrowser(browser => pdf(browser, index, out, { ...opt, size, scale }));
  if (pages.length) console.log(`${relative(process.cwd(), out)}: ${pages.length} ${pages.length === 1 ? "page" : "pages"}, ${((await stat(out)).size / 1e6).toFixed(1)} MB`);
  if (left.length && opt.slides) console.log(`Left out, as presenter extras: ${left.join(", ")}. --extras adds them.`);
  if (problems.length) console.error(`Look at these before you send it:\n${problems.map(p => `  ${p}`).join("\n")}`);
  if (problems.length || !pages.length) process.exitCode = 1;
}
