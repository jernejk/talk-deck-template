import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { EventEmitter } from "node:events";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { resolve, dirname, extname, join, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { chromium, webkit } from "playwright";
import { acquireResourceLock } from "../qa-lock.mjs";
import { readySlide, watchPage } from "../qa-features.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const html = body => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Workshop regression</title><script id="deck-config" type="application/json">{"title":"Workshop regression","sections":{"Test":1}}</script><link rel="stylesheet" href="/core/deck.css"><link id="theme" rel="stylesheet" href="/templates/community/theme.css"><link rel="stylesheet" href="/components/components.css"><body>${body}<script src="/core/deck.js"></script><script src="/components/components.js"></script></body></html>`;
const slide = (id, body, attrs = "") => `<section class="slide" id="${id}" data-title="${id}" data-section="Test" ${attrs}><h2 class="title">${id}</h2>${body}</section>`;
const clip = n => `<figure class="video"><video muted loop playsinline preload="none" poster="/slides/assets/sample/demo-poster.png" src="/slides/assets/sample/demo.mp4?clip=${n}"></video></figure>`;
const embed = src => `<figure class="embed" data-step><div class="embed-bar"><span class="embed-url">Local demo</span></div><div class="embed-view"><iframe class="embed-frame" data-src="${src}" title="Workshop example"></iframe></div></figure>`;
const controls = '<textarea id="text"></textarea><select id="select"><option>One</option></select><div contenteditable="true" id="editor"><span id="editable-child">Edit</span></div><div role="slider" tabindex="0" id="slider" aria-valuenow="0" aria-valuemin="0" aria-valuemax="10">Slider</div><div data-deck-interactive tabindex="0" id="custom">Custom editor</div><button id="button">Action</button><a id="link" href="#intro">Link</a><video id="native-video" controls></video><figure class="video"><video id="plain-clip" src="/slides/assets/sample/demo.mp4" muted loop playsinline preload="none"></video></figure><p id="ordinary">Slide body</p>';
const fixture = html(slide("intro", controls) + slide("clips", `<div data-step>${clip(1)}</div><figure class="video" data-step>${clip(2).match(/<video[\s\S]*<\/video>/)[0]}</figure>`) + slide("nested", embed("/child.html")) + slide("live", embed("/child.html").replace(" data-step", ' data-cap="1"').replace('<iframe', '<img class="embed-shot" src="/slides/assets/sample/demo-poster.png" alt="Local fallback"><iframe')) + slide("timed", '<div data-step><span data-type="A long typed workshop example that keeps going." data-delay="1"></span></div><strong data-step data-count="100">100</strong>') + slide("image", '<figure class="shot"><img src="/slides/assets/sample/demo-poster.png" alt="Local screenshot"></figure>') + slide("close", ""));
let browser, safari, server, base, lease;
const sockets = new Set();
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".mp4": "video/mp4", ".mp3": "audio/mpeg", ".woff2": "font/woff2" };
let many, youtube, lifecycle;
const stepHide = html(slide("room",
  '<p id="setup" data-step-hide="results">Setup that leaves</p>' +
  '<span id="deco" aria-hidden="true" data-step-hide="results">✦</span>' +
  '<ul id="results" data-step="results"><li>Result</li></ul>' +
  '<p id="by-number" data-step-hide="2">Leaves after the second step</p>' +
  '<p id="late" data-step="last">Last line</p>' +
  '<p id="typo" data-step-hide="nope">Never leaves</p>', 'data-chrome-off="last"') + slide("close", ""));

test.before(async () => {
  lease = await acquireResourceLock({ kind: process.env.WORKSHOP_TEST_EXCLUSIVE ? "perf" : "qa", slots: 2 });
  const figures = await Promise.all(["video", "player"].map(async name => (await readFile(join(ROOT, `slides/${name}.html`), "utf8")).match(/<figure[\s\S]*?<\/figure>/)[0].replaceAll('="assets/', '="/slides/assets/')));
  youtube = html(slide("youtube", (await readFile(join(ROOT, "slides/youtube.html"), "utf8")).match(/<figure[\s\S]*?<\/figure>/)[0].replaceAll('="assets/', '="/slides/assets/')) + slide("close", ""));
  many = html(slide("intro", "") + Array.from({ length: 12 }, (_, i) => slide(`v${i}`, figures[i % 2].replace("demo.mp4", `demo.mp4?clip=${i}`))).join("") + Array.from({ length: 12 }, (_, i) => slide(`e${i}`, embed(`/child.html?child=${i}`).replace(" data-step", ""))).join("") + Array.from({ length: 36 }, (_, i) => slide(`s${i}`, "", i === 35 ? "data-hidden" : "")).join("") + slide("close", ""));
  const fallback = embed("/child.html").replace('<iframe', '<img class="embed-shot" src="/slides/assets/sample/demo-poster.png" alt="Local fallback"><iframe');
  lifecycle = html(
    slide("timer", '<div class="timer" data-time="0:05" data-autostart></div>') +
    slide("stepped", '<div data-step>' + fallback + '</div>') +
    slide("loading", embed("/slow-demo.html")) +
    slide("scrub", figures[1]) +
    slide("travel", '<svg viewBox="0 0 100 10"><g class="mx-travel" style="--t:4s"><path d="M0 5H100"/><circle r="2"/></g></svg>') +
    slide("extra", "", "data-hidden")
  ).replace('"sections":{"Test":1}', '"sections":{"Test":1},"idle":1');
  server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://fixture.test").pathname);
    if (path === "/lifecycle.html") { res.setHeader("Content-Type", "text/html"); res.end(lifecycle); return; }
    if (path === "/step-hide.html") { res.setHeader("Content-Type", "text/html"); res.end(stepHide); return; }
    if (path === "/fixture.html" || path === "/many.html" || path === "/youtube.html" || path === "/child.html") { res.setHeader("Content-Type", "text/html"); res.end(path === "/fixture.html" ? fixture : path === "/many.html" ? many : path === "/youtube.html" ? youtube : '<!doctype html><title>Child</title><p>Ready.</p>'); return; }
    const file = resolve(ROOT, "." + path);
    if (!file.startsWith(ROOT + sep)) { res.writeHead(403).end(); return; }
    try { const data = await readFile(file); res.setHeader("Content-Type", types[extname(file)] || "application/octet-stream");
      res.setHeader("Accept-Ranges", "bytes");
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
      if (range) {
        const start = Number(range[1]), end = range[2] ? Math.min(Number(range[2]), data.length - 1) : data.length - 1;
        if (start >= data.length || end < start) { res.writeHead(416).end(); return; }
        res.writeHead(206, { "Content-Range": `bytes ${start}-${end}/${data.length}`, "Content-Length": end - start + 1 }).end(data.subarray(start, end + 1));
      } else res.end(data); } catch { res.writeHead(404).end(); }
  });
  server.on("connection", s => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  safari = await webkit.launch();
});
test.after(async () => {
  await Promise.all([browser?.close(), safari?.close()]);
  for (const s of sockets) s.destroy();
  if (server) await new Promise(r => server.close(r));
  await lease?.();
});
async function pageFor(t, engine = browser, options = {}) {
  const context = await engine.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "reduce", ...options });
  t.after(() => context.close());
  return context.newPage();
}
const go = async (p, id, end = false) => p.evaluate(([id, end]) => Deck.goTo(document.getElementById(id), { stepMode: end ? "end" : "start" }), [id, end]);

test("background glow settles on content, keeps drifting on covers and respects reduced motion", async t => {
  const p = await pageFor(t, browser, { reducedMotion: "no-preference" });
  const glow = () => p.evaluate(() => ["::before", "::after"].map(pseudo => {
    const css = getComputedStyle(Deck.current().querySelector(".slide-glow"), pseudo);
    return css.animationName === "none" ? "off" : css.animationIterationCount;
  }));
  for (const theme of ["community", "aurora"]) {
    await p.goto(base + "/examples/catalog/index.html?theme=" + theme);
    const drift = ["infinite", theme === "aurora" ? "infinite" : "off"];
    assert.deepEqual(await glow(), drift);
    await go(p, "agenda-list");
    assert.deepEqual(await glow(), ["1", theme === "aurora" ? "1" : "off"]);
    await p.evaluate(() => Deck.current().dataset.glow = "drift");
    assert.deepEqual(await glow(), drift);
    await p.emulateMedia({ reducedMotion: "reduce" });
    assert.deepEqual(await glow(), ["off", "off"]);
    await p.emulateMedia({ reducedMotion: "no-preference" });
  }
});

test("a jump writes active state only on the two slides involved", async t => {
  const p = await pageFor(t);
  await p.goto(base + "/many.html");
  const result = await p.evaluate(() => {
    const all = [...document.querySelectorAll("section.slide")];
    const observer = new MutationObserver(() => {});
    for (const s of all) observer.observe(s, { attributes: true, attributeFilter: ["aria-hidden", "inert", "class"] });
    const touched = () => [...new Set(observer.takeRecords().map(r => r.target.id))].sort();
    Deck.goTo(document.getElementById("s34"));
    const jump = touched();
    Deck.goTo(Deck.current());
    return { jump, repeat: touched(), correct: all.every(s => {
      const on = s === Deck.current();
      return s.classList.contains("is-active") === on && s.inert === !on && s.getAttribute("aria-hidden") === String(!on);
    }) };
  });
  assert.deepEqual(result, { jump: ["intro", "s34"], repeat: [], correct: true });
  await go(p, "s35");
  assert.equal(await p.locator(".nav-picker select").inputValue(), "60");
  await p.keyboard.press("h");
  assert.equal(await p.evaluate(() => Deck.current().id), "close");
  assert.equal(await p.locator("#s35").getAttribute("aria-hidden"), "true");
  assert.equal(await p.locator(".nav-picker select").inputValue(), "61");
});

test("generated agenda jumps skip extras, retain order and work with keys and touch", async t => {
  const part = (id, section, content, attrs) => slide(id, content, attrs).replace('data-section="Test"', 'data-section="' + section + '"');
  const menu = '<ol class="agenda" data-auto data-jump></ol>';
  const markup = html(
    part("index", "Index", menu) + part("extra", "Demo", "", "data-hidden") +
    part("demo", "Demo", '<div class="sub"><b>one entrance</b></div><p class="sub" data-step>reveal</p>') +
    part("again", "Demo", "") + part("interlude", "Break", menu.replace(" data-jump", "")) +
    part("close", "End", menu, 'data-agenda-current="Demo"')
  ).replace('"sections":{"Test":1}', '"picker":"none","disableEndArrows":true,"agenda":[{"section":"Index"},{"section":"Demo","title":"Run it"},{"section":"End"},{"section":"Missing"}]');
  for (const engine of [browser, safari]) {
    const p = await pageFor(t, engine, { hasTouch: true, viewport: { width: 390, height: 844 } });
    await p.route("**/agenda.html", route => route.fulfill({ contentType: "text/html", body: markup }));
    await p.goto(base + "/agenda.html");
    assert.deepEqual(await p.locator("#index button").allTextContents(), ["Run it", "End"]);
    assert.equal(await p.locator("#interlude button").count(), 0);
    for (const sel of ["#interlude", "#close"]) {
      assert.equal(await p.locator(sel + " [aria-current] .agenda-title").textContent(), "Run it");
    }
    assert.ok(await p.locator('[data-action="prev"]').isDisabled());
    // The last agenda item jumps to close on tap. A drag on it should just go forward one.
    await p.locator("#index button").last().evaluate(button => {
      for (const [type, x] of [["touchstart", 220], ["touchend", 40]]) {
        const point = { clientX: x, clientY: 100 };
        button.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), {
          touches: type === "touchstart" ? [point] : [], changedTouches: [point]
        }));
      }
    });
    assert.equal(await p.evaluate(() => Deck.current().id), "demo");
    await go(p, "index");
    await p.getByRole("button", { name: "Run it" }).press("Enter");
    assert.equal(await p.evaluate(() => Deck.current().id), "demo");
    assert.equal(await p.locator("#demo .sub[data-r]").count(), 1);
    assert.equal(await p.locator("#demo .sub b[data-r]").count(), 0);
    assert.equal(await p.locator("#badge").isHidden(), true);
    assert.equal(await p.locator("#demo").getAttribute("data-shown"), "0");
    assert.equal(await p.evaluate(() => document.activeElement.id), "demo");
    await p.keyboard.press("End");
    assert.ok(await p.locator('[data-action="next"]').isDisabled());
    await p.keyboard.press("Home");
    await p.keyboard.press("c");
    assert.equal(await p.evaluate(() => document.activeElement.id), "close");
    await go(p, "index");
    await p.locator("#index button").last().tap();
    assert.equal(await p.evaluate(() => location.hash), "#close");
    assert.equal(await p.locator(".nav-picker").count(), 0);
  }
});

test("compact landscape and portrait keep workshop content reachable without horizontal clipping", async t => {
  for (const engine of [browser, safari]) {
    const p = await pageFor(t, engine);
    await p.goto(`${base}/examples/workshop/index.html?res=auto`);
    for (const [width, height] of [[320, 568], [390, 844], [568, 320], [844, 390], [915, 412], [932, 430]]) {
      await p.setViewportSize({ width, height });
      for (const id of ["agenda-schedule", "cli-run", "code", "pipeline", "takeaways", "speaker-card"]) {
        await go(p, id, true);
        const result = await p.evaluate(() => {
          const s = Deck.current(); s.scrollTop = 0;
          const title = s.querySelector("h1,h2").getBoundingClientRect();
          const code = s.querySelector(".code ol");
          s.scrollTop = s.scrollHeight;
          const foot = s.querySelector(".slide-foot")?.getBoundingClientRect();
          return { titleTop: title.top, horizontal: s.scrollWidth - s.clientWidth, code: code ? code.scrollWidth - code.clientWidth : 0, footBottom: foot?.bottom ?? 0, height: innerHeight };
        });
        assert.ok(result.titleTop >= -1 && result.horizontal <= 1 && result.code <= 1 && result.footBottom <= result.height + 1, JSON.stringify({ width, height, id, result }));
      }
    }
  }
});

// Windows WebKit reports a nonzero decoder position even on a bare, never-played
// file. Check the exact seek synchronously, then require the paused clock to hold.
async function checkPausedClips(clips, engine) {
  const times = () => clips.evaluateAll(list => list.map(v => v.paused ? v.currentTime : null));
  const before = await times();
  assert.ok(before.length && before.every(Number.isFinite), "Every clip must be paused");
  if (engine === safari && process.platform === "win32") {
    await clips.page().waitForTimeout(100);
    assert.deepEqual(await times(), before, "A hidden clip advanced while paused");
  } else assert.ok(before.every(time => time === 0));
}

test("reversing a video step resets only the hidden clip; reduced motion stays paused", async t => {
  for (const engine of [browser, safari]) {
    const p = await pageFor(t, engine, { reducedMotion: "no-preference" });
    await p.goto(`${base}/fixture.html?res=auto#clips`);
    await p.evaluate(() => Deck.next());
    await p.waitForFunction(() => !Deck.current().querySelectorAll("video")[0].paused);
    await p.evaluate(() => Deck.next());
    await p.waitForFunction(() => !Deck.current().querySelectorAll("video")[1].paused);
    const states = await p.evaluate(() => {
      Deck.prev();
      return [...document.querySelectorAll("#clips video")].map(x => ({ paused: x.paused, time: x.currentTime }));
    });
    assert.equal(states[0].paused, false); assert.equal(states[1].paused, true); assert.equal(states[1].time, 0);
    await p.waitForTimeout(100);
    await checkPausedClips(p.locator("#clips video").nth(1), engine);
    await p.evaluate(() => Deck.next());
    await p.waitForFunction(() => Deck.current().querySelectorAll("video")[1].currentTime > 0.1);
    assert.ok(await p.evaluate(() => {
      Deck.goTo(document.getElementById("close"), { stepMode: "start" });
      return [...document.querySelectorAll("#clips video")].every(x => x.paused && x.currentTime === 0);
    }));
    await p.emulateMedia({ reducedMotion: "reduce" });
    await go(p, "clips", true);
    assert.ok(await p.locator("#clips video").evaluateAll(v => v.every(x => x.paused)));
  }
});

test("editable and custom demo controls own keys and swipes; ordinary slide gestures still navigate", async t => {
  for (const engine of [browser, safari]) {
    const p = await pageFor(t, engine);
    await p.goto(`${base}/fixture.html?res=auto`);
    for (const id of ["text", "select", "editable-child", "slider", "custom", "button", "link", "native-video", "plain-clip", "ordinary"]) {
      await go(p, "intro");
      await p.evaluate(id => {
        const el = document.getElementById(id);
        for (const [type, x] of [["touchstart", 220], ["touchend", 40]]) {
          const event = new Event(type, { bubbles: true, cancelable: true });
          Object.assign(event, { touches: type === "touchstart" ? [{ clientX: x, clientY: 100 }] : [], changedTouches: [{ clientX: x, clientY: 100 }] }); el.dispatchEvent(event);
        }
      }, id);
      assert.equal(await p.evaluate(() => Deck.current().id), ["ordinary", "plain-clip"].includes(id) ? "clips" : "intro", `swipe on ${id}`);
    }
    for (const id of ["text", "editor", "slider", "custom"]) {
      await go(p, "intro"); await p.locator(`#${id}`).focus(); await p.keyboard.press("ArrowRight");
      assert.equal(await p.evaluate(() => Deck.current().id), "intro", `key on ${id}`);
    }
    await p.locator("#ordinary").evaluate(el => el.closest("section").focus()); await p.keyboard.press("ArrowRight");
    assert.equal(await p.evaluate(() => Deck.current().id), "clips");
  }
});

test("readiness waits only for revealed embeds, then checks live children on every reveal", async t => {
  const p = await pageFor(t); const requests = []; const problems = [], warnings = [];
  p.on("request", req => { if (req.url().includes("child.html")) requests.push(req.url()); });
  const flush = watchPage(p, "step readiness", problems, warnings);
  await p.goto(`${base}/fixture.html?res=auto#nested`);
  await readySlide(p, "nested", 800); assert.equal(requests.length, 0);
  await p.evaluate(() => Deck.next()); await readySlide(p, "nested", 1500); assert.equal(requests.length, 1);
  await p.evaluate(() => Deck.prev()); await readySlide(p, "nested", 800);
  assert.equal(await p.locator("#nested iframe").getAttribute("src"), "about:blank");
  await p.evaluate(() => Deck.next()); await readySlide(p, "nested", 1500); assert.equal(requests.length, 2);
  await p.evaluate(() => { Deck.prev(); document.querySelector("#nested iframe").dataset.src = "/missing-child.html"; Deck.next(); });
  await p.waitForLoadState("networkidle"); await flush();
  assert.ok(problems.some(x => JSON.stringify(x).includes("404")), JSON.stringify(problems));
});

test("lazy video URLs attach on the first visible step and survive reverse and re-entry", async t => {
  for (const engine of [browser, safari]) {
    const p = await pageFor(t, engine);
    const body = html(slide("first", "") + slide("steps", `<div data-step>${clip(1)}<div data-step>${clip(2)}</div></div>`)
      + slide("close", "")).replaceAll(' src="/slides/assets/sample/demo.mp4', ' data-src="/slides/assets/sample/demo.mp4');
    await p.route("**/lazy.html*", r => r.fulfill({ contentType: "text/html", body }));
    await p.goto(`${base}/lazy.html?res=auto#steps`);
    await p.evaluate(() => {
      window.sourceWrites = 0;
      new MutationObserver(records => { window.sourceWrites += records.length; })
        .observe(Deck.current(), { attributes: true, subtree: true, attributeFilter: ["src"] });
    });
    const sources = () => p.locator("video[src]").evaluateAll(list => list.map(v => new URL(v.src).searchParams.get("clip")));
    assert.deepEqual(await sources(), []);
    await p.evaluate(() => Deck.next());
    assert.deepEqual(await sources(), ["1"]);
    await readySlide(p, "steps");
    await p.evaluate(() => { Deck.prev(); Deck.next(); Deck.next(); });
    assert.deepEqual(await sources(), ["1", "2"]);
    await readySlide(p, "steps");
    await go(p, "close");
    await go(p, "steps", true);
    assert.deepEqual(await sources(), ["1", "2"]);
    assert.ok(await p.locator("video").evaluateAll(list => list.every(v => v.paused && v.readyState >= 1)));
    assert.equal(await p.evaluate(() => window.sourceWrites), 2);
    await p.emulateMedia({ reducedMotion: "no-preference" });
    await p.waitForFunction(() => [...document.querySelectorAll("video")].every(v => !v.paused && v.currentTime > 0));
    await go(p, "close");
    assert.ok(await p.locator("video").evaluateAll(list => list.every(v => v.paused)));
  }
});

test("lazy video follows reverse reveals and manually opened folds", async t => {
  for (const engine of [browser, safari]) {
    const p = await pageFor(t, engine);
    const player = clip(3).replace('class="video"', 'class="player"');
    const body = html(slide("first", "") + slide("back", '<div data-step data-step-hide="result">' + clip(1)
      + player.replace('class="player"', 'class="player" data-autoplay') + '</div><p data-step="result">Done</p>')
      + slide("fold", '<details class="fold"><summary>Watch</summary><div data-step class="fold-body">' + player + '</div></details>'))
      .replaceAll(' src="/slides/assets/sample/demo.mp4', ' data-src="/slides/assets/sample/demo.mp4');
    await p.route("**/back.html*", r => r.fulfill({ contentType: "text/html", body }));
    await p.goto(`${base}/back.html?res=auto#first`);
    await p.emulateMedia({ reducedMotion: "no-preference" });
    await go(p, "back", true);
    assert.equal(await p.locator("video[src]").count(), 0);
    await p.evaluate(() => Deck.prev());
    await p.waitForFunction(() => [...document.querySelectorAll("#back video")].every(v => !v.paused && v.currentTime > 0));
    assert.equal(await p.locator("#back video[src]").count(), 2);
    await p.evaluate(() => Deck.next());
    await p.waitForFunction(() => [...document.querySelectorAll("#back video")].every(v => v.paused));
    await go(p, "fold");
    assert.equal(await p.locator("#fold video[src]").count(), 0);
    await p.click("#fold summary");
    await p.waitForSelector("#fold video[src]", { state: "attached" });
    await p.click("#fold .player-big");
    await p.waitForFunction(() => document.querySelector("#fold video").currentTime > 0);
    await p.click("#fold summary");
    await p.waitForFunction(() => document.querySelector("#fold video").paused);
  }
});

test("cancelled media requires decoded metadata in the owner or its exact resolution preview", async t => {
  for (const engine of [browser, safari]) {
    const p = await pageFor(t, engine);
    await p.goto(`${base}/lifecycle.html?res=1920x1080`);
    const frame = await (await p.$(".res-frame")).contentFrame();
    const url = `${base}/slides/assets/sample/demo.mp4`;
    // Windows WebKit need not emit requestfailed for a native media request.
    // Inject only the events. Both documents and the decoded clip are real.
    const events = new EventEmitter(), problems = [], warnings = [];
    const flush = watchPage(events, "forced preview", problems, warnings);
    const fail = (type, target, errorText = "cancelled") => events.emit("requestfailed", {
      frame: () => p.mainFrame(), url: () => target, resourceType: () => type, failure: () => ({ errorText })
    });
    const media = engine === safari ? "other" : "media";
    fail(media, url);
    await flush();
    assert.deepEqual(problems.pop()?.errors, [`failed: ${url} (cancelled)`], "Undecoded media must fail");
    assert.equal(warnings.length, 0);
    fail(media, url);
    fail(media, url + "?missing");
    fail("fetch", url);
    fail(media, url, "connection reset");
    await go(frame, "scrub");
    await readySlide(frame, "scrub");
    await flush();
    assert.equal(warnings.length, 1);
    assert.match(warnings[0].message, /decoded video metadata in resolution preview/);
    assert.equal(problems.length, 1);
    assert.deepEqual(problems[0].errors.sort(), [
      `failed: ${url}?missing (cancelled)`, `failed: ${url} (cancelled)`, `failed: ${url} (connection reset)`
    ].sort());
  }
});

// Chromium drops the second download of a bell that two neighbouring slides share, now and then, and plays both.
test("a cancelled download of a bell passes once an element has decoded it, and not before", async t => {
  const bell = src => `<div class="timer" data-time="0:05"><audio class="cue" src="${src}" preload="none"></audio></div>`;
  for (const engine of [browser, safari]) {
    const p = await pageFor(t, engine);
    await p.route("**/bells.html*", r => r.fulfill({ contentType: "text/html", body: html(slide("first", "") + slide("exercise", bell("/slides/assets/sample/bell.mp3")) + slide("broken", bell("/child.html"))) }));
    await p.goto(`${base}/bells.html?res=auto`);
    const events = new EventEmitter(), problems = [], warnings = [], flush = watchPage(events, "bells", problems, warnings);
    const cancelled = async path => {
      events.emit("requestfailed", { frame: () => p.mainFrame(), url: () => base + path, resourceType: () => engine === safari ? "other" : "media", failure: () => ({ errorText: "cancelled" }) });
      await flush();
      return { problem: problems.pop()?.errors, warning: warnings.pop()?.message };
    };
    const file = "/slides/assets/sample/bell.mp3";
    assert.deepEqual(await cancelled(file), { problem: [`failed: ${base}${file} (cancelled)`], warning: undefined }, "nothing has decoded it yet");
    await go(p, "exercise");
    await p.waitForFunction(() => document.querySelector("#exercise audio").readyState >= 1);
    assert.deepEqual(await cancelled(file), { problem: undefined, warning: `decoded audio metadata: cancelled ${base}${file} (cancelled)` });
    await go(p, "broken");
    await p.waitForFunction(() => document.querySelector("#broken audio").error);
    assert.deepEqual(await cancelled("/child.html"), { problem: [`failed: ${base}/child.html (cancelled)`], warning: undefined }, "a file that isn't a sound");
  }
});

test("62-slide workshop stays lazy on HTTP and offline files; visited trimmed players and embeds still work", async t => {
  for (const name of ["video", "player"]) assert.match(await readFile(join(ROOT, `slides/${name}.html`), "utf8"), /preload="none"/);
  const temp = await mkdtemp(join(tmpdir(), "workshop-offline-")); t.after(() => rm(temp, { recursive: true, force: true }));
  const local = pathToFileURL(ROOT + sep).href;
  await writeFile(join(temp, "child.html"), '<!doctype html><title>Offline child</title><p>Local.</p>');
  await writeFile(join(temp, "index.html"), many.replaceAll('="/', `="${local}`).replaceAll(`${local}child.html`, pathToFileURL(join(temp, "child.html")).href));
  for (const engine of [browser, safari]) for (const [url, offline] of [[`${base}/many.html?res=auto`, false], [pathToFileURL(join(temp, "index.html")).href + "?res=auto", true]]) {
    const p = await pageFor(t, engine); await p.context().setOffline(offline); const requested = [];
    p.on("request", req => { if (req.url().includes("demo.mp4")) requested.push(req.url()); });
    await p.addInitScript(() => {
      window.earlyPlay = false;
      document.addEventListener("play", () => { window.earlyPlay = true; }, true);
    });
    await p.goto(url); await p.waitForTimeout(150);
    assert.equal(await p.locator("section.slide").count(), 62);
    assert.equal(await p.evaluate(() => window.earlyPlay), false, "Media started before visiting its slide");
    const initialRequests = requested.length;
    assert.equal(initialRequests, 0);
    // Some WebKit ports decode local files without emitting a Playwright request.
    const cold = p.locator("video[data-src]:not([src])");
    assert.equal(await cold.count(), 12);
    await checkPausedClips(cold, engine);
    assert.ok(await cold.evaluateAll(list => list.every(v => !v.currentSrc && v.readyState === v.HAVE_NOTHING)));
    await go(p, "v1"); await p.locator("#v1 video").evaluate(v => { window.videoEvents = []; for (const type of ["play", "pause", "ended", "loadedmetadata", "seeking", "seeked"]) v.addEventListener(type, () => window.videoEvents.push([type, v.currentTime, v.paused])); }); await p.locator("#v1 .player-big").click();
    await p.waitForFunction(() => document.querySelector("#v1 video").currentTime >= 1.05);
    await p.waitForFunction(() => { const v = document.querySelector("#v1 video"); return v.paused && v.currentTime >= 3.9 && v.currentTime <= 4.1; }, null, { timeout: 6000 }).catch(async e => { throw new Error(e.message + JSON.stringify(await p.locator("#v1 video").evaluate(v => ({ time: v.currentTime, paused: v.paused, duration: v.duration, error: v.error?.message, hidden: document.hidden, url: location.href, events: window.videoEvents })))); });
    for (const id of ["e0", "e3", "e7"]) { await go(p, id); if (offline) await p.frameLocator(`#${id} iframe`).locator("p").waitFor(); else await readySlide(p, id); assert.equal(await p.locator('iframe[data-state="on"]').count(), 1); }
    await go(p, "s35"); await p.locator('[data-action="overview"]').click();
    assert.equal(await p.locator("#overview-list button").count(), 62); await p.keyboard.press("Escape");
    await go(p, "intro"); assert.equal(await p.locator('iframe[data-state="on"]').count(), 0);
    assert.ok(await p.locator("video").evaluateAll(v => v.every(x => x.paused)));
    assert.equal(await cold.count(), 11);
    assert.ok(requested.every(url => new URL(url).searchParams.get("clip") === "1"));
    assert.ok(requested.length <= initialRequests + 2, `${requested.length} unexpected video requests`);
    console.log(`Many-media ${offline ? "offline file" : "HTTP"}: 62 slides, ${initialRequests} initial local/media request events, ${requested.length - initialRequests} more for the one visited clip, zero loaded embeds after departure.`);
  }
});


test("phone overlays, expanded demos and expired countdowns stay usable through rotation", async t => {
  for (const engine of [browser, safari]) {
    const p = await pageFor(t, engine);
    await p.goto(`${base}/fixture.html?res=auto#live`);
    for (const [width, height] of [[320, 568], [568, 320], [390, 844], [844, 390], [915, 412], [932, 430]]) {
      await p.setViewportSize({ width, height });
      await go(p, "live");
      await p.locator("#live .embed-toggle").click();
      await p.waitForFunction(() => document.querySelector("#live .embed").classList.contains("is-over"));
      const bar = await p.locator("#live .embed-bar").evaluate(el => ({ width: el.scrollWidth - el.clientWidth, back: el.querySelector(".embed-toggle").getBoundingClientRect().toJSON() }));
      assert.ok(bar.width <= 1 && bar.back.left >= 0 && bar.back.right <= width + 1 && bar.back.top >= 0 && bar.back.bottom <= height, JSON.stringify({ width, height, bar }));
      await p.setViewportSize({ width: height, height: width });
      await p.locator("#live .embed-toggle").click();
      assert.equal(await p.locator("#live .embed.is-live").count(), 0);
      await p.locator('[data-action="notes"]').click(); await p.keyboard.press("Escape");
      assert.equal(await p.locator("#notes-panel.is-open").count(), 0);
      await p.locator('[data-action="options"]').click(); await p.keyboard.press("Escape");
      assert.equal(await p.locator("#deck-options").isVisible(), false);
      const overviewVisible = await p.locator('[data-action="overview"]').isVisible();
      if (overviewVisible) await p.locator('[data-action="overview"]').click();
      else { await p.locator('[data-action=notes]').focus(); await p.keyboard.press('o'); }
      assert.equal(await p.locator("#overview").evaluate(el => el.contains(document.activeElement)), true);
      await p.keyboard.press("Escape");
      await p.waitForFunction(action => document.activeElement.dataset.action === action, overviewVisible ? "overview" : "notes");
      await go(p, "image"); await p.locator("#image .image-zoom").click();
      await p.locator('[data-action="next"]').evaluate(el => el.focus());
      assert.equal(await p.locator("#image-viewer").evaluate(el => el.contains(document.activeElement)), true);
      await p.keyboard.press("Escape");
      await p.waitForFunction(() => document.activeElement.classList.contains("image-zoom"));
    }
  }
});


test("data-step-hide leaves the layout on its step and data-chrome-off clears the footer; both return on the way back", async t => {
  for (const engine of [browser, safari]) {
    const p = await pageFor(t, engine);
    await p.goto(`${base}/step-hide.html?res=auto#room`);
    const state = () => p.evaluate(() => {
      const $ = id => document.getElementById(id);
      const gone = el => getComputedStyle(el).visibility === "hidden" && getComputedStyle(el).position === "absolute";
      const top = el => Math.round(el.getBoundingClientRect().top);
      const foot = document.querySelector("#room .slide-foot");
      return {
        setup: gone($("setup")), setupAria: $("setup").getAttribute("aria-hidden"), setupInert: $("setup").inert,
        deco: gone($("deco")), decoAria: $("deco").getAttribute("aria-hidden"),
        byNumber: gone($("by-number")), typo: gone($("typo")),
        footOff: getComputedStyle(foot).visibility === "hidden",
        titleTop: top(document.querySelector("#room .title")), setupTop: top($("setup")), resultsTop: top($("results"))
      };
    });
    const start = await state();
    assert.deepEqual([start.setup, start.deco, start.byNumber, start.typo, start.footOff], [false, false, false, false, false], engine.browserType().name());
    assert.equal(start.setupAria, null);
    assert.equal(start.decoAria, "true");

    await p.evaluate(() => Deck.next());
    const results = await state();
    assert.deepEqual([results.setup, results.deco, results.byNumber, results.footOff], [true, true, false, false], engine.browserType().name());
    assert.equal(results.setupAria, "true");
    assert.equal(results.setupInert, true);
    assert.equal(results.resultsTop, start.setupTop, "the results take the hidden element's place");

    await p.evaluate(() => Deck.next());
    const last = await state();
    assert.deepEqual([last.setup, last.byNumber, last.typo, last.footOff], [true, true, false, true], engine.browserType().name());

    await p.evaluate(() => Deck.prev());
    const back = await state();
    assert.deepEqual([back.setup, back.byNumber, back.footOff], [true, false, false], engine.browserType().name());

    await p.evaluate(() => Deck.prev());
    const again = await state();
    assert.deepEqual([again.setup, again.deco, again.footOff], [false, false, false], engine.browserType().name());
    assert.equal(again.setupAria, null);
    assert.equal(again.setupInert, false);
    assert.equal(again.decoAria, "true", "an authored aria-hidden survives the round trip");
    assert.equal(again.setupTop, start.setupTop);
    for (const at of [results, last, back, again]) assert.equal(at.titleTop, start.titleTop, `the title stands still: ${engine.browserType().name()}`);

    await go(p, "close");
    await go(p, "room", true);
    const end = await state();
    assert.deepEqual([end.setup, end.byNumber, end.footOff, end.typo], [true, true, true, false], `entering at the end: ${engine.browserType().name()}`);
  }
});

test("a fold opened by hand before its step shows what is in it, also on a slide that swaps blocks", async t => {
  const body = html(slide("swap", '<p data-step-hide="1">Before</p><p data-step>After</p><details class="fold"><summary>More</summary><div class="fold-body" data-step><p id="log">The whole log</p></div></details>'));
  for (const engine of [browser, safari]) {
    const p = await pageFor(t, engine);
    await p.route("**/swap.html*", r => r.fulfill({ contentType: "text/html", body }));
    await p.goto(`${base}/swap.html?res=auto`);
    await p.click("#swap summary");
    const seen = await p.evaluate(() => { const log = document.getElementById("log"); return [getComputedStyle(log).visibility, getComputedStyle(log.parentElement).position, log.getBoundingClientRect().height > 10]; });
    assert.deepEqual(seen, ["visible", "static", true], engine.browserType().name());
  }
});

test("a fold that opens on a step leaves the title on the screen, also on a slide that swaps blocks", async t => {
  const block = (attrs, height) => `<div ${attrs} style="flex:none;height:${height};background:var(--panel)"></div>`;
  const bodies = ['<details class="fold" style="flex:none" data-step="log"><summary>Log</summary><div style="height:26vh"></div></details>', '<details class="fold" style="flex:none"><summary>Log</summary><div style="height:26vh" data-step="log"></div></details>'];
  const body = html(bodies.map((fold, i) => slide(`log-${i}`, block('data-step-hide="log"', "60vh") + fold)).join(""));
  for (const engine of [browser, safari]) {
    const p = await pageFor(t, engine);
    await p.route("**/log.html*", r => r.fulfill({ contentType: "text/html", body }));
    await p.goto(`${base}/log.html?res=auto`);
    for (const i of [0, 1]) for (const atEnd of [false, true]) {
      await go(p, `log-${i}`, atEnd);
      if (!atEnd) await p.evaluate(() => Deck.next());
      await p.waitForFunction(i => document.querySelector(`#log-${i} details div`).getBoundingClientRect().height > 100, i);
      const top = await p.locator(`#log-${i} .title`).evaluate(el => el.getBoundingClientRect().top);
      assert.ok(top > 40, `${engine.browserType().name()}, ${i ? "in" : "on"} the fold${atEnd ? ", at the end" : ""}: the title starts at ${top}`);
    }
    await p.emulateMedia({ reducedMotion: "no-preference" });
    await go(p, "log-0");
    const highest = await p.evaluate(async () => {
      const title = document.querySelector("#log-0 .title"), tops = [];
      for (Deck.next(); tops.length < 40;) { await new Promise(requestAnimationFrame); tops.push(title.getBoundingClientRect().top); }
      return Math.min(...tops);
    });
    assert.ok(highest > 40, `${engine.browserType().name()}: on its way there the title gets up to ${highest}`);
  }
});

test("a step that swaps blocks fades out what leaves before the rest arrives, and reduced motion swaps at once", async t => {
  for (const reducedMotion of ["no-preference", "reduce"]) {
    const p = await pageFor(t, browser, { reducedMotion });
    await p.goto(`${base}/step-hide.html?res=auto#room`);
    const [now, later] = await p.evaluate(async () => {
      const state = () => ["setup", "results"].map(id => { const { visibility, opacity } = getComputedStyle(document.getElementById(id)); return visibility === "hidden" ? 0 : Number(opacity); });
      Deck.next();
      const now = state();
      await Promise.all(document.getElementById("room").getAnimations({ subtree: true }).map(a => a.finished));
      return [now, state()];
    });
    assert.deepEqual(now, reducedMotion === "reduce" ? [0, 1] : [1, 0], reducedMotion);
    assert.deepEqual(later, [0, 1], reducedMotion);
  }
});

test("typed reveals and counters stop on reverse and start only when revealed", async t => {
  const p = await pageFor(t, browser, { reducedMotion: "no-preference" });
  await p.goto(`${base}/fixture.html?res=auto#timed`);
  await p.evaluate(() => Deck.next());
  await p.waitForFunction(() => document.querySelector("#timed [data-type]").textContent.length > 0);
  await p.evaluate(() => Deck.prev());
  const before = await p.locator("#timed [data-type]").textContent();
  await p.waitForTimeout(180);
  assert.equal(await p.locator("#timed [data-type]").textContent(), before);
  assert.equal(await p.locator("#timed [data-type].is-typing").count(), 0);
  assert.equal(await p.locator("#timed [data-count]").textContent(), "100");
  await p.evaluate(() => { Deck.next(); Deck.next(); });
  await p.waitForFunction(() => Number(document.querySelector("#timed [data-count]").textContent) > 0 && Number(document.querySelector("#timed [data-count]").textContent) < 100);
  await p.evaluate(() => Deck.prev());
  const count = await p.locator("#timed [data-count]").textContent();
  await p.waitForTimeout(180);
  assert.equal(await p.locator("#timed [data-count]").textContent(), count);
});


test("app and system reduced motion finish active text effects without revealing hidden or off-slide effects", async t => {
  const text = "A deliberately long typing effect that must finish immediately when motion is reduced.";
  const body = html(slide("effects", `<span id="typing" data-type="${text}" data-delay="1"></span><strong id="counting" data-count="100">100</strong><div data-step><span id="hidden-type" data-type="Hidden text"></span><strong id="hidden-count" data-count="999">Hidden count</strong></div>`) + slide("elsewhere", '<span data-type="Off-slide target">Untouched text</span><strong data-count="500">Untouched count</strong>'));
  for (const engine of [browser, safari]) for (const source of ["app", "system"]) {
    const p = await pageFor(t, engine, { reducedMotion: "no-preference" });
    await p.route("**/motion-text.html*", r => r.fulfill({ contentType: "text/html", body }));
    await p.goto(`${base}/motion-text.html?res=auto`);
    await p.waitForFunction(() => {
      const n = Number(document.querySelector("#counting").textContent);
      const el = document.querySelector("#typing");
      return n > 0 && n < 100 && el.textContent.length > 0 && el.textContent !== el.dataset.type;
    });
    const hidden = await p.locator("#hidden-count").textContent();
    if (source === "app") await p.locator('[data-action="motion"]').evaluate(el => el.click());
    else await p.emulateMedia({ reducedMotion: "reduce" });
    await p.waitForFunction(() => document.querySelector('[data-action="motion"]').getAttribute("aria-pressed") === "true");
    assert.equal(await p.locator("#counting").textContent(), "100", source);
    assert.equal(await p.locator("#typing").textContent(), text, source);
    assert.equal(await p.locator("#typing.is-typing").count(), 0);
    assert.equal(await p.locator("#typing.is-typed").count(), 1);
    assert.equal(await p.locator("#hidden-type").textContent(), "");
    assert.equal(await p.locator("#hidden-count").textContent(), hidden);
    assert.equal(await p.locator("#elsewhere [data-type]").textContent(), "Untouched text");
    assert.equal(await p.locator("#elsewhere [data-count]").textContent(), "Untouched count");
    await p.waitForTimeout(180);
    assert.equal(await p.locator("#typing").textContent(), text);
    await p.evaluate(() => Deck.next());
    assert.equal(await p.locator("#hidden-type").textContent(), "Hidden text");
    assert.equal(await p.locator("#hidden-count").textContent(), "999");
    if (source === "app") await p.locator('[data-action="motion"]').evaluate(el => el.click());
    else await p.emulateMedia({ reducedMotion: "no-preference" });
    await p.waitForFunction(() => document.querySelector('[data-action="motion"]').getAttribute("aria-pressed") === "false");
    await p.waitForTimeout(180);
    assert.equal(await p.locator("#typing").textContent(), text);
    assert.equal(await p.locator("#counting").textContent(), "100");
  }
});

test("YouTube Play creates an HTTP embed and opens a file fallback without script errors", async t => {
  const temp = await mkdtemp(join(tmpdir(), "workshop-youtube-")); t.after(() => rm(temp, { recursive: true, force: true }));
  await writeFile(join(temp, "index.html"), youtube.replaceAll('="/', `="${pathToFileURL(ROOT + sep).href}`));
  for (const engine of [browser, safari]) for (const [url, disk] of [[`${base}/youtube.html?res=auto`, false], [pathToFileURL(join(temp, "index.html")).href + "?res=auto", true]]) {
    const p = await pageFor(t, engine); const errors = [];
    // Aborting the first navigation can destroy a WebKit tab before it commits.
    const requests = [];
    await p.context().route("https://**/*", route => {
      requests.push(route.request().url());
      return route.fulfill({ contentType: "text/html", body: "<title>Local video fixture</title>" });
    });
    p.on("pageerror", e => errors.push(e.message)); await p.goto(url);
    assert.deepEqual(requests, []);
    if (disk) {
      const watch = "https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=0s";
      // A noopener tab may have no opener relation in the automation protocol.
      const [popup] = await Promise.all([
        p.context().waitForEvent("page", { timeout: 3000 }),
        p.locator("#youtube .player-big").click()
      ]);
      await popup.waitForLoadState("load");
      assert.equal(popup.url(), watch);
      assert.equal(await popup.title(), "Local video fixture");
      assert.equal(await popup.evaluate(() => window.opener), null);
      assert.deepEqual(requests, [watch]);
      await popup.close();
      assert.equal(await p.locator("#youtube iframe").count(), 0);
    } else {
      await p.locator("#youtube .player-big").click();
      assert.equal(await p.locator('#youtube iframe[src^="https://www.youtube-nocookie.com/embed/"]').count(), 1);
      assert.equal(await p.frameLocator("#youtube iframe").locator("title").textContent(), "Local video fixture");
      assert.deepEqual(requests, ["https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?autoplay=1&start=0&rel=0&enablejsapi=1"]);
      await go(p, "close");
      assert.equal(await p.locator("#youtube iframe").count(), 0);
    }
    assert.deepEqual(errors, []);
  }
});

test("a step on the video element itself starts and stops on reveal and reverse", async t => {
  const p = await pageFor(t, browser, { reducedMotion: "no-preference" });
  await p.goto(`${base}/fixture.html?res=auto#clips`);
  await p.evaluate(() => { const fig = document.querySelectorAll("#clips figure.video")[1]; fig.removeAttribute("data-step"); fig.querySelector("video").setAttribute("data-step", ""); });
  await p.evaluate(() => { Deck.next(); Deck.next(); });
  await p.waitForFunction(() => !document.querySelectorAll("#clips video")[1].paused, null, { timeout: 1500 });
  await p.evaluate(() => Deck.prev());
  assert.equal(await p.locator("#clips video").nth(1).evaluate(v => v.paused && v.currentTime === 0), true);
});

test("direct steps on custom and standalone video respect reveal, reverse and departure", async t => {
  for (const engine of [browser, safari]) {
    const p = await pageFor(t, engine, { reducedMotion: "no-preference" });
    const movie = '<video data-step="clips" muted loop playsinline preload="none" data-src="/slides/assets/sample/demo.mp4"></video>';
    const body = html(slide("movies", '<figure class="player" data-autoplay>' + movie + '</figure>' + movie)
      + slide("close", ""));
    await p.route("**/direct.html*", r => r.fulfill({ contentType: "text/html", body }));
    await p.goto(`${base}/direct.html?res=auto#movies`);
    assert.equal(await p.locator("video[src]").count(), 0);
    assert.equal(await p.locator(".player-toggle").isVisible(), false);
    for (const exit of ["reverse", "leave"]) {
      await p.evaluate(() => Deck.next());
      await p.waitForFunction(() => document.querySelector(".player video").currentTime > 0);
      await p.locator("#movies > video").evaluate(v => v.play());
      assert.ok(await p.locator("#movies video").evaluateAll(vs => vs.length === 2 && vs.every(v => !v.paused)));
      if (exit === "reverse") await p.evaluate(() => Deck.prev());
      else await go(p, "close");
      assert.ok(await p.locator("#movies video").evaluateAll(vs => vs.every(v => v.paused)));
    }
  }
});

test("a refused autoplay leaves native play controls available", async t => {
  const p = await pageFor(t, browser, { reducedMotion: "no-preference" });
  await p.goto(`${base}/fixture.html?res=auto#clips`);
  await p.locator("#clips video").first().evaluate(v => { v.play = () => Promise.reject(new DOMException("Blocked by policy", "NotAllowedError")); });
  await p.evaluate(() => Deck.next());
  await p.waitForFunction(() => document.querySelector("#clips video").controls, null, { timeout: 1000 });
  assert.equal(await p.locator("#clips video").first().evaluate(v => v.muted && v.paused), true);
});

test("deep links enter the requested main or extra slide before an autostart timer", async t => {
  for (const [hash, id] of [["#stepped", "stepped"], ["#6", "extra"], ["#extra", "extra"]]) {
    const p = await pageFor(t);
    await p.goto(base + "/lifecycle.html" + hash);
    assert.equal(await p.evaluate(() => Deck.current().id), id);
    assert.equal(await p.evaluate(() => location.hash), hash);
    assert.match(await p.locator("#timer .timer button").first().textContent(), /Start/);
    await go(p, "timer");
    assert.match(await p.locator("#timer .timer button").first().textContent(), /Pause/);
    await p.close();
  }
});

test("global Live tracks nested reveals and pending iframe unload survives slide leave", async t => {
  for (const [engine, viewport, theme] of [
    [browser, { width: 1920, height: 1080 }, "community"],
    [safari, { width: 390, height: 844 }, "paper"]
  ]) {
    const p = await pageFor(t, engine, { viewport, hasTouch: viewport.width < 400 });
    await p.route("**/slow-demo.html", () => {}); // Hold navigation beyond both unload calls.
    await p.goto(base + "/lifecycle.html?theme=" + theme + "#stepped");
    const live = p.locator(".deck-nav button").filter({ hasText: /^Live/ });
    const fallbackFrame = p.locator("#stepped iframe");
    assert.equal(await live.isHidden(), true);
    await p.keyboard.press("l");
    assert.equal(await fallbackFrame.getAttribute("src"), null);
    await p.evaluate(() => Deck.next());
    assert.equal(await live.isHidden(), true);
    await p.evaluate(() => Deck.next());
    assert.equal(await live.isVisible(), true);
    await p.keyboard.press("l");
    assert.equal(await live.getAttribute("aria-pressed"), "true");
    await p.evaluate(() => Deck.prev());
    assert.equal(await live.isHidden(), true);
    assert.equal(await live.getAttribute("aria-pressed"), "false");
    await p.evaluate(() => Deck.next());
    await live.click();
    assert.equal(await live.getAttribute("aria-pressed"), "true");
    await go(p, "loading");
    await p.evaluate(() => { Deck.next(); Deck.prev(); Deck.next(); Deck.prev(); Deck.goTo(document.querySelector("#scrub")); });
    const frame = p.locator("#loading iframe");
    assert.equal(await frame.getAttribute("data-state"), "unload");
    await p.waitForFunction(() => document.querySelector("#loading iframe").getAttribute("src") === "about:blank");
  }
});

test("player cancellation repaints progress, ignores other pointers and keeps focus on the active slide", { timeout: 20000 }, async t => {
  for (const engine of [browser, safari]) {
    const p = await pageFor(t, engine);
    await p.goto(base + "/lifecycle.html#scrub");
    await p.locator("#scrub video").evaluate(video => { video.preload = "auto"; });
    await p.waitForFunction(() => {
      const video = document.querySelector("#scrub video");
      if (video.error) throw new Error("Scrub video failed before loadedmetadata: " + video.error.message);
      return video.readyState > 0;
    }, null, { timeout: 5000 });
    const result = await p.evaluate(() => {
      const slide = Deck.current(), seek = slide.querySelector(".player-seek"), video = slide.querySelector("video");
      const event = (target, type, pointerId) => target.dispatchEvent(new PointerEvent(type, { pointerId, bubbles: true, button: 0 }));
      seek.focus();
      event(seek, "pointerdown", 11);
      event(window, "pointerup", 22);
      video.currentTime = 2;
      video.dispatchEvent(new Event("seeked"));
      const during = seek.value;
      event(window, "pointercancel", 11);
      const cancelled = [seek.value, seek.getAttribute("aria-valuetext"), parseFloat(seek.style.getPropertyValue("--p")), document.activeElement === seek];
      event(seek, "pointerdown", 33);
      Deck.goTo(document.querySelector("#stepped"));
      event(window, "pointerup", 33);
      return { during, cancelled, inactiveFocused: slide.contains(document.activeElement) };
    });
    assert.equal(result.during, "0");
    const [value, a11y, progress, seekFocused] = result.cancelled;
    assert.equal(value, "1");
    assert.equal(a11y, "0:01 / 0:03");
    assert.ok(progress > 33 && progress < 34);
    assert.equal(seekFocused, true);
    assert.equal(result.inactiveFocused, false);
  }
});

test("travelling SVG dots suspend at idle, wake at the same phase, and park on reduced motion", { timeout: 20000 }, async t => {
  const p = await pageFor(t, browser, { reducedMotion: "no-preference" });
  await p.clock.install();
  await p.goto(base + "/lifecycle.html#travel");
  const dot = p.locator(".mx-travel circle");
  await p.clock.runFor(430);
  const moving = await dot.getAttribute("transform");
  assert.notEqual(moving, "translate(0.0 5.0)");
  await p.clock.fastForward(5000);
  assert.ok(await p.locator("html").evaluate(el => el.classList.contains("is-resting")));
  const rested = await dot.getAttribute("transform");
  await p.clock.runFor(250);
  assert.equal(await dot.getAttribute("transform"), rested);
  await p.evaluate(() => document.dispatchEvent(new Event("pointermove")));
  await p.clock.runFor(16);
  assert.equal(await dot.getAttribute("transform"), rested);
  await p.clock.runFor(150);
  assert.notEqual(await dot.getAttribute("transform"), rested);
  async function changeMotion(reducedMotion) {
    await p.evaluate(() => {
      window.motionChanged = false;
      matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", () => { window.motionChanged = true; }, { once: true });
    });
    await p.emulateMedia({ reducedMotion });
    await p.waitForFunction(() => window.motionChanged, null, { timeout: 5000, polling: 20 });
  }
  await changeMotion("reduce");
  await p.clock.runFor(100);
  assert.equal(await dot.getAttribute("transform"), "translate(50.0 5.0)");
  await changeMotion("no-preference");
  await p.clock.runFor(150);
  assert.notEqual(await dot.getAttribute("transform"), "translate(50.0 5.0)");
  await go(p, "scrub");
  const left = await dot.getAttribute("transform");
  await p.clock.runFor(150);
  assert.equal(await dot.getAttribute("transform"), left);
});

test("navigation from plugin hooks keeps exactly one active slide and does not revive stale motion", { timeout: 30000 }, async t => {
  const motion = '<svg viewBox="0 0 100 10"><g class="mx-travel"><path d="M0 5H100"/><circle r="2"/></g></svg>';
  const hooks = '<script>const mode = new URLSearchParams(location.search).get("mode"); Deck.use({ ' +
    'enter(slide, deck) { if (mode === "enter" && slide.id === "a") deck.goTo(document.getElementById("b")); },' +
    'leave(slide, deck) { if (mode === "leave" && slide.id === "a") deck.goTo(document.getElementById("y")); },' +
    'step(group, slide, deck) { if (mode === "step" && slide.id === "a") deck.goTo(document.getElementById("b")); },' +
    'rest(slide, deck) { if (mode === "rest" && slide.id === "a") deck.goTo(document.getElementById("b")); },' +
    'wake(slide, deck) { if (mode === "wake" && slide.id === "a") deck.goTo(document.getElementById("y")); }' +
    '});</script>';
  const markup = html(slide("a", motion + '<p data-step>Reveal</p>') + slide("x", "", "data-hidden") + slide("b", motion) + slide("y", "", "data-hidden"))
    .replace('"sections":{"Test":1}', '"sections":{"Test":1},"idle":1')
    .replace('<script src="/components/components.js">', hooks + '<script src="/components/components.js">');
  for (const mode of ["enter", "leave", "step", "rest", "wake", "ordinary"]) {
    const p = await pageFor(t, browser, { reducedMotion: "no-preference" });
    await p.route("**/reentry.html?*", route => route.fulfill({ contentType: "text/html", body: markup }));
    await p.clock.install();
    await p.goto(base + "/reentry.html?mode=" + mode);
    if (["rest", "wake", "ordinary"].includes(mode)) await p.clock.fastForward(5000);
    if (mode === "step") await p.evaluate(() => Deck.next());
    if (["leave", "wake", "ordinary"].includes(mode)) await go(p, "b");
    const expected = ["leave", "wake"].includes(mode) ? "y" : "b";
    assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll("section.slide")].filter(s =>
      s.classList.contains("is-active") || !s.inert || s.getAttribute("aria-hidden") !== "true"
    ).map(s => s.id)), [expected], mode);
    assert.equal(await p.evaluate(() => Deck.current().id), expected, mode);
    assert.equal(await p.evaluate(() => location.hash), "#" + expected, mode);
    if (expected === "b") {
      const activeDot = p.locator("#b circle"), inactiveDot = p.locator("#a circle");
      const [before, inactive] = await Promise.all([activeDot.getAttribute("transform"), inactiveDot.getAttribute("transform")]);
      await p.clock.runFor(300);
      assert.notEqual(await activeDot.getAttribute("transform"), before, mode);
      assert.equal(await inactiveDot.getAttribute("transform"), inactive, mode);
    }
    await p.close();
  }
});

test("global Live stays with the running fallback when an earlier fallback is revealed", { timeout: 15000 }, async t => {
  const p = await pageFor(t);
  const fallback = id => embed("/child.html").replace('<figure class="embed"', '<figure id="' + id + '" class="embed"')
    .replace('<iframe', '<img class="embed-shot" src="/slides/assets/sample/demo-poster.png" alt="Fallback"><iframe');
  const markup = html(slide("multiple", fallback("first") + fallback("second").replace(" data-step", "")));
  await p.route("**/multi-live.html", route => route.fulfill({ contentType: "text/html", body: markup }));
  await p.goto(base + "/multi-live.html");
  await p.keyboard.press("l");
  assert.ok(await p.locator("#second").evaluate(fig => fig.classList.contains("is-live")));
  await p.evaluate(() => Deck.next());
  const live = p.locator(".deck-nav button").filter({ hasText: /^Live/ });
  assert.equal(await live.getAttribute("aria-pressed"), "true");
  await p.keyboard.press("l");
  assert.equal(await p.locator(".embed.is-live").count(), 0);
  assert.equal(await live.getAttribute("aria-pressed"), "false");
});

test("phone navigation and Extras clear full-bleed headings and landscape text", async t => {
  for (const engine of [browser, safari]) {
    const p = await pageFor(t, engine, { hasTouch: true });
    await p.goto(`${base}/examples/catalog/index.html?res=auto`);
    for (const [width, height] of [[320,568],[375,667],[390,844],[568,320],[667,375],[844,390]]) {
      await p.setViewportSize({ width, height });
      const ids = width < height ? ["close","speaker","speaker-card","speaker-banner","speaker-facts","cover-split"] : ["motion","live-demo","video"];
      for (const id of ids) for (const extras of [false,true]) {
        await go(p, id);
        await p.evaluate(extras => { Deck.current().scrollTop = 0; document.querySelector(".badge").hidden = !extras; }, extras);
        await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const hits = await p.evaluate(() => {
          const nav = document.querySelector(".deck-nav").getBoundingClientRect();
          const badge = document.querySelector(".badge");
          const overlaps = (a,b) => a.width > 0 && a.height > 0 && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
          const hits = [];
          for (const el of Deck.current().querySelectorAll("h1,h2,.eyebrow")) {
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            let node;
            while (node = walker.nextNode()) {
              if (!node.textContent.trim()) continue;
              const range = document.createRange(); range.selectNodeContents(node);
              for (const rect of range.getClientRects()) {
                if (overlaps(rect, nav)) hits.push(`nav: ${node.textContent.trim()}`);
                if (!badge.hidden && overlaps(rect, badge.getBoundingClientRect())) hits.push(`badge: ${node.textContent.trim()}`);
              }
            }
          }
          return { hits, paddingTop: getComputedStyle(Deck.current()).paddingTop };
        });
        const where = JSON.stringify({ engine:engine.browserType().name(), width,height,id,extras,hits });
        assert.deepEqual(hits.hits, [], where);
        if (width < height && id !== "speaker-facts") assert.equal(hits.paddingTop, "0px", where);
        if (id === "close" && width < height) {
          const qr = p.locator(".is-active .close-qr img");
          await qr.scrollIntoViewIfNeeded();
          const rect = await qr.boundingBox();
          assert.ok(rect && rect.y >= -1 && rect.y + rect.height <= height + 1, `QR remains reachable by scrolling: ${where}`);
        }
      }
    }
  }
});

test("phone chrome stays reachable with picker, Live and Extras combinations", async t => {
  for (const engine of [browser, safari]) {
    const p = await pageFor(t, engine, { hasTouch: true });
    for (const picker of ["auto", "visible", "none"]) {
      await p.route("**/nav-fixture.html", r => r.fulfill({ contentType: "text/html", body: fixture.replace('"title":"Workshop regression"', `"picker":"${picker}","title":"Workshop regression"`) }));
      await p.goto(`${base}/nav-fixture.html`);
      for (const [width, height] of [[320,568],[375,667],[390,844],[568,320],[844,390]]) {
        await p.setViewportSize({ width, height });
        for (const live of [false,true]) for (const extras of [false,true]) {
          await go(p, live ? "live" : "intro");
          await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          const result = await p.evaluate(extras => {
            const badge = document.querySelector(".badge"); badge.hidden = !extras;
            const nav = document.querySelector(".deck-nav").getBoundingClientRect();
            const rects = [...document.querySelectorAll(".deck-nav button,.nav-picker")].filter(e => e.getClientRects().length && !e.hidden).map(e => { const r=e.getBoundingClientRect(); return { action:e.dataset.action, left:r.left,right:r.right,top:r.top,bottom:r.bottom,height:r.height }; });
            const range=document.createRange(); range.selectNodeContents(Deck.current().querySelector(".title"));
            const text=[...range.getClientRects()].map(r=>({left:r.left,right:r.right,top:r.top,bottom:r.bottom}));
            return { rects, overlap:text.some(r=>r.left<nav.right && r.right>nav.left && r.top<nav.bottom && r.bottom>nav.top) };
          }, extras);
          assert.ok(result.rects.every(r=>r.left>=0 && r.right<=width && r.top>=0 && r.bottom<=height && r.height>=39), JSON.stringify({picker,width,height,live,extras,result}));
          assert.equal(result.overlap,false,JSON.stringify({picker,width,height,live,extras,result}));
          assert.ok(result.rects.some(r=>r.action==="fullscreen"));
          assert.equal(result.rects.some(r=>r.action==="overview"), picker==="none" || width>520);
        }
      }
      await p.unroute("**/nav-fixture.html");
    }
  }
});

test("expanded scrolling embeds lock wheel scroll and restore authored sizing and position", async t => {
  for (const engine of [browser,safari]) {
    const p = await pageFor(t,engine,{viewport:{width:390,height:844}});
    const body=html(slide("demo", '<div style="height:800px">Before</div>'+embed("/child.html").replace(" data-step",' style="width:90%"')+'<p style="height:800px">After</p>')+slide("close",""));
    await p.route("**/scroll-fixture.html",r=>r.fulfill({contentType:"text/html",body}));
    await p.goto(`${base}/scroll-fixture.html`);
    await p.evaluate(()=>{ Deck.current().scrollTop=650; });
    const before=await p.locator(".slide.is-active").evaluate(s=>s.scrollTop);
    await p.locator(".embed-toggle").click();
    await p.mouse.move(20,300); await p.mouse.wheel(0,400);
    assert.equal(await p.locator(".slide.is-active").evaluate(s=>s.scrollTop),before);
    for(const [width,height] of [[844,390],[568,320],[390,600],[390,844]]) {
      await p.setViewportSize({width,height});
      const r=await p.locator(".embed-toggle").boundingBox();
      assert.ok(r.y>=0 && r.y+r.height<=height,JSON.stringify(r));
    }
    await p.locator(".embed-toggle").click();
    assert.equal(await p.locator(".slide.is-active").evaluate(s=>s.scrollTop),before);
    assert.equal(await p.locator(".embed").evaluate(e=>e.style.width),"90%");
    await p.locator(".embed-toggle").click(); await go(p,"close"); await go(p,"demo");
    assert.equal(await p.locator(".embed").evaluate(e=>e.classList.contains("is-expanded")),false);
    assert.notEqual(await p.locator(".slide.is-active").evaluate(s=>s.style.overflow),"hidden");
  }
});

test("deck-owned loops preserve position across overlapping rest and motion; manual pause survives wake", async t => {
  const p=await pageFor(t,browser,{reducedMotion:"no-preference"});
  await p.clock.install(); await p.goto(`${base}/fixture.html`);
  const v=p.locator("#plain-clip");
  await p.waitForFunction(()=>!document.querySelector("#plain-clip").paused);
  await p.clock.fastForward(96000);
  assert.equal(await v.evaluate(v=>v.paused),true);
  const time=await v.evaluate(v=>v.currentTime);
  await p.evaluate(()=>document.querySelector('[data-action="motion"]').click());
  await p.mouse.move(12,12);
  assert.equal(await v.evaluate(v=>v.paused),true);
  await p.evaluate(()=>document.querySelector('[data-action="motion"]').click());
  await p.waitForFunction(()=>!document.querySelector("#plain-clip").paused);
  assert.ok(await v.evaluate((v,time)=>Math.abs(v.currentTime-time)<1,time));
  await v.evaluate(v=>v.pause()); await p.waitForTimeout(20);
  await p.clock.fastForward(96000); await p.mouse.move(15,15);
  assert.equal(await v.evaluate(v=>v.paused),true);
  await go(p,"close");
  assert.equal(await v.evaluate(v=>v.currentTime),0);
});

test("horizontal scroll regions reserve edge drags while vertical and ordinary slide swipes retain navigation", async t => {
  const p=await pageFor(t);
  await p.goto(`${base}/fixture.html`);
  for(const left of [0,150,1000]) {
    await p.evaluate(left=>{
      let box=document.querySelector('#hscroll');
      if(!box){box=document.createElement('div');box.id='hscroll';box.style.cssText='width:100px;overflow-x:auto';box.innerHTML='<p style="width:500px">Scrollable</p>';Deck.current().append(box);}
      box.scrollLeft=left;
      const fire=(type,x)=>{const e=new Event(type,{bubbles:true});Object.assign(e,{touches:type==='touchend'?[]:[{clientX:x,clientY:100}],changedTouches:[{clientX:x,clientY:100}]});box.firstChild.dispatchEvent(e);};fire('touchstart',250);fire('touchend',50);
    },left);
    assert.equal(await p.evaluate(()=>Deck.current().id),"intro");
  }
});

test("travel painting reads every path before writing transforms and cannot restart after leave", async t=>{
  const p=await pageFor(t,browser,{reducedMotion:"no-preference"});
  await p.goto(`${base}/lifecycle.html`);
  await p.evaluate(()=>{
    const g=document.querySelector('.mx-travel');g.append(g.querySelector('circle').cloneNode());
    window.paintOps=[];
    const read=SVGGeometryElement.prototype.getPointAtLength,write=Element.prototype.setAttribute;
    SVGGeometryElement.prototype.getPointAtLength=function(...args){paintOps.push('read');return read.apply(this,args);};
    Element.prototype.setAttribute=function(k,v){if(k==='transform'&&this.closest('.mx-travel'))paintOps.push('write');return write.call(this,k,v);};
    Deck.goTo(document.querySelector('#travel'));
  });
  await p.waitForTimeout(100);
  const ops=await p.evaluate(()=>paintOps);
  assert.ok(ops.length>=4);
  for(let i=0;i+3<ops.length;i+=4)assert.deepEqual(ops.slice(i,i+4),['read','read','write','write']);
  await go(p,"timer"); const n=await p.evaluate(()=>paintOps.length);
  await p.mouse.move(40,40); await p.waitForTimeout(80);
  assert.equal(await p.evaluate(()=>paintOps.length),n);
});

test("host preview reserves modified and editor R while plain R cycles resolution", async t=>{
  const p=await pageFor(t);
  await p.goto(`${base}/fixture.html?res=1920x1080`);
  for(const modifier of ['ctrlKey','metaKey','altKey']){
    await p.evaluate(modifier=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'r',[modifier]:true})),modifier);
    assert.ok(p.url().includes('res=1920x1080'));
  }
  await p.evaluate(()=>{
    const input=document.createElement('input');document.body.append(input);
    input.dispatchEvent(new KeyboardEvent('keydown',{key:'r',bubbles:true}));input.remove();
  });
  assert.ok(p.url().includes('res=1920x1080'));
  await Promise.all([p.waitForURL('**res=1280x720'),p.evaluate(()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'r'})))]);
});
