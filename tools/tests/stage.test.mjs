// What can go wrong on stage: a finger resting on a key, a click that leaves the focus on a button, a screen that sleeps.
import test from "node:test";
import assert from "node:assert/strict";
import { deckPage, openDeck as open, slide, where } from "./deck-page.mjs";

const talk = deckPage(
  slide("one", '<p id="first" data-step>First</p><p id="second" data-step>Second</p>') +
  slide("two", '<button id="start" type="button" onclick="window.started=(window.started||0)+1">Start</button>') +
  slide("shot", '<figure class="shot"><img src="/slides/assets/sample/demo-poster.png" alt="A sample screen"></figure>') +
  slide("three", '<video id="clip" src="/slides/assets/sample/demo.mp4" muted playsinline></video>') +
  slide("close", ""));

for (const engine of ["chromium", "webkit"]) {
  test(`${engine}: a held key moves once, and a toggle doesn't flicker`, async t => {
    const p = await open(t, engine, talk);
    for (let i = 0; i < 12; i++) await p.keyboard.down("ArrowRight");
    await p.keyboard.up("ArrowRight");
    assert.equal(await where(p), "one/1");
    await p.keyboard.press("ArrowRight");
    assert.equal(await where(p), "one/2", "the next press moves again");
    for (let i = 0; i < 4; i++) await p.keyboard.down("n");
    await p.keyboard.up("n");
    const notesOpen = () => p.locator("#notes-panel").evaluate(el => el.classList.contains("is-open"));
    assert.equal(await notesOpen(), true);
    await p.locator('.deck-nav [data-action="notes"]').focus();
    for (let i = 0; i < 4; i++) await p.keyboard.down("Enter");
    await p.keyboard.up("Enter");
    assert.equal(await notesOpen(), false, "a held Enter presses a toolbar button once");
  });

  test(`${engine}: B goes black, holds the slide and what it plays, and the next key only brings it back`, async t => {
    const p = await open(t, engine, talk);
    const black = () => p.evaluate(() => document.documentElement.classList.contains("is-blank"));
    for (const [key, back] of [["b", " "], [".", "ArrowRight"], ["B", "b"]]) {
      await p.keyboard.press(key);
      assert.equal(await black(), true, `${key} blanks`);
      await p.keyboard.press(back);
      assert.equal(await black(), false, `${back} returns`);
      assert.equal(await where(p), "one/0", `${back} doesn't move`);
    }
    await p.keyboard.press("b");
    await p.mouse.click(640, 360);
    assert.equal(await black(), false, "a click returns");
    assert.equal(await where(p), "one/0");

    await p.evaluate(() => Deck.goTo(document.getElementById("two")));
    await p.locator("#start").focus();
    for (const key of ["Enter", " "]) {
      await p.keyboard.press("b");
      await p.keyboard.press(key);
      assert.equal(await black(), false);
      assert.equal(await p.evaluate(() => window.started || 0), 0, "a button under the black screen isn't pressed");
    }
    await p.keyboard.press("Enter");
    assert.equal(await p.evaluate(() => window.started), 1);

    await p.evaluate(() => Deck.goTo(document.getElementById("three")));
    if (!await p.evaluate(() => document.getElementById("clip").play().then(() => true, () => false))) return t.diagnostic("this browser build can't play the clip");
    await p.keyboard.press("b");
    assert.equal(await p.locator("#clip").evaluate(v => v.paused), true);
    await p.keyboard.press("b");
    await p.waitForFunction(() => !document.getElementById("clip").paused);
  });

  test(`${engine}: B also pauses what plays in a page of the deck's own, and asks YouTube to`, async t => {
    const p = await open(t, engine, deckPage(
      slide("page", `<iframe srcdoc="<audio src=/slides/assets/sample/bell.mp3 loop></audio>"></iframe>`) +
      slide("tube", `<figure class="player" data-youtube="x"><div class="player-stage"><button type="button" class="player-big">Play</button></div></figure>`)));
    const audio = p.frameLocator("#page iframe").locator("audio");
    await audio.evaluate(a => a.play());
    await p.keyboard.press("b");
    assert.equal(await audio.evaluate(a => a.paused), true);
    await p.keyboard.press("b");
    assert.equal(await audio.evaluate(a => a.paused), false);

    await p.context().route("https://www.youtube-nocookie.com/**", route => route.fulfill({ contentType: "text/html", body: "<script>addEventListener('message', e => { document.title = e.data; });</script>" }));
    await p.keyboard.press("ArrowRight");
    await p.locator(".player-big").click();
    await p.waitForFunction(() => document.querySelector(".player iframe"));
    const tube = await (await p.locator(".player iframe").elementHandle()).contentFrame();
    await tube.waitForLoadState();
    await p.keyboard.press("b");
    await tube.waitForFunction(() => /"pauseVideo"/.test(document.title), null, { timeout: 3000 });
  });

  test(`${engine}: what starts late behind the black screen waits for the slide too`, async t => {
    const film = attrs => `<video muted loop playsinline ${attrs}></video>`, file = "/slides/assets/sample/demo.mp4";
    const p = await open(t, engine, deckPage(
      slide("one", film(`src="${file}"`)) +
      slide("own", film(`autoplay data-src="${file}"`)) +
      slide("page", `<figure class="embed"><div class="embed-bar"></div><div class="embed-view"><iframe class="embed-frame" title="Page" data-src="/film.html"></iframe></div></figure>`) +
      slide("plugin", film(`src="${file}"`) + "<p data-step>a moment later</p>") +
      slide("clip", `<figure class="player" data-step data-autoplay>${film(`preload="none" src="${file}"`)}</figure><p data-step>after</p>`)), { reducedMotion: "no-preference" });
    await p.route("**/film.html", r => r.fulfill({ contentType: "text/html", body: `<!doctype html>${film(`autoplay src="${file}"`)}` }));
    if (!await p.evaluate(() => document.querySelector("#one video").play().then(() => true, () => false))) return t.diagnostic("this browser build can't play the clip");
    await p.evaluate(() => Deck.use({ step(els, slide) { if (slide.id === "plugin") setTimeout(() => slide.querySelector("video").play(), 60); } }));
    for (const id of ["own", "page", "plugin", "clip"]) {
      const video = id === "page" ? p.frameLocator("#page iframe").locator("video") : p.locator(`#${id} video`);
      await p.keyboard.press("b");
      await p.evaluate(id => {
        const slide = document.getElementById(id);
        Deck.goTo(slide);
        if (id === "plugin") Deck.next();
        if (id === "clip") Deck.goTo(slide, { stepMode: "end" });
      }, id);
      await video.waitFor({ state: "attached" });
      await p.waitForTimeout(700);
      assert.deepEqual(await video.evaluate(v => [v.paused, v.currentTime < .2]), [true, true], `${id}: nothing plays behind it`);
      await p.keyboard.press("b");
      const plays = await video.evaluate(v => new Promise(done => { v.addEventListener("timeupdate", () => { if (!v.paused && v.currentTime > 0) done(true); }); setTimeout(done, 4000, false); }));
      assert.equal(plays, true, `${id}: it plays when the slide is back`);
    }
  });

  test(`${engine}: a plugin that starts another one in its init gets it started once on every slide`, async t => {
    const p = await open(t, engine, talk.replace("</body>", `<script>
      window.log = [];
      Deck.use({ name: "outer", init(slide) {
        if (slide.id === "two") Deck.use({ name: "inner", init(s) { log.push(s.id); }, enter(s) { log.push("enter " + s.id); } });
      } });
    </script></body>`));
    assert.deepEqual(await p.evaluate(() => log), ["one", "two", "shot", "three", "close", "enter one"]);
  });

  test(`${engine}: after a mouse click Space goes on with the slides; the keyboard keeps its button`, async t => {
    const p = await open(t, engine, talk);
    const notes = p.locator('.deck-nav [data-action="notes"]');
    const isOpen = () => p.locator("#notes-panel").evaluate(el => el.classList.contains("is-open"));
    await notes.click();
    assert.equal(await isOpen(), true);
    await p.keyboard.press(" ");
    assert.equal(await isOpen(), true, "Space doesn't press Notes again");
    assert.equal(await where(p), "one/1");

    await p.locator('.deck-nav [data-action="overview"]').click();
    await p.keyboard.press("Escape");
    // A dialog reports that it closed with the next frame, and only then hands the focus back. A test can type faster than that.
    await p.evaluate(() => new Promise(done => requestAnimationFrame(() => setTimeout(done))));
    await p.keyboard.press(" ");
    assert.equal(await p.locator("#overview").evaluate(d => d.open), false, "Space doesn't open the list again");
    assert.equal(await where(p), "one/2");

    await notes.focus();
    await p.keyboard.press("Enter");
    assert.equal(await isOpen(), false);
    assert.equal(await p.evaluate(() => document.activeElement.dataset.action), "notes");
    await p.keyboard.press(" ");
    assert.equal(await isOpen(), true, "Space presses the button the keyboard is on");
    await p.keyboard.press("n");

    await p.evaluate(() => Deck.goTo(document.getElementById("shot")));
    await p.locator("#shot .image-zoom").click();
    assert.equal(await p.locator("#image-viewer").evaluate(d => d.open), true);
    await p.keyboard.press("Escape");
    assert.equal(await p.evaluate(() => document.activeElement.className), "image-zoom", "the focus returns to the picture");
    await p.keyboard.press(" ");
    assert.equal(await p.locator("#image-viewer").evaluate(d => d.open), false, "Space doesn't enlarge it again");
    assert.equal(await where(p), "three/0");
  });
}

test("a plugin's own B wins over the black screen", async t => {
  const p = await open(t, "chromium", talk);
  await p.evaluate(() => Deck.control({ label: "Bell", key: "b", action: () => { window.rang = (window.rang || 0) + 1; } }));
  await p.keyboard.press("b");
  assert.deepEqual(await p.evaluate(() => [window.rang, document.documentElement.classList.contains("is-blank")]), [1, false]);
});

test("full screen keeps the display awake and clears the toolbar while the mouse rests", async t => {
  const p = await open(t, "chromium", talk, { init: () => {
    window.locks = 0;
    Object.defineProperty(navigator, "wakeLock", { value: { request: async () => {
      window.locks++;
      const lock = new EventTarget();
      lock.release = async () => { window.locks--; lock.dispatchEvent(new Event("release")); };
      return lock;
    } } });
  } });
  assert.equal(await p.evaluate(() => window.locks), 0, "a window doesn't hold the display");
  await p.locator('.deck-nav [data-action="fullscreen"]').click();
  await p.waitForFunction(() => document.fullscreenElement && window.locks === 1);
  const nav = p.locator(".deck-nav");
  await p.waitForFunction(() => getComputedStyle(document.querySelector(".deck-nav")).opacity === "0");
  assert.equal(await p.locator(".slide.is-active").evaluate(el => getComputedStyle(el).cursor), "none");
  await p.keyboard.press(" ");
  assert.equal(await where(p), "one/1");
  assert.equal(await p.evaluate(() => Boolean(document.fullscreenElement)), true, "Space moves on, though Full was the last thing clicked");
  assert.equal(await nav.evaluate(el => getComputedStyle(el).opacity), "0", "a key doesn't bring the toolbar back");
  await p.mouse.move(620, 320);
  await p.waitForFunction(() => getComputedStyle(document.querySelector(".deck-nav")).opacity !== "0");
  await p.evaluate(() => document.exitFullscreen());
  await p.waitForFunction(() => window.locks === 0);
  await p.waitForTimeout(2700);
  assert.notEqual(await nav.evaluate(el => getComputedStyle(el).opacity), "0", "a window keeps its toolbar");
});
