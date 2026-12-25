// Save a deck as a PDF for organisers and handouts: a picture of each slide as the room sees it, with every step shown.
// Its text and links lie behind the picture, so search, copy and screen readers work. (The browser's own "Save as PDF"
// draws shadows, glows and gradients in a way that Preview and Safari show as solid boxes.)
// usage: npm run pdf -- [deck folder or index.html] [out.pdf] [--steps] [--extras] [--slides <id,…>] [--theme <name>]
//                       [--size 1920x1080] [--scale 1.5]
//   --steps   a page for every press, so a slide that builds up or a scene can be followed
//   --extras  the presenter extras too
import { stat } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { REPO, deckIndex, esc, exists, fail } from "./lib.mjs";
import { openDeck, slideList, withBrowser } from "./checks-lib.mjs";

const { values: opt, positionals } = parseArgs({ allowPositionals: true, options: {
  steps: { type: "boolean" }, extras: { type: "boolean" }, slides: { type: "string" }, theme: { type: "string" },
  size: { type: "string", default: "1920x1080" }, scale: { type: "string", default: "1.5" }, help: { type: "boolean", short: "h" }
} });
const [deckArg = await exists(join(REPO, "examples")) ? undefined : REPO, outArg] = positionals;
if (opt.help || !deckArg) fail("Usage: npm run pdf -- <deck> [out.pdf] [--steps] [--extras] [--slides ids] [--theme name] [--size WxH] [--scale n]");
const [width, height] = opt.size.split("x").map(Number), scale = Number(opt.scale);
if (!(width >= 320 && height >= 240) || !(scale >= 1 && scale <= 3)) fail("--size needs WIDTHxHEIGHT and --scale 1 to 3.");
const index = await deckIndex(deckArg), out = resolve(outArg || join(dirname(index), "slides.pdf"));

// The text of the open slide, line by line, the descriptions of its pictures, and its links, where they stand.
function readSlide() {
  const slide = Deck.current(), lines = [], range = document.createRange();
  const box = el => { const { x, y, width, height } = el.getBoundingClientRect(); return { x, y, width, height }; };
  const visible = el => !el.closest("aside.notes") && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const walk = document.createTreeWalker(slide, NodeFilter.SHOW_TEXT);
  for (let node; (node = walk.nextNode());) {
    if (!node.data.trim() || !visible(node.parentElement)) continue;
    const { font, letterSpacing, textTransform } = getComputedStyle(node.parentElement);
    let line;
    for (const { 0: word, index } of node.data.matchAll(/\S+/g)) {
      range.setStart(node, index);
      range.setEnd(node, index + word.length);
      const { x, y, height } = box(range);
      if (line && Math.abs(line.y - y) < 2) line.text += ` ${word}`;
      else lines.push(line = { x, y, height, text: word, style: `font:${font};letter-spacing:${letterSpacing};text-transform:${textTransform}` });
    }
  }
  const seen = selector => [...slide.querySelectorAll(selector)].filter(visible);
  seen("img[alt], [aria-label]:is([role=img], video), iframe[title]").forEach(el => {
    const text = el.alt || el.getAttribute("aria-label") || el.title;
    if (text) lines.push({ ...box(el), height: 20, width: 0, text, style: "font-size:12px" });
  });
  return { title: slide.dataset.title || slide.id, lines, links: seen("a[href^=http]").map(a => ({ ...box(a), href: a.href })) };
}

const at = ({ x, y, width, height }) => `left:${x}px;top:${y}px;${width ? `width:${width}px;` : ""}${height ? `height:${height}px;line-height:${height}px;` : ""}`;
const section = p => `<section><${p.tag}>${esc(p.title)}</${p.tag}>${
  p.lines.map(l => `<p style="${esc(l.style + ";" + at(l))}">${esc(l.text)}</p>`).join("")}${
  p.links.map(l => `<a href="${esc(l.href)}" style="${at(l)}"></a>`).join("")}<img alt="" src="data:image/jpeg;base64,${p.picture}"></section>`;

await withBrowser(async browser => {
  const { page } = await openDeck(browser, index, { theme: opt.theme, size: [width, height], scale });
  await page.addStyleTag({ content: ".deck-nav,.progress,.badge,.deck-hint{visibility:hidden!important}" });
  const pages = [];
  for (const { id } of await slideList(page, { extras: opt.extras || Boolean(opt.slides), selectors: opt.slides })) {
    const presses = await page.evaluate(([id, steps]) => {
      Deck.goTo(document.getElementById(id), { stepMode: steps ? "start" : "end" });
      return steps ? Deck.stepGroups(Deck.current()).length : 0;
    }, [id, opt.steps]);
    for (let press = 0; press <= presses; press++) {
      if (press) await page.evaluate(() => Deck.next());
      // A scene draws its step in its own frame; the rest settles within a few frames.
      await page.waitForFunction(() => [...Deck.current().querySelectorAll(".scene")].every(f => f.dataset.state === "failed" || f.dataset.sceneAt === String(f.querySelectorAll(".scene-step.is-shown").length)), null, { timeout: 15000 })
        .catch(() => console.warn(`#${id}: a scene never drew its step; the page shows what was there.`));
      await page.waitForTimeout(150);
      pages.push({ ...await page.evaluate(readSlide), tag: press ? "p" : "h1", picture: (await page.screenshot({ type: "jpeg", quality: 80 })).toString("base64") });
    }
  }
  await page.setContent(`<!doctype html><title>${esc(await page.title())}</title><style>
@page{size:${width}px ${height}px;margin:0}
body{margin:0}section{position:relative;width:${width}px;height:${height}px;overflow:hidden;break-inside:avoid}section + section{break-before:page}
section > *{position:absolute;left:0;top:0;margin:0;white-space:pre;font-size:12px}img{width:100%;height:100%}
</style>${pages.map(section).join("")}`, { waitUntil: "load" });
  await page.pdf({ path: out, preferCSSPageSize: true, printBackground: true, tagged: true, outline: true });
  console.log(`${relative(process.cwd(), out)}: ${pages.length} pages, ${((await stat(out)).size / 1e6).toFixed(1)} MB`);
});
