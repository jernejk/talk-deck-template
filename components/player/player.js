const parse = v => {
  if (v == null || String(v).trim() === "") return null;
  const parts = String(v).trim().split(":");
  const n = parts.reduce((t, p) => t * 60 + parseFloat(p), 0);
  return Number.isFinite(n) ? n : null;
};
const fmt = (s, round = Math.floor) => {
  s = Math.max(0, round(s));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const el = (tag, cls, attrs = {}) => Object.assign(document.createElement(tag), { className: cls }, attrs);
const button = (cls, label) => el("button", cls, { type: "button", ariaLabel: label });
const swallow = e => { if (e.name !== "AbortError" && e.name !== "NotAllowedError") console.error(`Video didn't start: ${e.message}`); };
const players = new WeakMap();
const visible = new WeakSet();
// The clip can be a step itself: the stage and its controls around it follow the same reveal, also when a fold opens by hand.
function showStage(clip, shown) {
  clip.parentElement.inert = !shown;
  clip.parentElement.style.visibility = shown ? "" : "hidden";
}

function buildVideo(fig, slide) {
  const v = fig.querySelector("video");
  const stage = el("div", "player-stage");
  v.before(stage);
  stage.append(v);
  v.controls = false;
  // iOS Safari leaves the poster unpainted until playback, so paint it behind the video too.
  if (v.poster) v.style.setProperty("--poster", `url("${v.poster}")`);

  const start = parse(fig.dataset.start) ?? 0;
  const endAttr = parse(fig.dataset.end);
  const endAt = () => Math.min(endAttr ?? Infinity, Number.isFinite(v.duration) ? v.duration : Infinity);
  const span = () => Number.isFinite(endAt()) ? Math.max(0, endAt() - start) : 0;

  const big = button("player-big", "Play");
  const toggle = button("player-toggle", "Play");
  const seek = el("input", "player-seek", { type: "range", min: "0", max: "0", step: "0.01", value: "0", ariaLabel: "Seek" });
  const time = el("span", "player-time", { textContent: "0:00 / 0:00" });
  const mute = button("player-mute", "Mute");
  stage.append(big, el("div", "player-bar"));
  stage.lastChild.append(toggle, seek, time, mute);

  let started = false;
  let seekOnMetadata = false;
  let scrubPointer = null;
  let raf = 0;

  function paint() {
    const total = span();
    const done = Math.min(Math.max(v.currentTime - start, 0), total);
    const ended = v.paused && started && v.currentTime >= endAt() - 0.05;
    fig.classList.toggle("is-fresh", !started);
    fig.classList.toggle("is-playing", !v.paused);
    fig.classList.toggle("is-ended", ended);
    fig.classList.toggle("is-muted", v.muted);
    toggle.ariaLabel = v.paused ? "Play" : "Pause";
    mute.ariaPressed = String(v.muted);
    time.textContent = `${fmt(done)} / ${fmt(total, Math.round)}`;
    if (scrubPointer !== null) return;
    seek.max = String(total);
    seek.value = String(done);
    seek.style.setProperty("--p", total ? `${done / total * 100}%` : "0%");
    seek.ariaValueText = time.textContent;
  }

  function finish() {
    v.pause();
    v.currentTime = endAt();
    paint();
  }

  // The clip end is checked every frame; the controls only need repainting a few times a second.
  let painted = -Infinity;
  function tick(now = performance.now()) {
    raf = 0;
    if (!v.paused && v.currentTime >= endAt() - 0.02) finish();
    else if (now - painted >= 200) { painted = now; paint(); }
    if (!v.paused) raf = requestAnimationFrame(tick);
  }

  function play() {
    if (stage.inert || !slide.classList.contains("is-active")) return;
    if (v.readyState < 1) seekOnMetadata = true;
    if (v.currentTime >= endAt() - 0.05 || v.currentTime < start - 0.05) v.currentTime = start;
    v.play().catch(swallow);
  }

  function clearScrub() {
    scrubPointer = null;
    removeEventListener("pointerup", finishScrub, true);
    removeEventListener("pointercancel", finishScrub, true);
  }

  function finishScrub(event) {
    if (event.pointerId !== scrubPointer) return;
    clearScrub();
    paint();
    if (event.type === "pointerup" && slide.classList.contains("is-active")) slide.focus({ preventScroll: true });
  }

  const api = {
    play,
    pause() { clearScrub(); v.pause(); paint(); },
    reset() {
      clearScrub();
      v.pause();
      started = false;
      seekOnMetadata = v.readyState < 1;
      v.currentTime = start;
      paint();
    }
  };
  players.set(fig, api);

  v.addEventListener("play", () => {
    if (stage.inert || !slide.classList.contains("is-active")) return v.pause();
    started = true;
    if (!raf) raf = requestAnimationFrame(tick);
    paint();
  });
  ["pause", "ended", "seeked", "volumechange", "durationchange"].forEach(t => v.addEventListener(t, paint));
  v.addEventListener("loadedmetadata", () => {
    if (!started || seekOnMetadata) v.currentTime = start;
    seekOnMetadata = false;
    paint();
  });
  v.addEventListener("ended", finish);
  v.addEventListener("click", () => v.paused ? play() : v.pause());
  big.addEventListener("click", play);
  toggle.addEventListener("click", () => v.paused ? play() : v.pause());
  mute.addEventListener("click", () => { v.muted = !v.muted; });
  seek.addEventListener("input", () => { v.currentTime = start + Number(seek.value); paint(); });
  seek.addEventListener("pointerdown", event => {
    if (scrubPointer !== null || event.button !== 0) return;
    scrubPointer = event.pointerId;
    addEventListener("pointerup", finishScrub, true);
    addEventListener("pointercancel", finishScrub, true);
  });
  paint();
}

function buildYouTube(fig, slide) {
  const id = fig.dataset.youtube;
  const start = Math.floor(parse(fig.dataset.start) ?? 0);
  const stage = fig.querySelector(".player-stage");
  const note = fig.querySelector(".player-note");
  const link = fig.querySelector(".player-link");
  const watch = `https://www.youtube.com/watch?v=${encodeURIComponent(id)}&t=${start}s`;
  const web = () => /^https?:$/.test(location.protocol);
  const embeddable = () => web() && navigator.onLine;
  if (link) link.href = watch;

  function sync() {
    if (!note) return;
    note.textContent = !web() ? "Opens in a new tab: YouTube won’t embed a file opened from disk."
      : !navigator.onLine ? "Offline: this will open YouTube in a new tab." : "";
    note.hidden = !note.textContent;
  }

  function restore() {
    stage.querySelector("iframe")?.remove();
    fig.classList.remove("is-embedded");
  }

  function play() {
    if (!embeddable()) { window.open(watch, "_blank", "noopener"); return; }
    if (stage.querySelector("iframe")) return;
    const frame = el("iframe", "", {
      src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&start=${start}&rel=0&enablejsapi=1`,
      title: fig.querySelector(".player-meta b")?.textContent || "YouTube video player",
      allow: "autoplay; encrypted-media; picture-in-picture; fullscreen",
      allowFullscreen: true,
      referrerPolicy: "strict-origin-when-cross-origin"
    });
    stage.append(frame);
    fig.classList.add("is-embedded");
  }

  fig.querySelector(".player-big")?.addEventListener("click", play);
  addEventListener("online", sync);
  addEventListener("offline", sync);
  sync();
  players.set(fig, { play, pause: restore, reset: restore });
}

Deck.use({
  name: "player",
  init(slide) {
    slide.querySelectorAll(".player").forEach(fig => {
      if (fig.dataset.youtube) buildYouTube(fig, slide);
      else if (fig.querySelector("video")) buildVideo(fig, slide);
      fig.addEventListener("click", e => {
        if (e.detail > 0 && e.target.closest("button, a, video")) slide.focus({ preventScroll: true });
      });
    });
  },
  enter(slide) {
    slide.querySelectorAll(".player").forEach(fig => players.get(fig)?.reset());
  },
  media(slide, deck) {
    slide.querySelectorAll(".player").forEach(fig => {
      const p = players.get(fig), clip = fig.querySelector("video"), shown = deck.mediaVisible(clip || fig);
      if (clip) showStage(clip, shown);
      if (!shown) {
        if (visible.delete(fig)) p?.pause();
        return;
      }
      if (visible.has(fig)) return;
      visible.add(fig);
      if (fig.hasAttribute("data-autoplay") && !fig.dataset.youtube && !deck.reducedMotion()) p?.play();
    });
  },
  // On paper and in the presenter window's pictures.
  still(slide) {
    slide.querySelectorAll(".player-stage > video").forEach(clip => showStage(clip, !clip.closest("[data-step]:not(.is-shown), .is-step-hidden")));
  },
  // The deck pauses its own videos when B makes the screen black. YouTube has to be asked.
  blank(slide, on) {
    if (on) slide.querySelectorAll(".player[data-youtube] iframe").forEach(frame => frame.contentWindow.postMessage('{"event":"command","func":"pauseVideo"}', "https://www.youtube-nocookie.com"));
  },
  leave(slide) {
    slide.querySelectorAll(".player").forEach(fig => {
      visible.delete(fig);
      players.get(fig)?.reset();
    });
  }
});
