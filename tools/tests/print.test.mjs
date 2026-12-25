// A deck on paper: a page per slide from the browser's own print, and `npm run pdf`.
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { deckPage, openDeck, pattern, slide, where } from "./deck-page.mjs";

const read = pdf => {
  const text = pdf.toString("latin1");
  return { pages: text.match(/\/Type \/Page\b/g)?.length, sizes: [...new Set(text.match(/\/MediaBox \[[^\]]+\]/g))], text };
};

test("a printed deck has a landscape page per slide, and the extras only while H shows them", async t => {
  const p = await openDeck(t, "chromium", deckPage([
    slide("one", `<p data-step>later</p><p data-step-hide="1">first</p>`), slide("two", ""), slide("extra", "", "data-hidden"), slide("three", "")
  ].join("")));
  const print = async () => read(await p.pdf({ preferCSSPageSize: true }));
  const { pages, sizes } = await print();
  assert.equal(pages, 3, "no blank last page");
  assert.deepEqual(sizes, ["/MediaBox [0 0 1440 810]"]);
  await p.keyboard.press("h");
  assert.equal((await print()).pages, 4);
  await p.emulateMedia({ media: "print" });
  assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll("#one p")].map(el => [el.textContent, getComputedStyle(el).display !== "none" && getComputedStyle(el).opacity === "1"])), [["later", true], ["first", false]], "every step shown");
});

test("components that draw their own steps print the last one, and the talk stands where it was", async t => {
  const names = ["agents", "fold", "zoom", "code-walk"], p = await openDeck(t, "chromium", deckPage((await Promise.all(names.map(pattern))).join("")), { reducedMotion: "no-preference" });
  const look = () => p.evaluate(() => ({
    agents: [...document.querySelectorAll(".agent-state")].map(el => el.textContent),
    folds: [...document.querySelectorAll(".fold")].filter(el => el.open).length,
    zoom: document.querySelector(".zoom").style.getPropertyValue("--zs"),
    shown: document.querySelectorAll("[data-step].is-shown").length
  }));
  await p.keyboard.press("Space");
  await p.waitForTimeout(600);
  const before = await look();
  await p.evaluate(() => addEventListener("beforeprint", () => { window.paper = document.querySelectorAll("[data-step].is-shown").length; }));
  await p.pdf();
  assert.equal(await p.evaluate(() => paper), await p.locator("[data-step]").count());
  assert.deepEqual(await look(), before);
  assert.equal(await where(p), "agents/1");
  await p.evaluate(() => dispatchEvent(new Event("beforeprint")));
  const paper = await look();
  assert.deepEqual([...new Set(paper.agents)], ["Done"]);
  assert.ok(paper.folds > before.folds && paper.zoom > before.zoom, JSON.stringify({ before, paper }));
});

for (const engine of ["chromium", "webkit"]) test(`${engine}: at a fixed size, Ctrl+P and ⌘P print the slides, not the page around them`, async t => {
  const p = await openDeck(t, engine, deckPage(slide("one", ""), { resolution: "1920x1080" }), { path: "/?res=auto", init: () => { window.print = () => { window.printed = (window.printed || 0) + 1; }; } });
  await p.goto("http://deck.test/");
  const slides = await (await p.waitForSelector(".res-frame")).contentFrame();
  await slides.waitForFunction(() => window.Deck?.current());
  for (const key of ["Meta+p", "Control+p"]) {
    await p.locator(".res-frame").evaluate(frame => frame.contentWindow.focus());
    await p.keyboard.press(key);
    await p.evaluate(() => { document.querySelector(".res-frame").blur(); window.focus(); });
    await p.evaluate(key => { dispatchEvent(new KeyboardEvent("keydown", { key: "p", metaKey: key[0] === "M", ctrlKey: key[0] === "C" })); }, key);
  }
  assert.deepEqual([await slides.evaluate(() => window.printed), await p.evaluate(() => window.printed)], [4, undefined]);
  await p.emulateMedia({ media: "print" });
  assert.equal(await p.locator(".res-frame").isVisible(), false);
  assert.match(await p.evaluate(() => getComputedStyle(document.body, "::after").content), /Ctrl\+P/);
});

test("npm run pdf writes a page per slide, or a page per press, with text and links behind the picture", async t => {
  const dir = await mkdtemp(join(tmpdir(), "talk-deck-pdf-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const pdf = async (...args) => {
    const out = join(dir, `${args.length}.pdf`);
    await promisify(execFile)(process.execPath, ["tools/pdf.mjs", "examples/starter", out, "--slides", "speaker,rule", ...args]);
    return read(await readFile(out));
  };
  const { pages, sizes, text } = await pdf();
  assert.equal(pages, 2);
  assert.deepEqual(sizes, ["/MediaBox [0 0 1440 810]"]);
  assert.match(text, /\/URI \(https:\/\/github\.com\/\)/);
  assert.match(text, /\/ToUnicode/, "text you can search and copy");
  assert.equal((await pdf("--steps")).pages, 4, "speaker, and rule with its two presses");
});
