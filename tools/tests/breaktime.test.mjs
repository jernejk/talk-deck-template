// A break that says until when: from the moment you arrive, or at fixed times. Every test sets the page's own clock.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lint } from "../lint.mjs";
import { pdf } from "../pdf.mjs";
import { deckPage, engines, openDeck, slide, where } from "./deck-page.mjs";

const bell = '<audio class="cue" src="/slides/assets/sample/bell.mp3" preload="none"></audio>';
const breaktime = (attrs, inside = "") => `<div class="breaktime" ${attrs}>${inside}</div>`;
const deck = (body, { lang = "en-AU", ...config } = {}) => deckPage(slide("one", "") + slide("pause", body) + slide("two", "") + slide("wifi", "", "data-hidden"), config).replace('lang="en"', `lang="${lang}"`);
const open = (t, engine, markup, time, options) => openDeck(t, engine, markup, { time: `2026-10-17T${time}+10:00`, timezoneId: "Australia/Brisbane", locale: "en-AU", ...options });
const go = (p, id) => p.evaluate(id => Deck.goTo(document.getElementById(id)), id);
// What the room reads: the times, then what is under the bar.
const reads = p => p.evaluate(() => {
  const el = document.querySelector(".breaktime"), seen = part => { const e = el.querySelector(part), style = getComputedStyle(e); return style.visibility === "visible" && e.getClientRects().length ? e.textContent.trim() : ""; };
  return [seen(".breaktime-length") || seen(".breaktime-times"), seen(".breaktime-left")].filter(Boolean).join(" · ").replaceAll(" ", " ");
});
const later = (p, minutes) => p.clock.fastForward(minutes * 60000);
const press = async (p, ...keys) => { for (const key of keys) await p.keyboard.press(key); return reads(p); };

for (const engine of ["chromium", "webkit"]) {
  test(`${engine}: a break starts when you arrive on its slide, runs out and rings once`, async t => {
    const p = await open(t, engine, deck(breaktime('data-minutes="5"', bell)), "09:55:40");
    await p.evaluate(() => document.querySelector("audio").addEventListener("play", () => { window.rang = (window.rang || 0) + 1; }));
    await p.keyboard.press("ArrowRight");
    assert.equal(await where(p), "pause/0");
    assert.equal(await reads(p), "9:55 – 10:00 am · 5 min left");
    assert.deepEqual(await p.locator(".breaktime time").evaluateAll(all => all.map(el => el.dateTime)), ["09:55", "10:00"]);
    const bar = () => p.locator(".breaktime").evaluate(el => Number(el.style.getPropertyValue("--left")));
    assert.ok(await bar() > .8);
    await later(p, 2);
    assert.equal(await reads(p), "9:55 – 10:00 am · 3 min left");
    assert.ok(await bar() < .6);
    await later(p, 1.5);
    assert.equal(await reads(p), "9:55 – 10:00 am · Last minute");
    await later(p, 1);
    assert.equal(await reads(p), "9:55 – 10:00 am · Time’s up");
    await p.waitForFunction(() => window.rang);
    await later(p, .5);
    await later(p, .5);
    assert.equal(await p.evaluate(() => window.rang), 1);
  });

  test(`${engine}: ↑, ↓ and the buttons move the end to the next five minutes, and Space stays with the slides`, async t => {
    const p = await open(t, engine, deck(breaktime('data-minutes="5"')), "09:57:10");
    await go(p, "pause");
    assert.equal(await reads(p), "9:57 – 10:02 am · 5 min left");
    assert.equal(await press(p, "ArrowUp"), "9:57 – 10:05 am · 8 min left");
    assert.equal(await press(p, "ArrowUp"), "9:57 – 10:10 am · 13 min left");
    assert.equal(await press(p, "ArrowDown", "ArrowDown"), "9:57 – 10:00 am · 3 min left");
    assert.equal(await press(p, "ArrowDown"), "9:57 – 10:00 am · 3 min left", "never an end that is over already");
    await later(p, 1);
    assert.equal(await press(p, "ArrowDown"), "9:57 – 10:00 am · 2 min left", "and never a later one");
    await p.clock.setSystemTime(new Date("2026-10-17T09:57:10+10:00"));
    const button = name => p.locator(".breaktime").getByRole("button", { name });
    await button("End 5 minutes later").click();
    assert.equal(await reads(p), "9:57 – 10:05 am · 8 min left");
    await p.keyboard.press(" ");
    assert.equal(await where(p), "two/0", "Space after a click turns the page");
    await p.keyboard.press("ArrowLeft");
    await button("End 5 minutes earlier").focus();
    assert.equal(await press(p, "Enter"), "9:57 – 10:00 am · 3 min left");
    assert.equal(await press(p, "ArrowUp"), "9:57 – 10:05 am · 8 min left");
    await later(p, 3);
    await button("Start now").click();
    assert.equal(await reads(p), "10:00 – 10:08 am · 8 min left", "you kept talking: the same length from now");
  });

  test(`${engine}: exact times count once they are complete, and Esc keeps the old ones`, async t => {
    const p = await open(t, engine, deck(breaktime('data-minutes="5"')), "09:57:10");
    await go(p, "pause");
    const from = p.getByLabel("The break starts at"), to = p.getByLabel("The break ends at");
    await to.fill("10:20");
    assert.equal(await reads(p), "9:57 – 10:02 am · 5 min left", "the room doesn't see half a time");
    await to.press("Enter");
    assert.equal(await reads(p), "9:57 – 10:20 am · 23 min left");
    assert.equal(await p.evaluate(() => document.activeElement.id), "pause");
    await to.fill("10:45");
    await to.press("Escape");
    assert.equal(`${await reads(p)} ${await to.inputValue()}`, "9:57 – 10:20 am · 23 min left 10:20");
    await from.fill("10:00");
    await from.blur();
    assert.equal(await reads(p), "10:00 – 10:20 am · Starts in 3 min");
    await to.fill("");
    await to.press("Enter");
    assert.equal(`${await reads(p)} ${await to.inputValue()}`, "10:00 – 10:20 am · Starts in 3 min 10:20", "an empty field changes nothing");
  });

  test(`${engine}: a fixed break keeps its times, whenever you arrive`, async t => {
    const p = await open(t, engine, deck(breaktime('data-from="12:00" data-to="13:00"')), "08:30:00");
    await go(p, "pause");
    assert.equal(await reads(p), "12:00 – 1:00 pm", "hours before, only the times");
    await later(p, 202);
    assert.equal(await reads(p), "12:00 – 1:00 pm · Starts in 8 min");
    await later(p, 28);
    assert.equal(await reads(p), "12:00 – 1:00 pm · 40 min left");
    assert.equal(await press(p, "ArrowUp", "ArrowDown"), "12:00 – 1:00 pm · 40 min left", "nobody can move it");
    assert.equal(await p.locator(".breaktime-tools").isVisible(), false);
    await go(p, "two");
    await later(p, 45);
    await go(p, "pause");
    assert.equal(await reads(p), "12:00 – 1:00 pm · Time’s up");
    await later(p, 120);
    assert.equal(await reads(p), "12:00 – 1:00 pm");
  });

  test(`${engine}: on a phone a break shows its length, and whoever presents from a tablet starts it`, async t => {
    const p = await open(t, engine, deck(breaktime('data-minutes="15"')), "10:00:00", { viewport: { width: 390, height: 844 }, hasTouch: true, ...(engine === "chromium" ? { isMobile: true } : {}), init: () => {
      const match = window.matchMedia; // WebKit without isMobile still reports the Mac's mouse
      window.matchMedia = query => /any-pointer/.test(query) ? { matches: /coarse/.test(query), addEventListener() {} } : match.call(window, query);
    } });
    await go(p, "pause");
    assert.equal(await reads(p), "15 min");
    assert.deepEqual(await p.locator(".breaktime-tools button").evaluateAll(all => all.filter(b => b.getClientRects().length).map(b => b.textContent)), ["Start now"]);
    await p.locator('[data-break="now"]').click();
    assert.equal(await reads(p), "10:00 – 10:15 am · 15 min left");
  });

  test(`${engine}: B can bring a break, and a break's bell rings from behind the standby slide`, async t => {
    const p = await open(t, engine, deck(breaktime('data-minutes="5"', bell), { standby: "wifi" }), "09:55:00");
    await go(p, "pause");
    await p.keyboard.press("b");
    assert.equal(await where(p), "wifi/0");
    await later(p, 5.1);
    await p.waitForFunction(() => { const a = document.querySelector("audio"); return !a.paused && a.currentTime > 0; });
    await p.keyboard.press("b");
    assert.equal(await reads(p), "9:55 – 10:00 am · Time’s up");

    const q = await open(t, engine, deck(breaktime('data-minutes="5"'), { standby: "pause" }), "09:55:00");
    await q.keyboard.press("b");
    assert.equal(await reads(q), "9:55 – 10:00 am · 5 min left");
    assert.equal(await press(q, "ArrowUp"), "9:55 – 10:05 am · 10 min left");
    await later(q, 2);
    await q.keyboard.press("b");
    assert.equal(await where(q), "one/0");
    await later(q, 2);
    assert.equal(await press(q, "b"), "9:55 – 10:05 am · 6 min left");
  });
}

test("a break that runs keeps its times; one you only passed starts when you come back", async t => {
  const p = await open(t, "chromium", deck(breaktime('data-minutes="5"')), "09:55:00");
  await go(p, "pause");
  await later(p, .2);
  await go(p, "two");
  await later(p, 6);
  await go(p, "pause");
  assert.equal(await reads(p), "10:01 – 10:06 am · 5 min left");
  await later(p, 1);
  await go(p, "two");
  await later(p, 1);
  await go(p, "pause");
  assert.equal(await reads(p), "10:01 – 10:06 am · 3 min left");
  await p.reload();
  await p.waitForFunction(() => window.Deck?.current());
  assert.equal(await reads(p), "10:01 – 10:06 am · 3 min left", "also through a reload");
  await later(p, 8);
  assert.equal(await reads(p), "10:01 – 10:06 am · Time’s up");
  await go(p, "one");
  await go(p, "pause");
  assert.equal(await reads(p), "10:01 – 10:06 am · Time’s up", "back a moment later it is the same break");
  await go(p, "one");
  await later(p, 10);
  await go(p, "pause");
  assert.equal(await reads(p), "10:21 – 10:26 am · 5 min left", "much later it is the next one");

  await go(p, "one");
  await later(p, 30);
  await go(p, "pause");
  await p.keyboard.press("ArrowUp");
  await go(p, "one");
  await later(p, 2);
  await go(p, "pause");
  assert.equal(await reads(p), "10:51 – 11:00 am · 7 min left", "times set by hand stay, however short the visit");
});

// What rang, and what a screen reader was told, since the page opened.
const listen = p => p.evaluate(() => { window.rang = 0; addEventListener("timer:end", () => window.rang++); });
const heard = p => p.evaluate(() => `${window.rang} ${document.querySelector('.breaktime [aria-live="polite"].sr-only').textContent}`.trim());

test("the end is told once: through a clock that is put right, and after a laptop slept through the start", async t => {
  const p = await open(t, "chromium", deck(breaktime('data-minutes="5"')), "09:55:00");
  await listen(p);
  await go(p, "pause");
  assert.equal(await heard(p), "0");
  await later(p, 5);
  assert.equal(await heard(p), "1 Time’s up");
  await p.clock.setSystemTime(new Date("2026-10-17T09:59:30+10:00"));
  await later(p, .2);
  assert.equal(`${await reads(p)} ${await heard(p)}`, "9:55 – 10:00 am · Last minute 1");
  await later(p, 1);
  assert.equal(await heard(p), "1 Time’s up", "the same end doesn't ring again");
  await press(p, "ArrowUp");
  assert.equal(await heard(p), "1");
  await later(p, 5);
  assert.equal(await heard(p), "2 Time’s up", "a later one does");

  const q = await open(t, "chromium", deck(breaktime('data-from="10:00" data-to="10:05"')), "09:59:10");
  await go(q, "pause");
  await listen(q);
  await later(q, 6);
  assert.equal(`${await reads(q)} ${await heard(q)}`, "10:00 – 10:05 am · Time’s up 1 Time’s up");
  await go(q, "one");
  await go(q, "pause");
  await later(q, .2);
  assert.equal(await heard(q), "1 Time’s up", "coming back to it says nothing new");
});

test("a fixed break is always today's, also in a deck left open overnight", async t => {
  const lunch = 'data-from="12:00" data-to="13:00"', p = await open(t, "chromium", deck(breaktime(lunch)), "20:00:00");
  await go(p, "pause");
  await later(p, 16 * 60 + 20);
  assert.equal(await reads(p), "12:00 – 1:00 pm · 40 min left");

  const q = await open(t, "chromium", deck(breaktime(`${lunch} data-adjust="on"`)), "12:10:00");
  await go(q, "pause");
  assert.equal(await press(q, "ArrowUp"), "12:00 – 1:05 pm · 55 min left");
  await go(q, "one");
  await later(q, 24 * 60);
  const times = () => q.locator(".breaktime-times").textContent(), lunchtime = "12:00 – 1:00 pm";
  await q.evaluate(() => { const slide = document.getElementById("pause"); Deck.still(slide.cloneNode(true), 0, slide); });
  assert.equal(await times(), lunchtime, "yesterday's five minutes more are gone from the presenter window's picture");
  await go(q, "pause");
  await press(q, "ArrowUp");
  await go(q, "one");
  await later(q, 24 * 60);
  await q.emulateMedia({ media: "print" });
  await q.evaluate(() => dispatchEvent(new Event("beforeprint")));
  assert.equal(await reads(q), lunchtime, "from paper");
  await q.emulateMedia({ media: "screen" });
  await q.evaluate(() => dispatchEvent(new Event("afterprint")));
  await go(q, "pause");
  await press(q, "ArrowUp");
  await go(q, "one");
  await later(q, 24 * 60);
  await q.reload();
  await q.waitForFunction(() => window.Deck?.current());
  assert.equal(await times(), lunchtime, "and after a reload");
});

test("a fixed break that was changed by hand keeps those times for that one time, whatever happens to its slide", async t => {
  const p = await open(t, "chromium", deck(breaktime('data-from="12:00" data-to="13:00" data-adjust="on"')), "12:10:00");
  await go(p, "pause");
  await listen(p);
  const end = p.getByLabel("The break ends at");
  await end.fill("12:15");
  await end.press("Enter");
  await later(p, 5);
  await later(p, 11);
  const over = "12:00 – 12:15 pm · Time’s up";
  assert.equal(`${await reads(p)} ${await heard(p)}`, `${over} 1 Time’s up`);
  await p.evaluate(() => { dispatchEvent(new Event("beforeprint")); dispatchEvent(new Event("afterprint")); });
  assert.equal(await reads(p), over, "printed");
  await go(p, "one");
  await go(p, "pause");
  assert.equal(await reads(p), over, "left and shown again");
  await later(p, 34);
  assert.equal(`${await reads(p)} ${await heard(p)}`, `${over} 1 Time’s up`, "the end it was planned for says nothing");

  // One that lasts longer than half a day can be moved too, and tomorrow it is itself again.
  const q = await open(t, "chromium", deck(breaktime('data-from="09:00" data-to="22:00" data-adjust="on"')), "09:20:00");
  await go(q, "pause");
  await q.getByLabel("The break ends at").fill("22:10");
  await q.getByLabel("The break ends at").press("Enter");
  assert.equal(await reads(q), "9:00 am – 10:10 pm · 12 h 50 min left");
  await q.getByLabel("The break ends at").fill("08:50");
  await q.getByLabel("The break ends at").press("Enter");
  assert.equal(await reads(q), "9:00 am – 10:10 pm · 12 h 50 min left", "an end before the start is a slip");
  await later(q, 24 * 60);
  assert.equal(await reads(q), "9:00 am – 10:00 pm · 12 h 40 min left");

  // Moved to the next morning, it runs until then, though the next evening's is nearer by that time.
  const r = await open(t, "chromium", deck(breaktime('data-from="17:00" data-to="18:00" data-adjust="on"')), "17:05:00");
  await go(r, "pause");
  await listen(r);
  await r.getByLabel("The break ends at").fill("08:00");
  await r.getByLabel("The break ends at").press("Enter");
  await later(r, 12 * 60 + 30);
  assert.equal(await reads(r), "5:00 pm – 8:00 am · 2 h 25 min left");
  await later(r, 145);
  assert.equal(`${await reads(r)} ${await heard(r)}`, "5:00 pm – 8:00 am · Time’s up 1 Time’s up");
  await later(r, 9 * 60 + 5);
  assert.equal(await reads(r), "5:00 – 6:00 pm · 55 min left");

  // Another schedule in the file counts from the next reload on.
  const lunch = (from, to) => deck(breaktime(`data-from="${from}" data-to="${to}" data-adjust="on"`)), s = await open(t, "chromium", lunch("12:00", "13:00"), "12:10:00");
  await go(s, "pause");
  assert.equal(await press(s, "ArrowUp"), "12:00 – 1:05 pm · 55 min left");
  await s.reload();
  await s.waitForFunction(() => window.Deck?.current());
  assert.equal(await reads(s), "12:00 – 1:05 pm · 55 min left", "the same schedule keeps the change");
  await s.route("http://deck.test/", route => route.fulfill({ contentType: "text/html", body: lunch("12:30", "13:30") }));
  await s.reload();
  await s.waitForFunction(() => window.Deck?.current());
  assert.equal(await reads(s), "12:30 – 1:30 pm · Starts in 20 min");
});

test("a fixed break goes by the calendar: on the day before the clocks change, and when it lasts longer than half a day", async t => {
  const p = await open(t, "chromium", deck(breaktime('data-from="10:00" data-to="10:15"')), "", { time: "2026-10-03T10:01:00+10:00", timezoneId: "Australia/Sydney" });
  await go(p, "pause");
  await listen(p);
  assert.equal(await reads(p), "10:00 – 10:15 am · 14 min left");
  await later(p, 14.1);
  assert.equal(`${await reads(p)} ${await heard(p)}`, "10:00 – 10:15 am · Time’s up 1 Time’s up");

  const q = await open(t, "chromium", deck(breaktime('data-from="09:00" data-to="22:00"')), "09:00:05");
  await go(q, "pause");
  await later(q, 12 * 60 + 1);
  assert.equal(await reads(q), "9:00 am – 10:00 pm · 59 min left");
});

test("a slide that was only passed doesn't start its break, not even through a reload", async t => {
  const p = await open(t, "chromium", deck(breaktime('data-minutes="15"'), { standby: "pause" }), "09:55:00");
  await p.keyboard.press("b");
  await later(p, .1);
  await p.reload();
  await p.waitForFunction(() => window.Deck?.current());
  await later(p, 2);
  assert.equal(await press(p, "b"), "9:57 – 10:12 am · 15 min left");

  // One that has run for a minute isn't a passed one, also when the clock was put back meanwhile.
  await later(p, 1);
  await p.clock.setSystemTime(new Date("2026-10-17T09:56:00+10:00"));
  await p.reload();
  await p.waitForFunction(() => window.Deck?.current());
  assert.equal(await press(p, "b"), "9:57 – 10:12 am · Starts in 1 min");

  const q = await open(t, "chromium", deck(breaktime('data-minutes="15"')), "09:55:50");
  await go(q, "pause");
  await later(q, 1);
  await q.clock.setSystemTime(new Date("2026-10-17T09:56:02+10:00"));
  await q.reload();
  await q.waitForFunction(() => window.Deck?.current());
  assert.equal(await reads(q), "9:55 – 10:10 am · 14 min left", "by a few seconds only, too");
});

test("↑ and ↓ stay with an editor on the slide, and with a break that is on the screen", async t => {
  const editor = '<div id="editor" tabindex="0" data-deck-interactive>Mine</div>', p = await open(t, "chromium", deck(`${editor}<div data-step>${breaktime('data-minutes="5"')}</div>`), "09:57:10");
  await go(p, "pause");
  await p.keyboard.press("ArrowUp");
  await p.keyboard.press(" ");
  assert.equal(await reads(p), "9:57 – 10:02 am · 5 min left", "nobody saw it yet");
  await p.locator("#editor").focus();
  assert.equal(await press(p, "ArrowUp"), "9:57 – 10:02 am · 5 min left");
  await p.locator("#pause").focus();
  assert.equal(await press(p, "ArrowUp"), "9:57 – 10:05 am · 8 min left");
});

test("data-adjust decides who may change a break, and data-to alone runs from now until then", async t => {
  const locked = await open(t, "chromium", deck(breaktime('data-minutes="5" data-adjust="off"')), "09:55:00");
  await go(locked, "pause");
  assert.equal(await press(locked, "ArrowUp"), "9:55 – 10:00 am · 5 min left");
  assert.equal(await locked.locator(".breaktime-tools").isVisible(), false);

  const opened = await open(t, "chromium", deck(breaktime('data-from="12:00" data-to="13:00" data-adjust="on"')), "12:10:00");
  await go(opened, "pause");
  assert.equal(await press(opened, "ArrowUp"), "12:00 – 1:05 pm · 55 min left");
  await go(opened, "one");
  await go(opened, "pause");
  assert.equal(await reads(opened), "12:00 – 1:05 pm · 55 min left");

  const until = await open(t, "chromium", deck(breaktime('data-to="10:30"')), "10:07:00");
  await go(until, "pause");
  assert.equal(await reads(until), "10:07 – 10:30 am · 23 min left");
  assert.equal(await press(until, "ArrowUp"), "10:07 – 10:35 am · 28 min left");
  const now = async (time, minutes) => { const p = await open(t, "chromium", deck(breaktime('data-to="10:30"')), time); await go(p, "pause"); await later(p, minutes); await p.getByRole("button", { name: "Start now" }).click(); return reads(p); };
  assert.equal(await now("10:07:00", 20.5), "10:27 – 10:30 am · 3 min left", "Start now keeps the end while there is one");
  assert.equal(await now("10:07:00", 24), "10:31 – 10:35 am · 4 min left");
  const at = async (to, time) => { const p = await open(t, "chromium", deck(breaktime(`data-to="${to}"`)), time); await go(p, "pause"); return reads(p); };
  assert.equal(await at("23:30", "09:55:00"), "9:55 am – 11:30 pm · 13 h 35 min left");
  assert.equal(await at("01:30", "22:00:00"), "10:00 pm – 1:30 am · 3 h 30 min left");
  assert.equal(await at("10:30", "10:32:00"), "10:30 am · Time’s up");
  assert.equal(await at("10:30", "15:00:00"), "10:30 am", "much too late, only the time");
});

test("over midnight, over noon and by the 24-hour clock", async t => {
  const says = async (attrs, time, lang) => { const p = await open(t, "chromium", deck(breaktime(attrs), { lang }), time); await go(p, "pause"); return [await reads(p), await p.locator(".breaktime-range small").allTextContents()]; };
  assert.deepEqual(await says('data-minutes="15"', "23:55:00"), ["11:55 pm – 12:10 am · 15 min left", [" pm", " am"]]);
  assert.deepEqual(await says('data-from="23:30" data-to="00:30"', "00:10:00"), ["11:30 pm – 12:30 am · 20 min left", [" pm", " am"]]);
  assert.deepEqual(await says('data-minutes="15"', "11:55:00"), ["11:55 am – 12:10 pm · 15 min left", [" am", " pm"]]);
  assert.deepEqual(await says('data-minutes="100"', "09:00:00"), ["9:00 – 10:40 am · 1 h 40 min left", [" am"]]);
  assert.deepEqual(await says('data-minutes="15" data-clock="24"', "13:55:00"), ["13:55 – 14:10 · 15 min left", []]);
  assert.deepEqual(await says('data-minutes="15"', "13:55:00", "en-GB"), ["13:55 – 14:10 · 15 min left", []]);
  assert.deepEqual(await says('data-minutes="15"', "13:55:00", "de-DE"), ["13:55 – 14:10 Uhr · 15 min left", [" Uhr"]]);
  assert.deepEqual(await says('data-minutes="15"', "13:55:00", "en"), ["1:55 – 2:10 pm · 15 min left", [" pm"]], "a plain language goes by the computer, which is Australian here");
  assert.deepEqual(await says('data-minutes="15"', "13:55:00", "de"), ["1:55 – 2:10 PM · 15 min left", [" PM"]], "and so do its 12 hours");
});

test("the times stay on one line at any width and in any language", async t => {
  for (const lang of ["en-AU", "es-MX", "el-GR", "ko-KR"]) for (const width of [1920, 1280, 1000]) {
    const p = await open(t, "chromium", deck(`<div class="cols" style="--n:2"><div>${breaktime('data-minutes="75"')}</div><div></div></div>`, { lang }), "11:35:00", { viewport: { width, height: 720 } });
    await go(p, "pause");
    const line = await p.evaluate(() => { const range = document.querySelector(".breaktime-range"), whole = document.createRange(); whole.selectNodeContents(document.querySelector(".breaktime-times")); return { over: range.scrollWidth - range.clientWidth, share: whole.getBoundingClientRect().width / range.clientWidth }; });
    assert.ok(line.over <= 0 && line.share > .5, `${lang} at ${width}: ${JSON.stringify(line)}`);
  }
});

test("on paper a break shows its length, a fixed one its times", async t => {
  const read = p => p.evaluate(() => { dispatchEvent(new Event("beforeprint")); return ""; }).then(() => reads(p));
  const p = await open(t, "chromium", deck(breaktime('data-minutes="15"')), "09:55:00");
  await go(p, "pause");
  await p.emulateMedia({ media: "print" });
  assert.equal(await read(p), "15 min");
  assert.equal(await p.locator(".breaktime-tools").isVisible(), false);
  await p.emulateMedia({ media: "screen" });
  await p.evaluate(() => dispatchEvent(new Event("afterprint")));
  assert.equal(await reads(p), "9:55 – 10:10 am · 15 min left");
  const q = await open(t, "chromium", deck(breaktime('data-from="12:00" data-to="13:00"')), "12:10:00");
  await go(q, "pause");
  await q.emulateMedia({ media: "print" });
  assert.equal(await read(q), "12:00 – 1:00 pm");
});

test("the PDF shows a break's length and not the minute it was made in", async t => {
  const dir = await mkdtemp(join(tmpdir(), "deck-break-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const lib = new URL("../../", import.meta.url).href;
  await writeFile(join(dir, "index.html"), deck(breaktime('data-minutes="15"')).replaceAll('"/', `"${lib}`));
  const { pages, problems } = await pdf(engines.chromium, join(dir, "index.html"), join(dir, "deck.pdf"), { slides: "pause" });
  assert.deepEqual([pages[0].lines.map(line => line.text).slice(0, 2), problems], [["pause", "15 min"], []]);
});

test("the lint finds a break without an end and a time that isn't one", async t => {
  const found = async attrs => (await lint(deck(breaktime(attrs)), { browser: engines.chromium })).filter(w => w.check === "break-times").map(w => w.message);
  assert.match((await found("")).join(), /never says when it ends/);
  assert.match((await found('data-from="12:00"')).join(), /never says when it ends/);
  assert.match((await found('data-from="12.00" data-to="13:00"')).join(), /data-from="12\.00"/);
  assert.match((await found('data-from="12:00" data-to="25:00"')).join(), /data-to="25:00"/);
  for (const right of ['data-minutes="15"', 'data-from="12:00" data-to="13:00"', 'data-to="10:30"', 'data-from="9:55" data-to="10:05"']) assert.deepEqual(await found(right), [], right);
  assert.deepEqual((await lint(deck(breaktime('data-minutes="15"', bell)), { browser: engines.chromium })).filter(w => w.check === "step-refs"), [], "its bell needs no step");

  const p = await open(t, "chromium", deck(breaktime("")), "09:55:00", { init: () => { window.warned = []; console.warn = text => window.warned.push(text); } });
  await go(p, "pause");
  assert.match((await p.evaluate(() => window.warned)).join(), /needs data-minutes/);
});
