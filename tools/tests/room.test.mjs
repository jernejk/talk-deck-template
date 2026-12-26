// "text": "room" sizes the slides for the back row. Decks without it, phones and the controls keep their sizes.
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { deckPage, engines, openDeck, slide } from "./deck-page.mjs";
import { textsize } from "../textsize.mjs";

const look = page => page.evaluate(() => {
  const px = s => parseFloat(getComputedStyle(document.querySelector(s)).fontSize);
  return { root: parseFloat(getComputedStyle(document.documentElement).fontSize), body: px(".lede"), menu: px(".deck-nav button"), dialog: px("dialog .btn") };
});
const body = slide("one", `<p class="lede">Some text</p>`);

for (const engine of ["chromium", "webkit"]) test(`${engine}: room text grows the slides and leaves the controls alone`, async t => {
  const wide = { viewport: { width: 1920, height: 1080 } }, phone = { viewport: { width: 390, height: 844 } };
  const plain = await look(await openDeck(t, engine, deckPage(body), wide));
  const room = await look(await openDeck(t, engine, deckPage(body, { text: "room" }), wide));
  assert.equal(plain.root, 16);
  assert(Math.abs(room.root - 34.3) < .2, `the root is ${room.root}px`);
  assert(room.body > plain.body * 1.15, `${plain.body}px became ${room.body}px`);
  assert.deepEqual([room.menu, room.dialog], [plain.menu, plain.dialog]);
  assert.deepEqual(await look(await openDeck(t, engine, deckPage(body, { text: "room" }), phone)), await look(await openDeck(t, engine, deckPage(body), phone)));
});

test("above 1920x1080 the boxes around the text grow with it", async t => {
  const boxes = [".about-panel", ".about-links", ".presenter-panel", ".presenter-links", ".threads", ".scores", ".cover--center .text"];
  const shares = async (width, height) => (await openDeck(t, "chromium", "", { path: "/examples/catalog/index.html?text=room", viewport: { width, height } })).evaluate(boxes => boxes.map(box => {
    const el = document.querySelector(box);
    if (!el) throw new Error(`${box} is not in the catalog`);
    Deck.goTo(el.closest(".slide"), { stepMode: "end" });
    return `${box}: ${(el.offsetWidth / innerWidth).toFixed(2)}`;
  }), boxes);
  assert.deepEqual(await shares(2560, 1440), await shares(1920, 1080));
});

test("?text=room tries it on any deck, and ?text=off shows a room deck without it", async t => {
  const root = async (config, path) => (await openDeck(t, "chromium", deckPage(body, config), { path, viewport: { width: 1920, height: 1080 } })).evaluate(() => document.documentElement.dataset.text);
  assert.equal(await root({}, "/?text=room"), "room");
  assert.equal(await root({ text: "room" }, "/?text=off"), undefined);
});

for (const theme of ["community", "aurora", "blueprint", "keynote", "paper", "terminal"]) test(`${theme}: no pattern has text under 24px at 1920x1080`, async () => {
  const r = await textsize(engines.chromium, fileURLToPath(new URL("../../examples/catalog/index.html", import.meta.url)), { theme, extras: true });
  assert.equal(r.min, 24);
  assert.deepEqual(r.over.map(o => `${o.where} ${o.message}`), []);
});

test("a listing in a room deck grows until its longest line fills the card", async t => {
  const code = (n, indent = "") => `<figure class="code"><figcaption>a.ts</figcaption><ol><li>${indent}${"y".repeat(n)}</li><li>}</li></ol></figure>`;
  const p = await openDeck(t, "chromium", deckPage(slide("a", code(30)) + slide("b", code(70)) + slide("tabs", code(60, "\t\t\t")), { text: "room" }), { viewport: { width: 1920, height: 1080 } });
  const size = id => p.evaluate(id => {
    Deck.goTo(document.getElementById(id));
    const li = document.querySelector(`#${id} li`), r = document.createRange();
    r.selectNodeContents(li);
    return { px: parseFloat(getComputedStyle(li).fontSize), room: li.getBoundingClientRect().right - r.getBoundingClientRect().right };
  }, id);
  const a = await size("a"), b = await size("b"), tabs = await size("tabs");
  assert(a.px > b.px, `${a.px}px and ${b.px}px`);
  assert(b.room > 0 && b.room < 90, `the longest line ends ${Math.round(b.room)}px before the edge`);
  assert(tabs.room > 0 && tabs.room < 150, `with tabs it ends ${Math.round(tabs.room)}px before the edge`);
});
