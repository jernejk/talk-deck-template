// The presenter window (S). Opened from file://, as on a laptop in a room: a window it opens gets no stylesheets while
// Playwright answers the page's requests, so this doesn't use openDeck.
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { engines, where } from "./deck-page.mjs";

const CATALOG = new URL("../../examples/catalog/index.html", import.meta.url).href;

async function present(t, engine, address, options = {}) {
  const context = await engines[engine].newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "reduce", ...options });
  t.after(() => context.close());
  const page = await context.newPage(), errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(CATALOG + address);
  await page.waitForFunction(() => window.Deck?.current() || document.querySelector(".res-frame")?.contentWindow);
  return { page, errors };
}
async function backstage(page) {
  const [win] = await Promise.all([page.waitForEvent("popup"), page.keyboard.press("s")]);
  await win.waitForSelector(".backstage-picture:not(.is-waiting):not(.is-next)");
  return win;
}
const settled = win => win.waitForFunction(() => !document.querySelector(".is-waiting"));
const text = (win, part) => win.locator(`.backstage-${part}`).textContent();
// What a picture shows: the slide, how many steps, and which of the two frames it is. Asked from the deck's page, the one that
// draws it: over file:// nothing else may look inside.
const picture = (page, which) => page.evaluate(which => {
  const win = window.open("", "deck-backstage"), boxes = [...win.document.querySelectorAll(".backstage-picture")];
  const box = boxes.find(b => b.matches(".is-next") === (which === "next")), slide = box.querySelector("iframe").contentDocument.querySelector("#deck > .slide");
  return { frame: boxes.indexOf(box), slide: slide.id, shown: slide.querySelectorAll("[data-step].is-shown").length, lit: slide.querySelectorAll(".is-lit").length };
}, which);

for (const engine of ["chromium", "webkit"]) {
  test(`${engine}: S shows the notes, the slide and the next press, and keys pressed there move the slides`, async t => {
    const { page, errors } = await present(t, engine, "#code-walk"), win = await backstage(page);
    await settled(win);
    assert.match(await text(win, "notes"), /Let the room see the whole function first/);
    assert.match(await text(win, "now"), /Read it one line at a time/);
    assert.equal(await text(win, "next"), "Next press · step 1 of 4");
    const now = await picture(page, "now"), next = await picture(page, "next");
    assert.deepEqual([now.slide, now.shown, now.lit], ["code-walk", 0, 0]);
    assert.deepEqual([next.slide, next.shown, next.lit > 0], ["code-walk", 1, true], "the next picture draws its step, light and all");

    await win.keyboard.press(" ");
    assert.equal(await where(page), "code-walk/1");
    assert.equal((await picture(page, "now")).frame, next.frame, "what was next is current at once, with nothing drawn again");
    assert.equal(await text(win, "next"), "Next press · step 2 of 4");
    await settled(win);
    assert.equal((await picture(page, "next")).shown, 2);
    await win.keyboard.press("ArrowLeft");
    assert.equal(await where(page), "code-walk/0");

    await win.keyboard.press("End");
    assert.equal(await text(win, "next"), "The last slide");
    await win.locator(".backstage-jump").selectOption({ index: 0 });
    assert.equal(await page.evaluate(() => Deck.current() === Deck.slides()[0]), true, "the list jumps to a slide");
    assert.deepEqual(errors, []);
  });

  test(`${engine}: a scene in the pictures follows the steps`, async t => {
    const { page, errors } = await present(t, engine, "#scene"), win = await backstage(page);
    const steps = async () => {
      const at = {};
      for (const f of win.frames().filter(f => f.url().includes("round-trips.html"))) at[await (await f.parentFrame().frameElement()).evaluate(el => el.parentElement.matches(".is-next") ? "next" : "now")] = await f.evaluate(() => document.getElementById("stage").dataset.step);
      return at;
    };
    const until = async want => {
      for (let i = 0; i < 60; i++) { if (JSON.stringify(await steps()) === JSON.stringify(want)) return; await page.waitForTimeout(100); }
      assert.deepEqual(await steps(), want);
    };
    await until({ now: "0", next: "1" });
    await win.keyboard.press(" ");
    await until({ next: "2", now: "1" });
    assert.deepEqual(errors, []);
  });

  test(`${engine}: the clock waits for the first press, B says so, and S closes the window`, async t => {
    const { page, errors } = await present(t, engine, "#statement"), win = await backstage(page);
    await page.waitForTimeout(1200);
    assert.match(await text(win, "total"), /^0:00/, "setting up doesn't start it");
    await win.keyboard.press("PageDown");
    await win.waitForFunction(() => /^0:01/.test(document.querySelector(".backstage-total").textContent));
    assert.equal(await win.locator('[data-back="run"]').textContent(), "Pause");
    await win.locator('[data-back="reset"]').click();
    assert.match(await text(win, "total"), /^0:00/);
    assert.equal(await win.locator('[data-back="run"]').textContent(), "Start", "Reset waits for the next first press");

    const before = await where(page);
    await win.keyboard.press("b");
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains("is-blank")), true);
    assert.match(await text(win, "now"), /Black screen/);
    await win.keyboard.press(" ");
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains("is-blank")), false);
    assert.equal(await where(page), before, "the key that brings the slide back doesn't move it");

    await Promise.all([win.waitForEvent("close"), win.keyboard.press("s").catch(() => {})]); // the press ends with its window
    const again = await backstage(page);
    await again.close();
    await page.waitForFunction(() => [...document.querySelectorAll("#deck-options button")].find(b => /Presenter window/.test(b.textContent)).getAttribute("aria-pressed") === "false");
    await page.evaluate(() => { window.open = () => null; });
    await page.keyboard.press("s");
    await page.waitForFunction(() => /Allow pop-ups/.test(document.body.textContent));
    assert.deepEqual(errors, []);
  });

  test(`${engine}: a deck shown at a fixed size has the window too`, async t => {
    const { page, errors } = await present(t, engine, "?res=1920x1080#zoom");
    const deck = page.frames().find(f => f !== page.mainFrame() && f.url().includes("framed=1"));
    await deck.waitForFunction(() => window.Deck?.current());
    await page.mouse.click(640, 200); // a click gives the frame the keys, as it does in Safari
    const win = await backstage(page);
    await settled(win);
    await win.keyboard.press(" ");
    assert.equal(await where(deck), "zoom/1");
    assert.deepEqual(errors, []);
  });
}
