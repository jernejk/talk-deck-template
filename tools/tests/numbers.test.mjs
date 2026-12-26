import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { chromium } from "playwright";
import { REPO, deckHtml, patterns } from "../lib.mjs";
import { MIRROR_NOTE, initLedger, loadApi, mirrorText, patternSamples, planLedger, scanBindings, usesNumbers, validateNumbers } from "../numbers-lib.mjs";
import { checkDeck } from "../numbers.mjs";
import { countWords, limitFor, words } from "../words.mjs";
import { contrast } from "../contrast.mjs";
import { textsize } from "../textsize.mjs";

const api = await loadApi();

/* The formats and the lookup, from the very file the browser runs. */

test("formats: integers and decimals get separators", () => {
  assert.equal(api.format("int", 1234567), "1,234,567");
  assert.equal(api.format("integer", 999.6), "1,000");
  assert.equal(api.format("int", -1234), "−1,234");
  assert.equal(api.format("int", "n/a"), "–");
  assert.equal(api.format("decimal", 1234.5678, { digits: 2 }), "1,234.57");
  assert.equal(api.format("decimal", 0.5), "0.5");
});

test("formats: milliseconds, seconds and durations", () => {
  assert.equal(api.format("ms", 840), "840 ms");
  assert.equal(api.format("ms", 1234.4), "1,234 ms");
  assert.equal(api.format("ms", 1.5), "1.5 ms");
  assert.equal(api.format("ms", 4), "4 ms");
  assert.equal(api.format("ms", 9.96), "10 ms");
  assert.equal(api.format("s", 9100), "9.1 s");
  assert.equal(api.format("s", 9960, { digits: 2 }), "9.96 s");
  assert.equal(api.format("duration", 840), "840 ms");
  assert.equal(api.format("duration", 1500), "1.5 s");
  assert.equal(api.format("duration", 42000), "42 s");
});

test("formats: percent is a fraction, ratio divides two values", () => {
  assert.equal(api.format("percent", 0.125), "13%");
  assert.equal(api.format("percent", 0.125, { digits: 1 }), "12.5%");
  assert.equal(api.format("percent", 1), "100%");
  assert.equal(api.format("ratio", 840, { per: 210 }), "×4.0");
  assert.equal(api.format("ratio", 840, { per: 35 }), "×24");
  assert.equal(api.format("ratio", 1250000, { per: 100 }), "×12,500");
  assert.equal(api.format("ratio", 840, { per: 0 }), "–");
  assert.equal(api.format("ratio", 840, {}), "–");
  assert.equal(api.format("raw", null), "–");
  assert.equal(api.format(undefined, "Hello"), "Hello");
  assert.equal(api.format("nonsense", 5), "–");
});

test("resolve: paths, arrays, measurements and inherited batch and source", () => {
  const data = { run: { batch: "b1", source: "bench.csv", ms: 5, more: { batch: "b2", ms: { value: 7, source: "own" } } }, curve: [1, 2, 3], empty: null };
  assert.deepEqual(pick(api.resolve(data, "run.ms")), { found: true, value: 5, batch: "b1", source: "bench.csv", tbd: false });
  assert.deepEqual(pick(api.resolve(data, "run.more.ms")), { found: true, value: 7, batch: "b2", source: "own", tbd: false });
  assert.equal(api.resolve(data, "curve.2").value, 3);
  assert.equal(api.resolve(data, "run").group, true);
  assert.equal(api.resolve(data, "run.nope").found, false);
  assert.equal(api.resolve(data, "run.batch").found, false, "batch is metadata, not a value");
  assert.equal(api.resolve(data, "run.more.ms.value").found, false, "address the value, not its fields");
  assert.equal(api.resolve(data, "empty").tbd, true, "null is unmeasured");
});

test("resolve: placeholder on the value, a group or the root makes everything under it TBD", () => {
  assert.equal(api.resolve({ a: { ms: { value: 1, placeholder: true } } }, "a.ms").tbd, true);
  assert.equal(api.resolve({ a: { placeholder: true, ms: 1 } }, "a.ms").tbd, true);
  assert.equal(api.resolve({ placeholder: true, a: { ms: 1 } }, "a.ms").tbd, true);
  assert.equal(api.resolve({ a: { ms: 1 }, b: { placeholder: true } }, "a.ms").tbd, false);
});

const pick = ({ found, value, batch, source, tbd }) => ({ found, value, batch, source, tbd });

/* The validator. */

const slide = (id, body, attrs = "") => `<section class="slide" id="${id}" ${attrs}>${body}</section>`;
const page = (...slides) => `<script src="data/numbers.js"></script><main>${slides.join("")}</main>`;
const run = (data, html, opts) => validateNumbers({ data, html, api, ...opts });
const has = (r, text) => r.errors.some(e => e.includes(text));

test("validator: a clean deck passes and counts its bindings", () => {
  const data = { run: { batch: "b1", ms: 840, runs: 50 } };
  const html = page(slide("a", '<b data-n="run.ms" data-n-format="ms"></b><i data-n-width="run.ms" data-n-max="1000"></i><span data-n="run.runs" data-n-format="int"></span>'));
  const r = run(data, html);
  assert.deepEqual(r.errors, []);
  assert.equal(r.stats.bindings, 3);
  assert.equal(r.stats.values, 2);
});

test("validator: a missing key fails, and says which slide", () => {
  const r = run({ run: { ms: 1 } }, page(slide("hook", '<b data-n="run.nope"></b><b data-n="elsewhere.ms"></b>')));
  assert.equal(r.errors.length, 2);
  assert.ok(has(r, '#hook: data-n="run.nope" resolves to nothing'));
});

test("validator: a path to a group is not a value", () => {
  assert.ok(has(run({ run: { ms: 1 } }, page(slide("a", '<b data-n="run"></b>'))), "is a group, not a value"));
});

test("validator: formats must exist and fit the value", () => {
  const html = page(slide("a", '<b data-n="t" data-n-format="ms"></b><b data-n="n" data-n-format="furlongs"></b>'));
  const r = run({ t: "slow", n: 1 }, html);
  assert.ok(has(r, "needs a number"));
  assert.ok(has(r, 'data-n-format="furlongs" isn\'t a format'));
  assert.deepEqual(run({ label: "text" }, page(slide("a", '<b data-n="label"></b>'))).errors, [], "text is fine with no format");
});

test("validator: bars need a max, ratios need a positive divisor, per needs ratio", () => {
  const data = { a: 10, b: 0, c: 5 };
  assert.ok(has(run(data, page(slide("s", '<i data-n-width="a"></i>'))), "needs data-n-max"));
  assert.ok(has(run(data, page(slide("s", '<b data-n="a" data-n-format="ratio"></b>'))), "needs data-n-per"));
  assert.ok(has(run(data, page(slide("s", '<b data-n="a" data-n-per="b" data-n-format="ratio"></b>'))), "two numbers above zero"));
  assert.deepEqual(run(data, page(slide("s", '<b data-n="a" data-n-per="c" data-n-format="ratio"></b>'))).errors, []);
  assert.ok(has(run(data, page(slide("s", '<b data-n="a" data-n-per="c" data-n-format="int"></b>'))), "only works with data-n-format=\"ratio\""));
});

test("validator: an unmeasured value fails on a main slide, not on an extra", () => {
  const data = { a: { value: null, placeholder: true }, b: { placeholder: true, ms: 5 } };
  const main = run(data, page(slide("m", '<b data-n="a"></b>')));
  assert.ok(has(main, "shows a, still TBD (unmeasured), on a main slide"));
  assert.ok(has(run({ a: 840, b: { value: null } }, page(slide("m", '<b data-n="a" data-n-per="b" data-n-format="ratio"></b>'))), "shows b, still TBD"), "a TBD divisor names itself");
  assert.equal(main.stats.tbdMain, 1);
  assert.deepEqual(run(data, page(slide("x", '<b data-n="b.ms"></b>', "data-hidden"))).errors, []);
  const draft = run(data, page(slide("m", '<b data-n="a"></b>')), { allowTbd: true });
  assert.deepEqual(draft.errors, []);
  assert.ok(draft.notices.some(n => n.includes("still TBD")), "--allow-tbd keeps it as a notice");
  assert.deepEqual(run(data, page(slide("m", '<p data-n-hide-tbd="a">only when measured</p>'))).errors, [], "data-n-hide-tbd is how to hide one");
});

test("validator: one group, one batch", () => {
  const data = { r1: { batch: "run-1", ms: 5 }, r2: { batch: "run-2", ms: 9 }, r3: { batch: "run-1", ms: 7 }, bare: { ms: 3 } };
  const chart = body => page(slide("c", `<div data-n-group="speed">${body}</div>`));
  const bad = run(data, chart('<b data-n="r1.ms"></b><b data-n="r2.ms"></b>'));
  assert.ok(has(bad, '#c group "speed": values come from different batches: run-1 (r1.ms); run-2 (r2.ms)'));
  assert.deepEqual(run(data, chart('<b data-n="r1.ms"></b><b data-n="r3.ms"></b>')).errors, []);
  assert.ok(has(run(data, chart('<b data-n="r1.ms"></b><b data-n="bare.ms"></b>')), "(none)"), "a batch next to an unlabelled value is a mix");
  assert.deepEqual(run(data, page(slide("c", '<b data-n="r1.ms"></b><b data-n="r2.ms"></b>'))).errors, [], "values outside any group may differ");
});

test("validator: a slide can be the group, and the nearest group wins", () => {
  const data = { r1: { batch: "run-1", ms: 5 }, r2: { batch: "run-2", ms: 9 } };
  assert.ok(has(run(data, page(slide("c", '<b data-n="r1.ms"></b><b data-n="r2.ms"></b>', 'data-n-group="whole"'))), 'group "whole"'));
  const nested = page(slide("c", '<div data-n-group="outer"><div data-n-group="a"><b data-n="r1.ms"></b></div><div data-n-group="b"><b data-n="r2.ms"></b></div></div>'));
  assert.deepEqual(run(data, nested).errors, []);
});

test("validator: a declared batch list catches typos", () => {
  const r = run({ batches: { "run-1": "Laptop" }, a: { batch: "run-l", ms: 1 } }, "");
  assert.ok(has(r, 'batch "run-l" isn\'t declared'));
  assert.deepEqual(run({ batches: { "run-1": "Laptop" }, a: { batch: "run-1", ms: 1 } }, "").errors, []);
});

test("validator: a value declared to repeat another must agree", () => {
  assert.ok(has(run({ a: 840, b: { value: 842, sameAs: "a" } }, ""), "disagrees with a (840)"));
  assert.deepEqual(run({ a: 840, b: { value: 840, sameAs: "a" } }, "").errors, []);
  assert.ok(has(run({ b: { value: 1, sameAs: "gone" } }, ""), 'sameAs "gone" resolves to nothing'));
});

test("validator: commit ids, local paths and emails stay out of public data", () => {
  const leaks = [{ source: "a1b2c3d" }, { source: "/Users/someone/bench.csv" }, { source: "C:\\bench\\run.csv" }, { note: "from ~/notes" }, { source: "someone@example.org" }, { source: "e83c5163316f89bfbc7d9c9a6f3b16de2a1c0f3b" }];
  for (const leak of leaks) assert.ok(run({ a: { value: 1, ...leak } }, "").errors.some(e => /contains (a commit|a local path|an email)/.test(e)), JSON.stringify(leak));
  const fine = run({ a: { value: 1, source: "bench run 2026-12-05, 20 samples, laptop", batch: "run-2026" }, b: "deadline", c: "decade" }, "");
  assert.deepEqual(fine.errors, []);
});

test("validator: shape errors in the data file", () => {
  assert.ok(has(run({ a: { value: 1, soruce: "x" } }, ""), 'unknown field "soruce"'));
  assert.ok(has(run({ a: { value: { b: 1 } } }, ""), "value must be a number"));
  assert.ok(has(run({ "a.b": 1 }, ""), "keys can't be empty or contain dots"));
  assert.ok(has(run({ a: { placeholder: "yes", ms: 1 } }, ""), "placeholder must be true or false"));
  assert.ok(has(run({ schema: 2 }, ""), "schema must be 1"));
  assert.ok(has(run({ a: { ms: 1, sameAs: "b" } }, ""), "sameAs belongs on a value"));
});

test("validator: the page must load the mirror", () => {
  const r = run({ a: 1 }, `<main>${slide("s", '<b data-n="a"></b>')}</main>`);
  assert.ok(has(r, "doesn't load data/numbers.js"));
  assert.deepEqual(run({ a: 1 }, `<script src="data/numbers.js"></script>${slide("s", '<b data-n="a"></b>')}`).errors, []);
});

test("scan: the engine's own numeric data-n counters are not bindings", () => {
  const html = '<section class="slide" id="s"><div class="wave" data-n="46"></div><li data-o="1" data-n="12"></li><b data-n="run.ms"></b></section>';
  assert.equal(scanBindings(html).length, 1);
  assert.equal(usesNumbers(html), true);
  assert.equal(usesNumbers('<section class="slide" id="s"><p>write <code>data-n="path"</code> in the notes</p><div data-n="46"></div></section>'), false, "text and counters don't count");
});

test("scan: a template's bindings are not on the slide, and its closing tags stay inside it", () => {
  const html = '<section class="slide" id="real"><div data-n-group="g"><template><section class="slide" id="draft"><div><b data-n="missing"></b></div></section></template><b data-n="yes"></b></div></section>';
  assert.deepEqual(scanBindings(html).map(b => [b.path, b.slide, b.group?.name ?? null]), [["yes", "real", "g"]]);
});

test("scan: slides, extras, groups and void elements", () => {
  const html = '<section class="slide" id="a"><div data-n-group="g"><img src="x.png"><b data-n="p.q"></b></div><b data-n="p.r"></b></section><section class="slide" id="b" data-hidden><script>var x = "<b data-n=\'fake\'>";</script><b data-n="p.s"></b></section>';
  const found = scanBindings(html);
  assert.deepEqual(found.map(b => [b.path, b.slide, b.hidden, b.group?.name ?? null]), [["p.q", "a", false, "g"], ["p.r", "a", false, null], ["p.s", "b", true, null]]);
});

/* Files: the mirror, --check and --init. */

async function scratch(t) {
  const dir = await mkdtemp(join(tmpdir(), "numbers-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, "data"));
  return dir;
}
const deck = (body, extra = "") => `<!doctype html><html><head>${extra}</head><body><main>${slide("s", body)}</main><script src="lib/core/deck.js"></script></body></html>`;

test("numbers: writes the mirror, then --check passes, then a stale mirror fails", async t => {
  const dir = await scratch(t), index = join(dir, "index.html");
  await writeFile(index, deck('<b data-n="a" data-n-format="ms"></b>', '<script src="data/numbers.js"></script>'));
  await writeFile(join(dir, "data/numbers.json"), '{ "a": 5 }');
  const first = await checkDeck(index);
  assert.deepEqual(first.errors, []);
  assert.match(first.summary, /mirror written/);
  assert.equal(await readFile(join(dir, "data/numbers.js"), "utf8"), mirrorText({ a: 5 }));
  assert.deepEqual((await checkDeck(index, { check: true })).errors, []);
  await writeFile(join(dir, "data/numbers.json"), '{ "a": 6 }');
  const stale = await checkDeck(index, { check: true });
  assert.ok(stale.errors.some(e => e.includes("stale")));
  assert.equal(await readFile(join(dir, "data/numbers.js"), "utf8"), mirrorText({ a: 5 }), "--check writes nothing");
  await writeFile(join(dir, "data/numbers.js"), MIRROR_NOTE + "\n");
  assert.ok((await checkDeck(index, { check: true })).errors.some(e => e.includes("stale")), "only its first line is left");
  assert.match((await checkDeck(index)).summary, /mirror written/);
});

test("numbers: a deck with no ledger and no bindings is skipped; bindings without a ledger fail", async t => {
  const dir = await scratch(t), index = join(dir, "index.html");
  await writeFile(index, deck("<p>Plain.</p>"));
  assert.equal((await checkDeck(index)).skipped, true);
  await writeFile(index, deck('<b data-n="a"></b>'));
  assert.match((await checkDeck(index)).errors[0], /no data\/numbers\.json/);
});

test("numbers: invalid JSON is one clear error", async t => {
  const dir = await scratch(t), index = join(dir, "index.html");
  await writeFile(index, deck("<p>x</p>"));
  await writeFile(join(dir, "data/numbers.json"), "{ nope");
  assert.match((await checkDeck(index)).errors[0], /isn't valid JSON/);
});

test("numbers --init: creates the ledger, loads the mirror once, merges a sample without overwriting", async t => {
  const dir = await scratch(t), index = join(dir, "index.html");
  await writeFile(index, deck('<b data-n="a"></b>'));
  const first = await initLedger(index, { a: 1, group: { x: 2 } });
  assert.equal(first.scriptAdded, true);
  assert.match(await readFile(index, "utf8"), /<script src="data\/numbers\.js"><\/script>\n<script src="lib\/core\/deck\.js">/);
  await writeFile(join(dir, "data/numbers.json"), '{"a":9,"group":{"y":3}}');
  const second = await initLedger(index, { a: 1, group: { x: 2 } });
  assert.equal(second.scriptAdded, false);
  assert.deepEqual(JSON.parse(await readFile(join(dir, "data/numbers.json"), "utf8")), { a: 9, group: { y: 3, x: 2 } });
});

test("patterns that share a batch of sample numbers each bring theirs, in either order", async () => {
  for (const names of [["measured", "big-number"], ["big-number", "statement", "measured"]]) {
    const { measured } = await patternSamples(names);
    assert.deepEqual([measured.baseline.ms, measured.indexed?.ms, measured.cached?.ms], [840, 210, 35], names.join());
  }
});

test("a sample value never stands under the owner's batch or source, nor the owner's under the sample's", async t => {
  const dir = await scratch(t), index = join(dir, "index.html"), file = join(dir, "data/numbers.json"), sample = await patternSamples(["measured"]);
  await writeFile(index, deck('<b data-n="measured.runs"></b>'));
  for (const labels of [{ batch: "real", source: "Recorded" }, { source: "Recorded" }, {}]) {
    await writeFile(file, JSON.stringify({ measured: { ...labels, runs: 87, baseline: { ms: 321 } } }));
    await initLedger(index, sample);
    assert.deepEqual(JSON.parse(await readFile(file, "utf8")), { measured: { ...labels, runs: 87, baseline: { ms: 321 }, indexed: { ms: null }, cached: { ms: null } } });
  }
});

test("a sample doesn't join a batch of the deck's own under the same name, and the slides must find their numbers", async t => {
  const dir = await scratch(t), index = join(dir, "index.html"), sample = await patternSamples(["measured"]), { html } = (await patterns()).find(p => p.name === "measured");
  const plan = async ledger => { await writeFile(join(dir, "data/numbers.json"), JSON.stringify(ledger)); return planLedger(index, sample, html); };
  const mine = { batch: "sample-1", source: "Recorded" }, all = { runs: 87, baseline: { ms: 321 }, indexed: { ms: 120 }, cached: { ms: 12 } };
  for (const ledger of [{ mine: { ...mine, value: 39 } }, { batches: { "sample-1": "Recorded" }, mine: { ...mine, value: 39 } }, { batches: { "sample-1": "Recorded, soon" } }])
    assert.match((await plan(ledger)).errors[0], /^batch "sample-1" is the name of your own/, JSON.stringify(ledger));
  assert.match((await plan({ batches: { real: "Recorded" }, measured: { ...mine, ...all } })).errors[0], /batch "sample-1" isn't declared/, "nor does it describe one");
  assert.match((await plan({ measured: { batch: "real", source: "Recorded", runs: 87, baseline: 321 } })).errors[0], /measured\.baseline\.ms" resolves to nothing/);
  for (const ledger of [{ measured: { ...mine, ...all } }, { batches: { "sample-1": "Recorded" }, measured: { ...mine, ...all } }, { batches: { "sample-1": "To be measured" }, ...sample }]) {
    const { errors, data } = await plan(ledger);
    assert.deepEqual([errors, data], [[], ledger], "a slide that shows what is there already changes nothing");
  }
});

// What a command says and how it ends, with a deck that already has a data folder.
async function outlined(t, data) {
  const dir = await scratch(t), index = join(dir, "index.html"), outline = join(dir, "outline.json");
  await writeFile(index, deckHtml({ title: "Outline", template: "community", lib: pathToFileURL(REPO).href + "/", slides: [] }));
  await writeFile(outline, JSON.stringify({ slides: [{ pattern: "big-number", title: "Four times faster" }, { pattern: "measured", title: "Every version" }] }));
  for (const [name, text] of Object.entries(data)) await writeFile(join(dir, "data", name), text);
  const run = (tool, ...args) => promisify(execFile)(process.execPath, [join(REPO, "tools", tool), dir, ...args]).then(r => ({ code: 0, ...r }), r => r);
  return { dir, index, run, outline: () => run("outline.mjs", outline) };
}

test("npm run outline gives a deck with number slides its ledger, also beside a list of batches", async t => {
  for (const before of [undefined, { schema: 1, batches: { real: "Recorded" }, custom: { batch: "real", value: 94 } }]) {
    const { dir, index, outline } = await outlined(t, before ? { "numbers.json": JSON.stringify(before) } : {});
    assert.equal((await outline()).code, 0);
    assert.deepEqual((await checkDeck(index, { check: true })).errors, []);
    const { batches, custom } = JSON.parse(await readFile(join(dir, "data/numbers.json"), "utf8"));
    if (before) assert.deepEqual([batches, custom], [{ real: "Recorded", "sample-1": "Synthetic sample data, not a measurement" }, before.custom]);
  }
});

test("a data/numbers.js that a deck wrote itself stays, and a ledger that can't be used stops outline and add before they write", async t => {
  const own = [{ "numbers.js": "window.ownerResults = [41, 42];\n" }, { "numbers.js": MIRROR_NOTE + "\nwindow.OWN_NUMBERS = {};\n" }];
  for (const [data, why] of [...own.map(data => [data, /wasn't written by npm run numbers/]), [{ "numbers.json": "{ nope" }, /isn't valid JSON/]]) {
    const { dir, index, run, outline } = await outlined(t, data);
    const files = async () => Object.fromEntries(await Promise.all([index, ...(await readdir(join(dir, "data"))).map(f => join(dir, "data", f))].map(async f => [f, await readFile(f, "utf8")])));
    const before = await files();
    for (const r of [await outline(), await run("add.mjs", "measured"), await run("numbers.mjs", "--init")]) {
      assert.equal(r.code, 1);
      assert.match(r.stdout + r.stderr, why);
    }
    await run("numbers.mjs");
    assert.deepEqual(await files(), before);
  }
});

/* The checks that look at a rendered deck. */

test("words: figures and units are not words; limits follow the slide's kind", () => {
  assert.equal(countWords("Median of 50 runs"), 3);
  assert.equal(countWords("840 ms ×24 12k 4,000 87% ?"), 0);
  assert.equal(countWords("It took 87 ms, not 9 s."), 3);
  assert.equal(limitFor({ cls: "slide", layout: "statement" }).limit, 12);
  assert.equal(limitFor({ cls: "slide slide--cover", layout: "split" }).limit, 30);
  assert.equal(limitFor({ cls: "slide", layout: "list" }, { max: 50 }).limit, 50);
  assert.equal(limitFor({ cls: "slide", layout: "list" }, { own: 7 }).limit, 7);
});

test("words, contrast and textsize read a rendered deck", async t => {
  const dir = await scratch(t), index = join(dir, "index.html");
  const long = Array.from({ length: 60 }, (_, i) => `word${i}`.replace(/\d/g, c => "abcdefghij"[c])).join(" ");
  const slides = [
    slide("wordy", `<h2 class="title">Heading</h2><p>${long}</p><p data-step>one more line of words</p>`, 'data-section="Demo" data-title="Wordy"'),
    slide("allowed", `<p>${long}</p>`, 'data-section="Demo" data-title="Allowed" data-words="80"'),
    slide("tiny", '<p style="font-size:9px">fine print here</p><p style="font-size:30px">Large text</p>', 'data-section="Demo" data-title="Tiny"'),
    slide("tiny-ok", '<p style="font-size:9px" data-min-text="0">fine print here</p>', 'data-section="Demo" data-title="Tiny ok"'),
    slide("faint", '<p style="color:#777;background:#808080;font-size:20px">Hard to read</p><p style="color:#777;background:#808080;font-size:20px" data-contrast-min="1">Decor</p>', 'data-section="Demo" data-title="Faint"'),
    slide("extra", `<p>${long}</p><p style="font-size:9px">extra tiny</p>`, 'data-hidden data-section="Extras" data-title="Extra"')
  ];
  await writeFile(index, deckHtml({ title: "Check deck", template: "community", lib: pathToFileURL(REPO).href + "/", slides }));
  const browser = await chromium.launch();
  t.after(() => browser.close());

  const w = await words(browser, index);
  const wordy = w.rows.find(r => r.id === "wordy");
  assert.deepEqual(wordy.perStep, [61, 66], "a heading, sixty words, then five more at the step");
  assert.equal(wordy.words, 66, "the busiest step counts every word seen so far");
  assert.equal(wordy.limit, 40);
  assert.ok(w.over.some(o => o.where === "#wordy"));
  assert.ok(!w.over.some(o => o.where === "#allowed"), "data-words raises one slide's limit");
  assert.ok(!w.rows.some(r => r.id === "extra"), "extras are left out");
  assert.ok((await words(browser, index, { extras: true })).rows.some(r => r.id === "extra" && r.limit === null));

  const sizes = await textsize(browser, index, { min: 16 });
  assert.equal(sizes.rows.find(r => r.id === "tiny").smallest.px, 9);
  assert.equal(sizes.rows.find(r => r.id === "tiny").below.length, 1);
  assert.equal(sizes.rows.find(r => r.id === "tiny-ok").below.length, 0);
  assert.ok(sizes.over.every(o => o.where === "#tiny"));
  assert.equal((await textsize(browser, index, { min: 40 })).rows.find(r => r.id === "tiny").below.length, 2);

  const c = await contrast(browser, index);
  assert.equal(c.rows.find(r => r.id === "faint").failing, 1, "data-contrast-min exempts the decorative run");
  assert.ok(c.rows.find(r => r.id === "faint").worst.ratio < 4.5);
  assert.equal((await contrast(browser, index, { min: 7 })).rows.find(r => r.id === "wordy").failing, 0);
});

test("numbers component: bindings render in the browser, TBD is marked, counters are untouched", async t => {
  const dir = await scratch(t), index = join(dir, "index.html");
  const data = { r: { batch: "b", ms: 840, fast: { ms: 35 }, rate: 0.125, big: 1234567, todo: { placeholder: true, ms: null } } };
  await writeFile(join(dir, "data/numbers.js"), mirrorText(data));
  const body = '<b id="ms" data-n="r.ms" data-n-format="ms"></b><b id="ratio" data-n="r.ms" data-n-per="r.fast.ms" data-n-format="ratio"></b><b id="pct" data-n="r.rate" data-n-format="percent" data-n-digits="1"></b><b id="int" data-n="r.big" data-n-format="int"></b><b id="tbd" data-n="r.todo.ms" data-n-format="ms"></b><b id="gone" data-n="r.nope"></b><i id="bar" data-n-width="r.ms" data-n-max="1680"></i><i id="hid" data-n-hide-tbd="r.todo.ms">x</i><div id="wave" class="wave" data-n="46"></div>';
  await writeFile(index, deckHtml({ title: "Component deck", template: "community", lib: pathToFileURL(REPO).href + "/", slides: [slide("s", body, 'data-section="Demo" data-title="S"')], numbers: true }));
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const messages = [];
  page.on("console", m => messages.push(m.text()));
  await page.goto(pathToFileURL(index).href);
  await page.waitForFunction(() => window.Deck && document.querySelector(".slide.is-active"));
  const text = id => page.$eval("#" + id, el => el.textContent);
  assert.equal(await text("ms"), "840 ms");
  assert.equal(await text("ratio"), "×24");
  assert.equal(await text("pct"), "12.5%");
  assert.equal(await text("int"), "1,234,567");
  assert.equal(await text("tbd"), "TBD");
  assert.equal(await page.$eval("#tbd", el => el.classList.contains("is-tbd")), true);
  assert.equal(await text("gone"), "–");
  assert.equal(await page.$eval("#bar", el => el.style.getPropertyValue("--n-w")), "0.5000");
  assert.equal(await page.$eval("#hid", el => el.hidden), true);
  assert.equal(await text("wave"), "", "data-n=\"46\" is the engine's own counter");
  assert.ok(messages.some(m => m.includes('data-n="r.nope"')), "a missing path warns in the console");
});

test("numbers component: a deck that fills its numbers itself keeps them after an upgrade", async t => {
  const dir = await scratch(t), index = join(dir, "index.html");
  await writeFile(index, deckHtml({ title: "Own numbers", template: "community", lib: pathToFileURL(REPO).href + "/", slides: [slide("s", '<b id="own" data-n="r.ms">840 ms</b><b id="empty" data-n="r.nope"></b>', 'data-section="Demo" data-title="S"')] }));
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(pathToFileURL(index).href);
  await page.waitForFunction(() => window.Deck && document.querySelector(".slide.is-active"));
  assert.deepEqual(await page.$$eval("#own, #empty", els => els.map(el => el.textContent)), ["840 ms", "–"]);
});

test("the blueprint example lists every presenter extra in PRESENTER.md", async () => {
  const dir = join(REPO, "examples/blueprint-architecture");
  const html = await readFile(join(dir, "index.html"), "utf8"), notes = await readFile(join(dir, "PRESENTER.md"), "utf8");
  const extras = [...html.matchAll(/<section[^>]*\sdata-hidden[^>]*\sdata-title="Extra: ([^"]+)"/g)].map(m => m[1]);
  assert.ok(extras.includes("What a replay costs"));
  for (const title of extras) assert.ok(new RegExp(`^\\| ${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\|`, "m").test(notes), `PRESENTER.md has no extras row for "${title}"`);
});
