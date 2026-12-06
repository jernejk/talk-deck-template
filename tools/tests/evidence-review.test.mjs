// Regression tests for the cross-lab review of the numbers ledger: each test here fails on the code the review
// found, and passes on the fix. See tools/numbers.mjs, tools/numbers-lib.mjs and components/numbers/numbers.js.
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { REPO, deckHtml, exists } from "../lib.mjs";
import { initLedger, leaksIn, loadApi, mirrorText, numbersScripts, validateNumbers } from "../numbers-lib.mjs";
import { checkDeck } from "../numbers.mjs";

const api = await loadApi();
const slide = (id, body, attrs = "") => `<section class="slide" id="${id}" data-section="Demo" data-title="${id}" ${attrs}>${body}</section>`;
const run = (data, html, opts) => validateNumbers({ data, html, api, ...opts });
const has = (r, text) => r.errors.some(e => e.includes(text));
const deck = (body, head = "") => `<!doctype html><html><head>${head}</head><body><main>${slide("s", body)}</main><script src="lib/core/deck.js"></script></body></html>`;

async function scratch(t) {
  const dir = await mkdtemp(join(tmpdir(), "evidence-review-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, "data"));
  return dir;
}
const cli = (...args) => new Promise(resolve => execFile(process.execPath, [join(REPO, "tools/numbers.mjs"), ...args], { cwd: REPO }, (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr })));

/* 1. Validate first, write the mirror only when the ledger is clean, and keep --check read-only. */

test("1: a ledger with a flagged email never reaches the mirror", async t => {
  const dir = await scratch(t), index = join(dir, "index.html");
  await writeFile(index, deck('<b data-n="a"></b>', '<script src="data/numbers.js"></script>'));
  await writeFile(join(dir, "data/numbers.json"), '{ "a": { "value": 1, "source": "someone@example.org" } }');
  const r = await checkDeck(index);
  assert.ok(has(r, "an email address"));
  assert.equal(await exists(join(dir, "data/numbers.js")), false, "no mirror is written for a ledger with errors");
  const before = mirrorText({ a: 1 });
  await writeFile(join(dir, "data/numbers.js"), before);
  assert.ok(has(await checkDeck(index), "an email address"));
  assert.equal(await readFile(join(dir, "data/numbers.js"), "utf8"), before, "an existing mirror is left as it was");
});

test("1: the CLI writes nothing for a flagged ledger, and refuses --check with --init", async t => {
  const dir = await scratch(t), index = join(dir, "index.html");
  await writeFile(index, deck('<b data-n="a"></b>'));
  await writeFile(join(dir, "data/numbers.json"), '{ "a": { "value": 1, "source": "someone@example.org" } }');
  const plain = await cli(index);
  assert.equal(plain.code, 1);
  assert.match(plain.stderr, /an email address/);
  assert.equal(await exists(join(dir, "data/numbers.js")), false);
  const both = await cli(index, "--check", "--init");
  assert.equal(both.code, 2);
  assert.match(both.stderr, /can't be combined/);
  assert.equal(await exists(join(dir, "data/numbers.js")), false, "--check --init wrote nothing");
  assert.equal(await readFile(index, "utf8"), deck('<b data-n="a"></b>'), "and left index.html alone");
});

test("1: --init writes no mirror for a flagged ledger either", async t => {
  const dir = await scratch(t), index = join(dir, "index.html");
  await writeFile(index, deck('<b data-n="a"></b>'));
  await writeFile(join(dir, "data/numbers.json"), '{ "a": { "value": 1, "source": "C:\\\\work\\\\bench.csv" } }');
  const r = await initLedger(index);
  assert.equal(r.mirrorWritten, false);
  assert.ok(r.errors.some(e => e.includes("a local path")));
  assert.equal(await exists(join(dir, "data/numbers.js")), false);
});

/* 2. Only real, executable script tags count, in the right order. */

test("2: a commented-out mirror tag does not pass; either quote style and ./ do", () => {
  const data = { a: 1 }, bind = slide("s", '<b data-n="a"></b>');
  assert.ok(has(run(data, `<!-- <script src="data/numbers.js"></script> --><main>${bind}</main>`), "doesn't load data/numbers.js"));
  assert.deepEqual(run(data, `<script src='./data/numbers.js'></script><main>${bind}</main>`).errors, []);
  assert.deepEqual(run(data, `<script src="./data/numbers.js?v=2"></script><main>${bind}</main>`).errors, []);
  assert.deepEqual(run(data, `<script src=data/numbers.js></script><main>${bind}</main>`).errors, []);
  assert.ok(has(run(data, `<script type="text/plain" src="data/numbers.js"></script><main>${bind}</main>`), "doesn't load data/numbers.js"));
  assert.ok(has(run(data, `<template><script src="data/numbers.js"></script></template><main>${bind}</main>`), "doesn't load data/numbers.js"));
  assert.ok(has(run(data, `<script>var s = '<script src="data/numbers.js"><\\/script>';</script><main>${bind}</main>`), "doesn't load data/numbers.js"));
});

test("2: the mirror must load before the numbers component", () => {
  const data = { a: 1 }, bind = slide("s", '<b data-n="a"></b>');
  const order = (...srcs) => srcs.map(s => `<script src="${s}"></script>`).join("") + `<main>${bind}</main>`;
  assert.deepEqual(run(data, order("lib/core/deck.js", "data/numbers.js", "lib/components/components.js")).errors, []);
  assert.deepEqual(run(data, order("data/numbers.js", "lib/core/deck.js", "lib/components/components.js")).errors, []);
  assert.ok(has(run(data, order("lib/core/deck.js", "lib/components/components.js", "data/numbers.js")), "loads after the numbers component"));
  assert.ok(has(run(data, order("../../components/components.js", "data/numbers.js")), "loads after the numbers component"));
  assert.ok(has(run(data, `<script>window.DeckNumbers = {};</script>${order("data/numbers.js")}`), "loads after the numbers component"));
  const found = numbersScripts(order("./data/numbers.js", "lib/components/components.js"));
  assert.equal(found.before, true);
  assert.ok(found.mirror && found.reader);
});

test("2: --init adds a real tag when only a commented-out one exists", async t => {
  const dir = await scratch(t), index = join(dir, "index.html");
  await writeFile(index, deck('<b data-n="a"></b>', '<!-- <script src="data/numbers.js"></script> -->'));
  await writeFile(join(dir, "data/numbers.json"), '{ "a": 1 }');
  assert.equal((await initLedger(index)).scriptAdded, true);
  assert.deepEqual((await checkDeck(index, { check: true })).errors, []);
  assert.equal((await initLedger(index)).scriptAdded, false, "and only once");
});

/* 3. One path rule and one precision rule, in the browser and in the validator. */

test("3: a padded path and a padded precision mean the same thing on both sides", () => {
  const data = { a: { b: 1234.5 } };
  assert.equal(api.normPath("  a.b "), "a.b");
  assert.equal(api.resolve(data, " a.b ").value, 1234.5);
  assert.equal(api.resolve(data, " a.b ").found, true);
  assert.deepEqual(run(data, `<script src="data/numbers.js"></script>${slide("s", '<b data-n=" a.b " data-n-format="decimal" data-n-digits=" 2 "></b><i data-n-width=" a.b " data-n-max="2000"></i>')}`).errors, []);
  assert.equal(api.parseDigits(" 2 "), 2);
  assert.equal(api.parseDigits(undefined), undefined);
  for (const bad of ["101", "7", "-1", "1.5", "", "two", "1e1"]) assert.ok(Number.isNaN(api.parseDigits(bad)), `"${bad}" is not a precision`);
  assert.equal(api.format("decimal", 1.5, { digits: 101 }), "1.500000", "an out-of-range precision is clamped, never thrown");
});

test("3: the validator rejects a bad precision", () => {
  const html = digits => `<script src="data/numbers.js"></script>${slide("s", `<b data-n="a" data-n-format="decimal" data-n-digits="${digits}"></b>`)}`;
  for (const bad of ["101", "-1", "1.5", "x", ""]) assert.ok(has(run({ a: 1.5 }, html(bad)), `data-n-digits="${bad}" must be a whole number from 0 to ${api.MAX_DIGITS}`), bad);
  assert.deepEqual(run({ a: 1.5 }, html("3")).errors, []);
});

test("3: in the browser a padded path renders, and one bad binding never stops the others", async t => {
  const dir = await scratch(t), index = join(dir, "index.html");
  // A getter that throws stands in for any binding that blows up while it fills.
  await writeFile(join(dir, "data/numbers.js"), 'window.DECK_NUMBERS = { a: { b: 1234.5 }, boom: { get value() { throw new Error("boom"); } }, ok: 7 };\n');
  const body = '<b id="bad" data-n="a.b" data-n-format="decimal" data-n-digits="101"></b><b id="boom" data-n="boom"></b><b id="padded" data-n=" a.b " data-n-format="decimal" data-n-digits=" 2 "></b><b id="after" data-n="ok" data-n-format="int"></b><i id="bar" data-n-width=" ok " data-n-max="14"></i><i id="hid" data-n-hide-tbd=" ok ">x</i>';
  await writeFile(index, deckHtml({ title: "Padded", template: "community", lib: pathToFileURL(REPO).href + "/", slides: [slide("s", body)], numbers: true }));
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const messages = [];
  page.on("console", m => messages.push(m.text()));
  await page.goto(pathToFileURL(index).href);
  await page.waitForFunction(() => window.Deck && document.querySelector(".slide.is-active"));
  const text = id => page.$eval("#" + id, el => el.textContent);
  assert.equal(await text("padded"), "1,234.50", "a padded path and padded digits render");
  assert.equal(await text("bad"), "1,234.5", "a bad precision falls back to the format's default");
  assert.equal(await text("after"), "7", "bindings after a failing one still fill");
  assert.equal(await page.$eval("#bar", el => el.style.getPropertyValue("--n-w")), "0.5000");
  assert.equal(await page.$eval("#hid", el => el.hidden), false);
  assert.ok(messages.some(m => m.includes('data-n-digits="101"')), "the bad precision is reported in the console");
  assert.ok(messages.some(m => m.includes("boom")), "the failing binding is reported, not swallowed silently");
});

/* 6. The leak check looks at context. */

test("6: public release URLs and release names pass; paths and commits in context do not", () => {
  const level = text => leaksIn(text).map(f => f.level + ":" + f.what);
  assert.deepEqual(level("https://example.org/releases/tag/2026dec"), []);
  assert.deepEqual(level("https://example.org/talk/20261205b/slides"), []);
  assert.deepEqual(level("2026dec"), ["notice:a token that looks like a commit id"], "a date-like name is only a warning");
  assert.deepEqual(level("bench release-a1b2c3d4 notes"), ["notice:a token that looks like a commit id"]);
  assert.deepEqual(level("a1b2c3d"), ["error:a commit or long id"], "a bare id is a commit");
  assert.deepEqual(level("commit 9aaa155"), ["error:a commit or long id"]);
  assert.deepEqual(level("https://github.com/o/r/commit/9aaa155"), ["error:a commit or long id"]);
  assert.deepEqual(level("e83c5163316f89bfbc7d9c9a6f3b16de2a1c0f3b"), ["error:a commit or long id"]);
  for (const path of ["/Volumes/Work/bench.csv", "see /Volumes/Work/x", "C:/bench/run.csv", "C:\\bench\\run.csv", "d:\\x", "\\\\server\\share\\x", "/Users/someone/x", "~/notes", "file:///tmp/x"]) assert.deepEqual(level(path), ["error:a local path"], path);
  for (const fine of ["https://example.org/Users/tmp/home/", "ratio a:b", "12:30", "deadline", "decade", "bench run 2026-12-05, 20 samples, laptop"]) assert.deepEqual(level(fine), [], fine);
});

/* Round 2 */

test("R2-A: a defer, async or module mirror tag runs after the components and is rejected", () => {
  const data = { a: 1 }, bind = slide("s", '<b data-n="a"></b>');
  const html = tag => `<script src="lib/core/deck.js"></script>${tag}<script src="lib/components/components.js"></script><main>${bind}</main>`;
  for (const tag of ['<script defer src="data/numbers.js"></script>', '<script async src="data/numbers.js"></script>', '<script type="module" src="data/numbers.js"></script>', "<script src=data/numbers.js DEFER></script>"]) {
    assert.ok(has(run(data, html(tag)), "defer, async or type=\"module\""), tag);
  }
  assert.deepEqual(run(data, html('<script src="data/numbers.js"></script>')).errors, []);
  assert.deepEqual(run(data, html('<script type="text/javascript" src="data/numbers.js"></script>')).errors, []);
});

test("R2-D: a bracketed path and a full SHA inside a URL are errors; short ids stay notices", () => {
  const level = text => leaksIn(text).map(f => f.level + ":" + f.what);
  for (const path of ["[/Volumes/Work/bench.csv]", "{/Users/x/y}", "<~/notes>", "`/tmp/x`", "(file:///tmp/x)", "path:/Users/x", "[C:\\bench\\run.csv]"]) assert.deepEqual(level(path), ["error:a local path"], path);
  const sha = "e83c5163316f89bfbc7d9c9a6f3b16de2a1c0f3b";
  for (const url of [`https://example.org/view?rev=${sha}`, `https://example.org/${sha}`, `https://example.org/a#${sha}`]) assert.deepEqual(level(url), ["error:a commit or long id"], url);
  assert.deepEqual(level("https://example.org/releases/tag/2026dec"), []);
  assert.deepEqual(level("bench release-a1b2c3d4 notes"), ["notice:a token that looks like a commit id"], "a short ambiguous token stays a notice");
  assert.deepEqual(level("https://example.org/Users/tmp/home/"), []);
});

test("6: the validator turns an ambiguous token into a notice, not an error", () => {
  const r = run({ batches: { "2026dec": "December run" }, a: { value: 1, batch: "2026dec", source: "https://example.org/releases/tag/2026dec" } }, "");
  assert.deepEqual(r.errors, []);
  assert.ok(r.notices.some(n => n.includes("2026dec") && n.includes("release or batch name")));
  assert.ok(has(run({ a: { value: 1, source: "/Volumes/Work/bench.csv" } }, ""), "a local path"));
});
