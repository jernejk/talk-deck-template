// A deck on paper: a page per slide from the browser's own print, and `npm run pdf`.
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { deckPage, openDeck, slide } from "./deck-page.mjs";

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
