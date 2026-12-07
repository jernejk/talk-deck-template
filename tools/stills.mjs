// Stills of every scene (components/scene, docs/scenes.md): one PNG per step, stepping forward through the real deck
// over file:// with the network off and reduced motion, so each PNG is the step's held frame in the deck's template.
// usage: npm run stills -- [deck folder or index.html …] [--out <dir>] [--slides <id,…>] [--theme <name>]
//                          [--size 1920x1080] [--scale 2] [--full]
//   With no deck: every deck in examples/ (in the template repo) or site/index.html (in a standalone deck).
//   Each deck gets <out>/<deck>/<slide>-<step>.png (and -<n> before the step when a slide has more than one scene),
//   plus sheet.png, a contact sheet of them all. --full shoots the whole slide instead of the scene frame.
// A page error, a failed request, a request that leaves file:// or a frame that misses its step fails the run.
import { chromium } from "playwright";
import { access, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { hasSceneMarkup } from "./qa-scenes.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string", default: join(ROOT, "qa/stills") },
    slides: { type: "string" },
    theme: { type: "string" },
    size: { type: "string", default: "1920x1080" },
    scale: { type: "string", default: "1" },
    full: { type: "boolean", default: false },
    help: { type: "boolean", short: "h" }
  }
});
if (opt.help) { console.log("Usage: npm run stills -- [deck …] [--out dir] [--slides ids] [--theme name] [--size WxH] [--scale n] [--full]"); process.exit(0); }
const [w, h] = opt.size.split("x").map(Number);
const scale = Number(opt.scale);
if (!(w >= 320 && h >= 240) || !(scale >= 1 && scale <= 3)) { console.error("--size needs WIDTHxHEIGHT and --scale 1 to 3."); process.exit(2); }
const picks = opt.slides?.split(",").map(s => s.trim()).filter(Boolean);
const exists = p => access(p).then(() => true, () => false);

async function deckIndex(path) {
  const abs = resolve(path);
  if (abs.endsWith(".html")) return abs;
  for (const c of [join(abs, "index.html"), join(abs, "site/index.html")]) if (await exists(c)) return c;
  throw new Error(`No deck at ${path}: expected index.html or site/index.html.`);
}
async function decks() {
  if (positionals.length) return Promise.all(positionals.map(deckIndex));
  if (await exists(join(ROOT, "examples"))) {
    const out = [];
    for (const dir of (await readdir(join(ROOT, "examples"))).sort()) if (await exists(join(ROOT, "examples", dir, "index.html"))) out.push(join(ROOT, "examples", dir, "index.html"));
    return out;
  }
  return [join(ROOT, "site/index.html")];
}
const deckName = index => basename(dirname(index)) === "site" ? basename(dirname(dirname(index))) : basename(dirname(index));

const browser = await chromium.launch();
const errors = [];
let shots = 0;
try {
  for (const index of await decks()) {
    const html = await readFile(index, "utf8");
    if (!hasSceneMarkup(html)) continue;
    const name = deckName(index);
    const dir = join(resolve(opt.out), name);
    await mkdir(dir, { recursive: true });
    const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: scale, reducedMotion: "reduce", offline: true });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const fail = msg => errors.push(`${name}: ${msg}`);
    page.on("pageerror", e => fail(e.message));
    page.on("console", m => { if (m.type() === "error") fail(m.text()); });
    page.on("requestfailed", r => fail(`failed ${r.url()}`));
    page.on("request", r => { if (!/^(file|data|blob|about):/.test(r.url())) fail(`left file:// for ${r.url()}`); });
    await page.goto(pathToFileURL(index).href + `?res=auto${opt.theme ? `&theme=${encodeURIComponent(opt.theme)}` : ""}`, { waitUntil: "load" });
    await page.waitForFunction(() => window.Deck?.current());
    const ids = await page.$$eval("section.slide", s => s.filter(x => x.querySelector(".scene iframe.scene-frame")).map(x => x.id));
    const files = [];
    for (const id of ids.filter(id => !picks || picks.includes(id))) {
      await page.evaluate(id => Deck.goTo(document.getElementById(id)), id);
      const groups = await page.evaluate(id => Deck.stepGroups(document.getElementById(id)).length, id);
      for (let press = 0; press <= groups; press++) {
        if (press) await page.keyboard.press("ArrowRight");
        // Wait until every scene on the slide has drawn the step the deck holds.
        const synced = await page.waitForFunction(id => [...document.getElementById(id).querySelectorAll(".scene")].every(f => f.dataset.sceneAt === String(f.querySelectorAll(".scene-step.is-shown").length)), id).then(() => true, () => false);
        if (!synced) { fail(`#${id}: a scene never drew step ${press}`); break; }
        await page.waitForTimeout(120);
        const figs = await page.$$(`[id="${id}"] .scene`);
        for (const [n, fig] of figs.entries()) {
          const step = await fig.evaluate(f => f.dataset.sceneAt);
          const file = join(dir, `${id}${figs.length > 1 ? `-${n + 1}` : ""}-${step}.png`);
          if (files.includes(file)) continue;
          const target = opt.full ? page.locator(`[id="${id}"]`) : await fig.$("iframe.scene-frame");
          await target.screenshot({ path: file });
          files.push(file);
          shots++;
        }
      }
    }
    if (files.length) {
      const cells = (await Promise.all(files.map(async f => `<figure><img src="data:image/png;base64,${(await readFile(f)).toString("base64")}"><figcaption>${basename(f, ".png")}</figcaption></figure>`))).join("");
      await page.setViewportSize({ width: 1600, height: 200 });
      await page.setContent(`<!doctype html><style>body{margin:0;padding:16px;background:#222;color:#ddd;font:13px system-ui,sans-serif;display:grid;grid-template-columns:repeat(4,1fr);gap:16px;align-items:start}figure{margin:0}img{display:block;width:100%;outline:1px solid #555}figcaption{padding-top:4px}</style>${cells}`);
      await page.screenshot({ path: join(dir, "sheet.png"), fullPage: true });
      console.log(`${name}: ${files.length} stills and sheet.png → ${dir}`);
    }
    await context.close();
  }
} finally { await browser.close(); }
if (!shots && !errors.length) console.log("No scenes found: a scene is a figure.scene with an iframe.scene-frame (docs/scenes.md).");
if (errors.length) { console.error([...new Set(errors)].join("\n")); process.exit(1); }
