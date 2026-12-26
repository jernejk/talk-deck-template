/* The deck side of a scene (docs/scenes.md): a step-driven animation page in an iframe that advances with the deck's
   Space and arrow keys. The figure says how many steps the scene has (data-steps); each becomes a hidden data-step on
   the slide, so the deck counts the presses even before the frame has loaded, and the scene's step is the number of
   those shown. The frame loads when its slide or the one before it opens. Until it says it is ready it gets no
   messages; then it opens on the deck's step, settled. Only when the last thing that happened was a forward press on
   the open slide does it open one step short and play that press, so an early Space is never lost, and entering a
   slide backwards never plays its last step.

   A frame that doesn't say it is ready in time (a missing file, a redirect, a page without scene-frame.js) fails: the
   figure shows a fallback with a Retry button, logs an error, and its steps not yet shown leave the slide, so Space
   moves on instead of stepping through a scene nobody can see, in either direction. They come back only once the frame
   says it is ready (late, or after a Retry), and then only those after the presenter's last reveal. */
const TOKENS = ["--bg", "--panel", "--panel-2", "--ink", "--muted", "--rule", "--accent", "--on-accent", "--a0", "--a1", "--a2", "--a3", "--a4", "--a5", "--a6", "--ok", "--signal", "--sans", "--mono", "--display", "--radius", "--ease", "--title-weight"];
// How long a frame has to say it is ready: in all (data-timeout on the figure, ms), and once its page has loaded.
const TIMEOUT = 10000, GRACE = 1500;
// Per figure: url and origin (what was loaded, and where its messages must come from), ready (the frame said so),
// failed, pending (a forward press the frame hasn't seen yet) and the timers.
const state = new WeakMap();
let deckApi = null, listening = false;

const figures = root => root ? [...root.querySelectorAll(".scene")] : [];
const frameOf = fig => fig.querySelector("iframe.scene-frame");
const markers = fig => [...fig.querySelectorAll(".scene-step")];
const shown = fig => fig.querySelectorAll(".scene-step.is-shown").length;
const info = fig => { let s = state.get(fig); if (!s) state.set(fig, s = {}); return s; };
const isReady = fig => info(fig).ready === true;
// With the whole deck, or behind the standby slide that B put in front.
const resting = fig => document.documentElement.classList.contains("is-resting") || Boolean(fig.closest(".is-behind"));
// A picture of the slide in the presenter window (backstage) never moves.
const reduced = fig => fig.ownerDocument !== document || (deckApi?.reducedMotion() ?? false);

/* Messages count only from the frame's own window and from the origin the deck loaded: over http(s), a scene that
   redirects to another origin is refused. A file:// deck and a single-file deck (data: scenes) have opaque origins,
   which browsers report as "null" (Safari: "file://"), so those are the only origins accepted there. */
function originOf(url) {
  const u = new URL(url, location.href);
  return u.protocol === "file:" || u.protocol === "data:" ? null : u.origin;
}
const trusted = (s, origin) => s.url !== undefined && (s.origin === null ? origin === "null" || origin === "file://" : origin === s.origin);

function post(fig, { type, ...msg }) {
  const to = frameOf(fig)?.contentWindow, s = info(fig), view = fig.ownerDocument.defaultView;
  if (!to || !s.ready) return;
  // A scene listens only to the window it sits in, so in a picture of the slide that window has to be the sender.
  const send = view === window ? (to, ...rest) => to.postMessage(...rest) : view.sceneSend ??= view.Function("to", "...rest", "to.postMessage(...rest)");
  send(to, { deckScene: type, ...msg }, s.origin ?? "*");
}

function theme(fig) {
  const cs = getComputedStyle(fig), tokens = {};
  for (const k of TOKENS) { const v = cs.getPropertyValue(k).trim(); if (v) tokens[k] = v; }
  post(fig, { type: "theme", tokens, scheme: getComputedStyle(document.documentElement).colorScheme || "normal" });
}

/* The embed marker goes in the fragment, not the query: npm run inline turns the scene into a base64 data: URL, where a
   query would corrupt the page, but a fragment is kept apart from the data. A fragment the author wrote stays first. */
const embedUrl = src => src.includes("#") ? `${src}&embed` : `${src}#embed`;

function load(fig) {
  const frame = frameOf(fig), s = info(fig);
  if (!frame || frame.getAttribute("src") || !frame.dataset.src) return;
  const url = embedUrl(frame.dataset.src);
  Object.assign(s, { url, origin: originOf(url), ready: false, failed: false });
  fig.dataset.state = "loading";
  const ms = Math.max(1000, parseInt(fig.dataset.timeout, 10) || TIMEOUT);
  s.timer = setTimeout(() => fail(fig, `it said nothing for ${ms / 1000} s`), ms);
  frame.addEventListener("load", () => {
    clearTimeout(s.grace);
    s.grace = setTimeout(() => fail(fig, "its page loaded but never said it was ready: a missing file, a redirect to another origin, or no scene-frame.js"), GRACE);
  });
  frame.src = url;
}

/* Steps not shown leave the slide, so Space moves on. Shown ones stay, so the deck's count of shown steps holds; each
   leaves as soon as it is no longer shown (a step back, or the slide entered from before). The deck's shown steps are
   always the first ones, so taking away a step not shown never changes which those are. */
function dropUnseen(fig) {
  markers(fig).forEach(m => {
    if (m.classList.contains("is-shown") || !m.hasAttribute("data-step")) return;
    m.dataset.stepOff = m.dataset.step;
    m.removeAttribute("data-step");
  });
}

function fail(fig, why) {
  const s = info(fig);
  if (s.ready || s.failed) return;
  clearTimeout(s.timer); clearTimeout(s.grace);
  s.failed = true;
  // Off until the frame says it is ready: after a late handshake, or a Retry that works.
  s.stepsOff = true;
  s.pending = false;
  fig.dataset.state = "failed";
  console.error(`Scene ${frameOf(fig)?.dataset.src} did not load: ${why}.`);
  dropUnseen(fig);
  if (fig.querySelector(".scene-fail")) return;
  const box = document.createElement("div");
  box.className = "scene-fail";
  box.setAttribute("role", "status");
  box.innerHTML = `<p>This scene didn’t load.</p><button type="button" class="scene-retry">Retry</button>`;
  box.querySelector("button").addEventListener("click", e => { e.stopPropagation(); retry(fig); });
  frameOf(fig).after(box);
}

/* Once the frame is ready, the steps a failure took off the slide come back, and every reveal the presenter has made
   stays. On the open slide, a step that comes back before the last one shown (the presenter has moved past it, say to a
   caption after the scene) counts as passed; the ones after it are the scene's steps still to come. */
function restore(fig) {
  const back = markers(fig).filter(m => m.dataset.stepOff !== undefined);
  if (!back.length) return;
  const slide = fig.closest(".slide"), open = slide?.classList.contains("is-active") && window.Deck?.stepGroups;
  const was = open ? Number(slide.dataset.shown) || 0 : 0;
  const last = was ? Deck.stepGroups(slide)[was - 1]?.[0] : null;
  back.forEach(m => { m.dataset.step = m.dataset.stepOff; delete m.dataset.stepOff; });
  if (!open) return;
  const groups = Deck.stepGroups(slide), n = last ? groups.findIndex(g => g.includes(last)) + 1 : 0;
  slide.dataset.shown = n;
  groups.forEach((g, i) => g.forEach(el => {
    el.classList.toggle("is-shown", i < n);
    el.inert = i >= n;
    el.setAttribute("aria-hidden", String(i >= n));
  }));
}

// A fresh frame element, so the browser loads the page again even when only the fragment would match. The steps stay
// off the slide until the new frame says it is ready.
function retry(fig) {
  const s = info(fig), old = frameOf(fig);
  clearTimeout(s.timer); clearTimeout(s.grace);
  fig.querySelector(".scene-fail")?.remove();
  const fresh = old.cloneNode(false);
  fresh.removeAttribute("src");
  old.replaceWith(fresh);
  state.set(fig, { stepsOff: s.stepsOff });
  load(fig);
}

const sync = (fig, instant) => post(fig, { type: "step", step: shown(fig), instant });

function nextSlide(slide) {
  const all = deckApi?.slides() || [];
  for (let i = all.indexOf(slide) + 1; i < all.length; i++) if (!all[i].classList.contains("is-excluded")) return all[i];
  return null;
}

function onMessage(e) {
  const d = e.data;
  if (!d || typeof d !== "object" || typeof d.deckScene !== "string") return;
  const frame = [...e.currentTarget.document.querySelectorAll("iframe.scene-frame")].find(f => f.contentWindow === e.source);
  if (!frame) return;
  const fig = frame.closest(".scene"), slide = fig.closest(".slide"), s = info(fig);
  if (!trusted(s, e.origin)) return;
  if (d.deckScene === "at") { fig.dataset.sceneAt = d.step; return; }
  if (d.deckScene !== "ready") return;
  clearTimeout(s.timer); clearTimeout(s.grace);
  // A frame that was slow rather than missing, or a Retry that worked: take it back.
  fig.querySelector(".scene-fail")?.remove();
  if (s.stepsOff) restore(fig);
  s.ready = true;
  s.failed = s.stepsOff = false;
  fig.dataset.state = "ready";
  const want = markers(fig).length;
  if (d.steps !== want) console.error(`Scene ${frame.dataset.src} has ${d.steps} steps, but its figure gives it ${want}: set data-steps="${d.steps}" on the figure.`);
  const on = slide.classList.contains("is-active");
  theme(fig);
  post(fig, { type: "motion", reduced: reduced(fig) });
  post(fig, { type: "rest", on: resting(fig) });
  post(fig, { type: "active", on });
  // A forward press made while the frame was loading: open one step short, then play that press.
  const n = shown(fig), play = on && s.pending && n > 0 && !reduced(fig);
  s.pending = false;
  if (play) {
    post(fig, { type: "step", step: n - 1, instant: true });
    post(fig, { type: "step", step: n, instant: false });
  } else sync(fig, true);
}

function setup(fig) {
  if (fig.querySelector(".scene-step")) return;
  const n = Math.max(0, parseInt(fig.dataset.steps, 10) || 0);
  for (let i = 0; i < n; i++) {
    const marker = document.createElement("i");
    marker.className = "scene-step";
    marker.dataset.step = "";
    marker.setAttribute("aria-hidden", "true");
    fig.append(marker);
  }
}

const touches = (fig, els) => els.some(el => fig.contains(el) || el.contains(fig));

Deck.use({
  name: "scene",
  init(slide, deck) {
    deckApi = deck;
    figures(slide).forEach(setup);
    if (!listening && figures(slide).length) { listening = true; addEventListener("message", onMessage); }
  },
  // Entering, a frame gets the whole state again: one preloaded from the slide before may have become ready while the
  // deck rested, or before Reduce motion changed, and must not stay paused.
  enter(slide) {
    figures(slide).forEach(fig => {
      info(fig).pending = false;
      // Entered from before, a failed scene's steps are all unshown again: they leave.
      if (info(fig).stepsOff) dropUnseen(fig);
      load(fig);
      theme(fig);
      post(fig, { type: "motion", reduced: reduced(fig) });
      post(fig, { type: "rest", on: resting(fig) });
      post(fig, { type: "active", on: true });
      sync(fig, true);
    });
    figures(nextSlide(slide)).forEach(load);
  },
  // The copy's own window hears its scene. It loads once, then only follows the steps. Paper can't wait for a frame.
  still(slide) {
    if (slide.ownerDocument === document) return;
    slide.ownerDocument.defaultView.addEventListener("message", onMessage);
    figures(slide).forEach(fig => { load(fig); sync(fig, true); });
  },
  leave(slide) {
    figures(slide).forEach(fig => { info(fig).pending = false; post(fig, { type: "active", on: false }); });
  },
  step(els, slide) {
    figures(slide).filter(fig => touches(fig, els)).forEach(fig => {
      if (isReady(fig)) sync(fig, false);
      else if (!info(fig).failed) info(fig).pending = true;
    });
  },
  unstep(els, slide) {
    figures(slide).filter(fig => touches(fig, els)).forEach(fig => {
      info(fig).pending = false;
      // A step back on a failed scene: the step just hidden leaves, so the next Space doesn't land on it again.
      if (info(fig).stepsOff) dropUnseen(fig);
      sync(fig, true);
    });
  },
  // Rest and wake reach every loaded frame, not only the open slide's, so a preloaded neighbour never keeps resting.
  rest() { figures(document).forEach(fig => post(fig, { type: "rest", on: true })); },
  wake() { figures(document).forEach(fig => post(fig, { type: "rest", on: resting(fig) })); },
  motion(reduced) { figures(document).forEach(fig => post(fig, { type: "motion", reduced })); }
});
