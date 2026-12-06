// The scene component (components/scene, docs/scenes.md): the deck bridge, the in-frame runtime and their QA checks.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium, webkit } from "playwright";
import { acquireResourceLock } from "../qa-lock.mjs";
import { checkScenes, holdFor } from "../qa-scenes.mjs";
import { readySlide, trackNetwork } from "../qa-features.mjs";
import { assetTree } from "../lib.mjs";
import { lint } from "../lint.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SCENE = "examples/catalog/assets/scenes/round-trips.html";
const CATALOG = join(ROOT, "examples/catalog/index.html");
const deckPage = (body, config = "") => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Scene regression</title><script id="deck-config" type="application/json">{"title":"Scene regression","sections":{"Test":1}${config}}</script><link rel="stylesheet" href="/core/deck.css"><link id="theme" rel="stylesheet" href="/templates/community/theme.css"><link rel="stylesheet" href="/components/components.css"><body>${body}<script src="/core/deck.js"></script><script src="/components/components.js"></script></body></html>`;
const slide = (id, body) => `<section class="slide" id="${id}" data-title="${id}" data-section="Test"><h2 class="title">${id}</h2>${body}</section>`;
const scene = (steps, src = `/${SCENE}`) => `<figure class="scene" data-steps="${steps}"><iframe class="scene-frame" data-src="${src}" title="Sample scene" tabindex="-1"></iframe></figure>`;
const pages = {
  "/hop.html": deckPage(slide("intro", "") + slide("hop", scene(3, "/hop/round-trips.html")) + slide("close", "")),
  "/mismatch.html": deckPage(slide("intro", "") + slide("wrong", scene(2)) + slide("close", "")),
  "/idle.html": deckPage(slide("intro", "") + slide("still", scene(3)) + slide("close", ""), ',"idle":1'),
  "/plain.html": deckPage(slide("intro", "") + slide("still", scene(3)) + slide("close", "")),
  // A caption step before the scene and one after it; the scene gives up after 1 s.
  "/around.html": deckPage(slide("intro", "") + slide("still", `<p class="sub" id="cap-b" data-step>Before</p>${scene(3).replace('data-steps="3"', 'data-steps="3" data-timeout="1000"')}<p class="sub" id="cap-a" data-step>After</p>`) + slide("close", "")),
  "/print.html": deckPage(slide("intro", "") + slide("still", scene(3).replace("</figure>", `<img class="scene-poster" src="/examples/catalog/assets/scenes/round-trips.png" alt="The last step"></figure>`)) + slide("close", ""))
};
// Records every step message a scene frame receives, in window.__sceneSteps of that frame.
const recordSteps = () => { if (window !== top) addEventListener("message", e => { if (e.source === parent && e.data?.deckScene === "step") (window.__sceneSteps ||= []).push({ step: e.data.step, instant: e.data.instant }); }); };
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
let browser, server, base, lease;

test.before(async () => {
  lease = await acquireResourceLock({ kind: "qa", slots: 2 });
  server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://fixture.test").pathname);
    if (pages[path]) { res.setHeader("Content-Type", "text/html"); res.end(pages[path]); return; }
    // The same scene, but on another origin (localhost, not 127.0.0.1): a redirect the deck must refuse.
    if (path === "/hop/round-trips.html") { res.writeHead(302, { Location: `http://localhost:${server.address().port}/${SCENE}` }).end(); return; }
    const file = resolve(ROOT, "." + path);
    if (!file.startsWith(ROOT + sep)) { res.writeHead(403).end(); return; }
    try { const data = await readFile(file); res.setHeader("Content-Type", types[extname(file)] || "application/octet-stream"); res.end(data); }
    catch { res.writeHead(404).end(); }
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch();
});
test.after(async () => {
  await browser?.close();
  if (server) await new Promise(r => server.close(r));
  await lease?.();
});

test("a slide that uses a scene brings the scene page, its runtime and its data", async () => {
  const refs = await assetTree(await readFile(join(ROOT, "slides/scene.html"), "utf8"));
  assert.deepEqual(refs.sort(), ["assets/data/round-trips.js", "assets/scenes/round-trips.html", "assets/scenes/round-trips.png", "assets/scenes/scene-frame.js"]);
});

test("scene QA passes on the catalog: every step both ways, leave mid-motion, reduced motion, an early key", async () => {
  const found = await checkScenes({ browser, deck: { name: "catalog", index: CATALOG, path: "examples/catalog/index.html", html: await readFile(CATALOG, "utf8") }, base, ids: ["scene"] });
  assert.deepEqual(found.problems, []);
  assert.deepEqual(found.checks.map(c => [c.check, c.state]), [["scene-playback-reduced", "passed"], ["scene-playback-motion", "passed"], ["scene-early-key", "passed"]]);
});

test("the docs say what stills shoots (the embedded page, reduced motion) and that ?still is the standalone preview", async () => {
  const [docs, stills] = await Promise.all(["docs/scenes.md", "tools/stills.mjs"].map(f => readFile(join(ROOT, f), "utf8")));
  // What stills does: the real deck with reduced motion, never the ?still switch.
  assert.match(stills, /reducedMotion: "reduce"/);
  assert.doesNotMatch(stills, /[?&]still\b/);
  assert(!/what screenshots use/.test(docs), "docs/scenes.md says ?still is what screenshots use");
  assert(/`npm run stills`[^\n]*embedded[^\n]*reduced motion/.test(docs), "docs/scenes.md doesn't say stills shoots the embedded page with reduced motion");
  assert(/`\?still`[^\n]*standalone/.test(docs), "docs/scenes.md doesn't say ?still is the standalone preview switch");
});

const FIXTURE = join(ROOT, "tools/tests/fixtures/scenes/deck.html");
const fixtureDeck = async () => ({ name: "fixture", index: FIXTURE, path: "tools/tests/fixtures/scenes/deck.html", html: await readFile(FIXTURE, "utf8") });

test("scene QA drives each scene by its own steps: a caption step first, then two scenes on one slide", async () => {
  const found = await checkScenes({ browser, deck: await fixtureDeck(), base, ids: ["pair"], settleMs: 4000 });
  assert.deepEqual(found.problems, []);
  assert.deepEqual(found.checks.map(c => [c.check, c.state]), [["scene-playback-reduced", "passed"], ["scene-playback-motion", "passed"], ["scene-early-key", "passed"]]);
});

test("scene QA presses early on every scene slide, holding each page back inside its own timeout", async () => {
  // #quick gives its frame 1 s, so a fixed 1.5 s hold makes it fail; #pair after it must get its early key too.
  const found = await checkScenes({ browser, deck: await fixtureDeck(), base, ids: ["quick", "pair"], settleMs: 4000 });
  assert.deepEqual(found.problems, []);
  assert.deepEqual(found.checks.find(c => c.check === "scene-early-key"), { check: "scene-early-key", state: "passed", slides: ["quick", "pair"] });
  assert.equal(holdFor(1000), 500);
  assert.equal(holdFor(10000), 1500);
});

test("scene QA watches every scene on a slide: a broken second scene fails it", async () => {
  const found = await checkScenes({ browser, deck: await fixtureDeck(), base, ids: ["stuck"], settleMs: 3000 });
  const motion = found.problems.find(p => p.check === "scene-playback" && /\bmotion\)/.test(p.where));
  assert(motion?.errors.some(e => /scene 2 of 2/.test(e)), JSON.stringify(found.problems));
});

test("jumping to a step draws the same frame as stepping there, forward and back", async t => {
  const context = await browser.newContext({ viewport: { width: 960, height: 480 }, offline: true });
  t.after(() => context.close());
  const page = await context.newPage();
  const url = pathToFileURL(join(ROOT, SCENE)).href;
  // What the frame shows: every stage element's classes, text and the computed styles that draw it.
  const frame = () => page.evaluate(() => [Scene.stage, ...Scene.stage.querySelectorAll("*")].map(el => {
    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    return [el.className, el.childElementCount ? "" : el.textContent, cs.opacity, cs.color, cs.backgroundColor, cs.borderColor, cs.transform, cs.visibility, Math.round(r.width), Math.round(r.height)].join("|");
  }));
  const direct = [];
  for (let n = 0; n <= 3; n++) {
    await page.goto(`${url}?still&step=${n}`);
    assert.equal(await page.evaluate(() => Scene.step), n);
    direct.push(await frame());
  }
  await page.goto(`${url}?still`);
  for (let n = 1; n <= 3; n++) {
    await page.keyboard.press("ArrowRight");
    assert.equal(await page.evaluate(() => Scene.step), n);
    assert.deepEqual(await frame(), direct[n], `stepping forward to ${n} differs from ?step=${n}`);
  }
  for (let n = 2; n >= 0; n--) {
    await page.keyboard.press("ArrowLeft");
    assert.deepEqual(await frame(), direct[n], `stepping back to ${n} differs from ?step=${n}`);
  }
  // A held key (auto-repeat) doesn't run through the steps.
  await page.keyboard.down("ArrowRight");
  await page.keyboard.down("ArrowRight");
  await page.keyboard.up("ArrowRight");
  assert.equal(await page.evaluate(() => Scene.step), 1);
});

test("reverse steps are instant: the deck sends them as held frames, and the runtime never plays backwards", async t => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "no-preference" });
  t.after(() => context.close());
  await context.addInitScript(() => { if (window !== top) addEventListener("message", e => { if (e.source === parent && e.data?.deckScene === "step") (window.__sceneSteps ||= []).push(e.data); }); });
  const page = await context.newPage();
  // The runtime on its own, asked for one step back without the instant flag.
  await page.goto(`${base}${SCENE}?step=3`);
  await page.evaluate(() => Scene.go(2));
  assert.deepEqual(await page.evaluate(() => [Scene.step, Scene.busy]), [2, 0]);
  await page.evaluate(() => Scene.go(3));
  assert(await page.evaluate(() => Scene.busy) > 0, "one step forward with motion plays");
  // The deck: forward with motion, back as a held frame.
  await page.goto(`${base}idle.html#still`);
  const frame = await (await page.waitForSelector("#still iframe.scene-frame")).contentFrame();
  await frame.waitForFunction(() => window.Scene?.step === 0 && Scene.active);
  await page.keyboard.press("ArrowRight");
  await frame.waitForFunction(() => Scene.step === 1);
  await page.keyboard.press("ArrowLeft");
  await frame.waitForFunction(() => Scene.step === 0);
  const sent = (await frame.evaluate(() => window.__sceneSteps)).slice(-2).map(m => [m.step, m.instant]);
  assert.deepEqual(sent, [[1, false], [0, true]]);
});

test("going back into a scene that hasn't loaded opens on its last step, settled, without playing it", async t => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "no-preference" });
  t.after(() => context.close());
  await context.addInitScript(recordSteps);
  const page = await context.newPage();
  await page.goto(`${base}plain.html#close`);
  await page.waitForFunction(() => Deck.current()?.id === "close");
  assert.equal(await page.evaluate(() => document.querySelector("#still .scene").dataset.state), undefined, "the scene must not have loaded yet");
  await page.keyboard.press("ArrowLeft");
  const frame = await (await page.waitForSelector("#still iframe.scene-frame")).contentFrame();
  await frame.waitForFunction(() => window.Scene?.step === 3 && Scene.active);
  await page.waitForTimeout(200);
  const sent = await frame.evaluate(() => window.__sceneSteps || []);
  assert(!sent.some(m => m.instant === false), `entering backwards played a step: ${JSON.stringify(sent)}`);
  assert.deepEqual(await frame.evaluate(() => [Scene.step, Scene.busy]), [3, 0]);
});

test("a neighbouring scene that became ready while the deck rested wakes when its slide opens", async t => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "no-preference" });
  t.after(() => context.close());
  let release;
  const held = new Promise(ok => { release = ok; });
  await context.route(url => url.pathname.endsWith("/round-trips.html"), async route => { await held; await route.continue(); });
  const page = await context.newPage();
  await page.goto(`${base}idle.html#intro`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.documentElement.classList.contains("is-resting"), null, { timeout: 9000 });
  release();
  await page.waitForFunction(() => document.querySelector("#still .scene").dataset.state === "ready");
  const frame = await (await page.$("#still iframe.scene-frame")).contentFrame();
  await frame.waitForFunction(() => document.documentElement.classList.contains("is-paused"));
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(() => Deck.current().id === "still");
  const woke = await frame.waitForFunction(() => Scene.active && !document.documentElement.classList.contains("is-paused"), null, { timeout: 2000 }).then(() => true, () => false);
  assert(woke, "the scene stayed paused after its slide opened");
});

test("a scene that never loads fails visibly in time, Space moves on, and Retry loads it", async t => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "no-preference" });
  t.after(() => context.close());
  let requests = 0;
  await context.route(url => url.pathname.endsWith("/round-trips.html"), route => ++requests === 1 ? route.fulfill({ status: 404, contentType: "text/html", body: "<h1>Not found</h1>" }) : route.continue());
  const page = await context.newPage();
  const errors = [];
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(`${base}print.html#still`);
  const fig = await page.waitForSelector("#still .scene");
  const failed = await page.waitForFunction(f => f.dataset.state === "failed", fig, { timeout: 5000 }).then(() => true, () => false);
  assert(failed, `the scene is still "${await fig.evaluate(f => f.dataset.state)}" 5 s after a 404`);
  assert(await page.isVisible("#still .scene-poster"), "a failed scene shows its poster");
  // Retry sits on top of the poster: the element at its centre is the button itself.
  const onTop = await page.$eval("#still .scene-retry", b => { const r = b.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b; });
  assert(onTop, "Retry is hidden under the poster");
  assert(errors.some(e => /did not load/.test(e)), JSON.stringify(errors));
  await page.keyboard.press(" ");
  assert.equal(await page.evaluate(() => Deck.current().id), "close", "Space stepped through a scene that never loaded");
  await page.keyboard.press("ArrowLeft");
  assert.equal(await page.evaluate(() => Deck.current().id), "still");
  await page.click("#still .scene-retry");
  await page.waitForFunction(f => f.dataset.state === "ready", fig);
  assert.equal(await page.$("#still .scene-fail"), null);
  const frame = await (await fig.$("iframe.scene-frame")).contentFrame();
  await frame.waitForFunction(() => Scene.step === 0 && Scene.active);
  await page.keyboard.press(" ");
  assert.equal(await page.evaluate(() => Deck.current().id), "still");
  await frame.waitForFunction(() => Scene.step === 1);
});

// around.html: where the deck is, which captions are shown, how many of the scene's markers, and the scene's state.
const around = page => page.evaluate(() => {
  const slide = document.getElementById("still"), fig = slide.querySelector(".scene"), on = id => document.getElementById(id).classList.contains("is-shown");
  return { at: Deck.current().id, before: on("cap-b"), scene: fig.querySelectorAll(".scene-step.is-shown").length, after: on("cap-a"), state: fig.dataset.state ?? null };
});
// The scene page's first request waits `ms`, then fails (404) or arrives (a slow page); later ones go straight through,
// or with later: "404", fail at once.
async function firstSceneRequest(context, ms, outcome, later = "continue") {
  let n = 0;
  await context.route(url => url.pathname.endsWith("/round-trips.html"), async route => {
    if (++n > 1) return later === "404" ? route.fulfill({ status: 404, contentType: "text/html", body: "<h1>Not found</h1>" }) : route.continue();
    await new Promise(ok => setTimeout(ok, ms));
    await (outcome === "404" ? route.fulfill({ status: 404, contentType: "text/html", body: "<h1>Not found</h1>" }) : route.continue()).catch(() => {});
  });
}
// Opens around.html on the scene slide, shows the caption before it, presses into the scene's first step while it
// loads, and waits for it to fail.
async function failOnFirstStep(page) {
  await page.goto(`${base}around.html#still`, { waitUntil: "commit" });
  await page.waitForFunction(() => window.Deck?.current()?.id === "still");
  await page.keyboard.press(" ");
  await page.keyboard.press(" ");
  assert.deepEqual(await around(page), { at: "still", before: true, scene: 1, after: false, state: "loading" });
  await page.waitForFunction(() => document.querySelector("#still .scene").dataset.state === "failed", null, { timeout: 4000 });
}

test("a failed scene's unseen steps stay off the slide both ways: back and forward, and re-entered from either side", async t => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "no-preference" });
  t.after(() => context.close());
  await firstSceneRequest(context, 3000, "404");
  const page = await context.newPage();
  await failOnFirstStep(page);
  const key = async k => { await page.keyboard.press(k); return around(page); };
  // Back over the scene's one shown step, then forward: the caption after it, not the invisible step again.
  assert.deepEqual(await key("ArrowLeft"), { at: "still", before: true, scene: 0, after: false, state: "failed" });
  assert.deepEqual(await key("ArrowRight"), { at: "still", before: true, scene: 0, after: true, state: "failed" });
  assert.equal((await key("ArrowRight")).at, "close");
  // From after: every step back is one you can see, then the slide before.
  assert.deepEqual(await key("ArrowLeft"), { at: "still", before: true, scene: 0, after: true, state: "failed" });
  assert.deepEqual(await key("ArrowLeft"), { at: "still", before: true, scene: 0, after: false, state: "failed" });
  assert.deepEqual(await key("ArrowLeft"), { at: "still", before: false, scene: 0, after: false, state: "failed" });
  assert.equal((await key("ArrowLeft")).at, "intro");
  // From before: two presses, both visible, then on to the next slide.
  assert.equal((await key("ArrowRight")).at, "still");
  assert.deepEqual(await key("ArrowRight"), { at: "still", before: true, scene: 0, after: false, state: "failed" });
  assert.deepEqual(await key("ArrowRight"), { at: "still", before: true, scene: 0, after: true, state: "failed" });
  assert.equal((await key("ArrowRight")).at, "close");
});

test("a failed scene's steps stay off while a Retry loads, and after a Retry that fails too", async t => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "no-preference" });
  t.after(() => context.close());
  await firstSceneRequest(context, 3000, "404", "404");
  const page = await context.newPage();
  await failOnFirstStep(page);
  await page.click("#still .scene-retry");
  // While the Retry loads, Space reveals the caption after the scene, not a step nobody can see.
  await page.keyboard.press(" ");
  assert.deepEqual(await around(page), { at: "still", before: true, scene: 1, after: true, state: "loading" });
  await page.waitForFunction(() => document.querySelector("#still .scene").dataset.state === "failed", null, { timeout: 4000 });
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowRight");
  assert.deepEqual(await around(page), { at: "still", before: true, scene: 0, after: true, state: "failed" });
});

test("Retry keeps every reveal the presenter made and brings back only the scene's steps still to come", async t => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "no-preference" });
  t.after(() => context.close());
  await firstSceneRequest(context, 3000, "404");
  const page = await context.newPage();
  await failOnFirstStep(page);
  // Retry before going further: the scene's next two steps come back, in front of the caption after it.
  await page.click("#still .scene-retry");
  await page.waitForFunction(() => document.querySelector("#still .scene").dataset.state === "ready");
  assert.deepEqual(await around(page), { at: "still", before: true, scene: 1, after: false, state: "ready" });
  const frame = await (await page.$("#still iframe.scene-frame")).contentFrame();
  await frame.waitForFunction(() => Scene.step === 1);
  await page.keyboard.press(" ");
  await frame.waitForFunction(() => Scene.step === 2);
  await page.keyboard.press(" ");
  await page.keyboard.press(" ");
  assert.deepEqual(await around(page), { at: "still", before: true, scene: 3, after: true, state: "ready" });
});

test("a scene that becomes ready late, or after Retry, never hides a caption revealed meanwhile", async t => {
  for (const how of ["late", "retry"]) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "no-preference" });
    t.after(() => context.close());
    // Late: the page arrives 2 s in, after the 1 s timeout. Retry: it never does, and the second request works.
    await firstSceneRequest(context, how === "late" ? 2000 : 3000, how === "late" ? "slow" : "404");
    const page = await context.newPage();
    await failOnFirstStep(page);
    await page.keyboard.press(" ");
    assert.deepEqual(await around(page), { at: "still", before: true, scene: 1, after: true, state: "failed" }, how);
    if (how === "retry") await page.click("#still .scene-retry");
    await page.waitForFunction(() => document.querySelector("#still .scene").dataset.state === "ready", null, { timeout: 4000 });
    // The presenter is past the scene, so its steps count as shown: the caption stays, and the scene opens on its end.
    assert.deepEqual(await around(page), { at: "still", before: true, scene: 3, after: true, state: "ready" }, how);
    const frame = await (await page.$("#still iframe.scene-frame")).contentFrame();
    await frame.waitForFunction(() => Scene.step === 3);
    await page.keyboard.press(" ");
    assert.equal((await around(page)).at, "close", how);
  }
});

test("a scene that redirects to another origin is refused: no handshake, no messages, a visible fallback", async t => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "no-preference" });
  t.after(() => context.close());
  await context.addInitScript(recordSteps);
  const page = await context.newPage();
  await page.goto(`${base}hop.html#hop`);
  const fig = await page.waitForSelector("#hop .scene");
  await page.waitForFunction(f => f.dataset.state !== "loading", fig, { timeout: 5000 }).catch(() => {});
  assert.equal(await fig.evaluate(f => f.dataset.state), "failed");
  const frame = await (await fig.$("iframe.scene-frame")).contentFrame();
  assert.match(frame.url(), /^http:\/\/localhost:/);
  assert.deepEqual(await frame.evaluate(() => window.__sceneSteps ?? []), [], "the deck sent steps to a page on another origin");
});

test("printing shows a scene's poster in place of its frame, even for a scene that never loaded; the screen shows the frame", async t => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "reduce" });
  t.after(() => context.close());
  const page = await context.newPage();
  await page.goto(`${base}print.html#close`);
  await page.waitForFunction(() => Deck.current()?.id === "close");
  const look = () => page.evaluate(() => {
    const fig = document.querySelector("#still .scene"), img = fig.querySelector(".scene-poster"), frame = fig.querySelector("iframe.scene-frame");
    const r = img.getBoundingClientRect(), f = frame.getBoundingClientRect();
    return {
      state: fig.dataset.state ?? null,
      poster: getComputedStyle(img).display !== "none" && img.complete && img.naturalWidth > 0,
      frame: getComputedStyle(frame).visibility,
      inPlace: Math.abs(r.top - f.top) < 2 && Math.abs(r.left - f.left) < 2 && Math.abs(r.width - f.width) < 2
    };
  });
  await page.emulateMedia({ media: "print" });
  assert.deepEqual(await look(), { state: null, poster: true, frame: "hidden", inPlace: true });
  await page.emulateMedia({ media: "screen" });
  await page.keyboard.press("ArrowLeft");
  await page.waitForFunction(() => document.querySelector("#still .scene").dataset.state === "ready");
  const screen = await look();
  assert.deepEqual([screen.poster, screen.frame], [false, "visible"]);
});

// The title's ink: its text's client rects, which take in the descenders that overhang a tight line box.
const posterClearsTitle = page => page.evaluate(() => {
  const slide = document.getElementById("scene"), range = document.createRange();
  range.selectNodeContents(slide.querySelector(".title"));
  const ink = Math.max(...[...range.getClientRects()].map(r => r.bottom));
  const img = slide.querySelector(".scene-poster"), r = img.getBoundingClientRect(), fig = slide.querySelector(".scene").getBoundingClientRect();
  return { shown: getComputedStyle(img).display !== "none", ink: Math.round(ink), poster: Math.round(r.top), inFigure: r.top >= fig.top - 1 && r.bottom <= fig.bottom + 1 };
});

test("the poster sits inside the figure, below the title's descenders, in print and in the failure fallback, in two templates", async t => {
  for (const theme of ["community", "paper"]) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "reduce" });
    t.after(() => context.close());
    const page = await context.newPage();
    // Print, with the scene never visited.
    await page.goto(`${base}examples/catalog/index.html?res=auto&theme=${theme}#close`);
    await page.waitForFunction(() => Deck.current()?.id === "close");
    await page.emulateMedia({ media: "print" });
    const print = await posterClearsTitle(page);
    assert(print.shown && print.inFigure, `${theme}, print: ${JSON.stringify(print)}`);
    assert(print.poster >= print.ink, `${theme}, print: the poster (top ${print.poster}) covers the title's descenders (down to ${print.ink})`);
    // On screen, a scene that failed shows its poster behind Retry.
    await page.emulateMedia({ media: "screen" });
    await context.route(url => url.pathname.endsWith("/round-trips.html"), route => route.fulfill({ status: 404, contentType: "text/html", body: "<h1>Not found</h1>" }));
    await page.goto(`${base}examples/catalog/index.html?res=auto&theme=${theme}#scene`);
    await page.waitForFunction(() => document.querySelector("#scene .scene").dataset.state === "failed", null, { timeout: 5000 });
    const failed = await posterClearsTitle(page);
    assert(failed.shown && failed.inFigure, `${theme}, failed: ${JSON.stringify(failed)}`);
    assert(failed.poster >= failed.ink, `${theme}, failed: the poster (top ${failed.poster}) covers the title's descenders (down to ${failed.ink})`);
  }
});

test("lint warns about a scene without a poster (scene-poster)", async () => {
  const found = async html => (await lint(html, { browser })).filter(w => w.check === "scene-poster").map(w => w.slide);
  assert.deepEqual(await found(pages["/plain.html"]), ["still"]);
  assert.deepEqual(await found(pages["/print.html"]), []);
});

test("a single-file deck from npm run inline plays its scene: the embed marker survives a data: URL", async t => {
  const dir = await mkdtemp(join(tmpdir(), "scene-inline-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const out = join(dir, "catalog.html");
  await promisify(execFile)(process.execPath, [join(ROOT, "tools/inline.mjs"), join(ROOT, "examples/catalog"), out]);
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "no-preference", offline: true });
  t.after(() => context.close());
  const page = await context.newPage();
  await page.goto(`${pathToFileURL(out).href}?res=auto#scene`);
  const fig = await page.waitForSelector("#scene .scene");
  await page.waitForFunction(f => f.dataset.state === "ready", fig, { timeout: 8000 }).catch(() => {});
  assert.equal(await fig.evaluate(f => f.dataset.state), "ready");
  const frame = await (await fig.$("iframe.scene-frame")).contentFrame();
  assert.match(frame.url(), /^data:text\/html/);
  await frame.waitForFunction(() => Scene.embedded && Scene.step === 0 && Scene.active);
  await page.keyboard.press("ArrowRight");
  await frame.waitForFunction(() => Scene.step === 1);
  assert.equal(await page.evaluate(() => Deck.current().id), "scene");
});

test("a jump cancels a finished s.animate() that fills forwards, and its promise tells cancelled from finished", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(`${base}${SCENE}?step=1`);
  const r = await page.evaluate(async () => {
    const el = document.getElementById("packet");
    const before = getComputedStyle(el).opacity;
    const done = await Scene.animate(el, [{ opacity: 0.25 }, { opacity: 0.5 }], { duration: 30, fill: "forwards" });
    const held = getComputedStyle(el).opacity, busy = Scene.busy;
    Scene.go(3, { instant: true });
    const after = getComputedStyle(el).opacity, left = el.getAnimations().length;
    const cut = Scene.animate(el, [{ opacity: 0.25 }, { opacity: 0.5 }], { duration: 5000, fill: "forwards" });
    Scene.go(1, { instant: true });
    return { before, done, held, busy, after, left, cut: await cut };
  });
  assert.deepEqual(r, { before: "0", done: true, held: "0.5", busy: 0, after: "0", left: 0, cut: false });
});

// Desktop engines don't autosize, so they may not report the property; where one does, it must be 100%.
test("text inside a scene keeps its size on iOS (no text autosizing)", async t => {
  let safari;
  try { safari = await webkit.launch(); } catch (e) { t.skip(`Playwright WebKit is unavailable: ${e.message.split("\n")[0]}`); return; }
  t.after(() => safari.close());
  for (const engine of [browser, safari]) {
    const page = await engine.newPage();
    await page.goto(`${base}${SCENE}?still`);
    const { rule, computed } = await page.evaluate(() => ({
      rule: [...document.styleSheets].some(s => { try { return [...s.cssRules].some(r => r.selectorText === "html" && /text-size-adjust:\s*100%/.test(r.cssText)); } catch { return false; } }) || [...document.querySelectorAll("style")].some(s => /html\{-webkit-text-size-adjust:100%/.test(s.textContent)),
      computed: getComputedStyle(document.documentElement).getPropertyValue("-webkit-text-size-adjust")
    }));
    assert(rule, "scene-frame.js must set html{-webkit-text-size-adjust:100%}");
    if (computed) assert.equal(computed, "100%");
    await page.close();
  }
});

test("a scene whose figure gives it the wrong number of steps is an error", async t => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "reduce" });
  t.after(() => context.close());
  const page = await context.newPage();
  const errors = [];
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(`${base}mismatch.html#wrong`);
  await page.waitForFunction(() => document.querySelector(".scene").dataset.state === "ready");
  await page.waitForTimeout(100);
  assert(errors.some(e => /has 3 steps, but its figure gives it 2/.test(e)), JSON.stringify(errors));
});

test("QA's network-quiet wait survives a frame that loads after a media player slide", async t => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "reduce" });
  t.after(() => context.close());
  const page = await context.newPage();
  const quiet = trackNetwork(page);
  // In the catalog, the player's clip and then a frame leave Playwright's own networkidle lost for good.
  await page.goto(`${base}examples/catalog/index.html?res=auto`, { waitUntil: "networkidle" });
  for (const id of ["player", "scene"]) {
    await page.evaluate(id => Deck.goTo(document.getElementById(id)), id);
    await readySlide(page, id);
    await quiet({ timeout: 5000 });
  }
  assert.equal(await page.evaluate(() => Deck.current().id), "scene");
});

test("idle rest pauses the scene and settles it; input wakes it", async t => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "no-preference" });
  t.after(() => context.close());
  const page = await context.newPage();
  await page.goto(`${base}idle.html#still`);
  const frame = await (await page.waitForSelector("#still iframe.scene-frame")).contentFrame();
  await frame.waitForFunction(() => window.Scene?.step === 0 && Scene.active);
  const paused = () => frame.evaluate(() => document.documentElement.classList.contains("is-paused"));
  assert.equal(await paused(), false);
  await page.waitForFunction(() => document.documentElement.classList.contains("is-resting"), null, { timeout: 9000 });
  await frame.waitForFunction(() => document.documentElement.classList.contains("is-paused") && Scene.busy === 0);
  await page.mouse.move(10, 10);
  await page.mouse.move(40, 40);
  await frame.waitForFunction(() => !document.documentElement.classList.contains("is-paused"));
  assert.equal(await frame.evaluate(() => Scene.step), 0);
});
