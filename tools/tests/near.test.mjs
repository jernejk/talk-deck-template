// Slides far from the current one are skipped by the browser, and their loading="lazy" pictures wait.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { lint } from "../lint.mjs";
import { deckPage, engines, openDeck, slide } from "./deck-page.mjs";

const N = 12;
const picture = i => `<img alt="Sample ${i}" loading="lazy" width="320" height="180" src="/slides/assets/sample/app.svg?n=${i}"><p style="background:url(/slides/assets/sample/app.svg?n=${100 + i})">in the styles</p>`;
const pictures = deckPage(Array.from({ length: N }, (_, i) => slide(`s${i}`, picture(i))).join(""));
const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const loaded = p => p.evaluate(() => performance.getEntriesByType("resource").map(e => Number(/app\.svg\?n=(\d+)/.exec(e.name)?.[1] ?? NaN)).filter(n => n >= 0).sort((a, b) => a - b));
const skipped = p => p.evaluate(() => Deck.slides().map((s, i) => getComputedStyle(s).contentVisibility === "hidden" ? i : -1).filter(i => i >= 0));
const go = (p, id) => p.evaluate(id => Deck.goTo(document.getElementById(id)), id);
const range = (from, to) => Array.from({ length: to - from }, (_, i) => from + i);

for (const engine of ["chromium", "webkit"]) {
  test(`${engine}: only the slides near the current one are laid out, and the one that left stays until it has faded`, async t => {
    const p = await openDeck(t, engine, pictures);
    await p.waitForTimeout(600);
    assert.deepEqual(await skipped(p), range(3, N));
    await go(p, "s8");
    assert.deepEqual((await skipped(p)).filter(i => i === 0 || i === 8), [], "neither the slide that leaves nor the one that arrives");
    await p.waitForTimeout(600);
    assert.deepEqual(await skipped(p), [...range(0, 7), 11]);
    await p.emulateMedia({ media: "print" });
    assert.deepEqual(await skipped(p), [], "every slide prints");
  });

  test(`${engine}: a phone loads the pictures near its slide, a laptop loads them all once the deck is up`, async t => {
    const tags = async p => (await loaded(p)).filter(n => n < 100); // WebKit loads the ones in the styles of a skipped slide too
    const p = await openDeck(t, engine, pictures, phone);
    await p.waitForTimeout(1200);
    assert.deepEqual(await tags(p), [0, 1, 2]);
    await go(p, "s8");
    await p.waitForFunction(() => document.querySelector("#s8 img").naturalWidth > 0);
    await p.waitForTimeout(1000);
    assert.deepEqual(await tags(p), [0, 1, 2, 7, 8, 9, 10]);

    const laptop = await openDeck(t, engine, pictures);
    await laptop.waitForFunction(n => performance.getEntriesByType("resource").filter(e => e.name.includes("app.svg")).length === n, 2 * N, { timeout: 5000 });
    assert.deepEqual(await loaded(laptop), [...range(0, N), ...range(100, 100 + N)]);
    await laptop.waitForTimeout(600);
    assert.deepEqual(await skipped(laptop), range(3, N), "loaded, and skipped again");
  });

  // WebKit drew the numbers of a list too close to their text when the text size had changed while the slide was skipped.
  test(`${engine}: a list on a far slide looks right after the window has changed`, async t => {
    const list = `<ol style="font-size:3vw;padding-left:2em"><li>First</li><li>Second</li></ol>`;
    const p = await openDeck(t, engine, deckPage(range(0, 6).map(i => slide(`s${i}`, list)).join("")), { viewport: { width: 1000, height: 600 } });
    await p.waitForTimeout(600);
    await p.setViewportSize({ width: 1600, height: 900 });
    await p.waitForTimeout(200);
    await go(p, "s5");
    await p.waitForTimeout(200);
    const { x, y, width, height } = await p.locator("#s5 ol").boundingBox(), clip = { x, y, width: Math.min(400, width), height };
    const first = await p.screenshot({ clip });
    await p.evaluate(async () => { const ol = document.querySelector("#s5 ol"); ol.style.display = "none"; ol.getBoundingClientRect(); ol.style.display = ""; await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); });
    assert.ok(first.equals(await p.screenshot({ clip })), "a fresh layout moves nothing");
  });
}

test("a far slide enters like any other", async t => {
  const body = `<div class="sub"><b>one entrance</b></div><p class="sub" data-step>later</p>`;
  const p = await openDeck(t, "chromium", deckPage(range(0, 6).map(i => slide(`s${i}`, body)).join("")), { reducedMotion: "no-preference" });
  await p.waitForTimeout(600);
  assert.equal(await p.locator("#s5 [data-r]").count(), 0, "set up when it is first shown");
  const rising = await p.evaluate(() => {
    Deck.goTo(document.getElementById("s5"));
    return document.getAnimations().filter(a => a.animationName === "rise" && a.effect.target.closest("#s5")).map(a => [a.effect.target.className, a.effect.target.style.getPropertyValue("--i")]);
  });
  assert.deepEqual(rising, [["title", "0"], ["sub", "1"]]);
});

test("a picture of a far slide holds its title where the slide will", async t => {
  const swap = `<div data-step-hide="b" style="height:300px;flex:none">Tall</div><div data-step="b" style="height:60px;flex:none">Short</div>`;
  const p = await openDeck(t, "chromium", deckPage(range(0, 6).map(i => slide(`s${i}`, swap)).join("")));
  await p.waitForTimeout(600);
  const [copy, real] = await p.evaluate(() => {
    const slide = document.getElementById("s5"), copy = slide.cloneNode(true), hold = el => el.style.getPropertyValue("--hold");
    document.body.append(copy);
    Deck.still(copy, 1, slide);
    copy.remove();
    Deck.goTo(slide, { stepMode: "end" });
    return [hold(copy), hold(slide)];
  });
  assert.match(real, /^\d+(\.\d+)?px$/);
  assert.equal(copy, real);
});

test("the lint names the slides whose pictures load before the deck opens, and the patterns have none", async () => {
  const img = more => `<img alt="Sample"${more} src="assets/app.svg">`, waits = img(' loading="lazy"');
  const eager = async (html, catalog) => (await lint(html, { browser: engines.chromium, catalog })).filter(w => w.check === "lazy-pictures").map(w => w.slide);
  const found = await eager(deckPage([slide("first", img("")), slide("fine", waits), slide("two", img("") + waits + img(' loading="eager"')), slide("notes", `<aside class="notes">${img("")}</aside>`)].join("")));
  assert.deepEqual(found, ["two"]);
  assert.deepEqual(await eager(await readFile(new URL("../../examples/catalog/index.html", import.meta.url), "utf8"), true), []);
});
