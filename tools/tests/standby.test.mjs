// B with a slide of its own ("standby" in the config): it lies in front of the talk, and the talk stays where it was.
import test from "node:test";
import assert from "node:assert/strict";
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

test("a standby slide that doesn't exist is reported, and B stays black", async t => {
  const p = await open(t, "chromium", talk({ standby: "wi-fi" }), { init: () => { window.warned = []; console.warn = text => window.warned.push(text); } });
  assert.match((await p.evaluate(() => window.warned)).join(), /no slide has the id "wi-fi"/);
  await p.keyboard.press("b");
  assert.deepEqual([await black(p), await seen(p)], [true, "one"]);
  const found = async config => (await lint(talk(config), { browser: engines.chromium })).filter(w => w.check === "standby").map(w => w.message);
  assert.deepEqual([(await found({ standby: "wi-fi" })).length, (await found({})).length, (await found({ standby: undefined })).length], [1, 0, 0]);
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
