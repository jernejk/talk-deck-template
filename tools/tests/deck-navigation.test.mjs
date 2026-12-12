import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const deckSource = readFileSync(resolve(ROOT, "core/deck.js"), "utf8");

function camelToKebab(str) {
  return str.replace(/[A-Z]/g, m => "-" + m.toLowerCase());
}

function createDeckEnv({ slides, config = {}, hash = "", search = "" }) {
  const stats = {
    slideClassOps: 0,
    slideInertWrites: 0,
    slideAriaHiddenWrites: 0,
    docQueryCalls: 0,
    arrayScanSteps: 0
  };
  const resetStats = () => {
    for (const k of Object.keys(stats)) stats[k] = 0;
  };
  const focusEvents = [];
  const hashHistory = [];
  let idleCallback = null;

  class FakeClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _sync(val) {
      this._set = new Set(String(val || "").trim().split(/\s+/).filter(Boolean));
    }
    add(...tokens) {
      if (this._el._isSlide && tokens.includes("is-active")) stats.slideClassOps++;
      for (const t of tokens) this._set.add(t);
    }
    remove(...tokens) {
      if (this._el._isSlide && tokens.includes("is-active")) stats.slideClassOps++;
      for (const t of tokens) this._set.delete(t);
    }
    toggle(token, force) {
      if (this._el._isSlide && token === "is-active") stats.slideClassOps++;
      const on = force === undefined ? !this._set.has(token) : Boolean(force);
      if (on) this._set.add(token);
      else this._set.delete(token);
      return on;
    }
    contains(token) { return this._set.has(token); }
    toString() { return [...this._set].join(" "); }
  }

  class FakeStyle {
    constructor() {
      this._props = new Map();
      this.width = "";
      this.color = "";
    }
    setProperty(k, v) { this._props.set(k, String(v)); }
    getPropertyValue(k) { return this._props.get(k) || ""; }
  }

  function matchSimple(el, sel, scope) {
    sel = sel.trim();
    if (!sel) return false;
    if (sel === "*") return true;
    let s = sel;
    const nots = [];
    s = s.replace(/:not\(([^)]+)\)/g, (_, inner) => { nots.push(inner); return ""; });
    for (const inner of nots) if (matchSimple(el, inner, scope)) return false;
    if (s.startsWith(":scope")) return el === scope;
    const attrs = [];
    s = s.replace(/\[([^\]=]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g, (_, name, v1, v2, v3) => {
      attrs.push([name.trim(), v1 ?? v2 ?? v3]);
      return "";
    });
    for (const [name, val] of attrs) {
      if (!el.hasAttribute(name)) return false;
      if (val !== undefined && el.getAttribute(name) !== val) return false;
    }
    const idMatch = s.match(/#([\w-]+)/);
    if (idMatch) {
      if (el.id !== idMatch[1]) return false;
      s = s.replace(/#[\w-]+/, "");
    }
    const classes = [];
    s = s.replace(/\.([\w-]+)/g, (_, c) => { classes.push(c); return ""; });
    for (const c of classes) if (!el.classList.contains(c)) return false;
    const tag = s.trim();
    if (tag && el.tagName.toLowerCase() !== tag.toLowerCase()) return false;
    return true;
  }

  function matchSingle(el, selector, scope) {
    const raw = selector.trim();
    if (raw.startsWith(":scope > ")) {
      return el.parentElement === scope && matchSimple(el, raw.slice(":scope > ".length), scope);
    }
    const parts = raw.split(/\s+/).filter(Boolean);
    if (!matchSimple(el, parts[parts.length - 1], scope)) return false;
    let cur = el.parentElement;
    for (let i = parts.length - 2; i >= 0; i--) {
      while (cur && !matchSimple(cur, parts[i], scope)) cur = cur.parentElement;
      if (!cur) return false;
      cur = cur.parentElement;
    }
    return true;
  }

  function matchesSelector(el, selector, scope) {
    return selector.split(",").some(part => matchSingle(el, part, scope));
  }

  function parseHtml(html, doc) {
    const root = new FakeElement("div", doc);
    const stack = [root];
    const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
    const voidTags = new Set(["meta", "link", "img", "br", "hr", "input"]);
    let m;
    while ((m = tokenRe.exec(html))) {
      if (m[1]) {
        if (stack.length > 1) stack.pop();
      } else if (m[2]) {
        const tag = m[2].toLowerCase();
        const attrStr = m[3] || "";
        const el = new FakeElement(tag, doc);
        const attrRe = /([a-zA-Z0-9:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
        let am;
        while ((am = attrRe.exec(attrStr))) {
          el.setAttribute(am[1], am[2] ?? am[3] ?? am[4] ?? "");
        }
        stack[stack.length - 1].appendChild(el);
        if (!voidTags.has(tag) && !attrStr.trim().endsWith("/")) stack.push(el);
      } else if (m[4]) {
        stack[stack.length - 1]._text += m[4];
      }
    }
    return [...root.children];
  }

  class FakeElement {
    constructor(tag, doc) {
      this.tagName = tag.toUpperCase();
      this._doc = doc;
      this._attrs = new Map();
      this.classList = new FakeClassList(this);
      this.style = new FakeStyle();
      this.children = [];
      this.parentElement = null;
      this._listeners = new Map();
      this._inert = false;
      this.hidden = false;
      this.disabled = false;
      this.tabIndex = 0;
      this._value = "";
      this._text = "";
      this._innerHTML = "";
      this._isSlide = false;
      this.dataset = new Proxy({}, {
        get: (_, prop) => {
          const attr = "data-" + camelToKebab(String(prop));
          return this._attrs.has(attr) ? this._attrs.get(attr) : undefined;
        },
        set: (_, prop, val) => {
          this._attrs.set("data-" + camelToKebab(String(prop)), String(val));
          return true;
        },
        deleteProperty: (_, prop) => {
          this._attrs.delete("data-" + camelToKebab(String(prop)));
          return true;
        },
        has: (_, prop) => this._attrs.has("data-" + camelToKebab(String(prop)))
      });
    }
    get value() { return this._value; }
    set value(v) { this._value = String(v ?? ""); }
    get id() { return this._attrs.get("id") || ""; }
    set id(v) {
      const old = this._attrs.get("id");
      if (old && this._doc._byId.get(old) === this) this._doc._byId.delete(old);
      this._attrs.set("id", String(v));
      if (v) this._doc._byId.set(String(v), this);
    }
    get className() { return this.classList.toString(); }
    set className(v) {
      this.classList._sync(v);
      this._isSlide = this.tagName === "SECTION" && this.classList.contains("slide");
    }
    get inert() { return this._inert; }
    set inert(v) {
      const next = Boolean(v);
      if (this._isSlide) stats.slideInertWrites++;
      this._inert = next;
      // Mirrors browser behavior: making a focused subtree inert blurs activeElement.
      if (next && this.contains(this._doc.activeElement)) this._doc.activeElement = this._doc.body;
    }
    get isConnected() {
      for (let p = this; p; p = p.parentElement) if (p === this._doc.documentElement) return true;
      return false;
    }
    get textContent() {
      if (!this.children.length) return this._text;
      return this._text + this.children.map(c => c.textContent).join("");
    }
    set textContent(v) {
      this.children.length = 0;
      this._text = String(v ?? "");
    }
    get innerHTML() {
      if (this._innerHTML) return this._innerHTML;
      if (!this.children.length) return this._text;
      return this._text + this.children.map(c => `<${c.tagName.toLowerCase()}>${c.innerHTML}</${c.tagName.toLowerCase()}>`).join("");
    }
    set innerHTML(html) {
      this._innerHTML = String(html);
      this.children.length = 0;
      this._text = "";
      for (const c of parseHtml(String(html), this._doc)) this.appendChild(c);
    }
    setAttribute(name, value) {
      if (this._isSlide && name === "aria-hidden") stats.slideAriaHiddenWrites++;
      if (name === "id") { this.id = value; return; }
      if (name === "class") { this.className = value; return; }
      if (name === "hidden") this.hidden = true;
      this._attrs.set(name, String(value));
    }
    getAttribute(name) {
      if (name === "class") return this.className;
      return this._attrs.has(name) ? this._attrs.get(name) : null;
    }
    hasAttribute(name) {
      if (name === "hidden") return this.hidden || this._attrs.has("hidden");
      return this._attrs.has(name);
    }
    removeAttribute(name) {
      if (name === "hidden") this.hidden = false;
      this._attrs.delete(name);
    }
    appendChild(child) {
      if (child.parentElement) child.remove();
      child.parentElement = this;
      this.children.push(child);
      if (child.id) this._doc._byId.set(child.id, child);
      return child;
    }
    append(...nodes) {
      for (const n of nodes) {
        if (typeof n === "string") this._text += n;
        else if (n) this.appendChild(n);
      }
    }
    insertBefore(node, ref) {
      if (node.parentElement) node.remove();
      node.parentElement = this;
      const i = ref ? this.children.indexOf(ref) : -1;
      if (i < 0) this.children.push(node);
      else this.children.splice(i, 0, node);
      return node;
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentElement = null;
      this.children.length = 0;
      this._text = "";
      this.append(...nodes);
    }
    remove() {
      if (!this.parentElement) return;
      const siblings = this.parentElement.children;
      const i = siblings.indexOf(this);
      if (i >= 0) siblings.splice(i, 1);
      this.parentElement = null;
    }
    insertAdjacentHTML(pos, html) {
      const nodes = parseHtml(html, this._doc);
      if (pos === "afterbegin") {
        for (let i = nodes.length - 1; i >= 0; i--) this.insertBefore(nodes[i], this.children[0] || null);
      } else if (pos === "beforeend") {
        for (const n of nodes) this.appendChild(n);
      }
    }
    matches(sel) { return matchesSelector(this, sel, this); }
    closest(sel) {
      for (let cur = this; cur; cur = cur.parentElement) if (matchesSelector(cur, sel, cur)) return cur;
      return null;
    }
    contains(other) {
      for (let cur = other; cur; cur = cur.parentElement) if (cur === this) return true;
      return false;
    }
    _walk(fn) {
      for (const child of this.children) {
        if (fn(child) === false) return false;
        if (child._walk(fn) === false) return false;
      }
      return true;
    }
    querySelector(sel) {
      let found = null;
      this._walk(el => { if (matchesSelector(el, sel, this)) { found = el; return false; } });
      return found;
    }
    querySelectorAll(sel) {
      const out = [];
      this._walk(el => { if (matchesSelector(el, sel, this)) out.push(el); });
      return out;
    }
    focus(opts) {
      focusEvents.push({ id: this.id, inert: this.inert, opts });
      if (!this.inert) this._doc.activeElement = this;
    }
    getBoundingClientRect() { return { top: 0, bottom: 48, left: 0, right: 200, width: 200, height: 48 }; }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    dispatch(type, event = {}) {
      for (const fn of this._listeners.get(type) || []) fn({ target: this, preventDefault() {}, ...event });
    }
    showModal() { this.setAttribute("open", ""); }
    close() {
      this.removeAttribute("open");
      this.dispatch("close");
    }
  }

  const doc = {
    _byId: new Map(),
    title: config.title || "Test Deck",
    readyState: "loading",
    styleSheets: [],
    visibilityState: "visible",
    fullscreenElement: null,
    fullscreenEnabled: false,
    _listeners: new Map(),
    createElement(tag) { return new FakeElement(tag, doc); },
    getElementById(id) { return doc._byId.get(id) || null; },
    addEventListener(type, fn) {
      if (!doc._listeners.has(type)) doc._listeners.set(type, []);
      doc._listeners.get(type).push(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of doc._listeners.get(type) || []) fn({ target: doc.body, preventDefault() {}, ...event });
    },
    querySelector(sel) {
      stats.docQueryCalls++;
      const simpleId = /^#([\w-]+)$/.exec(sel.trim());
      if (simpleId) return doc._byId.get(simpleId[1]) || null;
      let found = null;
      doc.documentElement._walk(el => { if (matchesSelector(el, sel, doc.documentElement)) { found = el; return false; } });
      return found;
    },
    querySelectorAll(sel) {
      stats.docQueryCalls++;
      const out = [];
      doc.documentElement._walk(el => { if (matchesSelector(el, sel, doc.documentElement)) out.push(el); });
      return out;
    }
  };
  doc.documentElement = new FakeElement("html", doc);
  doc.head = new FakeElement("head", doc);
  doc.body = new FakeElement("body", doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.activeElement = doc.body;

  const cfgScript = doc.createElement("script");
  cfgScript.id = "deck-config";
  cfgScript.textContent = JSON.stringify({
    title: "Test Deck",
    brand: "Test",
    sections: { Intro: 1, Main: 2, Wrap: 3 },
    ...config
  });
  doc.head.appendChild(cfgScript);

  for (const s of slides) {
    const el = doc.createElement("section");
    el.className = s.className || "slide";
    el.id = s.id;
    if (s.title !== undefined) el.dataset.title = s.title;
    if (s.section !== undefined) el.dataset.section = s.section;
    if (s.hidden) el.setAttribute("data-hidden", "");
    if (s.chromeOff !== undefined) el.setAttribute("data-chrome-off", s.chromeOff);
    if (s.html) el.innerHTML = s.html;
    doc.body.appendChild(el);
  }

  let now = 1000;
  const winListeners = new Map();
  const location = { search, hash, href: `https://example.test/index.html${search}${hash}` };
  const sandbox = {
    document: doc,
    location,
    history: {
      replaceState(_s, _t, url) {
        location.hash = url;
        hashHistory.push(url);
      }
    },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => "", color: "rgb(0, 0, 0)", overflowX: "visible" }),
    navigator: { standalone: false },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    Date: Object.assign(function() {}, { now: () => now }),
    URL,
    URLSearchParams,
    console,
    setTimeout: () => 0,
    clearTimeout() {},
    setInterval: fn => { idleCallback = fn; return 1; },
    clearInterval() {},
    requestAnimationFrame: () => 0,
    queueMicrotask: fn => fn(),
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    Option: function(text, value) {
      const el = doc.createElement("option");
      el.textContent = text;
      el.value = String(value);
      return el;
    },
    Element: FakeElement,
    HTMLVideoElement: class {},
    Image: class {}
  };
  sandbox.window = sandbox;
  sandbox.window.top = sandbox;
  sandbox.window.parent = sandbox;

  const ctx = vm.createContext(sandbox);
  vm.runInContext(`
    const _origIndexOf = Array.prototype.indexOf;
    Array.prototype.indexOf = function(item, from) {
      const idx = _origIndexOf.call(this, item, from);
      if (item && item._isSlide) __countScan(idx >= 0 ? idx + 1 : this.length);
      return idx;
    };
    Array.prototype.includes = function(item, from) {
      const idx = _origIndexOf.call(this, item, from);
      if (item && item._isSlide) __countScan(idx >= 0 ? idx + 1 : this.length);
      return idx >= 0;
    };
  `, ctx);
  ctx.__countScan = n => { stats.arrayScanSteps += n; };

  vm.runInContext(deckSource, ctx, { filename: "core/deck.js" });
  return {
    Deck: ctx.window.Deck,
    doc,
    location,
    stats,
    resetStats,
    focusEvents,
    hashHistory,
    start() { doc.readyState = "complete"; doc.dispatch("DOMContentLoaded"); },
    press(key, extra = {}) { doc.dispatch("keydown", { key, ...extra }); },
    triggerHash(nextHash) {
      location.hash = nextHash;
      for (const fn of winListeners.get("hashchange") || []) fn();
    },
    advanceClock(ms) { now += ms; idleCallback?.(); }
  };
}

function assertOnlyActive(allSlides, expectedId) {
  for (const s of allSlides) {
    const on = s.id === expectedId;
    assert.equal(s.classList.contains("is-active"), on, `${s.id} is-active`);
    assert.equal(s.inert, !on, `${s.id} inert`);
    assert.equal(s.getAttribute("aria-hidden"), String(!on), `${s.id} aria-hidden`);
  }
}

test("slide navigation is O(1) in slide count for DOM mutations, queries and lookups", () => {
  const slides = Array.from({ length: 60 }, (_, i) => ({
    id: `s${i + 1}`,
    title: `Slide ${i + 1}`,
    section: i < 20 ? "Intro" : i < 40 ? "Main" : "Wrap",
    // Pre-mark a non-entry slide active in HTML to ensure decorate() normalizes it.
    className: i === 5 ? "slide is-active" : "slide",
    hidden: i === 10 || i === 30,
    html: `<p data-step>Step 1</p><aside class="notes"><p>Note ${i + 1}</p></aside>`
  }));
  const env = createDeckEnv({ slides, config: { disableEndArrows: true, idle: 0 } });
  env.start();
  const all = env.doc.body.children.filter(c => c._isSlide);
  assertOnlyActive(all, "s1");

  // Single step within slide: 0 slide-activation writes, 0 doc queries, 0 slide array scans.
  env.resetStats();
  env.Deck.next();
  assert.equal(env.stats.slideClassOps + env.stats.slideInertWrites + env.stats.slideAriaHiddenWrites, 0);
  assert.equal(env.stats.docQueryCalls, 0);
  assert.equal(env.stats.arrayScanSteps, 0);

  // Slide transition via next(): only before (s1) and active (s2) are mutated (6 writes total).
  env.resetStats();
  env.Deck.next();
  assertOnlyActive(all, "s2");
  assert.equal(env.stats.slideClassOps, 2);
  assert.equal(env.stats.slideInertWrites, 2);
  assert.equal(env.stats.slideAriaHiddenWrites, 2);
  assert.equal(env.stats.docQueryCalls, 0);
  assert.equal(env.stats.arrayScanSteps, 0);

  // Jump via goTo() to slide 50: still only 2 slides mutated, 0 doc queries, 0 array scans.
  env.resetStats();
  env.Deck.goTo(env.doc.getElementById("s50"));
  assertOnlyActive(all, "s50");
  assert.equal(env.stats.slideClassOps, 2);
  assert.equal(env.stats.slideInertWrites, 2);
  assert.equal(env.stats.slideAriaHiddenWrites, 2);
  assert.equal(env.stats.docQueryCalls, 0);
  assert.equal(env.stats.arrayScanSteps, 0);

  // Re-showing the already-active slide performs 0 slide-activation DOM mutations.
  env.resetStats();
  env.Deck.goTo(env.doc.getElementById("s50"));
  assertOnlyActive(all, "s50");
  assert.equal(env.stats.slideClassOps + env.stats.slideInertWrites + env.stats.slideAriaHiddenWrites, 0);
  assert.equal(env.stats.docQueryCalls, 0);
  assert.equal(env.stats.arrayScanSteps, 0);

  // Toggling extras on/off while staying on a main slide uses O(N) Map build (0 linear array scans, 0 slide activation writes).
  env.resetStats();
  env.press("h");
  assertOnlyActive(all, "s50");
  assert.equal(env.stats.slideClassOps + env.stats.slideInertWrites + env.stats.slideAriaHiddenWrites, 0);
  assert.equal(env.stats.arrayScanSteps, 0);
});

test("steps, step-hide, chrome-off, disableEndArrows and End key on active slide", () => {
  const slides = [
    {
      id: "first",
      title: "First",
      section: "Intro",
      chromeOff: "late",
      html: [
        '<p id="intro-copy" data-step-hide="pair">Intro</p>',
        '<span id="a" data-step="pair">A</span>',
        '<span id="b" data-step="pair">B</span>',
        '<span id="c" data-step="late">C</span>'
      ].join("")
    },
    {
      id: "last",
      title: "Last",
      section: "Wrap",
      html: '<p id="x" data-step>X</p><p id="y" data-step>Y</p>'
    }
  ];
  const env = createDeckEnv({ slides, config: { disableEndArrows: true, idle: 0 } });
  const events = [];
  env.Deck.use({
    step(els, slide) { events.push(["step", slide.id, Array.from(els, e => e.id)]); },
    unstep(els, slide) { events.push(["unstep", slide.id, Array.from(els, e => e.id)]); },
    enter(slide) { events.push(["enter", slide.id]); },
    leave(slide) { events.push(["leave", slide.id]); }
  });
  env.start();

  const nav = env.doc.body.children.find(c => c.classList.contains("deck-nav"));
  const prevBtn = nav.querySelector('[data-action="prev"]');
  const nextBtn = nav.querySelector('[data-action="next"]');
  const first = env.doc.getElementById("first");
  const introCopy = env.doc.getElementById("intro-copy");

  assert.equal(prevBtn.disabled, true);
  assert.equal(nextBtn.disabled, false);
  assert.equal(introCopy.classList.contains("is-step-hidden"), false);
  assert.equal(first.classList.contains("is-chrome-off"), false);

  env.Deck.next();
  assert.equal(prevBtn.disabled, false);
  assert.equal(introCopy.classList.contains("is-step-hidden"), true);
  assert.equal(introCopy.inert, true);
  assert.equal(env.doc.getElementById("a").classList.contains("is-shown"), true);
  assert.equal(env.doc.getElementById("b").classList.contains("is-shown"), true);

  env.Deck.next();
  assert.equal(first.classList.contains("is-chrome-off"), true);

  env.Deck.next();
  assert.equal(env.Deck.current().id, "last");
  assert.equal(nextBtn.disabled, false);

  // End key on already-active last slide reveals all remaining steps and disables next arrow.
  env.press("End");
  assert.equal(env.doc.getElementById("x").classList.contains("is-shown"), true);
  assert.equal(env.doc.getElementById("y").classList.contains("is-shown"), true);
  assert.equal(nextBtn.disabled, true);

  // Stepping back from start of last returns to first at end state.
  env.Deck.prev();
  env.Deck.prev();
  env.Deck.prev();
  assert.equal(env.Deck.current().id, "first");
  assert.equal(first.classList.contains("is-chrome-off"), true);
  assert.equal(env.doc.getElementById("c").classList.contains("is-shown"), true);

  assert.deepEqual(events.slice(0, 6), [
    ["enter", "first"],
    ["step", "first", ["a", "b"]],
    ["step", "first", ["c"]],
    ["leave", "first"],
    ["enter", "last"],
    ["step", "last", ["x"]]
  ]);
});

test("extras toggle, picker sync, picker none, notes, and focus restoration", () => {
  const slides = [
    { id: "s1", title: "One", section: "Intro", html: '<button id="inside">Focus me</button><aside class="notes"><p>Note 1</p></aside>' },
    { id: "extra", title: "Bonus", section: "Intro", hidden: true, html: '<aside class="notes"><p>Bonus note</p></aside>' },
    { id: "close", title: "Close", section: "Wrap", html: "" }
  ];
  const env = createDeckEnv({ slides, config: { idle: 0 } });
  env.start();
  const all = env.doc.body.children.filter(c => c._isSlide);

  // Focus an element inside s1, then navigate to close via C: focus moves to close after close.inert becomes false.
  env.doc.activeElement = env.doc.getElementById("inside");
  env.press("c");
  assertOnlyActive(all, "close");
  assert.equal(env.doc.activeElement.id, "close");
  assert.equal(env.focusEvents[0].id, "close");
  assert.equal(env.focusEvents[0].inert, false);
  assert.equal(env.doc.getElementById("notes-body").innerHTML, "<p>No notes for this slide.</p>");

  // Jumping to an extra enables extras and activates it.
  env.Deck.goTo(env.doc.getElementById("extra"));
  assertOnlyActive(all, "extra");
  assert.equal(env.doc.getElementById("badge").hidden, false);
  assert.equal(env.doc.getElementById("notes-body").innerHTML, "<p>Bonus note</p>");

  // Pressing H while on an extra turns extras off, deactivates the extra, and activates fallback visible slide.
  env.resetStats();
  env.press("h");
  assert.equal(env.doc.getElementById("badge").hidden, true);
  assertOnlyActive(all, "close");
  assert.equal(env.stats.slideClassOps, 2);
  assert.equal(env.stats.slideInertWrites, 2);
  assert.equal(env.stats.slideAriaHiddenWrites, 2);

  // Picker stays synced with active slide's deck.all index and visible count.
  const picker = env.doc.querySelector(".nav-picker");
  assert.equal(picker.querySelector("select").value, "2");
  assert.equal(picker.querySelector("b").textContent, "2");
  assert.equal(picker.querySelector(".picker-count span").textContent, " / 2");

  // Hashchange navigates without duplicating replaceState and keeps single active slide.
  const hashesBefore = env.hashHistory.length;
  env.triggerHash("#s1");
  assertOnlyActive(all, "s1");
  assert.equal(env.hashHistory.length, hashesBefore);

  // picker: "none" works without errors.
  const noPicker = createDeckEnv({ slides, config: { picker: "none", idle: 0 } });
  noPicker.start();
  assert.equal(noPicker.doc.querySelector(".nav-picker"), null);
  noPicker.Deck.next();
  assert.equal(noPicker.Deck.current().id, "close");
});

test("re-entrant goTo from leave, enter, step and wake keeps exactly one active slide", () => {
  for (const mode of ["leave", "enter", "step", "wake"]) {
    const slides = [
      { id: "a", title: "A", section: "Intro", html: '<p data-step>Step A</p>' },
      { id: "b", title: "B", section: "Main", html: "" },
      { id: "c", title: "C", section: "Wrap", html: "" },
      { id: "y", title: "Y", section: "Wrap", hidden: true, html: "" }
    ];
    const env = createDeckEnv({ slides, config: { idle: 1 } });
    env.Deck.use({
      leave(slide, deck) { if (mode === "leave" && slide.id === "a") deck.goTo(env.doc.getElementById("c")); },
      enter(slide, deck) { if (mode === "enter" && slide.id === "b") deck.goTo(env.doc.getElementById("c")); },
      step(_els, slide, deck) { if (mode === "step" && slide.id === "a") deck.goTo(env.doc.getElementById("c")); },
      wake(slide, deck) { if (mode === "wake" && slide.id === "a") deck.goTo(env.doc.getElementById("y")); }
    });
    env.start();
    const all = env.doc.body.children.filter(c => c._isSlide);
    assertOnlyActive(all, "a");

    if (mode === "wake") {
      env.advanceClock(5000);
      env.Deck.goTo(env.doc.getElementById("b"));
      assert.equal(env.Deck.current().id, "y");
      assert.equal(env.location.hash, "#y");
      assertOnlyActive(all, "y");
    } else if (mode === "step") {
      env.Deck.show(0, { stepMode: "end" });
      assert.equal(env.Deck.current().id, "c");
      assert.equal(env.location.hash, "#c");
      assertOnlyActive(all, "c");
    } else {
      env.Deck.goTo(env.doc.getElementById("b"));
      assert.equal(env.Deck.current().id, "c");
      assert.equal(env.location.hash, "#c");
      assertOnlyActive(all, "c");
    }
  }
});
