// Regression tests for the cross-lab review of the readability checks: contrast, words and textsize.
// Each test fails on the code the review found, and passes on the fix.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { REPO, deckHtml } from "../lib.mjs";
import { words } from "../words.mjs";
import { contrast } from "../contrast.mjs";
import { textsize } from "../textsize.mjs";

const slide = (id, body, attrs = "") => `<section class="slide" id="${id}" data-section="Demo" data-title="${id}" ${attrs}>${body}</section>`;

async function rendered(t, slides) {
  const dir = await mkdtemp(join(tmpdir(), "readability-review-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const index = join(dir, "index.html");
  await writeFile(index, deckHtml({ title: "Check deck", template: "community", lib: pathToFileURL(REPO).href + "/", slides }));
  const browser = await chromium.launch();
  t.after(() => browser.close());
  return { browser, index };
}

/* 4. Contrast composites every ancestor's opacity, and a gradient is never a pass. */

test("4: black on white under a faded ancestor is faint, not 21:1", async t => {
  const { browser, index } = await rendered(t, [
    slide("faded", '<div style="opacity:.2"><div style="background:#fff"><p style="color:#000;font-size:20px;margin:0">Faded copy</p></div></div>'),
    slide("nested", '<div style="opacity:.5"><div style="opacity:.5"><p style="color:#000;background:#fff;font-size:20px;margin:0">Nested copy</p></div></div>'),
    slide("alpha", '<p style="color:rgba(0,0,0,.2);background:#fff;font-size:20px;margin:0">Faint ink</p>'),
    slide("solid", '<p style="color:#000;background:#fff;font-size:20px;margin:0">Solid copy</p>')
  ]);
  const c = await contrast(browser, index);
  const worst = id => c.rows.find(r => r.id === id).worst;
  assert.ok(worst("faded").ratio < 3, `faded ratio was ${worst("faded").ratio}`);
  assert.equal(c.rows.find(r => r.id === "faded").failing, 1);
  assert.ok(worst("nested").ratio < 3, `nested ratio was ${worst("nested").ratio}`);
  assert.ok(worst("alpha").ratio < 3, `colour alpha ratio was ${worst("alpha").ratio}`);
  assert.equal(worst("solid").ratio, 21);
});

test("4: a gradient or image behind text is reported as unsure even when its fallback colour passes", async t => {
  const { browser, index } = await rendered(t, [
    slide("grad", '<div style="background:#fff linear-gradient(90deg,#fff,#222)"><p style="color:#000;font-size:20px;margin:0">Over a gradient</p></div>'),
    slide("covered", '<div style="background-image:linear-gradient(#000,#000)"><div style="background:#fff"><p style="color:#000;font-size:20px;margin:0">Behind an opaque layer</p></div></div>')
  ]);
  const c = await contrast(browser, index);
  const grad = c.rows.find(r => r.id === "grad");
  assert.equal(grad.unsure, 1, "unsure counts passing runs too");
  assert.equal(grad.failing, 0);
  assert.ok(grad.details[0].ok && grad.details[0].unsure);
  assert.equal(c.rows.find(r => r.id === "covered").unsure, 0, "an image under an opaque layer is covered and doesn't count");
});

test("R2-B: a gradient under a faded or translucent layer is unsure, never a pass", async t => {
  const { browser, index } = await rendered(t, [
    slide("faded", '<div style="background:linear-gradient(90deg,#fff,#222)"><div style="background:#fff;opacity:.6"><p style="color:#000;font-size:20px;margin:0">Faded layer over a gradient</p></div></div>'),
    slide("glass", '<div style="background:linear-gradient(90deg,#fff,#222)"><div style="background:rgba(255,255,255,.6)"><p style="color:#000;font-size:20px;margin:0">Glass over a gradient</p></div></div>'),
    slide("solid", '<div style="background:linear-gradient(90deg,#fff,#222)"><div style="background:#fff;opacity:1"><p style="color:#000;font-size:20px;margin:0">Opaque over a gradient</p></div></div>')
  ]);
  const c = await contrast(browser, index);
  for (const id of ["faded", "glass"]) {
    const row = c.rows.find(r => r.id === id);
    assert.equal(row.unsure, 1, `${id} is unsure`);
    assert.ok(row.details[0].unsure, `${id} run carries the unsure flag`);
    assert.equal(row.worst, null, `${id} never counts as a measured pass`);
  }
  assert.equal(c.rows.find(r => r.id === "solid").unsure, 0, "a fully opaque layer still hides the gradient");
});

/* 5. Words count only what is visible; textsize follows the whole transform chain. */

test("5: clipped prose and faded code are not counted", async t => {
  const { browser, index } = await rendered(t, [
    slide("clip", [
      '<p>Visible words here</p>',
      '<div style="height:0;overflow:hidden"><p>hidden above words never seen</p></div>',
      '<div style="width:120px;overflow:hidden;white-space:nowrap"><p style="margin:0 0 0 400px">clipped sideways words</p></div>',
      '<div style="opacity:0"><p>faded out words</p></div>',
      '<pre>line one\nline two</pre>',
      '<pre style="opacity:0">gone one\ngone two\ngone three</pre>',
      '<pre style="height:0;overflow:hidden">cut one\ncut two</pre>'
    ].join(""))
  ]);
  const row = (await words(browser, index)).rows[0];
  assert.equal(row.words, 3, "only “Visible words here”: the clipped, sideways and faded paragraphs are left out, and code isn't prose");
  assert.equal(row.code, 2, "only the visible pre's two lines");
});

test("R2-C: half-clipped prose counts only its visible words", async t => {
  const { browser, index } = await rendered(t, [
    slide("half", [
      '<div style="width:200px;overflow:hidden"><p style="margin:0;white-space:nowrap;width:max-content">one two <span style="margin-left:300px">three four</span></p></div>',
      '<div style="width:240px;height:40px;overflow:hidden"><p style="margin:0;font-size:30px;line-height:40px;width:240px">alpha<br>beta<br>gamma<br>delta</p></div>',
      '<div style="clip-path:inset(0 0 0 100%)"><p style="margin:0">clipped away entirely</p></div>'
    ].join(""))
  ]);
  const row = (await words(browser, index)).rows[0];
  assert.equal(row.words, 3, "“one two” and “alpha” only: the sideways words, later lines and clip-path text are cut");
});

test("R2-C: text size follows CSS zoom, alone and nested", async t => {
  const { browser, index } = await rendered(t, [
    slide("zoom", '<p style="font-size:20px;zoom:.5;margin:0">Zoomed text</p>'),
    slide("nested", '<div style="zoom:.5"><p style="font-size:40px;zoom:.5;margin:0">Nested zoom</p></div>'),
    slide("scaled", '<div style="zoom:.5"><p style="font-size:40px;transform:scaleY(.5);transform-origin:0 0;margin:0">Zoom and scale</p></div>')
  ]);
  const s = await textsize(browser, index);
  const px = id => s.rows.find(r => r.id === id).smallest.px;
  assert.equal(px("zoom"), 10);
  assert.equal(px("nested"), 10);
  assert.equal(px("scaled"), 10);
  assert.equal(s.rows.find(r => r.id === "zoom").below.length, 1, "10px is under the 16px limit");
});

test("5: text size uses the vertical scale from the full transform chain", async t => {
  const { browser, index } = await rendered(t, [
    slide("squash", '<p style="font-size:20px;transform:scaleY(.5);transform-origin:0 0;margin:0">Squashed text</p>'),
    slide("chain", '<div style="transform:scaleY(.5);transform-origin:0 0"><p style="font-size:30px;transform:scaleY(.5);transform-origin:0 0;margin:0">Doubly squashed</p></div>'),
    slide("prop", '<p style="font-size:40px;scale:1 .25;transform-origin:0 0;margin:0">Scale property</p>'),
    slide("plain", '<p style="font-size:20px;margin:0">Plain text</p>')
  ]);
  const s = await textsize(browser, index);
  const px = id => s.rows.find(r => r.id === id).smallest.px;
  assert.equal(px("squash"), 10);
  assert.equal(px("chain"), 7.5);
  assert.equal(px("prop"), 10);
  assert.equal(px("plain"), 20);
  assert.equal(s.rows.find(r => r.id === "squash").below.length, 1, "10px is under the 16px limit");
});
