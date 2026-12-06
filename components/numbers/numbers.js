// Numbers ledger. Elements with data-n="path.to.value" show that value from data/numbers.js
// (window.DECK_NUMBERS, the file:// safe mirror of data/numbers.json that `npm run numbers` writes).
// This file is also the one implementation the validator (tools/numbers.mjs) and its tests load, so
// the browser and the checks cannot disagree about a path, a placeholder or a format.
const NUMBERS = window.DECK_NUMBERS || {};
// Keys inside a value or a group that describe it rather than being values themselves.
const META = ["value", "source", "batch", "placeholder", "note", "sameAs"];
const GROUP_META = ["source", "batch", "placeholder", "note"];
const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
// A measurement is a leaf written as { "value": …, "source": …, "batch": … }.
const isMeasurement = v => isObject(v) && Object.hasOwn(v, "value");

// Looks a dotted path up. Arrays take their index as a step ("curve.before.2").
// source and batch come from the nearest object that sets them, the value's own first.
// A value is unmeasured when it, or anything above it, says "placeholder": true, or when it is null.
function resolve(data, path) {
  let node = data, tbd = !!(isObject(data) && data.placeholder === true), batch, source;
  const note = n => {
    if (!isObject(n)) return;
    if (typeof n.batch === "string") batch = n.batch;
    if (typeof n.source === "string") source = n.source;
    if (n.placeholder === true) tbd = true;
  };
  note(data);
  for (const key of String(path ?? "").split(".").filter(Boolean)) {
    if (isMeasurement(node) || node === null || typeof node !== "object" || !Object.hasOwn(node, key)) return { found: false, path };
    if (isObject(node) && META.includes(key) && key !== "value") return { found: false, path };
    node = node[key];
    note(node);
  }
  const leaf = isMeasurement(node);
  const value = leaf ? node.value : node;
  if (isObject(value) || Array.isArray(value)) return { found: true, group: true, path, node };
  return { found: true, group: false, path, node, value, tbd: tbd || value === null, batch, source, sameAs: leaf ? node.sameAs : undefined };
}

const GROUPS = /\B(?=(\d{3})+(?!\d))/g;
const sep = (n, digits = 0) => {
  const [whole, frac] = Math.abs(n).toFixed(digits).split(".");
  return (n < 0 && +Math.abs(n).toFixed(digits) !== 0 ? "−" : "") + whole.replace(GROUPS, ",") + (frac ? "." + frac : "");
};
const isNum = v => typeof v === "number" && Number.isFinite(v);
const dash = "–";

// Every format takes the value (and a second value or digits where it needs one) and returns text.
// Timings are stored in milliseconds, whatever they are shown in.
const FORMATS = {
  raw: v => (v === null || v === undefined ? dash : String(v)),
  int: v => (isNum(v) ? sep(v) : dash),
  decimal: (v, o = {}) => (isNum(v) ? sep(v, o.digits ?? 1) : dash),
  // 840 ms, 1,200 ms, and one decimal under 10 ms when there is one (1.5 ms, but 4 ms for 4.0).
  ms: v => {
    if (!isNum(v)) return dash;
    const tenth = Math.round(v * 10) / 10;
    return `${Math.abs(v) < 10 && tenth % 1 ? sep(tenth, 1) : sep(v)} ms`;
  },
  // The same value in seconds: 9,100 → 9.1 s.
  s: (v, o = {}) => (isNum(v) ? `${sep(v / 1000, o.digits ?? 1)} s` : dash),
  // Milliseconds under a second, seconds above it.
  duration: v => (!isNum(v) ? dash : Math.abs(v) < 1000 ? FORMATS.ms(v) : Math.abs(v) < 10000 ? FORMATS.s(v, { digits: 1 }) : FORMATS.s(v, { digits: 0 })),
  // The value is a fraction: 0.125 → 13%, or 12.5% with digits 1.
  percent: (v, o = {}) => (isNum(v) ? `${sep(v * 100, o.digits ?? 0)}%` : dash),
  // a ÷ b as ×4.2, or ×1,250 from ten up.
  ratio: (v, o = {}) => {
    if (!isNum(v) || !isNum(o.per) || !(v > 0) || !(o.per > 0)) return dash;
    const r = v / o.per;
    return `×${r >= 10 ? sep(r) : sep(r, o.digits ?? 1)}`;
  }
};
FORMATS.integer = FORMATS.int;
const NUMERIC = Object.keys(FORMATS).filter(f => f !== "raw");

function format(name, value, options) {
  const f = FORMATS[name || "raw"];
  return f ? f(value, options) : dash;
}

const optionsOf = (el, data) => {
  const digits = el.dataset.nDigits === undefined ? undefined : Number(el.dataset.nDigits);
  const per = el.dataset.nPer ? resolve(data, el.dataset.nPer) : null;
  return { digits, per: per?.found && !per.group ? per.value : undefined, perTbd: !!per?.tbd };
};

// A binding's path starts with a letter. The engine's own counters (data-n="46" on .wave, line numbers in .diff) are plain numbers and are left alone.
const isPath = v => /^[A-Za-z_]/.test(String(v ?? "").trim());

function fill(root) {
  const within = sel => [...(root.matches?.(sel) ? [root] : []), ...root.querySelectorAll(sel)];
  for (const el of within("[data-n]").filter(el => isPath(el.dataset.n))) {
    const r = resolve(NUMBERS, el.dataset.n);
    const o = optionsOf(el, NUMBERS);
    const tbd = r.found && !r.group && (r.tbd || o.perTbd);
    el.classList.toggle("is-tbd", tbd);
    el.classList.toggle("is-missing", !r.found || r.group);
    if (!r.found || r.group) { el.textContent = dash; console.warn(`data-n="${el.dataset.n}" resolves to nothing in data/numbers.json`); continue; }
    el.textContent = tbd ? (el.dataset.nTbd ?? "TBD") : format(el.dataset.nFormat, r.value, o);
  }
  // data-n-width="path" data-n-max="1000": --n-w is value / max, capped at 1, for a bar's width. is-over marks a capped bar.
  for (const el of within("[data-n-width]")) {
    const r = resolve(NUMBERS, el.dataset.nWidth), max = Number(el.dataset.nMax) || 1;
    const ok = r.found && !r.group && !r.tbd && isNum(r.value) && r.value > 0;
    el.classList.toggle("is-tbd", r.found && !!r.tbd);
    el.classList.toggle("is-over", ok && r.value / max > 1);
    el.style.setProperty("--n-w", ok ? Math.min(r.value / max, 1).toFixed(4) : "0");
  }
  // data-n-hide-tbd="path": hidden until that value is measured.
  for (const el of within("[data-n-hide-tbd]")) {
    const r = resolve(NUMBERS, el.dataset.nHideTbd);
    el.hidden = !r.found || !!r.tbd;
  }
}

window.DeckNumbers = { data: NUMBERS, resolve, format, formats: Object.keys(FORMATS), numericFormats: NUMERIC, fill, isPath, META, GROUP_META, isMeasurement };

Deck.use({
  name: "numbers",
  init(slide) { fill(slide); }
});
