// Code panels measured in a real browser: COMPUTED colours (tokens, tinted highlight/add/remove rows, gutters with their
// opacity, captions, stats) against the colour actually painted behind them, in every template and both code themes.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { acquireResourceLock } from "../qa-lock.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const FIXTURE = pathToFileURL(resolve(ROOT, "tools/tests/fixtures/code-contrast.html")).href;
const AA = 4.5;
const templates = readdirSync(resolve(ROOT, "templates"), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);

let browser, lease;
test.before(async () => {
  lease = await acquireResourceLock({ kind: "qa", slots: 1 });
  browser = await chromium.launch();
});
test.after(async () => {
  await browser?.close();
  await lease?.();
});

async function open(template, code) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto(`${FIXTURE}?theme=${template}&code=${code}`);
  if (template !== "none") await page.waitForFunction(name => { const l = document.getElementById("theme"); return l.getAttribute("href").includes(`/${name}/`) && !!l.sheet; }, template);
  await page.evaluate(() => document.fonts.ready);
  return { page, close: () => context.close() };
}

/** Every rendered text run (and generated gutter, marker or number) with its computed ratio against the painted backdrop. */
function measure() {
  // A foreground texture can darken ink and paper together. Ancestor colours alone cannot prove contrast under it.
  const overlay = getComputedStyle(document.body, "::after");
  if (!["none", "normal"].includes(overlay.content) && overlay.display !== "none" && Number(overlay.opacity) > 0 && overlay.backgroundImage !== "none") {
    throw new Error("A template overlay covers the code samples. The contrast calculation would miss it.");
  }
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  const paint = (colour, alpha = 1) => { g.globalAlpha = alpha; g.fillStyle = colour; g.fillRect(0, 0, 1, 1); g.globalAlpha = 1; };
  const px = () => [...g.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  const lum = ([r, gg, b]) => { const f = c => { c /= 255; return c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }; return .2126 * f(r) + .7152 * f(gg) + .0722 * f(b); };
  const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + .05) / (lo + .05); };
  const root = document.documentElement;
  const base = getComputedStyle(root).backgroundColor;
  const backdrop = el => {
    g.clearRect(0, 0, 1, 1);
    paint(/rgba\([^)]*,\s*0\)$|transparent/.test(base) ? getComputedStyle(root).getPropertyValue("--bg").trim() || "#000" : base);
    const chain = [];
    for (let n = el; n; n = n.parentElement) chain.unshift(n);
    for (const n of chain) { const bg = getComputedStyle(n).backgroundColor; if (!/rgba\([^)]*,\s*0\)$|transparent/.test(bg)) paint(bg); }
    return px();
  };
  const opacityOf = el => { let o = 1; for (let n = el; n; n = n.parentElement) o *= Number(getComputedStyle(n).opacity); return o; };
  const label = el => `${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).join(".") : ""}`;
  const out = [];
  // pseudo: the generated box's own opacity (the gutter numbers) comes on top of its owner's and its ancestors'
  const run = (what, el, style, pseudo) => {
    const back = backdrop(el);
    g.clearRect(0, 0, 1, 1);
    paint(`rgb(${back.join(",")})`);
    paint(style.color, opacityOf(el) * (pseudo ? Number(style.opacity) : 1));
    out.push({ what, ratio: ratio(px(), back) });
  };
  for (const scope of document.querySelectorAll(".case")) {
    const area = `${scope.dataset.case}`;
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    for (let node; (node = walker.nextNode());) {
      const text = node.data.trim();
      const el = node.parentElement;
      if (!text || !el.getClientRects().length || el.closest("script,style")) continue;
      run(`${area}: ${label(el)}${el.closest("li") ? ` in ${label(el.closest("li"))}` : ""} "${text.slice(0, 24)}"`, el, getComputedStyle(el), false);
    }
    for (const el of scope.querySelectorAll("li,code,summary,figcaption,.diff-hunk")) {
      if (!el.getClientRects().length) continue;
      for (const pseudo of ["::before", "::after"]) {
        const s = getComputedStyle(el, pseudo);
        // an empty content string is a drawn shape (the details arrow), not text
        if (s.content === "none" || s.content === "normal" || s.content === '""' || s.display === "none") continue;
        run(`${area}: ${label(el)}${pseudo} ${s.content}`, el, s, true);
      }
    }
  }
  return out;
}

const TOKENS = ["k", "f", "s", "n", "t", "c"];

/** Every token span (and whole-line comment) must paint with the colour its --code-* token resolves to. A token whose
    variable is missing or misspelled falls back to the card's ink, which is readable, so only this comparison catches it. */
function wiring() {
  const out = [], seen = {};
  const expected = (el, cls) => {
    const probe = document.createElement("span");
    probe.style.color = cls === "c" ? "var(--code-c, var(--code-muted))" : `var(--code-${cls})`;
    el.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  };
  for (const scope of document.querySelectorAll(".case")) {
    for (const el of scope.querySelectorAll(".k, .f, .s, .n, .t, .c")) {
      if (!el.getClientRects().length) continue;
      const cls = ["k", "f", "s", "n", "t", "c"].find(c => el.classList.contains(c));
      const key = `${scope.dataset.case}/${el.closest("li")?.classList.contains("hl") ? "hl " : ""}${cls}`;
      seen[key] = (seen[key] || 0) + 1;
      const want = expected(el, cls), got = getComputedStyle(el).color;
      if (want !== got) out.push(`${key} "${el.textContent.slice(0, 20)}": painted ${got}, --code-${cls === "c" ? "c/-muted" : cls} is ${want}`);
    }
  }
  return { out, seen };
}

const setAccent = (page, value) => page.evaluate(v => (v ? document.documentElement.style.setProperty("--accent", v) : document.documentElement.style.removeProperty("--accent")), value);
const SLOTS = [0, 1, 2, 3, 4, 5, 6].map(n => `var(--a${n})`);

test("Terminal scanlines stay off code slides and return on ordinary slides", async () => {
  const { page, close } = await open("terminal", "dark");
  try {
    const states = await page.evaluate(() => {
      const slide = document.querySelector(".slide");
      const opacity = () => Number(getComputedStyle(document.body, "::after").opacity);
      const values = [opacity()];
      slide.classList.remove("is-active");
      values.push(opacity());
      slide.classList.add("is-active");
      for (const cls of ["code", "diff", "hl-on", "ordinary"]) {
        slide.innerHTML = '<pre class="' + cls + '">sample</pre>';
        values.push(opacity());
      }
      return values;
    });
    assert.deepEqual(states, [0, 1, 0, 0, 0, 1]);
  } finally { await close(); }
});

test("light code replaces a dark template's custom comment colour on both cards and the whole deck", async () => {
  const { page, close } = await open("none", "dark");
  try {
    await page.addStyleTag({ content: ":root { --code-c: #9aa1ab }" });
    const sample = page.locator('[data-case="code"] li.c').first();
    const comment = () => sample.evaluate(el => getComputedStyle(el).color);
    assert.equal(await comment(), "rgb(154, 161, 171)");
    await page.locator('[data-case="code"] .code').evaluate(el => el.dataset.codeTheme = "light");
    assert.equal(await comment(), "rgb(86, 92, 100)");
    await page.evaluate(() => {
      document.querySelector('[data-case="code"] .code').removeAttribute("data-code-theme");
      document.documentElement.dataset.codeTheme = "light";
    });
    assert.equal(await comment(), "rgb(86, 92, 100)");
    const runs = await page.evaluate(measure);
    assert.ok(runs.length > 60);
    assert.deepEqual(runs.filter(r => r.ratio < AA), []);
  } finally { await close(); }
});

for (const template of templates) {
  for (const code of ["dark", "light"]) {
    test(`${template} · ${code}: every text run in code cards, gutters and bare blocks is ${AA}:1, in every accent slot`, async t => {
      const { page, close } = await open(template, code);
      try {
        assert.equal(await page.evaluate(() => document.documentElement.dataset.codeTheme), code);
        const bad = [];
        let count = 0, lowest = 99;
        for (const slot of SLOTS) {
          await setAccent(page, slot);
          const runs = await page.evaluate(measure);
          assert.ok(runs.length > 60, `measured ${runs.length} runs`);
          count = runs.length;
          lowest = Math.min(lowest, ...runs.map(r => r.ratio));
          bad.push(...runs.filter(r => r.ratio < AA).map(r => `${r.ratio.toFixed(2)}  [${slot}] ${r.what}`));
        }
        t.diagnostic(`${count} runs x ${SLOTS.length} accent slots, lowest ${lowest.toFixed(2)}:1`);
        assert.deepEqual(bad, [], `${template}/${code}: below ${AA}:1\n  ${bad.join("\n  ")}`);
      } finally { await close(); }
    });

    test(`${template} · ${code}: every token class paints with its own token colour`, async () => {
      const { page, close } = await open(template, code);
      try {
        const { out, seen } = await page.evaluate(wiring);
        for (const c of ["csharp-code", "csharp-diff", "hand-tokens"]) for (const cls of TOKENS) assert.ok(seen[`${c}/${cls}`] || seen[`${c}/hl ${cls}`], `the fixture has no .${cls} in the ${c} case`);
        for (const cls of TOKENS) assert.ok(seen[`hand-tokens/${cls}`] && seen[`hand-tokens/hl ${cls}`], `hand-tokens needs .${cls} on a plain and on a highlighted row`);
        assert.deepEqual(out, [], `${template}/${code}:\n  ${out.join("\n  ")}`);
      } finally { await close(); }
    });
  }
}

// No template at all (?theme=none): the card runs on the component defaults, with no palette slots defined, so the
// accent is unset unless the page sets one. Unset, then a spread of ordinary brand colours.
const BRAND_ACCENTS = ["", "#ff8500", "#5aa9ff", "#9c4dff", "#00d084", "#ff6a4d", "#ffc94a"];
for (const code of ["dark", "light"]) {
  test(`no template · ${code}: defaults are ${AA}:1, and every token class is wired`, async t => {
    const { page, close } = await open("none", code);
    try {
      assert.equal(await page.evaluate(() => document.getElementById("theme")), null, "no template stylesheet is loaded");
      const bad = [];
      let lowest = 99;
      for (const accent of BRAND_ACCENTS) {
        await setAccent(page, accent);
        const runs = await page.evaluate(measure);
        assert.ok(runs.length > 60, `measured ${runs.length} runs`);
        lowest = Math.min(lowest, ...runs.map(r => r.ratio));
        bad.push(...runs.filter(r => r.ratio < AA).map(r => `${r.ratio.toFixed(2)}  [accent ${accent || "unset"}] ${r.what}`));
      }
      t.diagnostic(`lowest ${lowest.toFixed(2)}:1`);
      assert.deepEqual(bad, [], `no template/${code}: below ${AA}:1\n  ${bad.join("\n  ")}`);
      const { out } = await page.evaluate(wiring);
      assert.deepEqual(out, [], `no template/${code}:\n  ${out.join("\n  ")}`);
    } finally { await close(); }
  });
}

test("a card that is light on its own gets the same light accents as one inside a light slide", async () => {
  for (const template of templates) {
    for (const code of ["dark", "light"]) {
      const { page, close } = await open(template, code);
      try {
        const got = await page.evaluate(() => {
          const pick = scope => {
            const s = c => getComputedStyle(c);
            const card = document.querySelector(`[data-case="${scope}"] .code`), diff = document.querySelector(`[data-case="${scope}"] .diff`);
            return { codeAccent: s(card).getPropertyValue("--code-accent").trim(), hl: s(card.querySelector("li.hl")).backgroundColor, diffAccent: s(diff).getPropertyValue("--diff-accent").trim(), hunk: diff.querySelector(".diff-hunk") && s(diff.querySelector(".diff-hunk")).backgroundColor };
          };
          return { ancestor: pick("light-ancestor"), card: pick("light-card") };
        });
        assert.deepEqual(got.card, got.ancestor, `${template}/${code}: card-local light differs from slide-level light`);
      } finally { await close(); }
    }
  }
});
