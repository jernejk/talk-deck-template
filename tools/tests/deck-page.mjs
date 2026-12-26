// Opens a deck built from a few lines of markup, with the library served straight from this checkout. No server needed:
// every request is answered in the page's own network layer, so tests stay offline and can run side by side.
// With { path } it opens a deck of this repo instead, such as the catalog.
import test from "node:test";
import { readFile } from "node:fs/promises";
import { resolve, dirname, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright";
import { acquireResourceLock } from "../qa-lock.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const ORIGIN = "http://deck.test";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".mp4": "video/mp4", ".mp3": "audio/mpeg", ".woff2": "font/woff2" };

export const slide = (id, body, attrs = "") => `<section class="slide" id="${id}" data-title="${id}" data-section="Test" ${attrs}><h2 class="title">${id}</h2>${body}</section>`;
export const deckPage = (body, config = {}, template = "community") => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Test deck</title><script id="deck-config" type="application/json">${JSON.stringify({ title: "Test deck", sections: { Test: 1 }, ...config })}</script><link rel="stylesheet" href="/core/deck.css"><link id="theme" rel="stylesheet" href="/templates/${template}/theme.css"><link rel="stylesheet" href="/components/components.css"><body>${body}<script src="/core/deck.js"></script><script src="/components/components.js"></script></body></html>`;
export const pattern = async name => (await readFile(resolve(ROOT, `slides/${name}.html`), "utf8")).replaceAll('="assets/', '="/slides/assets/');

let lease;
export const engines = {};
test.before(async () => {
  lease = await acquireResourceLock({ kind: "qa", slots: 2 });
  engines.chromium = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  engines.webkit = await webkit.launch();
});
test.after(async () => {
  await Promise.all(Object.values(engines).map(b => b.close()));
  await lease?.();
});

export async function openDeck(t, engine, markup, { init, time, path: address = "/", ...options } = {}) {
  const context = await engines[engine].newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "reduce", ...options });
  t.after(() => context.close());
  await context.route(ORIGIN + "/**", async route => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname);
    if (path === "/") return route.fulfill({ contentType: "text/html", body: markup });
    const file = resolve(ROOT, "." + path);
    if (!file.startsWith(ROOT + sep)) return route.fulfill({ status: 403 });
    try { await route.fulfill({ contentType: TYPES[extname(file)] || "application/octet-stream", body: await readFile(file) }); }
    catch { await route.fulfill({ status: 404 }); }
  });
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  if (time) await page.clock.install({ time: new Date(time) }); // the page's own clock: it runs on, and page.clock moves it
  await page.goto(ORIGIN + address);
  await page.waitForFunction(() => window.Deck?.current());
  return page;
}
export const where = page => page.evaluate(() => `${Deck.current().id}/${Deck.current().dataset.shown}`);
