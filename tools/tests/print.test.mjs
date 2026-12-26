// A deck on paper: a page per slide from the browser's own print, and `npm run pdf`.
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { link, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { pdf } from "../pdf.mjs";
import { deckPage, engines, openDeck, pattern, slide, where } from "./deck-page.mjs";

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

for (const engine of ["chromium", "webkit"]) test(`${engine}: paper shows a stepped clip, and afterwards what was hidden is out of reach again and a fold opened by hand is open`, async t => {
  const p = await openDeck(t, engine, deckPage([
    slide("walk", `<div class="walk"><figure class="code"><ol><li>a</li><li>b</li></ol></figure><ol class="walk-notes"><li data-step data-lines="1">one</li><li data-step data-lines="2"><a href="#clip">two</a></li></ol></div>`),
    slide("clip", `<figure class="player" data-step><video src="/slides/assets/sample/demo.mp4" preload="none" playsinline></video></figure><details class="fold"><summary>Log</summary><ol><li data-step>line</li><li data-step>more</li></ol></details>`),
    slide("close", "")
  ].join("")));
  const look = () => p.evaluate(() => {
    const reach = sel => !document.querySelector(sel).closest("[inert]:not(.slide)"), stage = document.querySelector(".player-stage");
    return { shown: [...document.querySelectorAll(".slide")].map(s => s.dataset.shown || "0"), link: reach(".walk-notes a"), clip: reach(".player-stage") && getComputedStyle(stage).visibility === "visible", fold: document.querySelector(".fold").open, line: reach(".fold li"), more: reach(".fold li + li") };
  });
  const say = what => p.evaluate(what => dispatchEvent(new Event(what)), what);
  await p.evaluate(() => Deck.goTo(document.getElementById("clip")));
  await p.locator(".fold summary").click();
  await p.waitForFunction(() => !document.querySelector(".fold li").inert);
  const before = await look();
  assert.deepEqual(before, { shown: ["0", "0", "0"], link: false, clip: false, fold: true, line: true, more: true });
  await say("beforeprint");
  await say("beforeprint");
  assert.deepEqual(await look(), { shown: ["2", "3", "0"], link: true, clip: true, fold: true, line: true, more: true });
  await say("afterprint");
  await p.waitForFunction(() => !document.querySelector(".fold li").inert);
  assert.deepEqual(await look(), before);
  // With a step inside it shown, printing never closes the fold.
  await p.evaluate(() => { Deck.next(); Deck.next(); });
  const halfway = await look();
  assert.deepEqual(halfway, { ...before, shown: ["0", "2", "0"], clip: true });
  await say("beforeprint");
  await say("afterprint");
  assert.deepEqual(await look(), halfway);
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
  const { content, color } = await p.evaluate(() => (({ content, color }) => ({ content, color }))(getComputedStyle(document.body, "::after")));
  assert.match(content, /Ctrl\+P/);
  assert.deepEqual([color, await p.evaluate(() => getComputedStyle(document.body).backgroundColor)], ["rgb(0, 0, 0)", "rgb(255, 255, 255)"], "in every template");
});

// A deck on disk, because the PDF tool opens files.
async function deckOnDisk(t, body, scripts = "") {
  const dir = await mkdtemp(join(tmpdir(), "talk-deck-pdf-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, "index.html"), deckPage(body).replaceAll('="/', `="${pathToFileURL(resolve("."))}/`).replace("</body>", scripts + "</body>"));
  return { index: join(dir, "index.html"), out: join(dir, "slides.pdf") };
}

test("npm run pdf writes a page per slide with the text and links its picture shows, or a page per press", async t => {
  const rows = Array.from({ length: 100 }, (_, i) => `<li>row${i + 1}</li>`).join("");
  const { index, out } = await deckOnDisk(t, [
    slide("one", `<p data-step>now with <b>a word</b> in bold</p><p data-step-hide="1">before</p><p><a href="https://example.com/">web</a> <a href="mailto:me@example.com">mail</a> <a href="#two">next</a> <a href="#extra">extra</a> <a href="plan.docx">file</a></p><p style="display:contents">boxless</p><p style="display:contents;visibility:hidden">unseen</p><a href="https://example.com/boxless" style="display:contents">bare</a><div style="width:120px;overflow:hidden"><a href="https://example.com/wide" style="display:block;width:400px">wide</a></div><aside class="notes">private</aside>`),
    slide("extra", "", "data-hidden"),
    slide("two", `<div class="walk" style="--rows:10"><figure class="code"><ol>${rows}</ol></figure><ol class="walk-notes"><li data-step data-lines="2">start</li><li data-step data-lines="100">end</li></ol></div>`)
  ].join(""));
  const { pages, left, problems } = await pdf(engines.chromium, index, out);
  const file = read(await readFile(out)), words = p => p.lines.map(l => l.text).join(" ");
  assert.deepEqual([file.pages, file.sizes], [2, ["/MediaBox [0 0 1440 810]"]], "a long listing doesn't make more pages");
  assert.deepEqual([pages.map(p => p.id), left, problems], [["one", "two"], ["extra"], []]);
  assert.match(words(pages[0]), /now with a word in bold.*\bboxless\b/);
  assert.doesNotMatch(words(pages[0]), /before|private|unseen/);
  assert.deepEqual(pages[0].links.map(l => l.href), ["https://example.com/", "mailto:me@example.com", "#two", "https://example.com/boxless", "https://example.com/wide"], "links that lead somewhere from the PDF");
  assert.equal(pages[0].links.at(-1).width, 120, "as much of a link as can be seen");
  assert.match(file.text, /\/URI \(https:\/\/example\.com\/\)/);
  assert.match(words(pages[1]), /row100\b.*\bend\b/);
  assert.doesNotMatch(words(pages[1]), /row2\b|start/, "lines that have scrolled away");
  const steps = await pdf(engines.chromium, index, out, { steps: true });
  assert.deepEqual(steps.pages.map(p => p.id), ["one", "one", "two", "two", "two"]);
  assert.match(words(steps.pages[0]), /before/);
});

test("npm run pdf says what is missing from a page, and not what nobody sees", async t => {
  const { index, out } = await deckOnDisk(t, [
    slide("picture", `<img src="gone.png" alt=""><img src="unseen.png" alt="" hidden><aside class="notes"><img src="note.png" alt=""></aside>`),
    slide("sharp", `<img src="unused.png" srcset="gone@1x.png 1x" alt="">`),
    slide("source", `<picture><source srcset="gone.webp"><img alt=""></picture>`),
    slide("clip", `<video poster="gone.jpg" preload="none"></video>`),
    slide("scene", `<figure class="scene" data-steps="2" data-timeout="300"><iframe class="scene-frame" data-src="gone.html" title="Gone"></iframe></figure>`),
    slide("next", "")
  ].join(""), `<script src="gone.js"></script>`);
  const { pages, problems } = await pdf(engines.chromium, index, out, { steps: true });
  assert.deepEqual(pages.map(p => p.id), ["picture", "sharp", "source", "clip", "scene", "next"], "no page for a step nobody can see, and none of another slide");
  assert.deepEqual(problems.map(p => p.split(/ (?:didn't|never) /)[0]), ["gone.js", "#picture: gone.png", "#sharp: gone@1x.png", "#source: gone.webp", "#clip: gone.jpg", "#scene: a scene"]);
});

test("npm run pdf stays with the slides it was asked for, and every footer counts the same ones", async t => {
  const { index, out } = await deckOnDisk(t, slide("one", "") + slide("go", `<p data-step>on</p><p data-step>and on</p>`) + slide("extra", "", "data-hidden") + slide("two", ""),
    `<script>Deck.use({ name: "away", step(els, slide) { if (slide.id === "go") Deck.goTo(document.getElementById("extra")); } })</script>`);
  const { pages, problems } = await pdf(engines.chromium, index, out, { slides: "go", steps: true });
  assert.deepEqual([pages.map(p => p.id), problems], [["go"], ["#go: a step went on to #extra, so there is no page for it"]]);
  await writeFile(index, (await readFile(index, "utf8")).replace(`document.getElementById("extra"));`, `document.getElementById("extra")), setTimeout(() => Deck.goTo(slide), 50);`));
  assert.deepEqual((await pdf(engines.chromium, index, out, { slides: "go", steps: true })).problems, problems, "also when it is back before the picture is taken");
  const all = await pdf(engines.chromium, index, out, { slides: "one,extra,two", extras: true });
  assert.deepEqual(all.pages.map(p => p.lines.map(l => l.text).join(" ").match(/\d+ \/ \d+/)[0]), ["1 / 4", "3 / 4", "4 / 4"]);
});

test("npm run pdf from the command line", async t => {
  const { index, out } = await deckOnDisk(t, slide("one", "") + slide("extra", "", "data-hidden"));
  // This file holds a place for its browsers already, so the command needn't wait for one of its own.
  const env = { ...process.env, TALK_DECK_RESOURCE_DIR: join(dirname(index), "locks") };
  const run = (...args) => promisify(execFile)(process.execPath, ["tools/pdf.mjs", index, ...args], { env }).then(({ stdout }) => ({ code: 0, stdout }), ({ code, stdout, stderr }) => ({ code, stdout, stderr }));
  const wrong = await run(index);
  assert.deepEqual([wrong.code, /ends in \.pdf/.test(wrong.stderr)], [1, true], "a slip in the arguments never writes over the deck");
  const { code, stdout } = await run(out);
  assert.deepEqual([code, /slides\.pdf: 1 page,/.test(stdout)], [0, true]);
  const deck = await readFile(index, "utf8");
  for (const alias of [symlink, link]) {
    await rm(out);
    await alias(index, out);
    assert.equal((await run()).code, 0);
    assert.deepEqual([await readFile(index, "utf8") === deck, (await readFile(out)).subarray(0, 5).toString()], [true, "%PDF-"], "a link to the deck under the PDF's name");
  }
  assert.deepEqual((await readdir(dirname(out))).filter(f => /tmp/.test(f)), []);
  const extra = await run(out, "--slides", "extra");
  assert.deepEqual([extra.code, /Left out, as presenter extras: extra\./.test(extra.stdout)], [1, true]);
});
