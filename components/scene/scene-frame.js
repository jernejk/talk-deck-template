/* Scene runtime: the page side of the `scene` component (docs/scenes.md). A scene is an HTML page with a fixed-size
   #stage, shown on a slide in an iframe and stepped by the deck's Space and arrow keys. Copy this file next to the
   scene and load it before the scene's own script:

     <div id="stage" data-steps="3" data-width="1600" data-height="800"> … </div>
     <script src="scene-frame.js"></script>
     <script>Scene.define({ render(step, s) { … }, play(step, s) { … } });</script>

   Steps run 0…steps. render(step) draws the held frame of a step from the step number alone, so jumping to step N
   gives the same frame as stepping there. play(step) is optional: it runs only for one step forward with motion on,
   starts from the held frame of step − 1 (drawn just before) and must end on render(step)'s frame. Timers, frames and
   animations started through s.after(), s.loop() and s.animate() are cancelled whenever the step changes, the slide is
   left or the deck rests, and the held frame is drawn again. Without render() the stage's data-step and at-N classes
   (at-1 … at-step) are enough for a CSS-only scene.

   Embedded (#embed in the fragment, which the deck adds; a fragment, so it also works when npm run inline has turned the
   page into a data: URL), the deck owns the keys and posts { deckScene: "step" | "active" | "motion" | "rest" | "theme" }
   messages; only the parent window is listened to. Opened on its own, the page steps with Space, →, PageDown and a
   click (← and PageUp back, Home, End), shows a step counter, and takes ?step=N and ?still (no motion, no counter: a
   preview switch for people; npm run stills shoots the embedded page with reduced motion instead). */
(() => {
  const stage = document.getElementById("stage");
  if (!stage) { console.error("scene-frame.js: the page has no #stage element."); return; }
  const q = new URLSearchParams(location.search);
  const root = document.documentElement;
  const embedded = new URLSearchParams(location.hash.slice(1)).has("embed") && window.parent !== window;
  const still = q.has("still");
  const W = Number(stage.dataset.width) || 1920, H = Number(stage.dataset.height) || 1080;
  const osReduce = matchMedia("(prefers-reduced-motion: reduce)");
  let deckReduced = false;
  const reduced = () => still || deckReduced || osReduce.matches;
  const whole = v => {
    const n = typeof v === "number" ? v : typeof v === "string" && /^\s*\d+\s*$/.test(v) ? Number(v) : NaN;
    return Number.isInteger(n) && n >= 0 ? n : null;
  };

  /* iOS Safari's text autosizing inflates text inside frames on an iPad: a scene is laid out to the pixel, so text keeps
     its CSS size. .scene-snap draws a held frame with no transition; is-still and is-paused stop motion. */
  const css = document.createElement("style");
  css.textContent = `html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
html,body{margin:0;height:100%;overflow:hidden}
#stage{position:absolute;left:50%;top:50%;width:${W}px;height:${H}px;overflow:hidden;transform:translate(-50%,-50%) scale(var(--k,1));transform-origin:center}
html.is-embedded,html.is-embedded body{background:transparent}
.scene-snap,.scene-snap *,.scene-snap *::before,.scene-snap *::after{transition:none!important;animation:none!important}
html.is-still *,html.is-still *::before,html.is-still *::after{transition:none!important;animation-duration:.001s!important;animation-delay:0s!important;animation-iteration-count:1!important}
html.is-paused *,html.is-paused *::before,html.is-paused *::after{animation-play-state:paused!important}
.scene-counter{position:fixed;right:12px;bottom:10px;z-index:9;padding:4px 10px;border-radius:999px;background:rgba(0,0,0,.6);color:#fff;font:600 13px/1.4 system-ui,sans-serif;pointer-events:none}`;
  document.head.prepend(css);
  root.classList.toggle("is-embedded", embedded);
  const fit = () => stage.style.setProperty("--k", Math.min(innerWidth / W, innerHeight / H));
  addEventListener("resize", fit);
  fit();

  const max = whole(stage.dataset.steps) ?? 0;
  let def = {}, step = -1, active = !embedded, resting = false, defined = false;

  /* Motion the runtime can cancel. busy counts what is still running, so QA can tell a settled frame. A finished
     animation with fill "forwards" or "both" still holds its last keyframe, so it is kept in `filled` and cancelled with
     the rest: a jump draws the held frame, never an effect left over from the step before. */
  const timers = new Set(), loops = new Set(), anims = new Set(), filled = new Set();
  function cancel() {
    timers.forEach(clearTimeout); timers.clear();
    loops.forEach(l => cancelAnimationFrame(l.id)); loops.clear();
    [...anims, ...filled].forEach(a => { try { a.cancel(); } catch {} }); anims.clear(); filled.clear();
  }
  const holds = a => { try { return /^(forwards|both)$/.test(a.effect?.getComputedTiming().fill); } catch { return false; } };
  const api = {
    get step() { return step; },
    get steps() { return max; },
    get reduced() { return reduced(); },
    get active() { return active; },
    get embedded() { return embedded; },
    get busy() { return timers.size + loops.size + anims.size; },
    stage,
    define,
    go: (n, opts = {}) => go(n, opts.instant === true),
    settle,
    // Calls fn after ms, unless the step changes first.
    after(ms, fn) { const id = setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); return id; },
    // Calls fn(elapsed ms, 0…1 progress) every frame for ms (or until fn returns false when ms is omitted).
    loop(fn, ms) {
      const l = { id: 0 }, t0 = performance.now();
      const tick = now => {
        const t = now - t0, p = ms ? Math.min(1, t / ms) : 0;
        if (fn(t, p) === false || (ms && p >= 1)) { loops.delete(l); return; }
        l.id = requestAnimationFrame(tick);
      };
      l.id = requestAnimationFrame(tick);
      loops.add(l);
      return l;
    },
    // el.animate() that is cancelled with the step (filled effects too). Resolves true when it ran to the end and false
    // when it was cancelled, so an awaiting play() can stop instead of carrying on; never rejects.
    animate(el, keyframes, options) {
      const a = el.animate(keyframes, options);
      anims.add(a);
      return a.finished.then(() => {
        if (!anims.delete(a)) return false;
        if (holds(a)) filled.add(a);
        return true;
      }, () => { anims.delete(a); return false; });
    },
    // A value from window.SCENE_DATA by dotted path ("trips.perRow"), or the fallback.
    data(path, fallback) {
      const v = String(path).split(".").reduce((o, k) => o == null ? undefined : o[k], window.SCENE_DATA);
      return v === undefined ? fallback : v;
    },
    // Fills every [data-n="path"] under root with that value; data-fmt adds a unit: "ms", "x" (×) or "pct" (%).
    fill(rootEl = document) {
      rootEl.querySelectorAll("[data-n]").forEach(el => {
        const v = api.data(el.dataset.n);
        if (v === undefined) { el.textContent = "?"; console.warn(`scene: no value for data-n="${el.dataset.n}" in window.SCENE_DATA`); return; }
        const n = typeof v === "number" ? v.toLocaleString("en") : String(v);
        el.textContent = { ms: `${n} ms`, x: `${n}×`, pct: `${n}%` }[el.dataset.fmt] ?? n;
      });
    }
  };
  window.Scene = api;

  function mark(n) {
    stage.dataset.step = n;
    for (let i = 1; i <= max; i++) stage.classList.toggle(`at-${i}`, i <= n);
  }
  function paint(n) { mark(n); def.render?.(n, api); }
  function snap(n) {
    stage.classList.add("scene-snap");
    try { paint(n); } finally { void stage.offsetWidth; stage.classList.remove("scene-snap"); }
  }
  function go(to, instant) {
    let n = whole(to);
    if (n === null) return;
    n = Math.min(max, n);
    const prev = step;
    if (n === prev && !instant) return;
    cancel();
    step = n;
    if (!instant && !reduced() && active && !resting && prev >= 0 && n === prev + 1) {
      snap(prev);
      if (def.play) { mark(n); def.play(n, api); }
      else paint(n);
    } else snap(n);
    counter();
    if (embedded) parent.postMessage({ deckScene: "at", step: n }, "*");
  }
  function settle() { cancel(); if (step >= 0) snap(step); }

  function define(d = {}) {
    if (defined) return console.error("scene: Scene.define() was called twice.");
    defined = true;
    def = d;
    api.fill();
    d.init?.(api);
    if (step >= 0) snap(step);
  }

  let chip = null;
  function counter() {
    if (embedded || still) return;
    chip ||= document.body.appendChild(Object.assign(document.createElement("div"), { className: "scene-counter" }));
    chip.textContent = `Step ${step} / ${max}`;
  }

  root.classList.toggle("is-still", reduced());
  osReduce.addEventListener?.("change", () => { root.classList.toggle("is-still", reduced()); if (reduced()) settle(); });

  if (!embedded) {
    addEventListener("keydown", e => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if ([" ", "ArrowRight", "PageDown"].includes(e.key)) { e.preventDefault(); go(step + 1, false); }
      else if (["ArrowLeft", "PageUp"].includes(e.key)) { e.preventDefault(); go(Math.max(0, step - 1), true); }
      else if (e.key === "Home") { e.preventDefault(); go(0, true); }
      else if (e.key === "End") { e.preventDefault(); go(max, true); }
    });
    addEventListener("click", () => go(step + 1, false));
  } else {
    addEventListener("message", e => {
      if (e.source !== parent || !e.data || typeof e.data !== "object") return;
      const d = e.data;
      if (d.deckScene === "step") go(d.step, d.instant === true);
      else if (d.deckScene === "active") {
        active = d.on === true;
        root.classList.toggle("is-paused", !active || resting);
        if (!active) settle();
      } else if (d.deckScene === "rest") {
        resting = d.on === true;
        root.classList.toggle("is-paused", !active || resting);
        if (resting) settle();
      } else if (d.deckScene === "motion") {
        deckReduced = d.reduced === true;
        root.classList.toggle("is-still", reduced());
        if (reduced()) settle();
      } else if (d.deckScene === "theme" && d.tokens && typeof d.tokens === "object") {
        for (const [k, v] of Object.entries(d.tokens)) if (/^--[\w-]+$/.test(k) && typeof v === "string") root.style.setProperty(k, v);
        if (typeof d.scheme === "string") root.style.colorScheme = d.scheme;
      }
    });
  }

  // The scene's own script runs after this file; start once it has had the chance to call Scene.define().
  const start = () => {
    go(embedded ? 0 : whole(q.get("step")) ?? 0, true);
    if (embedded) parent.postMessage({ deckScene: "ready", steps: max }, "*");
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else queueMicrotask(start);
})();
