// A sound at one moment (components/cue): on a press forwards or when a timer ends, and never by surprise.
import test from "node:test";
import assert from "node:assert/strict";
import { lint } from "../lint.mjs";
import { deckPage, engines, openDeck, slide } from "./deck-page.mjs";

const cue = (attrs = "") => `<audio class="cue" src="/slides/assets/sample/bell.mp3" preload="none" ${attrs}></audio>`;
const joke = id => slide(id, `<p data-step>set up</p><p data-step="payoff">payoff</p><p data-step>after</p>${cue(`data-on="payoff"`)}`);
const deck = deckPage([joke("joke"), slide("quiet", ""), slide("exercise", `<div class="timer" data-time="0:01">${cue()}</div>`), joke("last")].join(""));
const plays = (p, id) => p.waitForFunction(id => { const a = document.querySelector(`#${id} audio`); return !a.paused && a.currentTime > 0; }, id, { timeout: 3000 });
const silent = async (p, id, why) => { await p.waitForTimeout(200); assert.equal(await p.evaluate(id => document.querySelector(`#${id} audio`).paused, id), true, why); };
const go = (p, id) => p.evaluate(id => Deck.goTo(document.getElementById(id)), id);
const button = p => p.evaluate(() => [...document.querySelectorAll("button")].find(b => b.textContent.startsWith("Sound"))?.getAttribute("aria-pressed") ?? null);

for (const engine of ["chromium", "webkit"]) {
  test(`${engine}: a sound plays when its step is pressed, and at no other time`, async t => {
    const p = await openDeck(t, engine, deck);
    await p.keyboard.press("Space");
    await silent(p, "joke", "the step before");
    await p.keyboard.press("Space");
    await plays(p, "joke");
    await p.keyboard.press("ArrowLeft");
    await silent(p, "joke", "stops with its step");
    await p.keyboard.press("Space");
    await plays(p, "joke");
    await go(p, "quiet");
    await silent(p, "joke", "stops with its slide");
    await p.keyboard.press("ArrowLeft");
    assert.equal(await p.evaluate(() => Deck.current().dataset.shown), "3");
    await silent(p, "joke", "back onto the slide with every step shown");
    await go(p, "last");
    await p.keyboard.press("End");
    assert.equal(await p.evaluate(() => Deck.current().dataset.shown), "3");
    await silent(p, "last", "End shows every step at once");
  });

  test(`${engine}: a timer rings at zero, on its own slide only`, async t => {
    const p = await openDeck(t, engine, deck);
    await go(p, "exercise");
    await p.click('[data-timer="toggle"]');
    await silent(p, "exercise", "while it runs");
    await p.waitForFunction(() => document.querySelector(".timer.is-done"));
    await plays(p, "exercise");
    await p.click('[data-timer="reset"]');
    await p.click('[data-timer="toggle"]');
    await go(p, "quiet");
    await p.waitForTimeout(1200);
    assert.equal(await p.evaluate(() => Boolean(document.querySelector(".timer.is-done"))), true);
    await silent(p, "exercise", "the talk went on");
  });

  test(`${engine}: M switches the sounds off and on, a phone starts without them, and a deck without one has no button`, async t => {
    const p = await openDeck(t, engine, deck);
    assert.equal(await button(p), "true");
    await p.keyboard.press("Space");
    await p.keyboard.press("Space");
    await plays(p, "joke");
    await p.keyboard.press("m");
    await silent(p, "joke", "at once");
    assert.equal(await button(p), "false");
    await p.keyboard.press("ArrowLeft");
    await p.keyboard.press("Space");
    await silent(p, "joke", "while they are off");
    const phone = await openDeck(t, engine, deck, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    assert.equal(await button(phone), "false");
    assert.equal(await button(await openDeck(t, engine, deckPage(slide("one", "")))), null);
  });
}

test("the lint names a sound that never plays, and counts the steps of a scene", async () => {
  const found = await lint(deckPage([
    slide("typo", `<p data-step="payoff">x</p>${cue(`data-on="payof"`)}`),
    slide("none", cue()),
    slide("scene", `<figure class="scene" data-steps="3"></figure>${cue(`data-on="3"`)}<p data-step-hide="4">x</p>`),
    slide("fine", `<div class="timer">${cue()}</div>`)
  ].join("")), { browser: engines.chromium });
  assert.deepEqual(found.filter(w => w.check === "step-refs").map(w => w.slide), ["typo", "none", "scene"]);
});
