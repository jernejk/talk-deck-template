// Shared by npm run words, contrast and textsize (and the numbers check): which decks to look at, how to open one
// the way the room sees it, and how to print a table. A deck is opened at 1920×1080 with reduced motion, so fades
// and entrances can't skew a measurement, then each slide is shown with all its steps revealed.
import { readdir, readFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { deckIndex, exists, loadPictures, REPO } from "./lib.mjs";
import { selectSlides } from "./qa-scope.mjs";
import { acquireResourceLock } from "./qa-lock.mjs";
import { usesNumbers } from "./numbers-lib.mjs";

export const deckName = index => basename(dirname(index)) === "site" ? basename(dirname(dirname(index))) : basename(dirname(index));

// The decks a command looks at: the paths given, else every example in the template repo (not the catalog, which
// is a list of patterns, not a talk), else the standalone deck's site/index.html.
export async function decksFor(paths = [], { numbers = false } = {}) {
  let indexes = [];
  if (paths.length) indexes = await Promise.all(paths.map(deckIndex));
  else if (await exists(join(REPO, "examples")) && await exists(join(REPO, "core/deck.js"))) {
    for (const dir of (await readdir(join(REPO, "examples"))).sort()) {
      const index = join(REPO, "examples", dir, "index.html");
      if (dir !== "catalog" && await exists(index)) indexes.push(index);
    }
  } else indexes = [await deckIndex(REPO)];
  const decks = indexes.map(index => ({ index, name: deckName(index) }));
  if (!numbers || paths.length) return decks;
  const keep = [];
  for (const d of decks) if (await exists(join(dirname(d.index), "data/numbers.json")) || usesNumbers(await readFile(d.index, "utf8"))) keep.push(d);
  return keep;
}

// Runs fn(browser) with one Chromium, under the same lock npm run qa takes so the two never overlap.
export async function withBrowser(fn) {
  const { chromium } = await import("playwright");
  const release = await acquireResourceLock({ kind: "qa", slots: 1 });
  const browser = await chromium.launch();
  try { return await fn(browser); }
  finally { await browser.close(); await release(); }
}

// A page showing the deck at 1920×1080 with reduced motion, offline, over file://.
export async function openDeck(browser, index, { theme, size = [1920, 1080], scale = 1 } = {}) {
  const context = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: scale, reducedMotion: "reduce", offline: true });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  // A script or stylesheet of the deck that isn't there: nothing on the slides says so.
  page.on("requestfailed", r => { if (/^file:/.test(r.url()) && /^(script|stylesheet)$/.test(r.resourceType()) && r.frame() === page.mainFrame()) errors.push(`${decodeURIComponent(new URL(r.url()).pathname.split("/").pop())} didn't load`); });
  await page.goto(pathToFileURL(index).href + `?res=auto${theme ? `&theme=${encodeURIComponent(theme)}` : ""}`, { waitUntil: "load" });
  await page.waitForFunction(() => window.Deck && document.querySelector(".slide.is-active"));
  await loadPictures(page);
  return { page, context, errors };
}

// Waits for finite animations to end, so a fade-in never reads as faint text.
export const settle = page => page.evaluate(() => Promise.race([
  Promise.all(document.getAnimations().filter(a => a.effect?.getComputedTiming?.().iterations !== Infinity).map(a => a.finished.catch(() => {}))),
  new Promise(r => setTimeout(r, 1500))
])).then(() => page.waitForTimeout(60));

// The slides to measure: main slides, plus presenter extras with extras:true; selectors is --slides (ids or 1-based ranges).
export async function slideList(page, { extras = false, selectors } = {}) {
  const all = await page.$$eval("section.slide", list => list.map(s => ({ id: s.id, hidden: s.hasAttribute("data-hidden"), layout: s.dataset.layout || "", cls: s.className })));
  const picked = new Set(selectSlides(all.map(s => s.id), selectors));
  return all.filter(s => picked.has(s.id) && (extras || !s.hidden));
}

export async function showSlide(page, id, { steps = "all" } = {}) {
  await page.evaluate(([id, mode]) => Deck.goTo(document.getElementById(id), { stepMode: mode === "all" ? "end" : "start" }), [id, steps]);
  await settle(page);
}

// Prints rows as an aligned table. columns: [{ key, title, align }].
export function table(columns, rows) {
  const cells = rows.map(r => columns.map(c => String(c.get ? c.get(r) : r[c.key] ?? "")));
  const widths = columns.map((c, i) => Math.max(c.title.length, ...cells.map(r => [...r[i]].length)));
  const line = row => row.map((v, i) => columns[i].right ? v.padStart(widths[i]) : v + " ".repeat(widths[i] - [...v].length)).join("  ").trimEnd();
  return [line(columns.map(c => c.title)), line(widths.map(w => "─".repeat(w))), ...cells.map(line)].join("\n");
}

export const COMMON_OPTIONS = {
  extras: { type: "boolean", default: false },
  strict: { type: "boolean", default: false },
  json: { type: "boolean", default: false },
  slides: { type: "string" },
  theme: { type: "string" }
};
