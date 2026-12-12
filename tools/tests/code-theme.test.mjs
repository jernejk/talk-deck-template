// The code theme: both token sets are complete, the switch's precedence, and what it does to the address bar.
// Contrast is not modelled here: code-contrast.test.mjs measures the computed colours in a browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { USED_BY } from "../lib.mjs";

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

const declarations = block => Object.fromEntries([...block.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)].map(m => [m[1], m[2].trim()]));
const css = read("components/codetheme/codetheme.css");
const dark = declarations(css.match(/:where\(:root\)\s*\{([^}]*)\}/)[1]);
const light = declarations(css.match(/:root\[data-code-theme="light"\][^{]*\{([^}]*)\}/)[1]);
const NEEDED = ["bg", "ink", "muted", "border", "k", "s", "f", "n", "t", "add", "del"];

test("both token sets define every token", () => {
  for (const [name, set] of [["dark", dark], ["light", light]]) for (const n of NEEDED) assert.ok(set[`--code-${n}`], `${name} set is missing --code-${n}`);
});

test("changed palette QA includes hand-coloured code, diff and highlight blocks without a language", () => {
  const uses = USED_BY.codetheme;
  for (const block of ['<figure class="code">', "<figure class='sample diff tight'>", '<pre class="hl-on">', '<body data-lang="ts">']) {
    assert.match(block, uses);
  }
  assert.match(read("examples/workshop/index.html"), uses);
  assert.doesNotMatch('<figure class="code-sample"><code>plain</code></figure>', uses);
});

// ---- the switch: precedence, saving and the address -----------------------------------------------------------------
/** A fake frame: its own location, history and (optionally) a Deck, so a page can sit inside it.
    `hosting` is what Deck.isHosting() answers: true only while the deck shows a frame at a fixed resolution. */
function frame(href, { deck = false, hosting = deck } = {}) {
  const replaced = [];
  const f = { location: new URL(href), history: { state: null, replaceState: (_s, _t, url) => replaced.push(String(url)) }, replaced };
  if (deck) f.Deck = { isHosting: () => hosting };
  return f;
}

function page({ path = "/", search = "", saved, config, parent, top, store = new Map() } = {}) {
  if (saved) store.set("deck-code:" + path, saved);
  const dataset = {};
  const own = frame(`https://deck.test${path}${search}`);
  const ctx = {
    URLSearchParams, URL,
    location: own.location,
    history: own.history,
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    document: {
      documentElement: { dataset },
      getElementById: id => id === "deck-config" && config !== undefined ? { textContent: JSON.stringify(config) } : null
    }
  };
  ctx.window = ctx;
  ctx.window.parent = parent ?? ctx;
  ctx.window.top = top ?? parent ?? ctx;
  vm.createContext(ctx);
  vm.runInContext(read("core/theme.js"), ctx);
  return { ctx, dataset, store, calls: { replace: own.replaced }, api: ctx.DeckCodeTheme };
}

test("precedence: URL, then the saved choice, then the config, then dark", () => {
  assert.equal(page().dataset.codeTheme, "dark", "nothing set");
  assert.equal(page({ config: { codeTheme: "light" } }).dataset.codeTheme, "light", "config");
  assert.equal(page({ config: { codeTheme: "light" }, saved: "dark" }).dataset.codeTheme, "dark", "saved beats config");
  assert.equal(page({ config: { codeTheme: "dark" }, saved: "dark", search: "?code=light" }).dataset.codeTheme, "light", "URL beats saved and config");
  assert.equal(page({ saved: "light", search: "?code=dark" }).dataset.codeTheme, "dark", "URL can go back to dark");
  assert.equal(page({ search: "?code=purple", saved: "light" }).dataset.codeTheme, "light", "an unknown URL value is ignored");
  assert.equal(page({ saved: "nonsense", config: { codeTheme: "light" } }).dataset.codeTheme, "light", "an unknown saved value is ignored");
});

test("deck.js applies the config default after reading the config", () => {
  const p = page();
  assert.equal(p.dataset.codeTheme, "dark");
  p.api.apply("light");
  assert.equal(p.dataset.codeTheme, "light");
  const q = page({ saved: "dark" });
  q.api.apply("light");
  assert.equal(q.dataset.codeTheme, "dark", "a saved choice still wins");
});

test("set(): changes <html>, remembers the choice and drops ?code= from the address", () => {
  const p = page({ search: "?code=light&x=1" });
  assert.equal(p.api.set("dark"), "dark");
  assert.equal(p.dataset.codeTheme, "dark");
  assert.equal(p.store.get("deck-code:/"), "dark");
  assert.ok(p.calls.replace.length > 0 && p.calls.replace.every(u => u === "https://deck.test/?x=1"), p.calls.replace.join());
  const q = page({ search: "?topic=one%20idea#demo" });
  q.api.set("light");
  assert.deepEqual(q.calls.replace, [], "leave unrelated query parameters alone");
});

test("a projector choice follows the deck through theme and resolution changes without affecting other talks", () => {
  const { api, store } = page({ path: "/first/" });
  api.set("light");
  assert.equal(page({ path: "/first/", search: "?theme=paper&framed=1", store }).dataset.codeTheme, "light");
  assert.equal(page({ path: "/another/", store }).dataset.codeTheme, "dark");
});

test("set() inside a frame leaves an unrelated parent page's address alone", () => {
  // a same-origin page that embeds the deck (a docs page, a dashboard) with a ?code= of its own
  const host = frame("https://deck.test/host.html?code=light&tab=2", { deck: false });
  const p = page({ search: "?code=light", parent: host, top: host });
  p.api.set("dark");
  assert.deepEqual(host.replaced, [], `the host's address was rewritten: ${host.replaced.join()}`);
  assert.deepEqual(p.calls.replace, ["https://deck.test/"], "the deck's own address is still cleaned");
  // framed=1 on the deck's own address does not make any parent the wrapper unless it is a deck too
  const framedBy = frame("https://deck.test/host.html?code=light", { deck: false });
  const q = page({ search: "?framed=1&code=light", parent: framedBy, top: framedBy });
  q.api.set("dark");
  assert.deepEqual(framedBy.replaced, [], "a parent without a Deck is not the resolution wrapper");
});

test("set() in a framed child leaves an unrelated deck's address alone, even when that deck wraps frames of its own", () => {
  // another deck (a different document on the same origin) that has ?res= and ?code= of its own and is hosting a frame
  const other = frame("https://deck.test/other-talk/?res=1920x1080&code=light", { deck: true });
  const p = page({ search: "?framed=1&res=1920x1080&code=light", parent: other, top: other });
  p.api.set("dark");
  assert.deepEqual(other.replaced, [], `an unrelated deck's address was rewritten: ${other.replaced.join()}`);
  assert.deepEqual(p.calls.replace, ["https://deck.test/?framed=1&res=1920x1080"], "the child's own address is still cleaned");
  // the same document, but not hosting a frame (it merely embeds a copy of itself): not a wrapper either
  const idle = frame("https://deck.test/?code=light", { deck: true, hosting: false });
  const q = page({ search: "?framed=1&code=light", parent: idle, top: idle });
  q.api.set("dark");
  assert.deepEqual(idle.replaced, [], "a deck that is not hosting a frame is not a wrapper");
  // another origin is never ours, whatever it claims
  const foreign = frame("https://elsewhere.test/?res=1920x1080&code=light", { deck: true });
  const r = page({ search: "?framed=1&code=light", parent: foreign, top: foreign });
  r.api.set("dark");
  assert.deepEqual(foreign.replaced, []);
});

test("set() inside the resolution wrapper's frame cleans the wrapper's ?code= as well", () => {
  const wrapper = frame("https://deck.test/?res=1920x1080&code=light", { deck: true });
  const p = page({ search: "?framed=1&res=1920x1080&code=light", parent: wrapper, top: wrapper });
  p.api.set("dark");
  assert.deepEqual(wrapper.replaced, ["https://deck.test/?res=1920x1080"]);
  assert.deepEqual(p.calls.replace, ["https://deck.test/?framed=1&res=1920x1080"]);
  // a top page above the wrapper is never touched
  const outer = frame("https://deck.test/outer.html?code=light");
  const nested = page({ search: "?framed=1&code=light", parent: wrapper, top: outer });
  nested.api.set("dark");
  assert.deepEqual(outer.replaced, [], "only the wrapper (the direct parent) is cleaned, never the top page");
});

test("a failed storage write keeps the theme in the deck and wrapper URLs on reload", () => {
  const wrapper = frame("https://deck.test/?res=16x9&code=light#demo", { deck: true });
  const config = { codeTheme: "light" };
  const p = page({ search: "?framed=1&code=light#demo", config, parent: wrapper });
  p.ctx.localStorage.setItem = () => { throw new Error("blocked"); };
  p.api.set("dark");
  assert.deepEqual(p.calls.replace, ["https://deck.test/?framed=1&code=dark#demo"]);
  assert.deepEqual(wrapper.replaced, ["https://deck.test/?res=16x9&code=dark#demo"]);
  assert.equal(page({ search: new URL(wrapper.replaced[0]).search, config }).dataset.codeTheme, "dark");
});

test("storage that throws never breaks the page", () => {
  const p = page();
  p.ctx.localStorage = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  assert.equal(p.api.apply(), "dark");
  assert.equal(p.api.set("light"), "light");
  assert.deepEqual(p.calls.replace, ["https://deck.test/?code=light"]);
});

test("wiring: the component is in the bundle, the toggle is in Options, and docs name the switch", () => {
  assert.match(read("components/components.css"), /codetheme\/codetheme\.css/);
  assert.match(read("components/codetheme/codetheme.js"), /Light code/);
  for (const file of ["AGENTS.md", "README.md", "docs/components.md", "docs/styles.md"]) assert.match(read(file), /codeTheme|\?code=|data-code-theme/, file);
});

test("docs: what stays as it was (Paper, .cli), the migration note and the standalone CSS", () => {
  for (const file of ["README.md", "docs/styles.md"]) {
    const text = read(file);
    assert.match(text, /Paper switches to the shared light (palette|set)/, `${file}: Paper`);
    assert.match(text, /`\.cli`[^.]*pale in Paper/, `${file}: .cli`);
    assert.doesNotMatch(text, /Paper keeps (its|their)[^.]*in both settings|pale defaults\*{0,2} in both settings|\.cli[^.]*stays (a )?dark/, `${file}: the old, wrong claims`);
    assert.match(text, /Migrating/, `${file}: migration note`);
    assert.match(text, /Community[\s\S]{0,40}Terminal[\s\S]{0,500}--code-k/, `${file}: Community and Terminal override guidance`);
  }
  const components = read("docs/components.md");
  assert.match(components, /codetheme\.css` and `highlight\.css/, "standalone page needs both stylesheets");
  for (const file of ["docs/components.md", "docs/agent-index.md", "components/codetheme/codetheme.css"]) assert.doesNotMatch(read(file), /Paper keeps its pale|\.cli[^.]*is a drawn terminal and stays dark/, `${file}: the old, wrong claims`);
  assert.match(components, /Paper switches to the shared light/, "components.md: Paper");
  assert.match(components, /DeckHighlight\.html\([^)]*\)[^|]*`\.hl-on`/, "standalone html() output needs an .hl-on wrapper");
  assert.match(components, /<pre class="hl-on">/, "the .hl-on wrapper has a tiny example");
});
