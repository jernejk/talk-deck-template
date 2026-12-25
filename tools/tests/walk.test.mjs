import test from "node:test";
import assert from "node:assert/strict";
import { deckPage, openDeck, pattern, slide } from "./deck-page.mjs";

const lines = n => Array.from({ length: n }, (_, i) => `<li>line ${i + 1}</li>`).join("");
const walk = (n, notes, attrs = "") => `<div class="walk" ${attrs}><figure class="code"><ol>${lines(n)}</ol></figure><ol class="walk-notes">${notes.map(([ref, text]) => `<li data-step data-lines="${ref}">${text}</li>`).join("")}</ol></div>`;
const state = p => p.evaluate(() => {
  const w = Deck.current().querySelector(".walk"), list = w.querySelector(".code ol");
  const shown = [...w.querySelectorAll(".walk-notes li")].filter(n => getComputedStyle(n).opacity === "1");
  const lit = [...list.children].map((li, i) => li.classList.contains("is-lit") ? i + 1 : 0).filter(Boolean);
  const box = el => { const r = el.getBoundingClientRect(); return { top: r.top, mid: (r.top + r.bottom) / 2, bottom: r.bottom }; };
  return {
    lit, on: w.classList.contains("is-walking"), notes: shown.map(n => n.textContent),
    readable: [...w.querySelectorAll(".walk-notes li")].filter(n => !n.inert && n.getAttribute("aria-hidden") !== "true").map(n => n.textContent),
    litMid: lit.length ? (box(list.children[lit[0] - 1]).top + box(list.children[lit.at(-1) - 1]).bottom) / 2 : null,
    noteMid: shown.length ? box(shown[0]).mid : null, list: box(list), last: lit.length ? box(list.children[lit.at(-1) - 1]) : null, scroll: list.scrollTop
  };
});

for (const engine of ["chromium", "webkit"]) {
  test(`${engine}: each Space lights its lines with one note beside them, and Back undoes it`, async t => {
    const p = await openDeck(t, engine, deckPage(await pattern("code-walk") + slide("close", "")));
    assert.deepEqual((({ lit, on, notes }) => ({ lit, on, notes }))(await state(p)), { lit: [], on: false, notes: [] }, "the whole listing is plain at first");
    for (const [want, note] of [[[1], "Every change"], [[2], "Plans change nothing"], [[4, 5], "Not enough left"], [[7], "Eating takes it"]]) {
      await p.keyboard.press(" ");
      const s = await state(p);
      assert.deepEqual(s.lit, want);
      assert.equal(s.notes.length, 1, "one note at a time");
      assert.match(s.notes[0], new RegExp(note));
      assert.deepEqual(s.readable, s.notes, "for a keyboard and a screen reader too");
      assert.ok(Math.abs(s.noteMid - s.litMid) < 30, `the note sits beside its lines (${Math.round(s.noteMid - s.litMid)}px off)`);
    }
    await p.keyboard.press("ArrowLeft");
    const back = await state(p);
    assert.deepEqual(back.lit, [4, 5]);
    assert.deepEqual(back.readable, back.notes);
    await p.keyboard.press("Home");
    await p.keyboard.press("End");
    await p.keyboard.press("ArrowLeft");
    assert.deepEqual((await state(p)).lit, [7], "entering from behind shows the last step");
  });
}

test("End, pressed again on the last slide, leaves the past notes out of reach", async t => {
  const p = await openDeck(t, "chromium", deckPage(slide("last", walk(3, [["1", '<a href="#last">one</a>'], ["2", "two"]]))));
  for (const press of [1, 2]) {
    await p.keyboard.press("End");
    assert.deepEqual((await state(p)).readable, ["two"], `press ${press}`);
  }
});

test("a long listing shows --rows lines and scrolls to the lit ones", async t => {
  const p = await openDeck(t, "chromium", deckPage(slide("long", walk(30, [["3", "a"], ["24-26", "b"], ["all", "c"]], 'style="--rows:10"')) + slide("close", "")));
  await p.keyboard.press(" ");
  assert.equal((await state(p)).scroll, 0);
  await p.keyboard.press(" ");
  const s = await state(p);
  assert.ok(s.scroll > 0, "it scrolled");
  assert.ok(s.last.bottom <= s.list.bottom + 1 && s.last.top >= s.list.top, "the lit lines are in view");
  assert.ok(Math.abs(s.noteMid - s.litMid) < 30, "the note follows the scrolled lines");
  await p.keyboard.press(" ");
  assert.deepEqual((({ lit, on, notes }) => ({ lit, on, notes }))(await state(p)), { lit: [], on: false, notes: ["c"] }, "all: every line is bright again");
});

test("the code grows to fill its card and never runs out of it", async t => {
  const listing = (id, rows) => slide(id, `<div class="walk"><figure class="code"><ol>${rows.map(r => `<li>${r}</li>`).join("")}</ol></figure><ol class="walk-notes"><li data-step data-lines="1">note</li></ol></div>`);
  const markup = deckPage(listing("short", ["const a = 1", "const b = 2"]) + listing("wide", ["x".repeat(110), "y"]) + listing("tall", Array(28).fill("const have = stock[e.item] ?? 0")) + slide("close", ""));
  for (const engine of ["chromium", "webkit"]) {
    const p = await openDeck(t, engine, markup, { viewport: { width: 1920, height: 1080 } });
    const size = {};
    for (const id of ["short", "wide", "tall"]) {
      const m = await p.evaluate(id => {
        Deck.goTo(document.getElementById(id));
        const ol = Deck.current().querySelector(".code ol");
        return { px: parseFloat(getComputedStyle(ol).fontSize), spill: ol.scrollWidth - ol.clientWidth, bottom: ol.getBoundingClientRect().bottom };
      }, id);
      assert.ok(m.spill <= 1, `${engine} ${id}: ${m.spill}px out of its card`);
      assert.ok(m.bottom < 1000, `${engine} ${id}: ends at ${m.bottom}`);
      size[id] = m.px;
    }
    assert.ok(size.short > 38 && size.wide < 16 && size.tall > 12 && size.tall < 15, JSON.stringify(size));
  }
});

test("on a phone the note goes under the code, still one at a time", async t => {
  const p = await openDeck(t, "webkit", deckPage(await pattern("code-walk") + slide("close", "")), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await p.keyboard.press(" ");
  await p.keyboard.press(" ");
  const s = await state(p);
  assert.equal(s.notes.length, 1);
  assert.ok(s.noteMid > s.list.bottom, "under the listing");
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

test("print shows every line plainly and every note with its lines", async t => {
  const p = await openDeck(t, "chromium", deckPage(await pattern("code-walk") + slide("close", "")));
  await p.keyboard.press(" ");
  await p.emulateMedia({ media: "print" });
  const print = await p.evaluate(() => ({
    rows: [...document.querySelectorAll(".walk .code li")].every(li => getComputedStyle(li).opacity === "1"),
    notes: [...document.querySelectorAll(".walk-notes li")].map(li => [getComputedStyle(li).opacity, getComputedStyle(li).position, getComputedStyle(li, "::before").content])
  }));
  assert.equal(print.rows, true);
  assert.deepEqual(print.notes.map(n => n.slice(0, 2)), Array(4).fill(["1", "static"]));
  assert.match(print.notes[2][2], /Line .*4-5/);
});
