import test from "node:test";
import assert from "node:assert/strict";
import { deckPage, openDeck, slide } from "./deck-page.mjs";

const motion = { reducedMotion: "no-preference", viewport: { width: 1600, height: 900 } };
const text = (name, style, words = "840 ms") => `<p style="${style}"><strong data-morph="${name}">${words}</strong></p>`;
const image = style => `<figure class="shot" data-morph="picture" style="${style}"><img src="/slides/assets/sample/demo-poster.png" alt="Sample"></figure>`;
const markup = deckPage(
  slide("one", text("number", "font-size:300px;line-height:.9")) +
  slide("two", text("number", "font-size:40px;text-align:right;width:700px") + '<p id="rest">The rest</p>') +
  slide("three", '<p data-step><b data-morph="late">Later</b></p>' + image("width:900px;align-self:center")) +
  slide("four", '<b data-morph="late">Later</b>' + image("width:300px;align-self:flex-end")) +
  slide("close", ""));

// Where the words of a text, or the box of a picture, stand on a slide.
const look = (p, id) => p.evaluate(id => {
  const el = document.querySelector(`#${id} [data-morph]:not([data-morph="late"])`), range = document.createRange();
  range.selectNodeContents(el);
  const { left, top, width, height } = (el.matches("figure") ? el : range).getBoundingClientRect();
  return [left, top, width, height];
}, id);
// The move, with everything it started held at its first frame.
const move = (p, to) => p.evaluate(to => {
  const before = new Set(document.getAnimations());
  Deck.goTo(document.getElementById(to));
  document.body.getBoundingClientRect();
  window.held = document.getAnimations().filter(a => !before.has(a));
  held.forEach(a => { a.pause(); a.currentTime = 0; });
  return held.length;
}, to);
const finish = p => p.evaluate(() => { held.forEach(a => a.finish()); return new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); });
const near = (a, b, within, what) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= within, `${what}: ${a.map(Math.round)} should be ${b.map(Math.round)}`));

for (const engine of ["chromium", "webkit"]) {
  test(`${engine}: an object starts where it stood on the other slide and ends in its own place, both ways`, async t => {
    const p = await openDeck(t, engine, markup, motion);
    for (const [from, to] of [["one", "two"], ["two", "one"], ["three", "four"], ["four", "three"]]) {
      await p.evaluate(id => Deck.goTo(document.getElementById(id)), from);
      await p.waitForTimeout(1100);
      const old = await look(p, from), own = await look(p, to);
      // An inactive slide waits 10 px higher.
      own[1] += 10;
      await move(p, to);
      near(await look(p, to), old, 2, `${from} to ${to}, first frame`);
      assert.deepEqual(await p.evaluate(([from, to]) => [from, to].map(id => { const s = getComputedStyle(document.querySelector(`#${id} [data-morph]:not([data-morph="late"])`)); return s.visibility; }), [from, to]), ["hidden", "visible"], "one object, not two");
      assert.deepEqual(await p.evaluate(([from, to]) => [from, to].map(id => { const s = getComputedStyle(document.getElementById(id)); return `${s.visibility} ${s.opacity}`; }), [from, to]), ["visible 1", "visible 1"], "the rest of the old slide is still there to fade out");
      await finish(p);
      near(await look(p, to), own, 1, `${from} to ${to}, at rest`);
    }
  });
}

test("the rest of the new slide fades in, and what isn't shown yet doesn't travel", async t => {
  const p = await openDeck(t, "chromium", markup, motion);
  await p.waitForTimeout(1100);
  await move(p, "two");
  assert.equal(await p.evaluate(() => getComputedStyle(document.getElementById("rest")).opacity), "0");
  await finish(p);
  assert.equal(await p.evaluate(() => getComputedStyle(document.getElementById("rest")).opacity), "1");
  await p.evaluate(() => Deck.goTo(document.getElementById("four")));
  await p.waitForTimeout(1100);
  await move(p, "three");
  assert.equal(await p.evaluate(() => document.querySelector('#three [data-morph="late"]').getAnimations().length), 0);
});

test("a quick second press starts clean, and reduced motion changes the slide as usual", async t => {
  const p = await openDeck(t, "chromium", markup, motion);
  await p.waitForTimeout(1100);
  await p.evaluate(() => { Deck.next(); Deck.next(); });
  await p.waitForTimeout(1100);
  assert.equal(await p.evaluate(() => document.querySelectorAll(".is-morphing, .is-traveller").length), 0);
  assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector("#one strong")).visibility), "hidden", "the first slide is gone");
  await p.evaluate(() => { document.querySelector("#two strong").parentElement.classList.add("is-traveller"); Deck.prev(); Deck.prev(); Deck.next(); Deck.next(); });
  assert.equal(await p.evaluate(() => document.querySelectorAll("#two p.is-traveller").length), 1, "a deck's own class of that name stays");
  const still = await openDeck(t, "chromium", markup);
  assert.equal(await move(still, "two"), 0);
  assert.equal(await still.evaluate(() => document.querySelectorAll(".is-morphing").length), 0);
});
