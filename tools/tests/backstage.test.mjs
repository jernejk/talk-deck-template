// The presenter window (S). Opened from file://, as on a laptop in a room: a window it opens gets no stylesheets while
// Playwright answers the page's requests, so this doesn't use openDeck.
import test from "node:test";
import assert from "node:assert/strict";
import { engines, where } from "./deck-page.mjs";

const CATALOG = new URL("../../examples/catalog/index.html", import.meta.url).href;

async function present(t, engine, address, { time, ...options } = {}, init) {
  const context = await engines[engine].newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "reduce", ...options });
  t.after(() => context.close());
  await context.addInitScript(() => { const open = window.open; window.open = (...args) => window.presenter = open.apply(window, args); });
  if (init) await context.addInitScript(init);
  const page = await context.newPage(), errors = [];
  if (time) await page.clock.install({ time: new Date(time) });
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
  const boxes = [...presenter.document.querySelectorAll(".backstage-picture")];
  const box = boxes.find(b => b.matches(".is-next") === (which === "next")), slide = box.querySelector("iframe").contentDocument.querySelector("#deck > .slide");
  return {
    frame: boxes.indexOf(box), slide: slide.id, shown: slide.querySelectorAll("[data-step].is-shown").length, lit: slide.querySelectorAll(".is-lit").length,
    foot: slide.querySelector(".foot-count").textContent, timer: slide.querySelector(".timer-digits")?.textContent, label: slide.querySelector(".timer-label")?.textContent,
    button: slide.querySelector('[data-timer="toggle"]')?.textContent, stepped: slide.querySelector(".timer")?.classList.contains("is-shown")
  };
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

  test(`${engine}: a picture looks like its slide also where a style counts slides`, async t => {
    const { page } = await present(t, engine, "#pipeline"), win = await backstage(page);
    await settled(win);
    const [deck, ...pictures] = await page.evaluate(() => {
      const copies = [...presenter.document.querySelectorAll(".backstage-picture iframe")].map(f => f.contentDocument.querySelector("#deck > .slide"));
      return [Deck.current(), ...copies].map(slide => Math.round(slide.querySelector(".ghost").getBoundingClientRect().left));
    });
    assert.ok(deck < 0, "on every third slide the faint shape stands on the left");
    assert.deepEqual(pictures, [deck, deck]);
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

  test(`${engine}: with the standby slide in front it shows that slide, and the talk as what comes back`, async t => {
    // The catalog has no standby slide, so its config gets one on the way in.
    const { page, errors } = await present(t, engine, "#code-walk", {}, () => { const parse = JSON.parse; JSON.parse = (...args) => { const value = parse(...args); if (value?.sections) value.standby = "pets"; return value; }; });
    await page.keyboard.press(" ");
    const win = await backstage(page), button = win.locator('[data-back="standby"]');
    await settled(win);
    const now = await text(win, "now"), notes = await text(win, "notes");
    assert.equal(await button.textContent(), "Your pet has four moodsB");
    await win.keyboard.press("b");
    assert.deepEqual([await text(win, "now"), await text(win, "next"), await button.getAttribute("aria-pressed")], ["In front of the talk · Your pet has four moods", "Next press · back to Read it one line at a time", "true"]);
    assert.equal(await text(win, "notes"), notes, "the notes stay the talk's");
    await settled(win);
    const front = await picture(page, "now"), talk = await picture(page, "next");
    assert.deepEqual([front.slide, front.shown, talk.slide, talk.shown], ["pets", 3, "code-walk", 1]);
    await win.keyboard.press("Shift+B");
    assert.match(await text(win, "now"), /Black screen/);
    await win.keyboard.press("b");
    await button.click();
    assert.deepEqual([await where(page), await text(win, "now")], ["code-walk/1", now]);
    await win.waitForTimeout(700);
    assert.match(await text(win, "total"), /^0:00/, "looking at it doesn't start the clock");
    await button.click();
    await win.keyboard.press("Escape");
    assert.equal(await where(page), "code-walk/1", "Esc in this window takes it away too");
    await button.click();
    await win.locator(".backstage-jump").selectOption({ index: 0 });
    assert.equal(await page.evaluate(() => Deck.current() === Deck.slides()[0]), true);

    // Opened while B covers the talk, the window still shows the talk's slide, now and when it comes back.
    await page.keyboard.press("s");
    await page.keyboard.press("b");
    const again = await backstage(page), visible = which => page.evaluate(which => { const slide = [...presenter.document.querySelectorAll(".backstage-picture")].find(b => b.matches(".is-next") === (which === "next")).querySelector("iframe").contentDocument.querySelector("#deck > .slide:last-child"); return `${slide.id} ${getComputedStyle(slide).visibility} ${getComputedStyle(slide).opacity}`; }, which);
    await settled(again);
    const first = await page.evaluate(() => Deck.talk().id);
    assert.deepEqual([await visible("now"), await visible("next")], ["pets visible 1", `${first} visible 1`]);
    await again.keyboard.press("b");
    await settled(again);
    assert.equal(await visible("now"), `${first} visible 1`);
    assert.deepEqual(errors, []);
  });

  test(`${engine}: the pictures follow an exercise's timer, and H changes the numbers everywhere`, async t => {
    const { page, errors } = await present(t, engine, "#statement");
    await page.evaluate(() => {
      const timer = document.querySelector("#exercise .timer");
      timer.dataset.step = "";
      timer.insertAdjacentHTML("afterend", "<p data-step>after</p>");
      Deck.goTo(document.getElementById("exercise"));
      Deck.next();
    });
    const win = await backstage(page);
    await settled(win);
    await page.locator('#exercise [data-timer="toggle"]').click();
    await page.waitForTimeout(2100);
    const live = await page.locator("#exercise .timer-digits").textContent();
    for (const which of ["now", "next"]) {
      const seen = await picture(page, which);
      assert.deepEqual([seen.slide, seen.label, seen.button, seen.stepped], ["exercise", "Running", "Pause", true], which);
      assert.ok([live, live.replace(/\d$/, d => +d + 1)].includes(seen.timer), `the room sees ${live}, the picture shows ${seen.timer}`);
    }
    await win.keyboard.press("ArrowLeft");
    await settled(win);
    await page.waitForTimeout(600);
    assert.deepEqual([(await picture(page, "now")).stepped, (await picture(page, "next")).stepped], [false, true], "each picture keeps its own step");
    await win.keyboard.press("ArrowLeft");
    await settled(win);
    await page.waitForTimeout(1600);
    const [room, next] = [await page.locator("#exercise .timer-digits").textContent(), await picture(page, "next")];
    assert.ok(next.slide === "exercise" && [room, room.replace(/\d$/, d => +d + 1)].includes(next.timer), `the timer stands at ${room}, the next slide's picture shows ${next.timer}`);
    await win.keyboard.press("ArrowRight");
    await settled(win);

    const last = () => win.locator(".backstage-jump").evaluate(list => list.options[list.length - 1].textContent), before = [await last(), (await picture(page, "now")).foot];
    assert.match(before[0], /^Extra/);
    await win.keyboard.press("h");
    await win.waitForFunction(() => /^\d/.test([...document.querySelector(".backstage-jump").options].pop().textContent));
    await page.waitForFunction(foot => presenter.document.querySelector(".backstage-picture:not(.is-next) iframe").contentDocument.querySelector(".foot-count").textContent !== foot, before[1]);
    assert.equal((await picture(page, "now")).foot, await page.locator("#exercise .foot-count").textContent());
    assert.deepEqual(errors, []);
  });

  test(`${engine}: a break runs on in its picture, and ↑ in the window moves its end`, async t => {
    const { page, errors } = await present(t, engine, "#break", { time: "2026-10-17T09:55:00+10:00", timezoneId: "Australia/Brisbane", locale: "en-AU" });
    const pictured = () => page.evaluate(() => {
      const el = presenter.document.querySelector(".backstage-picture:not(.is-next) iframe").contentDocument.querySelector(".breaktime");
      const seen = [...el.querySelectorAll(".breaktime-times, .breaktime-length, .breaktime-left")].filter(part => part.getClientRects().length).map(part => part.textContent);
      const tools = [...el.querySelectorAll("button, input")].filter(tool => getComputedStyle(tool).visibility === "visible");
      return [...seen, tools.length, el.offsetHeight === document.querySelector("#break .breaktime").offsetHeight].join(" · ");
    });
    const win = await backstage(page);
    await settled(win);
    assert.equal(await pictured(), "9:55 – 10:10 am · 15 min left · 0 · true", "no tools, and the slide's own layout");
    assert.equal(await page.evaluate(() => presenter.document.querySelector(".is-next iframe").contentDocument.querySelector("#lunch .breaktime-times").textContent), "12:00 – 1:00 pm", "a fixed one has its times before it opens");
    await win.keyboard.press("ArrowUp");
    assert.equal(await page.locator(".breaktime-times").first().textContent(), "9:55 – 10:15 am");
    assert.equal(await pictured(), "9:55 – 10:15 am · 20 min left · 0 · true");
    await win.keyboard.press("ArrowDown");
    await page.clock.fastForward(5 * 60000);
    await page.waitForFunction(() => /10 min left/.test(presenter.document.querySelector(".backstage-picture:not(.is-next) iframe").contentDocument.querySelector(".breaktime").textContent));
    assert.equal(await pictured(), "9:55 – 10:10 am · 10 min left · 0 · true");
    await win.keyboard.press("ArrowLeft");
    await settled(win);
    await win.keyboard.press("ArrowUp");
    assert.match(await page.locator("#break .breaktime-times").textContent(), /10:10/, "on another slide ↑ scrolls the notes");
    assert.deepEqual(errors, []);
  });

  test(`${engine}: two decks have a window each, and one closed and opened at once starts clean`, async t => {
    const { page, errors } = await present(t, engine, "#statement"), win = await backstage(page);
    const [other] = await Promise.all([page.waitForEvent("popup"), page.evaluate(address => { window.mine = presenter; window.open(address, "_blank"); }, CATALOG + "#kpis")]);
    await other.waitForFunction(() => window.Deck?.current());
    const second = await backstage(other);
    assert.match(await text(win, "now"), new RegExp(await page.evaluate(() => Deck.current().dataset.title)));
    assert.match(await text(second, "now"), new RegExp(await other.evaluate(() => Deck.current().dataset.title)));

    await win.close();
    await page.waitForFunction(() => mine.closed);
    const again = await backstage(page); // the deck looks only twice a second, so it hasn't noticed yet
    await settled(again);
    assert.ok((await text(again, "notes")).length > 20);
    // A window that is being closed loses its pictures a moment before it says so.
    await page.evaluate(() => { presenter.document.querySelectorAll("iframe").forEach(frame => frame.remove()); Deck.next(); });
    await page.waitForFunction(() => presenter.closed);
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
