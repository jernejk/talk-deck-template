// highlight.run on real list items: what travels from one line to the next (an open block comment) and what never does.
import test from "node:test";
import assert from "node:assert/strict";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { acquireResourceLock } from "../qa-lock.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
let browser, lease;
test.before(async () => {
  lease = await acquireResourceLock({ kind: "qa", slots: 1 });
  browser = await chromium.launch();
});
test.after(async () => {
  await browser?.close();
  await lease?.();
});

/** Colours the list in a page and returns, per <li>, the classes of its spans and the text of each. */
async function colour(body, lang = "csharp") {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.setContent(`<!doctype html><meta charset="utf-8"><body>${body.replace("<figure", `<figure data-lang="${lang}"`)}</body>`);
    await page.addScriptTag({ path: resolve(ROOT, "components/highlight/highlight.js") });
    await page.evaluate(() => DeckHighlight.run(document));
    return await page.evaluate(() => [...document.querySelectorAll("li")].filter(li => !li.querySelector("li")).map(li => ({
      html: li.innerHTML,
      spans: [...li.querySelectorAll("span")].map(s => [s.className, s.textContent])
    })));
  } finally { await context.close(); }
}
const classes = li => li.spans.map(([c]) => c);

test("each diff file starts with fresh comment state on both sides, even when collapsed", async () => {
  const lines = await colour(`<figure class="diff">
    <details class="diff-file" open><ol>
      <li class="del">/* old excerpt</li><li class="add">/* new excerpt</li>
      <li class="diff-fold"><details><ol><li>still a comment</li></ol></details></li>
    </ol></details>
    <details class="diff-file"><ol>
      <li class="del">return 1;</li><li class="add">return 2;</li>
    </ol></details>
  </figure>`, "ts");
  assert.deepEqual(lines.map(classes), [["c"], ["c"], ["c"], ["k", "n"], ["k", "n"]]);
});

test("hand-coloured spans share the current line's comment state without changing their markup", async () => {
  for (const [lang, marker, code] of [["ts", "//", "return 1;"], ["sql", "--", "SELECT 1"], ["sh", "#", "return 1"]]) {
    const lines = await colour(`<figure class="code"><ol>
      <li><span class="c">${marker} note</span> ${code}</li>
      <li>${marker} note <span class="pin">/*</span> ${code}</li>
      <li>${code}</li>
    </ol></figure>`, lang);
    assert.deepEqual(classes(lines[0]), ["c", "c"], lang);
    assert.deepEqual(classes(lines[1]), ["c", "pin", "c"], lang);
    assert.equal(lines[1].spans[1][1], "/*");
    assert.deepEqual(classes(lines[2]), ["k", "n"], lang);
  }
});

test("a block comment that spans list items stays a comment on every line, and code resumes after */", async () => {
  const lines = await colour(`<figure class="code"><ol>
    <li>var a = 1;</li>
    <li>/* start of a note</li>
    <li>return new Order(42, "x"); // looks like code</li>
    <li>if (x) { }</li>
    <li>end of the note */ var b = 2;</li>
    <li>return b;</li>
  </ol></figure>`);
  assert.deepEqual(classes(lines[0]), ["k", "n"], "before the comment");
  assert.deepEqual(classes(lines[1]), ["c"], "the opening line");
  assert.deepEqual(classes(lines[2]), ["c"], "a middle line is one comment span, with no keyword, string or number in it");
  assert.equal(lines[2].spans[0][1], 'return new Order(42, "x"); // looks like code');
  assert.deepEqual(classes(lines[3]), ["c"], "another middle line");
  assert.deepEqual(classes(lines[4]), ["c", "k", "n"], "the closing line: the comment, then code again");
  assert.equal(lines[4].spans[0][1], "end of the note */");
  assert.deepEqual(classes(lines[5]), ["k"], "later lines are code");
});

test("a diff reads two files: a comment opened on the old side never colours the added code, and the reverse", async () => {
  const lines = await colour(`<figure class="diff"><details class="diff-file" open><ol>
    <li class="add"><code>/* one line */ var a = 1;</code></li>
    <li class="del"><code>/* opens here</code></li>
    <li class="add"><code>  var inside = 2;</code></li>
    <li class="del"><code>still the old comment</code></li>
    <li class="del"><code>*/ var gone = 0;</code></li>
    <li class="add"><code>/* new note</code></li>
    <li class="del"><code>var old = 1;</code></li>
    <li class="add"><code>still the new comment</code></li>
    <li class="add"><code>*/ var after = 3;</code></li>
  </ol></details></figure>`);
  assert.deepEqual(classes(lines[0]), ["c", "k", "n"], "a comment that closes on its own line");
  assert.deepEqual(classes(lines[1]), ["c"], "a deleted line opens a comment on the old side");
  assert.deepEqual(classes(lines[2]), ["k", "n"], "the added line next to it is code: the new side is not in a comment");
  assert.deepEqual(classes(lines[3]), ["c"], "the old side is still in its comment");
  assert.deepEqual(classes(lines[4]), ["c", "k", "n"], "the old comment closes, then old code");
  assert.deepEqual(classes(lines[5]), ["c"], "an added line opens a comment on the new side");
  assert.deepEqual(classes(lines[6]), ["k", "n"], "the deleted line next to it is code: the old side is closed");
  assert.deepEqual(classes(lines[7]), ["c"], "the new side is in its comment");
  assert.deepEqual(classes(lines[8]), ["c", "k", "n"], "the new comment closes, then new code");
});

test("in a diff, an unchanged line belongs to both sides and a comment spans them", async () => {
  const lines = await colour(`<figure class="diff"><details class="diff-file" open><ol>
    <li><code>/* both sides open</code></li>
    <li class="del"><code>old text</code></li>
    <li class="add"><code>new text</code></li>
    <li><code>*/</code></li>
    <li class="del"><code>return 1;</code></li>
    <li class="add"><code>return 2;</code></li>
  </ol></details></figure>`);
  assert.deepEqual(lines.slice(0, 4).map(classes), [["c"], ["c"], ["c"], ["c"]], "the comment holds on both sides until the shared */");
  assert.deepEqual(lines.slice(4).map(classes), [["k", "n"], ["k", "n"]], "code on both sides afterwards");
});

test("a line you coloured by hand, or marked as a comment, still opens and closes block comments", async () => {
  const closes = await colour(`<figure class="code"><ol>
    <li>var a = 1; /* open</li>
    <li><span class="c">closes here */</span> return 2;</li>
    <li>return 3;</li>
  </ol></figure>`);
  assert.deepEqual(classes(closes[1]), ["c", "k", "n"], "your span is kept as written and the code after it is code");
  assert.equal(closes[1].spans[0][1], "closes here */");
  assert.deepEqual(classes(closes[2]), ["k", "n"]);
  const opens = await colour(`<figure class="code"><ol>
    <li><span class="c">/* start</span></li>
    <li>return 4;</li>
    <li>end */ return 5;</li>
  </ol></figure>`);
  assert.deepEqual(classes(opens[1]), ["c"], "inside a comment you opened in a hand-coloured span");
  assert.deepEqual(classes(opens[2]), ["c", "k", "n"]);
  const marked = await colour(`<figure class="code"><ol>
    <li>/* open</li>
    <li class="c">still a note */</li>
    <li>return 1;</li>
  </ol></figure>`);
  assert.deepEqual(classes(marked[2]), ["k", "n"], "a whole-line comment can close the block comment");
});

test("a line comment ends with its line: the next line is code again, in every comment style", async () => {
  const cs = await colour(`<figure class="code"><ol><li>// a note that mentions /* and return</li><li>return 1;</li></ol></figure>`);
  assert.deepEqual(classes(cs[0]), ["c"]);
  assert.deepEqual(classes(cs[1]), ["k", "n"], "// did not leak, and the /* inside it did not open a block");
  const sql = await colour(`<figure class="code"><ol><li>-- a note</li><li>SELECT 1</li></ol></figure>`, "sql");
  assert.deepEqual(classes(sql[1]), ["k", "n"]);
  const sh = await colour(`<figure class="code"><ol><li>npm test # a note</li><li>npm run qa</li></ol></figure>`, "sh");
  assert.deepEqual(classes(sh[0]), ["f", "c"]);
  assert.deepEqual(classes(sh[1]), ["f"], "the next command starts a fresh line");
});

/** A page with the real stylesheets and highlight.js; returns what `read` computes in it after DeckHighlight.run. */
async function styled(body, read) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>:root{--accent:#ff0000;--a1:#ff0000}</style><body>${body}</body>`);
    for (const css of ["codetheme/codetheme.css", "code/code.css", "diff/diff.css", "highlight/highlight.css"]) await page.addStyleTag({ path: resolve(ROOT, "components", css) });
    await page.addScriptTag({ path: resolve(ROOT, "components/highlight/highlight.js") });
    await page.evaluate(() => DeckHighlight.run(document));
    return await page.evaluate(read);
  } finally { await context.close(); }
}
const CLEAR = "rgba(0, 0, 0, 0)";

test("Light code appears once for eligible standalone pre blocks and stays off plain decks", async () => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    for (const [sample, count] of [
      ['<pre data-lang="ts">return 1;</pre><pre data-lang="sql">SELECT 1</pre>', 1],
      ['<div data-lang="auto"><pre>return 1;</pre></div>', 1],
      ['<pre class="hl-on">manual</pre>', 1],
      ['<div data-lang="ts"><pre data-lang="OFF">plain</pre><pre data-lang="none">plain</pre></div>', 0],
      ['<pre>plain</pre>', 0]
    ]) {
      await page.setContent('<section class="slide">' + sample + '</section>');
      await page.evaluate(() => {
        window.labels = [];
        window.Deck = { control: opts => labels.push(opts.label) };
        window.DeckCodeTheme = { get: () => "dark" };
      });
      await page.addScriptTag({ path: resolve(ROOT, "components/codetheme/codetheme.js") });
      assert.deepEqual(await page.evaluate(() => labels), count ? ["Light code"] : [], sample);
    }
  } finally { await context.close(); }
});

test("nested opt-outs protect raw blocks, subtrees and list items without disabling siblings", async () => {
  const got = await styled(`
    <figure class="code" data-lang="ts"><pre data-lang="OFF">return 1;</pre><pre>return 2;</pre></figure>
    <figure class="diff" data-lang="ts"><details class="diff-file" open>
      <ol data-lang="None"><li>return 3;</li></ol>
      <ol><li data-lang="off">/* return 4;</li>
        <li><code><b data-lang="none">/* return 5;</b> return 6;</code></li>
        <li class="del">return 7;</li></ol>
    </details></figure>`, () => {
    DeckHighlight.run(document);
    return {
      raw: [...document.querySelectorAll("pre:first-child,ol[data-lang] li,li[data-lang],b")].map(n => n.innerHTML),
      keywords: [...document.querySelectorAll("span.k")].map(n => n.textContent)
    };
  });
  assert.deepEqual(got.raw, ["return 1;", "return 3;", "/* return 4;", "/* return 5;"]);
  assert.deepEqual(got.keywords, ["return", "return", "return"]);
});

test("a pre nested in a card has no panel, so the tint of a highlighted or added row shows through", async () => {
  const got = await styled(`
    <figure class="code" data-lang="ts"><ol><li class="hl"><pre id="in-code" data-lang="ts">const a = 1;</pre></li></ol></figure>
    <figure class="diff" data-lang="ts"><details class="diff-file" open><ol><li class="add"><code><pre id="in-diff" data-lang="ts">const b = 2;</pre></code></li></ol></details></figure>
    <pre id="bare" data-lang="ts">const c = 3;</pre>`, () => {
    const bg = id => getComputedStyle(document.getElementById(id)).backgroundColor;
    return { inCode: bg("in-code"), inDiff: bg("in-diff"), bare: bg("bare"), rowTint: getComputedStyle(document.querySelector("li.hl")).backgroundColor };
  });
  assert.equal(got.inCode, CLEAR, "a pre inside a highlighted row");
  assert.equal(got.inDiff, CLEAR, "a pre inside an added row");
  assert.equal(got.bare, "rgb(13, 15, 18)", "a bare pre still gets the code panel");
  assert.notEqual(got.rowTint, CLEAR, "the row tint exists, so there is something to show through");
});

test('data-lang="off" and "none" opt out in any case: no colours and no panel', async () => {
  const got = await styled(`
    <pre id="a" data-lang="OFF">return 1;</pre>
    <pre id="b" data-lang="None">return 2;</pre>
    <pre id="c" data-lang="Off">return 3;</pre>
    <section data-lang="ts"><pre id="d" data-lang="OFF">return 4;</pre><pre id="e">return 5;</pre></section>`, () => {
    const info = id => { const el = document.getElementById(id); return { bg: getComputedStyle(el).backgroundColor, spans: el.querySelectorAll("span").length, on: el.classList.contains("hl-on") }; };
    return Object.fromEntries(["a", "b", "c", "d", "e"].map(id => [id, info(id)]));
  });
  for (const id of ["a", "b", "c", "d"]) assert.deepEqual(got[id], { bg: CLEAR, spans: 0, on: false }, `#${id} opts out`);
  assert.equal(got.e.on, true, "a sibling inside the same slide is still coloured");
  assert.equal(got.e.bg, "rgb(13, 15, 18)");
});

test("html() with an off language returns the escaped text and nothing else", async () => {
  const got = await styled("", () => [DeckHighlight.html("if (a < b) return 1;", "OFF"), DeckHighlight.html("x < y", "None"), DeckHighlight.html("return 1;", "js")]);
  assert.equal(got[0], "if (a &lt; b) return 1;");
  assert.equal(got[1], "x &lt; y");
  assert.match(got[2], /<span class="k">return<\/span>/, "a real language is still coloured");
});

test("an open block comment does not travel into the next block", async () => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.setContent(`<!doctype html><meta charset="utf-8"><body><figure class="code" data-lang="csharp"><ol><li>/* never closed</li></ol></figure><figure class="code" data-lang="csharp"><ol><li>return 1;</li></ol></figure></body>`);
    await page.addScriptTag({ path: resolve(ROOT, "components/highlight/highlight.js") });
    await page.evaluate(() => DeckHighlight.run(document));
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("figure:last-child li span")].map(s => s.className)), ["k", "n"]);
  } finally { await context.close(); }
});
