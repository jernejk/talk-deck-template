/* The deck side of a scene (docs/scenes.md): a step-driven animation page in an iframe that advances with the deck's
   Space and arrow keys. The figure says how many steps the scene has (data-steps); each becomes a hidden data-step on
   the slide, so the deck counts the presses even before the frame has loaded, and the scene's step is the number of
   those shown. The frame loads when its slide or the one before it opens. Until it says it is ready it gets no
   messages; then it opens on the step before the last press and plays that press, so an early Space is never lost. */
const TOKENS = ["--bg", "--panel", "--panel-2", "--ink", "--muted", "--rule", "--accent", "--on-accent", "--a0", "--a1", "--a2", "--a3", "--a4", "--a5", "--a6", "--ok", "--signal", "--sans", "--mono", "--display", "--radius", "--ease", "--title-weight"];
const state = new WeakMap();
let deckApi = null, listening = false;

const figures = root => root ? [...root.querySelectorAll(".scene")] : [];
const frameOf = fig => fig.querySelector("iframe.scene-frame");
const shown = fig => fig.querySelectorAll(".scene-step.is-shown").length;
const isReady = fig => state.get(frameOf(fig))?.ready === true;

function post(fig, { type, ...msg }) {
  const frame = frameOf(fig);
  if (frame?.contentWindow && isReady(fig)) frame.contentWindow.postMessage({ deckScene: type, ...msg }, "*");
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
  const frame = frameOf(fig);
  if (!frame || frame.getAttribute("src") || !frame.dataset.src) return;
  fig.dataset.state = "loading";
  frame.src = embedUrl(frame.dataset.src);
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
  const frame = [...document.querySelectorAll("iframe.scene-frame")].find(f => f.contentWindow === e.source);
  if (!frame) return;
  const fig = frame.closest(".scene"), slide = fig.closest(".slide");
  if (d.deckScene === "at") { fig.dataset.sceneAt = d.step; return; }
  if (d.deckScene !== "ready") return;
  state.set(frame, { ready: true });
  fig.dataset.state = "ready";
  const want = fig.querySelectorAll(".scene-step").length;
  if (d.steps !== want) console.error(`Scene ${frame.dataset.src} has ${d.steps} steps, but its figure gives it ${want}: set data-steps="${d.steps}" on the figure.`);
  const on = slide.classList.contains("is-active");
  theme(fig);
  post(fig, { type: "motion", reduced: deckApi?.reducedMotion() ?? false });
  post(fig, { type: "rest", on: document.documentElement.classList.contains("is-resting") });
  post(fig, { type: "active", on });
  // A press made while the frame was loading: open one step short, then play that press.
  const n = shown(fig);
  if (on && n > 0 && !deckApi?.reducedMotion()) {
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
  enter(slide) {
    figures(slide).forEach(fig => {
      load(fig);
      theme(fig);
      post(fig, { type: "active", on: true });
      sync(fig, true);
    });
    figures(nextSlide(slide)).forEach(load);
  },
  leave(slide) {
    figures(slide).forEach(fig => post(fig, { type: "active", on: false }));
  },
  step(els, slide) {
    figures(slide).filter(fig => touches(fig, els)).forEach(fig => sync(fig, false));
  },
  unstep(els, slide) {
    figures(slide).filter(fig => touches(fig, els)).forEach(fig => sync(fig, true));
  },
  rest(slide) { figures(slide).forEach(fig => post(fig, { type: "rest", on: true })); },
  wake(slide) { figures(slide).forEach(fig => post(fig, { type: "rest", on: false })); },
  motion(reduced) { figures(document).forEach(fig => post(fig, { type: "motion", reduced })); }
});
