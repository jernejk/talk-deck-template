// B with a slide of its own ("standby" in the config): it lies in front of the talk, and the talk stays where it was.
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { REPO, deckHtml, patterns, readDeck } from "../lib.mjs";
import { lint } from "../lint.mjs";
import { deckPage, engines, openDeck as open, slide, where } from "./deck-page.mjs";

const film = id => `<video id="${id}" loop muted playsinline src="/slides/assets/sample/demo.mp4"></video>`;
const wifi = slide("wifi", '<p data-step>Guest</p><button id="copy" type="button" onclick="window.copied=(window.copied||0)+1">Copy</button>', "data-hidden");
const talk = config => deckPage(
  slide("one", '<p data-step>First</p><p data-step>Second</p><button id="run" type="button">Run</button>') +
  slide("two", "") + slide("three", "") + slide("close", "") + wifi, { standby: "wifi", ...config });
const seen = p => p.evaluate(() => [...document.querySelectorAll(".slide")].filter(s => getComputedStyle(s).visibility === "visible").map(s => s.id).join());
const black = p => p.evaluate(() => document.documentElement.classList.contains("is-blank"));
const go = (p, id) => p.evaluate(id => Deck.goTo(document.getElementById(id)), id);

for (const engine of ["chromium", "webkit"]) {
  test(`${engine}: B puts the standby slide in front, whole, and any way back leaves the talk where it was`, async t => {
    const p = await open(t, engine, talk());
    const place = () => p.evaluate(() => [location.hash, document.title, document.querySelector(".picker-count").textContent, document.getElementById("progress").style.width, Deck.talk().id, Deck.talk().dataset.shown].join(" "));
    await p.keyboard.press(" ");
    await p.locator("#run").focus();
    const at = await place();
    const keys = [["b", "b"], [".", "."], ["B", " "], ["b", "ArrowRight"], ["b", "ArrowLeft"], ["b", "PageDown"], ["b", "PageUp"], ["b", "Home"], ["b", "End"], ["b", "Escape"]];
    for (const [show, back] of keys) {
      await p.keyboard.press(show);
      assert.equal(await seen(p), "wifi", `${show} shows it`);
      assert.equal(await where(p), "wifi/1", "with every step");
      assert.equal(await place(), at, "the address, the title, the count and the bar stay with the talk");
      assert.equal(await p.locator("#one").evaluate(s => s.inert && s.getAttribute("aria-hidden") === "true"), true, "the talk is out of reach");
      await p.keyboard.press(back);
      assert.equal(await seen(p), "one", `${back} goes back`);
      assert.equal(await place(), at, `${back} doesn't move the talk`);
      assert.equal(await p.evaluate(() => document.activeElement.id), "run", "the focus is where it was");
    }
    for (const arrow of ["prev", "next"]) {
      await p.keyboard.press("b");
      await p.locator(`.deck-nav [data-action="${arrow}"]`).click();
      assert.equal(`${await seen(p)} ${await place()}`, `one ${at}`, `the ${arrow} button goes back`);
    }
    assert.equal(await p.evaluate(() => Deck.slides().filter(s => !s.classList.contains("is-excluded")).length), 4, "the extras stay off");
  });

  test(`${engine}: what is on the standby slide works, and Shift+B is still black`, async t => {
    const p = await open(t, engine, talk());
    await p.keyboard.press("b");
    await p.locator("#copy").click();
    assert.equal(await p.evaluate(() => window.copied), 1);
    await p.mouse.click(1200, 600);
    assert.equal(await seen(p), "wifi", "a click beside it does nothing");
    await p.keyboard.press("Tab");
    await p.locator("#copy").focus();
    await p.keyboard.press("Enter");
    assert.equal(await p.evaluate(() => window.copied), 2);
    await p.keyboard.press("n");
    assert.equal(await p.locator("#notes-title").textContent(), "1 / 4 · one", "the notes are the talk's");
    await p.keyboard.press("n");

    await p.keyboard.press("Shift+B");
    assert.deepEqual([await black(p), await seen(p)], [true, "wifi"]);
    await p.keyboard.press("b");
    assert.deepEqual([await black(p), await where(p)], [false, "wifi/1"], "the next key only takes the black away");
    await p.keyboard.press("b");
    assert.equal(await where(p), "one/0");
    await p.keyboard.press("Shift+B");
    assert.deepEqual([await black(p), await where(p)], [true, "one/0"]);
    await p.keyboard.press(" ");
    assert.deepEqual([await black(p), await where(p)], [false, "one/0"]);
  });

  test(`${engine}: a slide chosen meanwhile takes its place, and the lists show it as B does`, async t => {
    const p = await open(t, engine, talk());
    await p.keyboard.press("b");
    await p.keyboard.press("o");
    const tile = title => p.locator("#overview-list button", { hasText: title });
    assert.match(await tile("wifi").textContent(), /Shown with B/);
    assert.equal(await p.locator('#overview-list [aria-current="true"] .ov-title').textContent(), "one");
    await tile("three").click();
    assert.deepEqual([await where(p), await seen(p)], ["three/0", "three"]);
    await p.keyboard.press("o");
    await tile("wifi").click();
    assert.deepEqual([await seen(p), await p.evaluate(() => Deck.talk().id)], ["wifi", "three"], "chosen from the list, it lies in front too");
    await p.keyboard.press(" ");
    const jump = p.locator(".nav-picker select");
    for (let i = 0; i < 2; i++) {
      await jump.selectOption({ label: "B · wifi" });
      assert.equal(await seen(p), "wifi");
      await p.keyboard.press("b");
      assert.equal(await seen(p), "three");
    }
    await p.locator('.deck-nav [data-action="options"]').click();
    const button = p.locator("#deck-options button", { hasText: "wifi" });
    await button.click();
    assert.deepEqual([await seen(p), await button.getAttribute("aria-pressed")], ["wifi", "true"]);
    await p.keyboard.press("c");
    assert.deepEqual([await where(p), await button.getAttribute("aria-pressed")], ["close/0", "false"], "C goes on to the close");
  });

  test(`${engine}: a slide of the talk can be the standby slide, and B does nothing while the talk is on it`, async t => {
    const p = await open(t, engine, talk({ standby: "close" }));
    await p.keyboard.press("b");
    assert.equal(await seen(p), "close");
    await p.keyboard.press("b");
    await go(p, "close");
    await p.keyboard.press("b");
    assert.deepEqual([await where(p), await black(p)], ["close/0", false]);
    await p.keyboard.press("ArrowLeft");
    assert.equal(await where(p), "three/0", "and the arrows move the talk");
    await p.keyboard.press("o");
    await p.locator("#overview-list button", { hasText: "close" }).click();
    assert.equal(await p.evaluate(() => Deck.talk().id), "close", "chosen from the list, a slide of the talk is gone to");
  });

  test(`${engine}: the talk rests underneath and goes on from there, without coming in again`, async t => {
    const p = await open(t, engine, deckPage(
      slide("one", `${film("mine")}<svg id="dots" class="mx" viewBox="0 0 100 20"><g class="mx-travel" style="--t:2s"><path d="M0 10H100"/><circle r="2"/></g><circle r="2"><animate attributeName="cx" from="0" to="99" dur="5s" repeatCount="indefinite"/></circle></svg>`) +
      slide("wifi", `<figure class="video">${film("other")}</figure>`, "data-hidden"), { standby: "wifi" }), { reducedMotion: "no-preference" });
    const dot = () => p.locator("#dots .mx-travel circle").getAttribute("transform");
    const moves = async () => { const a = await dot(); await p.waitForTimeout(150); return a !== await dot(); };
    const plays = id => p.locator(`#${id}`).evaluate(v => !v.paused);
    const canPlay = await p.evaluate(() => document.getElementById("mine").play().then(() => true, () => false));
    await p.waitForTimeout(1200);
    assert.equal(await moves(), true);
    await p.keyboard.press("b");
    await p.waitForTimeout(400);
    assert.equal(await moves(), false, "its dots stand still");
    assert.equal(await p.locator("#dots").evaluate(svg => svg.animationsPaused()), true);
    if (canPlay) assert.deepEqual([await plays("mine"), await plays("other")], [false, true], "one film at a time: the one in front");
    await p.evaluate(() => { window.entrances = 0; document.getElementById("one").addEventListener("animationstart", () => window.entrances++); });
    await p.keyboard.press("b");
    await p.waitForTimeout(500);
    assert.equal(await p.evaluate(() => window.entrances), 0, "nothing on it comes in a second time");
    assert.equal(await moves(), true);
    assert.equal(await p.locator("#dots").evaluate(svg => svg.animationsPaused()), false);
    if (canPlay) assert.deepEqual([await plays("mine"), await plays("other")], [true, false]);
  });

  test(`${engine}: an exercise's bell rings from behind it, and the rehearsal clock stays with the talk`, async t => {
    const p = await open(t, engine, deckPage(
      slide("exercise", '<div class="timer" data-time="0:01"><audio class="cue" src="/slides/assets/sample/bell.mp3" preload="none"></audio></div><aside class="notes"><p><b>0:00–1:00.</b> Go.</p></aside>') +
      slide("wifi", "", "data-hidden"), { standby: "wifi" }));
    await p.locator('[data-timer="toggle"]').click();
    await p.keyboard.press("t");
    await p.keyboard.press("b");
    assert.equal(await p.locator(".rehearse-plan").textContent(), "0:00–1:00");
    await p.waitForFunction(() => { const a = document.querySelector("#exercise audio"); return !a.paused && a.currentTime > 0; }, null, { timeout: 4000 });
    assert.equal(await seen(p), "wifi");
  });
}

test("a sound that M switched off stays off when the talk comes back, and music for the break stops with it", async t => {
  const tune = id => `<audio id="${id}" controls loop src="/slides/assets/sample/bell.mp3"></audio>`;
  const p = await open(t, "chromium", deckPage(slide("one", '<p data-step>now</p><audio class="cue" id="joke" data-on="1" src="/slides/assets/sample/bell.mp3"></audio>') + slide("wifi", tune("music"), "data-hidden"), { standby: "wifi" }));
  const plays = id => p.locator(`#${id}`).evaluate(a => !a.paused);
  for (const keys of [["m"], ["m", "m"]]) {
    await p.evaluate(() => { document.getElementById("joke").currentTime = 0; return document.getElementById("joke").play(); });
    await p.keyboard.press("b");
    assert.equal(await plays("joke"), false);
    for (const key of keys) await p.keyboard.press(key);
    await p.locator("#music").evaluate(a => a.play());
    await p.keyboard.press("b");
    await p.waitForTimeout(150);
    assert.deepEqual([await plays("joke"), await plays("music")], [false, false], keys.join());
  }
});

test("music in a page of the deck's own, embedded on B's slide, stops when the talk comes back", async t => {
  const page = `<iframe title="Music" srcdoc='<audio loop src="/slides/assets/sample/bell.mp3"></audio>'></iframe>`;
  const p = await open(t, "chromium", deckPage(slide("one", "") + slide("wifi", page, "data-hidden"), { standby: "wifi" }));
  const stopped = () => p.evaluate(() => document.querySelector("iframe").contentDocument.querySelector("audio").paused);
  await p.keyboard.press("b");
  await p.evaluate(() => document.querySelector("iframe").contentDocument.querySelector("audio").play());
  assert.equal(await stopped(), false);
  await p.keyboard.press("b");
  assert.equal(await stopped(), true);
});

test("webkit: another site's page on a slide stays its own affair, without a complaint in the console", async t => {
  const p = await open(t, "webkit", talk()), errors = [];
  p.on("pageerror", e => errors.push(e.message));
  await p.context().route("http://other.test/**", r => r.fulfill({ contentType: "text/html", body: "<p>Other</p>" }));
  await p.evaluate(() => Promise.all(["one", "wifi"].map(id => new Promise(done => {
    document.getElementById(id).append(Object.assign(document.createElement("iframe"), { onload: done, title: "Other", src: "http://other.test/" }));
  }))));
  for (const at of ["wifi", "one"]) {
    await p.keyboard.press("b");
    assert.equal(await seen(p), at);
  }
  assert.deepEqual(errors, []);
});

test("an address that names the standby slide moves the talk there, and a fold on it brings its film", async t => {
  const p = await open(t, "chromium", deckPage(slide("one", "") + slide("two", "") + slide("wifi", '<details class="fold"><summary>More</summary><div class="fold-body"><video controls data-src="/slides/assets/sample/demo.mp4"></video></div></details>', "data-hidden"), { standby: "wifi" }));
  await p.keyboard.press("b");
  await p.locator("summary").click();
  await p.waitForFunction(() => document.querySelector("video").hasAttribute("src"));
  await p.evaluate(() => { location.hash = "wifi"; });
  await p.waitForFunction(() => Deck.talk().id === "wifi");
  await p.keyboard.press("ArrowLeft");
  assert.deepEqual([await where(p), await p.evaluate(() => location.hash)], ["two/0", "#two"]);
  await p.keyboard.press("b");
  await p.evaluate(() => { location.hash = "one"; });
  await p.waitForFunction(() => Deck.current().id === "one");
});

test("a plugin can use mediaVisible as a filter", async t => {
  const p = await open(t, "chromium", deckPage(slide("one", `${film("shown")}<div data-step>${film("later")}</div>`) + "<script>window.found = []</script>").replace("</body>", '<script>Deck.use({ name: "films", enter(slide, deck) { window.found = [...slide.querySelectorAll("video")].filter(deck.mediaVisible).map(v => v.id); } })</script></body>'));
  assert.deepEqual(await p.evaluate(() => window.found), ["shown"]);
});

test("a standby slide that doesn't exist is reported, and B stays black", async t => {
  const p = await open(t, "chromium", talk({ standby: "wi-fi" }), { init: () => { window.warned = []; console.warn = text => window.warned.push(text); } });
  assert.match((await p.evaluate(() => window.warned)).join(), /no slide has the id "wi-fi"/);
  await p.keyboard.press("b");
  assert.deepEqual([await black(p), await seen(p)], [true, "one"]);
  const found = async (config, options) => (await lint(talk(config), { browser: engines.chromium, ...options })).filter(w => w.check === "standby").map(w => w.message).join();
  assert.match(await found({ standby: "wi-fi" }), /no slide has the id "wi-fi"/);
  assert.match(await found({ standby: undefined }), /Ask the presenter/, "nobody has asked yet");
  assert.deepEqual([await found({}), await found({ standby: "black" }), await found({ standby: undefined }, { catalog: true })], ["", "", ""]);
});

test("\"standby\": \"black\" is the black screen, chosen", async t => {
  const p = await open(t, "chromium", talk({ standby: "black" }), { init: () => { window.warned = []; console.warn = text => window.warned.push(text); } });
  await p.keyboard.press("b");
  assert.deepEqual([await black(p), await seen(p), await p.evaluate(() => window.warned)], [true, "one", []]);
  const q = await open(t, "chromium", deckPage(slide("one", "") + slide("black", "", "data-hidden"), { standby: "black" }));
  await q.keyboard.press("b");
  assert.deepEqual([await black(q), await seen(q)], [true, "one"], "also in a deck with a slide of that name");
});

test("npm run new, add and outline give B the slide made for it, with the deck's own address", async t => {
  const dir = await mkdtemp(join(tmpdir(), "talk-deck-standby-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const run = (tool, ...args) => new Promise(done => execFile(process.execPath, [join(REPO, "tools", tool), ...args], (error, stdout, stderr) => done(stdout + stderr)));
  const links = html => [...html.matchAll(/<a class="(?:close-qr|qr-link)" href="([^"]*)/g)].map(m => m[1]);

  // Without swift (any other system than macOS) the QR code is missing, and the deck is there all the same.
  assert.match(await run("new.mjs", join(dir, "new"), "--title", "Hack day", "--url", "https://hack.example.org/day/", "--slides", "cover-photo,questions,close,wifi"), /B shows #wifi/);
  const made = await readFile(join(dir, "new/site/index.html"), "utf8");
  assert.equal(readDeck(made).config.standby, "wifi");
  assert.deepEqual(links(made), Array(3).fill("https://hack.example.org/day/"));
  assert.doesNotMatch(made, /example\.com\/slides/);
  assert.equal(made.match(/>(?:<b>Slides<\/b>)?hack\.example\.org\/day</g).length, 5, "the text leaves out https:// and the last slash");

  const index = join(dir, "index.html"), close = (await patterns()).find(p => p.name === "close").html.replaceAll("example.com/slides", "hack.example.org/day");
  const deck = config => deckHtml({ title: "Hack day", template: "community", lib: pathToFileURL(REPO).href + "/", slides: [close], ...config });
  await writeFile(index, deck());
  assert.match(await run("add.mjs", dir, "wifi"), /put "standby": "wifi" into #deck-config/);
  assert.deepEqual(links(await readFile(index, "utf8")), Array(2).fill("https://hack.example.org/day"));

  const outline = join(dir, "outline.json");
  await writeFile(outline, JSON.stringify({ slides: ["statement", "get-the-code", "close", "wifi"].map(pattern => ({ pattern, title: pattern })) }));
  for (const [before, after] of [[undefined, "wifi"], ["close", "close"]]) {
    await writeFile(index, deck({ standby: before }));
    await run("outline.mjs", dir, outline, "--force");
    const html = await readFile(index, "utf8");
    assert.equal(readDeck(html).config.standby, after);
    assert.deepEqual(links(html), ["https://example.com/repo", "https://hack.example.org/day", "https://hack.example.org/day"]);
    assert.match(html, /<span class="qr-url">example\.com\/repo</, "another link keeps its own text");
  }

  // The link and the words people read can differ, and the link can be a path on the same site.
  await writeFile(index, deck().replace('href="https://hack.example.org/day"', 'href="/day/"').replace(">hack.example.org/day<", ">hack.example.org<"));
  await run("outline.mjs", dir, outline, "--force");
  const kept = await readFile(index, "utf8");
  assert.deepEqual(links(kept), ["https://example.com/repo", "/day/", "/day/"]);
  assert.match(kept, /<span class="qr-path">hack\.example\.org</);

  // B's slide got another name, or is gone.
  const rename = async (slides, before) => { await writeFile(outline, JSON.stringify({ slides })); await writeFile(index, deck({ standby: before })); const said = await run("outline.mjs", dir, outline, "--force"); return [readDeck(await readFile(index, "utf8")).config.standby, said.match(/Warning: (B showed .*)/)?.[1]]; };
  const title = "Hi";
  assert.deepEqual(await rename([{ pattern: "statement", title }, { pattern: "wifi", title, id: "network" }], "guest"), ["network", "B showed #guest, which isn't in the outline. Now it shows #network."]);
  assert.deepEqual(await rename([{ pattern: "statement", title }], "guest"), [undefined, "B showed #guest, which isn't in the outline. Now it shows the black screen, so ask the presenter."]);
  assert.deepEqual(await rename([{ pattern: "statement", title }, { pattern: "wifi", title }], "black"), ["black", undefined]);

  // Without a slide that has the address, add says that the sample is still there. A config that can't be read stops it first.
  const bare = deckHtml({ title: "Hack day", template: "community", lib: "../", slides: [slide("one", "")] });
  await writeFile(index, bare);
  assert.match(await run("add.mjs", dir, "wifi"), /links to the sample address, example\.com\/slides/);
  const tag = '<script type="application/json" id="deck-config">';
  await writeFile(outline, JSON.stringify({ slides: [{ pattern: "wifi", title }] }));
  for (const [broken, says] of [
    [bare.replace('"title"', '/* mine */ "title"'), /Nothing changed: #deck-config isn't valid JSON/],
    [bare.replace('"title"', '/* mine */ "title"').replace(tag, "<script id = 'deck-config' type=application/json>"), /Nothing changed: #deck-config isn't valid JSON/],
    [bare.replace(/(id="deck-config">)[\s\S]*?(?=<\/script>)/, "$1null"), /Nothing changed: #deck-config has to be a JSON object/]
  ]) {
    assert.notEqual(broken, bare);
    await writeFile(index, broken);
    for (const args of [["add.mjs", dir, "wifi"], ["outline.mjs", dir, outline, "--force"]]) {
      assert.match(await run(...args), says, args[0]);
      assert.equal(await readFile(index, "utf8"), broken, args[0]);
    }
  }
  await writeFile(index, bare.replace("<body", `<!-- ${tag}null</script> --><body`));
  assert.match(await run("add.mjs", dir, "wifi"), /Added "wifi"/, "one in a comment doesn't count");
});

test("the slides' address comes from the cover when no other slide has it, and a sample address is reported", async t => {
  const dir = await mkdtemp(join(tmpdir(), "talk-deck-address-")), index = join(dir, "index.html"), outline = join(dir, "outline.json");
  t.after(() => rm(dir, { recursive: true, force: true }));
  const run = (tool, ...args) => new Promise(done => execFile(process.execPath, [join(REPO, "tools", tool), ...args], (error, stdout, stderr) => { run.code = error ? error.code : 0; done(stdout + stderr); }));
  const cover = (await patterns()).find(p => p.name === "cover-photo").html, deck = html => deckHtml({ title: "Hack day", template: "community", lib: pathToFileURL(REPO).href + "/", slides: [html] });
  await writeFile(outline, JSON.stringify({ slides: [{ pattern: "cover-photo", title: "Hack day" }, { pattern: "wifi", title: "Wi-Fi" }] }));
  // The code people scan leads where the link does. Without swift (any other system than macOS) there is none.
  const code = join(dir, "assets/qr-slides.png"), sample = await readFile(join(REPO, "slides/assets/qr-slides.png"));
  const ownCode = async said => {
    if (/QR ok/.test(said)) { assert.match(said, /QR ok: https:\/\/hack\.example\.org\/day\n/); assert.notDeepEqual(await readFile(code), sample); }
    else { assert.match(said, /the sample one was removed/); await assert.rejects(readFile(code)); }
    await rm(code, { force: true });
  };
  const mine = deck(cover.replaceAll("example.com/slides", "hack.example.org/day"));

  await writeFile(index, mine);
  await ownCode(await run("add.mjs", dir, "wifi"));
  await writeFile(index, mine);
  await writeFile(code, sample); // an older deck may still have it
  await ownCode(await run("add.mjs", dir, "wifi"));
  await writeFile(index, mine);
  await writeFile(code, "my own");
  assert.doesNotMatch(await run("add.mjs", dir, "wifi"), /QR/);
  assert.equal(await readFile(code, "utf8"), "my own");
  await rm(code);
  await writeFile(index, mine);
  const said = await run("outline.mjs", dir, outline, "--force");
  assert.doesNotMatch(said, /sample address/);
  await ownCode(said);
  const html = await readFile(index, "utf8");
  assert.match(html, /<a class="qr-link" href="https:\/\/hack\.example\.org\/day"/);
  assert.match(html, />hack\.example\.org\/day</);
  assert.doesNotMatch(html, /example\.com\/slides/);

  await writeFile(index, deck(cover));
  assert.match(await run("outline.mjs", dir, outline, "--force"), /#cover-photo, #wifi: still the sample address/);

  // An address that only looks like the sample is somebody's own.
  await rm(code, { force: true });
  await writeFile(index, deck(cover.replaceAll("example.com/slides", "my-example.com/slides-2026")));
  const near = await run("add.mjs", dir, "wifi");
  assert.doesNotMatch(near, /links to the sample address/);
  assert.match(near, /QR ok: https:\/\/my-example\.com\/slides-2026\n|the sample one was removed/);
  assert.match(await readFile(index, "utf8"), /<a class="qr-link" href="https:\/\/my-example\.com\/slides-2026"/);

  // A path on the same site is no address for a code, and a script can tell.
  await rm(code, { force: true });
  await writeFile(index, mine.replace('href="https://hack.example.org/day"', 'href="/day/"'));
  assert.match(await run("add.mjs", dir, "wifi"), /the sample one was removed/);
  assert.equal(run.code, 1);
  await assert.rejects(readFile(code));
});

test("a swipe takes the standby slide away and doesn't turn the page", async t => {
  const p = await open(t, "chromium", talk(), { hasTouch: true });
  const swipe = () => p.evaluate(() => {
    const at = (type, x) => { const touch = new Touch({ identifier: 1, target: Deck.current(), clientX: x, clientY: 300 }); Deck.current().dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === "touchend" ? [] : [touch], changedTouches: [touch] })); };
    at("touchstart", 600); at("touchend", 300);
  });
  await p.keyboard.press("b");
  await swipe();
  assert.deepEqual([await seen(p), await where(p)], ["one", "one/0"]);
});
