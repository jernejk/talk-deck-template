(() => {
  const CONFIG = JSON.parse(document.getElementById("deck-config")?.textContent || "{}");
  const DECK_TITLE = CONFIG.title || document.title;
  window.DeckCodeTheme?.apply(CONFIG.codeTheme); // ?code= and the saved choice win over "codeTheme"; slides stay hidden until start()
  const plugins = [];
  const deck = { all: [], visible: [], index: 0, active: null, over: null, standby: null, showExtras: false, started: false };
  const allIndex = new Map();
  const visibleIndex = new Map();
  const ui = {};
  const slots = new Map(Object.entries(CONFIG.sections || {}));
  let autoSlot = 0;
  const RESERVED_KEYS = "hfnogcr";
  const query = new URLSearchParams(location.search);
  // "text": "room" sizes the slides for the back row. ?text=room tries it on any deck, ?text=off shows the deck without.
  if ((query.get("text") || CONFIG.text) === "room") document.documentElement.dataset.text = "room";
  const framed = query.get("framed") === "1";
  const parseSize = r => {
    const px = /^(\d{3,4})x(\d{3,4})$/.exec(r || ""), ratio = /^(\d{1,2}):(\d{1,2})$/.exec(r || "");
    if (px) return [+px[1], +px[2]];
    if (ratio) return [1920, Math.round(1920 * ratio[2] / ratio[1])];
    return null;
  };
  const sizeKey = size => size ? `${size[0]}x${size[1]}` : "auto";
  // Phones that scan a QR get the native layout; the projector preview is for desks.
  const touchOnly = matchMedia("(any-pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches;
  const defaultSize = sizeKey(touchOnly ? null : parseSize(CONFIG.resolution));
  const previewSize = parseSize(query.has("res") ? query.get("res") : defaultSize);
  const SIZES = [...new Set(["auto", "1920x1080", "1280x720", "1024x768", sizeKey(parseSize(CONFIG.resolution))])];
  const PICKER = ["auto", "visible", "none"].includes(CONFIG.picker) ? CONFIG.picker : "auto";
  const TIMINGS = CONFIG.timings === true;
  const END_ARROWS = CONFIG.disableEndArrows === true;
  const standalone = matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches || navigator.standalone === true;
  const controlKeys = new Map();
  const pendingControls = [];

  const $ = (sel, root = document) => root.querySelector(sel);
  const osMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let motionForced = false;
  try { motionForced = localStorage.getItem("deck-motion") === "reduce"; } catch {}
  const reducedMotion = () => motionForced || matchMedia("(prefers-reduced-motion: reduce)").matches;

  const CONTROLS = `
<div id="sr-status" class="sr-only" aria-live="polite"></div>
<nav class="deck-nav" aria-label="Slide controls">
  <button type="button" class="nav-arrow" data-action="prev" aria-label="Previous slide">‹</button>
  <label class="nav-picker"><span class="picker-count" aria-hidden="true"><b></b><span></span></span><select aria-label="Go to slide"></select></label>
  <button type="button" class="nav-arrow" data-action="next" aria-label="Next slide">›</button>
  <button type="button" data-action="overview" aria-haspopup="dialog">Slides<kbd>O</kbd></button>
  <button type="button" data-action="notes" aria-controls="notes-panel" aria-pressed="false">Notes<kbd>N</kbd></button>
  <button type="button" data-action="options" aria-controls="deck-options" aria-expanded="false">Options</button>
  <button type="button" data-action="fullscreen">Full<kbd>F</kbd></button>
</nav>
<div id="deck-options" class="deck-options" role="group" aria-label="Deck options" hidden>
  <div class="opt-head">Size<kbd>R</kbd></div>
  <div class="opt-sizes" role="group" aria-label="Size"></div>
  <div class="opt-list">
    <button type="button" data-action="motion" aria-pressed="false">Reduce motion</button>
    <button type="button" data-action="extras" aria-pressed="false">Extras<kbd>H</kbd></button>
    <button type="button" data-action="close">To close<kbd>C</kbd></button>
  </div>
</div>
<div id="badge" class="badge" hidden>Extras on</div>
<div id="progress" class="progress"></div>
<section id="notes-panel" class="notes-panel" aria-label="Speaker notes">
  <div class="notes-head"><span id="notes-title"></span><span>N to hide</span></div>
  <div id="notes-body" class="notes-body"></div>
</section>
<dialog id="overview" class="overlay" aria-labelledby="overview-title">
  <div class="dialog-head"><h2 id="overview-title">All slides</h2><button type="button" class="btn" data-close>Close</button></div>
  <p class="dialog-hint">Presenter extras are skipped in the main flow. Choosing one turns extras on. Esc closes.</p>
  <ol id="overview-list" class="overview-list"></ol>
</dialog>`;

  const api = {
    config: CONFIG,
    slides: () => deck.all,
    current: () => current(),
    talk: () => deck.active,
    goTo: (slide, opts) => goTo(slide, opts),
    openDialog: (dialog, invoker) => openDialog(dialog, invoker),
    control: opts => control(opts),
    reducedMotion,
    mediaVisible,
    ownsKeys: el => Boolean(isOwnedByControl(el)),
    forget: media => { held = held.filter(m => m !== media); }
  };

  // preload="none" is only a hint. Keep URLs out of reach of the parser
  // until the first reveal, then let native controls and plugins share one load.
  function mediaVisible(el, slide) {
    if (!(slide instanceof Element)) slide = current(); // in filter(deck.mediaVisible) the second argument is a number
    // A fold also has a manual reveal path. Its toggle handler removes inert
    // without advancing the slide, while step-hide always takes precedence.
    return el.closest(".slide") === slide &&
      !el.closest(".is-step-hidden, details:not([open]), [data-step]:not(.is-shown)[inert]");
  }

  function syncMedia(slide) {
    slide.querySelectorAll("video").forEach(v => {
      if (!mediaVisible(v)) {
        if (!v.paused && !v.closest(".player,.video")) v.pause();
      } else if (v.dataset.src && !v.hasAttribute("src")) v.setAttribute("src", v.dataset.src);
    });
    emit("media", slide);
  }

  let activation = 0;
  function emit(hook, ...args) {
    const version = activation;
    // What a black screen stopped comes back with its slide, but a sound only if no other press came between.
    if (hook === "leave") held = held.filter(media => !args[0].contains(placeOf(media)));
    else if (hook === "step" || hook === "unstep") held = held.filter(media => media.localName === "video");
    plugins.forEach(p => {
      if (hook === "enter" && activation !== version ||
          hook === "rest" && (!resting || activation !== version) ||
          hook === "wake" && (resting || activation !== version)) return;
      try { p[hook]?.(...args, api); } catch (e) { console.error(`Deck plugin "${p.name || "?"}" failed in ${hook}:`, e); }
    });
    // Folds and other plugins have now applied their final visibility.
    if (activation !== version || hook !== "enter" && hook !== "step" && hook !== "unstep") return;
    syncMedia(current());
    if (blanked) hush(); // a jump behind the black screen: what it starts waits for the slide to be seen
  }

  // The slide the room sees: the one the talk is at (deck.active), or the one B has put in front of it (deck.over).
  function current() { return deck.over ?? deck.active; }

  // yields: a control of the library that hands its key to one of the deck's own, whichever comes first.
  function control({ label, key, action, pressed, bar = false, yields = false }) {
    const btn = document.createElement("button");
    btn.type = "button";
    if (bar) btn.dataset.place = "bar";
    btn.textContent = label;
    if (pressed !== undefined) btn.setAttribute("aria-pressed", String(Boolean(pressed)));
    btn.addEventListener("click", e => { e.preventDefault(); action(btn); });
    const k = String(key || "").toLowerCase();
    if (k) {
      const kbd = document.createElement("kbd"), holder = controlKeys.get(k);
      kbd.textContent = k.toUpperCase();
      if (holder?.yields && !yields) holder.kbd.remove();
      if (k.length !== 1 || RESERVED_KEYS.includes(k) || holder && (yields || !holder.yields)) {
        if (!yields) console.warn(`Deck control "${label}": key "${key}" is taken or not a single letter; not bound.`);
      } else {
        btn.append(kbd);
        controlKeys.set(k, { run: () => action(btn), kbd, yields });
      }
    }
    if (deck.started) mountControl(btn);
    else pendingControls.push(btn);
    return btn;
  }

  function mountControl(btn) {
    const nav = ui.nav || $(".deck-nav");
    if (!nav) return;
    if (btn.dataset.place === "bar") nav.insertBefore(btn, ui.optionsBtn || nav.querySelector('[data-action="options"]'));
    else (ui.optList || $("#deck-options .opt-list")).append(btn);
  }

  function toggleOptions(force) {
    const panel = ui.options;
    const open = force ?? panel.hidden;
    panel.hidden = !open;
    ui.optionsBtn.setAttribute("aria-expanded", String(open));
    ui.nav.classList.toggle("is-open", open);
  }

  function sizeButtons() {
    const box = $("#deck-options .opt-sizes");
    SIZES.forEach(size => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = size === "auto" ? "Auto" : size.replace("x", "×");
      btn.setAttribute("aria-pressed", String(size === sizeKey(previewSize)));
      if (size === defaultSize) btn.title = "This deck's default";
      btn.addEventListener("click", () => setSize(size));
      box.append(btn);
    });
  }

  function slotFor(section) {
    if (!slots.has(section)) slots.set(section, autoSlot++ % 5 + 1);
    return slots.get(section);
  }

  function accentOf(slide) { return slide.style.getPropertyValue("--accent") || "var(--a1)"; }

  // An entrance is set up when its slide is first shown. Finish all computed-style reads before writing the first animation
  // index. Only the outermost match in each subtree should move.
  let entrances = new WeakSet();
  function prepareEntrances(slide) {
    if (entrances.has(slide)) return;
    entrances.add(slide);
    const rising = [...slide.querySelectorAll("*")].filter(el =>
      getComputedStyle(el).getPropertyValue("--rise").trim() === "1" && !el.closest("[data-step]"));
    let i = 0;
    for (const el of rising) {
      if (el.parentElement.closest("[data-r]")) continue;
      el.dataset.r = "";
      el.style.setProperty("--i", Math.min(i++, 9));
    }
  }

  /* The browser skips what's on a slide that is neither shown nor near (deck.css), so a long deck opens as fast as a short
     one, and a loading="lazy" picture waits until its slide is near. Once a slide has faded in, its neighbours get ready
     and the one that left is let go. */
  let arriving;
  const isNear = slide => { const at = visibleIndex.get(slide); return at >= deck.index - 1 && at <= deck.index + 2 || slide === deck.over; };
  function prepareNear() {
    clearTimeout(arriving);
    arriving = setTimeout(() => deck.all.forEach(slide => slide.classList.toggle("is-near", isNear(slide))), 400);
  }

  /* A talk must not wait for the room's network: once the deck is up, a laptop loads the rest, and so does a touch device
     that fills its screen. That's every picture, and one frame of layout for each far slide, because the pictures in its
     styles load only then. A phone in the audience loads what's near the slide it shows. */
  let loadedRest = false;
  function loadRest() {
    if (loadedRest || document.readyState !== "complete" || touchOnly && !standalone && !isFull()) return;
    loadedRest = true;
    document.querySelectorAll('.slide img[loading="lazy"]').forEach(img => { img.loading = "eager"; });
    const far = [...deck.all];
    const next = () => requestAnimationFrame(() => {
      while (far[0]?.classList.contains("is-near")) far.shift();
      const slide = far.shift();
      if (!slide) return;
      slide.classList.add("is-near");
      setTimeout(() => { slide.classList.toggle("is-near", isNear(slide)); next(); });
    });
    next();
  }

  function setReachable(slide, on) {
    slide.inert = !on;
    slide.setAttribute("aria-hidden", String(!on));
  }

  function setSlideActive(slide, on) {
    slide.classList.toggle("is-active", on);
    setReachable(slide, on);
  }

  function decorate() {
    deck.all = Array.from(document.querySelectorAll("section.slide"));
    allIndex.clear();
    deck.all.forEach((slide, i) => {
      allIndex.set(slide, i);
      slide.tabIndex = -1;
      setSlideActive(slide, false);
      setSteps(slide, "start");
      slide.setAttribute("aria-roledescription", "slide");
      slide.setAttribute("aria-label", slide.dataset.title || "");
      const slot = slotFor(slide.dataset.section || "");
      slide.dataset.slot = slot;
      if (!slide.style.getPropertyValue("--accent")) slide.style.setProperty("--accent", `var(--a${slot})`);
      // CSS can't tell a title that ends on its payoff from one that goes on after it; Terminal's cursor needs to know.
      const payoff = slide.querySelector(".title > em:last-child");
      if (payoff && !payoff.nextSibling?.data?.trim()) payoff.classList.add("is-end");
      if (!slide.querySelector(":scope > .slide-glow")) slide.insertAdjacentHTML("afterbegin", `<div class="slide-glow" aria-hidden="true"></div>`);
      if (!slide.querySelector(".slide-foot")) {
        const foot = document.createElement("div");
        foot.className = "slide-foot";
        foot.innerHTML = `<span class="foot-brand"></span><span><em></em><span class="foot-live"></span></span><span class="foot-count"></span>`;
        foot.querySelector(".foot-brand").textContent = CONFIG.brand || "";
        foot.querySelector("em").textContent = slide.dataset.section || "";
        if (slide.dataset.live) foot.querySelector(".foot-live").textContent = `Live: ${slide.dataset.live}`;
        slide.appendChild(foot);
      }
    });
  }

  function refreshVisible(keep, opts = {}) {
    visibleIndex.clear();
    deck.visible = [];
    deck.all.forEach(s => {
      const inFlow = deck.showExtras || !s.hasAttribute("data-hidden");
      if (inFlow) {
        visibleIndex.set(s, deck.visible.length);
        deck.visible.push(s);
      }
      s.classList.toggle("is-excluded", !inFlow);
      if (!inFlow) {
        const count = s.querySelector(".foot-count");
        if (count) count.textContent = s === deck.standby ? "" : "presenter extra";
      }
    });
    deck.visible.forEach((s, i) => {
      const count = s.querySelector(".foot-count");
      if (count) count.textContent = `${i + 1} / ${deck.visible.length}${s.hasAttribute("data-hidden") ? " · extra" : ""}`;
    });
    ui.badge.hidden = !deck.showExtras;
    ui.extrasBtn.setAttribute("aria-pressed", String(deck.showExtras));
    if (ui.pickerSelect) listSlides(ui.pickerSelect);
    const at = keep ? visibleIndex.get(keep) : undefined;
    show(at ?? Math.min(deck.index, deck.visible.length - 1), opts);
  }

  function setStepVisible(el, visible) {
    el.classList.toggle("is-shown", visible);
    el.inert = !visible;
    el.setAttribute("aria-hidden", String(!visible));
  }

  function stepGroups(slide) {
    const groups = [];
    const named = new Map();
    slide.querySelectorAll("[data-step]").forEach(el => {
      const key = el.dataset.step;
      if (key && named.has(key)) return named.get(key).push(el);
      const group = [el];
      if (key) named.set(key, group);
      groups.push(group);
    });
    return groups;
  }

  // A step reference: a data-step name, or a number counting this slide's steps from 1. Returns the step's index, or -1.
  function stepIndex(groups, ref) {
    const v = String(ref ?? "").trim();
    if (!v) return -1;
    if (/^\d+$/.test(v)) return Number(v) > groups.length ? -1 : Number(v) - 1;
    return groups.findIndex(g => g[0].dataset.step === v);
  }

  /* data-step-hide="name|n": the element is gone once that step has been shown, and back on the way back. What arrives on
     that step or later takes no room before it, so it can take the place of what leaves. data-chrome-off="name|n" on a
     slide: its footer steps aside from that step on. A reference that names no step on the slide never fires (npm run lint
     warns: step-refs). */
  const OUT = ".is-step-hidden, .is-step-later";
  const hides = (slide, groups) => [...slide.querySelectorAll("[data-step-hide]")].map(el => [el, stepIndex(groups, el.dataset.stepHide)]);
  const titleOf = slide => [...slide.querySelectorAll(".title, h1, h2")].find(el => !el.closest(OUT));

  // How tall a fold is depends on who has opened it, so a slide with one can't be measured: there, everything keeps its room.
  const hasFold = slide => Boolean(slide.querySelector("details"));

  function place(slide, groups, shown) {
    const all = hides(slide, groups), turn = Math.min(...all.map(([, at]) => at).filter(at => at >= shown));
    all.forEach(([el, at]) => el.classList.toggle("is-step-hidden", at >= 0 && shown > at));
    groups.forEach((g, i) => g.forEach(el => el.classList.toggle("is-step-later", i >= turn && !hasFold(slide))));
  }

  /* A slide's column is centred, so it would move, title and all, each time its height changes. On a slide that swaps
     blocks, the column gets bottom padding in every part but the tallest, so the title stands still. */
  function hold(slide, room) {
    const column = titleOf(slide)?.parentElement;
    column?.style.setProperty("--hold", room);
    column?.classList.toggle("is-held", Boolean(room));
  }

  function measureParts(slide, groups) {
    const starts = hides(slide, groups).filter(([, at]) => at >= 0).map(([, at]) => at + 1);
    if (!starts.length || hasFold(slide)) return;
    slide._parts = null;
    const parts = [...new Set([0, ...starts])].sort((a, b) => a - b), column = titleOf(slide)?.parentElement;
    if (!column) return;
    const top = () => titleOf(slide)?.parentElement === column ? titleOf(slide).getBoundingClientRect().top : NaN;
    hold(slide, "");
    const own = parseFloat(getComputedStyle(column).paddingBottom) || 0;
    const tops = parts.map(from => { place(slide, groups, from); return top(); }), highest = Math.min(...tops);
    slide._parts = parts.map((from, i) => {
      const low = tops[i] - highest;
      let room = "";
      if (low > .5) {
        place(slide, groups, from);
        const pad = by => { hold(slide, room = `${own + by}px`); return tops[i] - top(); };
        const moved = pad(2 * low); // a centred column moves by half its padding
        if (moved > 0 && Math.abs(moved - low) > .5) pad(2 * low * low / moved);
      }
      return { from, room };
    });
  }

  function syncStepHides(slide, groups, shown) {
    place(slide, groups, shown);
    if (slide._parts) hold(slide, slide._parts.findLast(part => part.from <= shown).room);
    hides(slide, groups).forEach(([el]) => {
      const hidden = el.classList.contains("is-step-hidden");
      if (hidden === Boolean(el._stepHideWas)) return;
      if (hidden) {
        el._stepHideWas = { inert: el.inert, aria: el.getAttribute("aria-hidden") };
        el.inert = true;
        el.setAttribute("aria-hidden", "true");
        return;
      }
      const was = el._stepHideWas;
      delete el._stepHideWas;
      if (el.hasAttribute("data-step")) return setStepVisible(el, el.classList.contains("is-shown"));
      el.inert = was.inert;
      if (was.aria == null) el.removeAttribute("aria-hidden"); else el.setAttribute("aria-hidden", was.aria);
    });
    if (slide.hasAttribute("data-chrome-off")) {
      const at = stepIndex(groups, slide.dataset.chromeOff);
      slide.classList.toggle("is-chrome-off", at >= 0 && shown > at);
    }
  }

  // A step that swaps blocks reads as one slide changing: what leaves fades where it stood, the rest glides to its new
  // place, and what arrives comes in after that.
  let glides = [];
  function glide(slide, change) {
    const inner = [...slide.querySelectorAll("[data-step-hide]")];
    if (!inner.length || hasFold(slide) || reducedMotion()) return change();
    const open = new Set();
    [titleOf(slide), ...inner].forEach(el => { for (let p = el; p && p !== slide;) open.add(p = p.parentElement); });
    const blocks = [...open].flatMap(p => [...p.children]).filter(el => !open.has(el));
    const look = () => blocks.map(el => {
      const { width, height } = getComputedStyle(el);
      return { box: el.getBoundingClientRect(), size: { width, height }, seen: !el.matches(OUT) && !el.matches("[data-step]:not(.is-shown)") };
    });
    const was = look();
    glides.splice(0).forEach(a => a.cancel());
    change();
    const now = look(), swaps = was.some((a, i) => a.seen && !now[i].seen);
    blocks.forEach((el, i) => {
      const a = was[i], b = now[i], from = `${a.box.left - b.box.left}px ${a.box.top - b.box.top}px`;
      const play = (frames, timing) => glides.push(el.animate(frames, timing));
      if (a.seen && b.seen) {
        if (from !== "0px 0px") play([{ translate: from }, { translate: "0 0" }], { duration: 640, easing: "cubic-bezier(.4,0,.2,1)" });
      } else if (a.seen) {
        const stood = { ...a.size, translate: from, visibility: "visible", maxHeight: "none" };
        play([{ ...stood, opacity: 1 }, { ...stood, opacity: 0 }], { duration: 280, easing: "ease-out" });
      } else if (b.seen && swaps) {
        play([{ opacity: 0, translate: "0 14px" }, { opacity: 1, translate: "0 0" }], { delay: 220, duration: 540, fill: "backwards", easing: "ease-out" });
      }
    });
  }

  function reveal(slide, groups, shown) {
    slide.dataset.shown = shown;
    groups.forEach((g, i) => g.forEach(el => setStepVisible(el, i < shown)));
  }

  function setSteps(slide, mode) {
    const groups = stepGroups(slide);
    const shown = mode === "end" ? groups.length : 0;
    reveal(slide, groups, shown);
    if (slide.classList.contains("is-near")) measureParts(slide, groups); // the others have no layout to measure yet
    syncStepHides(slide, groups, shown);
    return groups;
  }

  // A slide as it looks with that many steps shown, at once. Components that draw their own steps do their part in `still`.
  const atRest = { ...api, reducedMotion: () => true };
  function pose(slide, shown) {
    const groups = stepGroups(slide);
    reveal(slide, groups, shown);
    syncStepHides(slide, groups, shown);
    emit("still", slide, atRest);
  }

  // For the presenter window's pictures: a copy of a slide, already in its page.
  function still(copy, shown, slide) {
    if (!slide._parts && slide.querySelector("[data-step-hide]")) {
      const own = stepGroups(slide);
      measureParts(slide, own);
      syncStepHides(slide, own, Number(slide.dataset.shown) || 0);
    }
    copy._parts = slide._parts;
    copy.classList.add("is-active");
    copy.classList.remove("is-behind"); // copied while B covered the talk
    pose(copy, shown);
  }

  // The browser's own print shows every step (deck.css), and afterwards each slide stands where it was.
  let printed = null;
  function paper(on) {
    if (on === Boolean(printed)) return;
    document.documentElement.classList.toggle("is-still", on || motionForced);
    document.documentElement.classList.toggle("is-paper", on);
    printed ??= deck.visible.map(slide => ({ slide, shown: Number(slide.dataset.shown) || 0, open: [...slide.querySelectorAll("details[open]")] }));
    printed.forEach(({ slide, shown, open }) => {
      pose(slide, on ? stepGroups(slide).length : shown);
      // Also the folds opened by hand. The event lets components/fold put what is in them within reach again.
      if (!on) slide.querySelectorAll("details").forEach(fold => { fold.open = open.includes(fold); fold.dispatchEvent(new Event("toggle")); });
    });
    if (!on) printed = null;
  }

  function show(n, { updateHash = true, stepMode = "start" } = {}) {
    const target = deck.visible[Math.max(0, Math.min(deck.visible.length - 1, n))];
    let version = activation;
    wake();
    if (activation !== version) return;
    if (deck.over) {
      version++;
      cover(false);
      if (activation !== version) return;
    }
    const before = deck.active;
    const at = visibleIndex.get(target);
    if (at === undefined) return;
    deck.index = at;
    const active = target;
    deck.active = active;
    if (before !== active) activation++;
    version = activation;
    let groups;
    prepareNear();
    if (before !== active) {
      active.classList.add("is-near");
      prepareEntrances(active);
      groups = setSteps(active, stepMode);
    } else if (stepMode === "end" && (Number(active.dataset.shown) || 0) < stepGroups(active).length) {
      const was = Number(active.dataset.shown) || 0;
      groups = setSteps(active, "end");
      syncArrows(groups);
      groups.slice(was).forEach(g => emit("step", g, active, { ...api, jump: true }));
      groups = undefined;
    }
    if (version !== activation) return;
    const restoreFocus = before !== active && before?.contains(document.activeElement);
    if (before !== active) {
      if (before) setSlideActive(before, false);
      setSlideActive(active, true);
    }

    if (restoreFocus) active.focus({ preventScroll: true });

    const bar = ui.progress;
    bar.style.width = `${(deck.index + 1) / deck.visible.length * 100}%`;
    bar.style.setProperty("--accent", accentOf(active));
    const name = active.dataset.title || "Slide";
    document.title = name === DECK_TITLE ? name : `${name} · ${DECK_TITLE}`;
    announce();
    renderNotes();
    syncPicker();
    syncArrows(groups);
    if (before !== active) {
      if (before) leave(before);
      if (version === activation) emit("enter", active);
    }
    if (version === activation && updateHash && active.id) {
      history.replaceState(null, "", "#" + active.id);
      // The preview host is the page a reload restores, so it carries the slide too.
      if (framed) try { if (window.parent.Deck) window.parent.history.replaceState(null, "", "#" + active.id); } catch {}
    }
  }

  const announce = () => { ui.srStatus.textContent = `Slide ${deck.index + 1} of ${deck.visible.length}: ${deck.active.dataset.title || ""}`; };

  function leave(slide) {
    slide.querySelectorAll("video").forEach(v => {
      if (!v.paused && !v.closest(".player,.video")) v.pause();
    });
    emit("leave", slide);
  }

  function next() {
    if (deck.over) return cover(false);
    const slide = current();
    const groups = stepGroups(slide);
    const shown = Number(slide.dataset.shown) || 0;
    if (shown < groups.length) {
      glide(slide, () => {
        groups[shown].forEach(el => setStepVisible(el, true));
        slide.dataset.shown = shown + 1;
        syncStepHides(slide, groups, shown + 1);
      });
      syncArrows(groups);
      emit("step", groups[shown], slide);
      return;
    }
    show(deck.index + 1);
  }

  function prev() {
    if (deck.over) return cover(false);
    const slide = current();
    const groups = stepGroups(slide);
    const shown = Number(slide.dataset.shown) || 0;
    if (shown > 0) {
      glide(slide, () => {
        groups[shown - 1].forEach(el => setStepVisible(el, false));
        slide.dataset.shown = shown - 1;
        syncStepHides(slide, groups, shown - 1);
      });
      syncArrows(groups);
      emit("unstep", groups[shown - 1], slide);
      return;
    }
    if (deck.index > 0) show(deck.index - 1, { stepMode: "end" });
  }

  function goTo(slide, opts = {}) {
    if (!slide) return;
    const at = visibleIndex.get(slide);
    if (at === undefined) {
      deck.showExtras = true;
      refreshVisible(slide, opts);
    } else {
      show(at, opts);
    }
  }

  // Chosen from a list. A hidden standby slide comes as B shows it, so the talk keeps its place.
  const pick = slide => slide === deck.standby && !visibleIndex.has(slide) ? cover(true) : goTo(slide);

  function toggleExtras() {
    const keep = deck.active;
    deck.showExtras = !deck.showExtras;
    refreshVisible(keep);
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      toast(touchOnly ? "Full screen: Share › Add to Home Screen" : "Fullscreen was not granted. Use your browser's fullscreen menu.");
    }
  }

  function motionRules(rules, fn) {
    for (const rule of rules) {
      if (rule.styleSheet) { try { motionRules(rule.styleSheet.cssRules, fn); } catch {} }
      else if (rule.media && /prefers-reduced-motion:\s*reduce/.test(motionMedia.get(rule) ?? rule.media.mediaText)) fn(rule);
      else if (rule.cssRules) motionRules(rule.cssRules, fn);
    }
  }

  // Forcing reduced motion switches the stylesheets' own reduced-motion blocks on; file:// pages refuse that, so .is-still is the blunt fallback.
  const motionMedia = new WeakMap();
  function applyMotion() {
    for (const sheet of document.styleSheets) {
      try {
        motionRules(sheet.cssRules, rule => {
          if (!motionMedia.has(rule)) motionMedia.set(rule, rule.media.mediaText);
          rule.media.mediaText = motionForced ? "all" : motionMedia.get(rule);
        });
      } catch {}
    }
    document.documentElement.classList.toggle("is-still", motionForced);
    const btn = ui.motionBtn;
    btn.setAttribute("aria-pressed", String(reducedMotion()));
    btn.disabled = osMotion.matches;
    btn.title = osMotion.matches ? "On in your system settings" : "";
    emit("motion", reducedMotion());
  }

  function toggleMotion() {
    motionForced = !motionForced;
    try { motionForced ? localStorage.setItem("deck-motion", "reduce") : localStorage.removeItem("deck-motion"); } catch {}
    applyMotion();
  }

  // Every slide with its number, grouped by section: the bar's jump list, and the presenter window's.
  function listSlides(select) {
    let group = null, section;
    select.replaceChildren();
    deck.all.forEach((slide, i) => {
      const n = visibleIndex.get(slide);
      const clock = TIMINGS ? plannedClock(slide) : "";
      const opt = new Option(`${n !== undefined ? n + 1 : slide === deck.standby ? "B" : "Extra"} · ${slide.dataset.title || "Untitled"}${clock ? ` · ${clock}` : ""}`, i);
      if (slide.dataset.section !== section || !group) {
        section = slide.dataset.section;
        group = section ? Object.assign(document.createElement("optgroup"), { label: section }) : select;
        if (group !== select) select.append(group);
      }
      group.append(opt);
    });
  }

  function plannedClock(slide) {
    for (const b of slide.querySelectorAll("aside.notes b")) {
      const m = b.textContent.match(/(\d+:\d{2})\s*[–—-]\s*(\d+:\d{2})/);
      if (m) return `${m[1]}–${m[2]}`;
    }
    return "";
  }

  function syncArrows(groups) {
    if (!END_ARROWS) return;
    if (deck.over) { ui.prev.disabled = ui.next.disabled = false; return; }
    const slide = current(), shown = Number(slide.dataset.shown) || 0;
    ui.prev.disabled = deck.index === 0 && shown === 0;
    ui.next.disabled = deck.index === deck.visible.length - 1 && shown >= (groups ?? stepGroups(slide)).length;
  }

  function syncPicker() {
    if (!ui.picker) return;
    ui.pickerSelect.value = allIndex.get(deck.active) ?? -1;
    ui.pickerNum.textContent = deck.index + 1;
    ui.pickerTotal.textContent = ` / ${deck.visible.length}`;
  }

  function renderNotes() {
    const slide = deck.active;
    const source = slide.querySelector("aside.notes");
    ui.notesTitle.textContent = `${deck.index + 1} / ${deck.visible.length} · ${slide.dataset.title || ""}`;
    ui.notesBody.innerHTML = source ? source.innerHTML : "<p>No notes for this slide.</p>";
  }

  function toggleNotes(force) {
    const panel = ui.notesPanel;
    const open = force ?? !panel.classList.contains("is-open");
    panel.classList.toggle("is-open", open);
    panel.inert = !open;
    panel.setAttribute("aria-hidden", String(!open));
    ui.notesBtn.setAttribute("aria-pressed", String(open));
  }

  function openDialog(dialog, invoker) {
    if (!dialog.dataset.wired) {
      dialog.dataset.wired = "1";
      dialog.addEventListener("close", () => {
        const target = dialog.returnFocusTo;
        dialog.returnFocusTo = null;
        const usable = target instanceof Element && target !== document.body && target.isConnected && !target.closest(".is-excluded, [inert], dialog");
        if (usable) target.focus();
        else focusDeck();
      });
      dialog.addEventListener("click", e => { if (e.target === dialog) dialog.close(); });
    }
    dialog.returnFocusTo = invoker instanceof Element ? invoker : document.activeElement;
    dialog.showModal();
  }

  function openOverview(invoker) {
    const list = $("#overview-list");
    list.replaceChildren();
    deck.all.forEach((slide, i) => {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.style.setProperty("--c", accentOf(slide));
      btn.innerHTML = `<span class="ov-num"></span><span class="ov-title"></span>`;
      btn.querySelector(".ov-num").textContent = String(i + 1).padStart(2, "0");
      btn.querySelector(".ov-title").textContent = slide.dataset.title || "";
      const tagText = slide === deck.standby ? "Shown with B" : slide.hasAttribute("data-hidden") ? "Presenter extra" : slide.dataset.live ? `Live: ${slide.dataset.live}` : "";
      if (tagText) {
        const tag = document.createElement("span");
        tag.className = "ov-tag";
        tag.textContent = tagText;
        btn.append(tag);
      }
      const clock = TIMINGS ? plannedClock(slide) : "";
      if (clock) btn.append(Object.assign(document.createElement("span"), { className: "ov-time", textContent: clock }));
      if (slide === deck.active) btn.setAttribute("aria-current", "true");
      btn.addEventListener("click", () => {
        const dialog = $("#overview");
        dialog.returnFocusTo = null;
        dialog.close();
        pick(slide);
        focusDeck();
      });
      li.append(btn);
      list.append(li);
    });
    openDialog($("#overview"), invoker);
    const here = list.querySelector('[aria-current="true"]');
    if (here) here.focus();
  }

  function jumpToClose() {
    goTo($("#close"));
    focusDeck();
  }

  function focusDeck() {
    const slide = current();
    if (slide) slide.focus({ preventScroll: true });
  }

  const ACTIONS = {
    prev, next,
    overview: openOverview,
    notes: () => toggleNotes(),
    extras: toggleExtras,
    motion: toggleMotion,
    close: jumpToClose,
    options: () => toggleOptions(),
    fullscreen: toggleFullscreen
  };

  function isOwnedByControl(target, touch = false) {
    const media = touch ? "video[controls], audio[controls], .player" : "video, audio";
    return target instanceof Element &&
      target.closest(`input, textarea, select, iframe, [role="slider"], [role="spinbutton"], [role="textbox"], [data-deck-interactive], [contenteditable]:not([contenteditable="false"]), ${media}`);
  }

  function slideFromHash() {
    let h;
    try { h = decodeURIComponent(location.hash.slice(1)); } catch { return null; }
    if (!h) return null;
    const byId = document.getElementById(h);
    if (byId && byId.matches("section.slide")) return byId;
    const n = parseInt(h, 10);
    return Number.isFinite(n) ? deck.all[n - 1] || null : null;
  }

  // B, or the full stop a clicker's black-screen button sends: a black screen, so the room looks at the speaker. Whatever
  // plays pauses with it, in the deck's own embedded pages too (another site's page can't be reached), and what starts behind
  // it waits, except the bell of a timer or a break. The next key, click or tap brings the slide back and does nothing else.
  let blanked = false, held = [];
  // What the room can't see now: everything behind the black screen, and the talk's slide behind the standby slide.
  const covered = () => [blanked && deck.over, (blanked || deck.over) && deck.active].filter(Boolean);
  const isCovered = el => covered().some(slide => slide.contains(el));
  // Where a video or a sound is in this page: itself, or the frame it plays in.
  const placeOf = media => media.ownerDocument === document ? media : media.ownerDocument.defaultView?.frameElement;
  // What plays on a slide, in the deck's own embedded pages too. Another site's page can't be reached (contentDocument would
  // make Safari complain in the console).
  const pageOf = frame => { try { return frame.contentWindow.document; } catch { return null; } };
  const framesOn = slide => [...slide.querySelectorAll("iframe")].map(pageOf).filter(Boolean);
  const playingOn = slide => [slide, ...framesOn(slide)].flatMap(page => [...page.querySelectorAll("video, audio")]).filter(media => !media.paused);
  const silence = media => { media.pause(); held.push(media); };
  const startsLate = ({ target }) => { if (!target.paused && !target.closest(".timer, .breaktime") && (blanked || isCovered(placeOf(target)))) silence(target); };
  function hush() {
    covered().forEach(slide => {
      [document, ...framesOn(slide)].forEach(page => page.addEventListener("play", startsLate, true));
      playingOn(slide).forEach(silence);
    });
  }
  function resume() {
    const back = held.filter(media => !isCovered(placeOf(media)));
    held = held.filter(media => !back.includes(media));
    back.filter(media => placeOf(media) && mediaVisible(placeOf(media))).forEach(media => media.play().catch(() => {}));
  }
  function blank(on) {
    blanked = on;
    if (on) {
      if (!resting) rest();
      hush();
    }
    document.documentElement.classList.toggle("is-blank", on);
    ui.srStatus.textContent = on ? "Black screen. Press any key to return." : "Slide shown again";
    emit("blank", current(), on);
    if (on) return;
    wake();
    resume();
  }

  /* "standby" in the config names a slide for B to show instead of the black screen: the Wi-Fi, the lunch break, the
     thank-you with its QR code. It lies in front of the talk with every step shown, and what is on it works. The talk's
     slide stays as it is underneath, at rest and out of reach, until B, Space or an arrow key takes the standby slide away. */
  let asleep = [], cameFrom = null;
  function cover(on = !deck.over) {
    const slide = deck.standby, talk = deck.active;
    if (!slide || on === Boolean(deck.over) || on && slide === talk) return;
    if (on) {
      if (blanked) blank(false);
      const version = activation;
      wake();
      rest();
      if (activation !== version) return;
      asleep = restPaused.splice(0);
      resting = false; // only the talk's slide rests
      document.documentElement.classList.remove("is-resting");
      cameFrom = talk.contains(document.activeElement) ? document.activeElement : null;
    }
    activation++;
    deck.over = on ? slide : null;
    talk.classList.toggle("is-behind", on);
    setReachable(talk, !on);
    ui.standbyBtn.setAttribute("aria-pressed", String(on));
    syncArrows();
    syncPicker();
    if (on) {
      slide.classList.add("is-near");
      prepareEntrances(slide);
      setSteps(slide, "end");
      setSlideActive(slide, true);
      slide.focus({ preventScroll: true });
      ui.srStatus.textContent = `${slide.dataset.title || "Standby slide"}, in front of the talk. Press B to return.`;
      hush();
      emit("blank", talk, true);
      emit("enter", slide);
      return;
    }
    const version = activation;
    setSlideActive(slide, false);
    prepareNear();
    leave(slide);
    playingOn(slide).forEach(media => media.pause()); // music for the break
    if (activation !== version) return;
    (cameFrom?.isConnected ? cameFrom : talk).focus({ preventScroll: true });
    announce();
    asleep.splice(0).forEach(svg => svg.unpauseAnimations());
    emit("blank", talk, false);
    emit("wake", talk);
    resume();
  }

  const MOVE_KEYS = new Set([" ", "ArrowRight", "ArrowLeft", "PageDown", "PageUp", "Home", "End"]);

  function wire() {
    // The last button was pressed by mouse or touch, which leaves the focus on it (or a dialog hands it back). The next Space
    // is meant for the slides, not for leaving full screen or opening the same picture again. Tab gives buttons their Space.
    let byHand = false;
    document.addEventListener("click", e => { byHand = e.detail > 0; }, true);
    document.addEventListener("keydown", e => { if (e.key === "Tab") byHand = false; }, true);

    // Before any button or component on the slide can act on the key or the click.
    const unblank = e => {
      if (!blanked || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) blank(false);
    };
    document.addEventListener("keydown", unblank, true);
    document.addEventListener("click", unblank, true);
    document.addEventListener("load", e => { if (e.target.localName === "iframe" && isCovered(e.target)) hush(); }, true); // a page that arrives behind it

    document.addEventListener("click", e => {
      const btn = e.target.closest("[data-action]");
      if (btn && ACTIONS[btn.dataset.action]) {
        e.preventDefault();
        ACTIONS[btn.dataset.action](btn);
      }
      const closer = e.target.closest("dialog [data-close]");
      if (closer) closer.closest("dialog").close();
      const panel = ui.options;
      if (!panel.hidden && (e.target.closest(".opt-list button") || !e.target.closest('#deck-options, [data-action="options"]'))) toggleOptions(false);
    });

    document.addEventListener("keydown", e => {
      if (e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      if ($("dialog[open]")) return;
      const t = e.target;
      if (isOwnedByControl(t)) return;
      const k = e.key;
      const button = t instanceof Element && t.closest("button, a, summary");
      if (button && byHand && MOVE_KEYS.has(k)) focusDeck();
      const press = button && (k === "Enter" || k === " " && !byHand);
      // One press, one move: a finger resting on a key would otherwise run through slides and flip toggles on and off.
      if (e.repeat) { if (press || MOVE_KEYS.has(k)) e.preventDefault(); return; }
      if (press) return;

      if (deck.over && MOVE_KEYS.has(k)) { e.preventDefault(); cover(false); }
      else if (k === "ArrowRight" || k === "PageDown" || k === " ") { e.preventDefault(); next(); }
      else if (k === "ArrowLeft" || k === "PageUp") { e.preventDefault(); prev(); }
      else if (k === "Home") { e.preventDefault(); show(0); }
      else if (k === "End") { e.preventDefault(); show(deck.visible.length - 1, { stepMode: "end" }); }
      else if (k === "h" || k === "H") { e.preventDefault(); toggleExtras(); }
      else if (k === "f" || k === "F") { e.preventDefault(); toggleFullscreen(); }
      else if (k === "n" || k === "N") { e.preventDefault(); toggleNotes(); }
      else if (k === "o" || k === "O" || k === "g" || k === "G") { e.preventDefault(); openOverview(); }
      else if (k === "c" || k === "C") { e.preventDefault(); jumpToClose(); }
      else if (k === "Escape" && !ui.options.hidden) { toggleOptions(false); }
      else if (k === "Escape" && ui.notesPanel.classList.contains("is-open")) { toggleNotes(false); }
      else if (k === "Escape" && deck.over) { cover(false); }
      else if (k === "r" || k === "R") { e.preventDefault(); cycleSize(); }
      else if (deck.standby && e.shiftKey && /^b$/i.test(k)) { e.preventDefault(); blank(true); }
      else if (controlKeys.has(k.toLowerCase())) { e.preventDefault(); controlKeys.get(k.toLowerCase()).run(); }
      // After the plugins' keys, so a deck that already binds B keeps it.
      else if (k === "b" || k === "B" || k === ".") { e.preventDefault(); if (deck.standby) cover(); else blank(true); }
    });

    let touch = null;
    // A drag while pinch-zoomed is the reader looking around, not a swipe. In the preview the host page is the one zoomed.
    const hostZoomed = () => { if (!framed) return; try { return window.parent.Deck?.previewZoomed?.(); } catch {} };
    const zoomed = () => hostZoomed() ?? (window.visualViewport?.scale ?? 1) > 1.01;
    document.addEventListener("touchstart", e => {
      const t = e.target;
      if (blanked || e.defaultPrevented || e.touches.length !== 1 || zoomed() || isOwnedByControl(t, true) || (t instanceof Element && t.closest("button:not([data-deck-swipe]), a, input, details, dialog, .notes-panel, #deck-options, .rehearse, .tune, .deck-nav, .badge, .progress, .deck-hint"))) { touch = null; return; }
      for (let el = t instanceof Element ? t : null; el && el !== current(); el = el.parentElement) {
        if (el.scrollWidth > el.clientWidth + 1 && /^(auto|scroll)$/.test(getComputedStyle(el).overflowX)) { touch = null; return; }
      }
      touch = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }, { passive: true });
    document.addEventListener("touchend", e => {
      if (!touch || e.defaultPrevented || e.touches.length || !e.changedTouches.length || zoomed()) { touch = null; return; }
      const dx = e.changedTouches[0].clientX - touch.x;
      const dy = e.changedTouches[0].clientY - touch.y;
      touch = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) (dx < 0 ? next : prev)();
    }, { passive: true });
    document.addEventListener("touchcancel", () => { touch = null; }, { passive: true });

    ["keydown", "pointerdown", "pointermove", "wheel", "touchstart"].forEach(type => document.addEventListener(type, wake, { passive: true, capture: true }));
    if (IDLE_MS) setInterval(() => { if (!resting && Date.now() - lastInput > IDLE_MS) rest(); }, 5000);

    ui.pickerSelect?.addEventListener("change", e => {
      pick(deck.all[e.target.value]);
      focusDeck();
    });

    window.addEventListener("hashchange", () => {
      const target = slideFromHash();
      if (target && (deck.over || target !== deck.active)) goTo(target, { updateHash: false });
    });
  }

  // Idle rest: with no input for a while, the active slide's looping motion pauses, so a deck left open drains nothing.
  const IDLE_MS = Math.max(0, Number(CONFIG.idle ?? 90)) * 1000;
  const restPaused = [];
  let lastInput = Date.now(), resting = false;
  function rest() {
    resting = true;
    document.documentElement.classList.add("is-resting");
    current()?.querySelectorAll("svg").forEach(svg => { if (svg.animationsPaused && !svg.animationsPaused()) { svg.pauseAnimations(); restPaused.push(svg); } });
    if (current()) emit("rest", current());
  }
  function wake() {
    lastInput = Date.now();
    if (!resting || blanked) return;
    resting = false;
    document.documentElement.classList.remove("is-resting");
    restPaused.splice(0).forEach(svg => svg.unpauseAnimations());
    if (current()) emit("wake", current());
  }

  function toast(text, ms = 6000) {
    document.querySelector(".deck-hint")?.remove();
    const hint = document.createElement("div");
    hint.className = "deck-hint";
    hint.setAttribute("role", "status");
    hint.textContent = text;
    document.body.append(hint);
    const gone = () => { hint.classList.add("is-gone"); setTimeout(() => hint.remove(), 400); };
    setTimeout(gone, ms);
    document.addEventListener("touchstart", gone, { once: true, passive: true });
  }

  function touchHint() {
    if (!touchOnly || framed) return;
    try { if (localStorage.getItem("deck-hint-seen")) return; localStorage.setItem("deck-hint-seen", "1"); } catch { /* private mode still gets the hint once per load */ }
    toast("Swipe for the next slide · Slides lists them all");
  }

  function homeScreen() {
    const head = document.head;
    const meta = (name, content) => { if (!head.querySelector(`meta[name="${name}"]`)) head.append(Object.assign(document.createElement("meta"), { name, content })); };
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.color = "var(--bg, #000)";
    const bg = getComputedStyle(probe).color;
    probe.remove();
    const [r, g, b] = (bg.match(/[\d.]+/g) || [0, 0, 0]).map(Number).map(v => bg.startsWith("color(") ? v * 255 : v);
    meta("apple-mobile-web-app-capable", "yes");
    meta("mobile-web-app-capable", "yes");
    meta("apple-mobile-web-app-title", DECK_TITLE);
    meta("apple-mobile-web-app-status-bar-style", 0.2126 * r + 0.7152 * g + 0.0722 * b < 128 ? "black-translucent" : "default");
    meta("theme-color", bg);
    const viewport = head.querySelector('meta[name="viewport"]');
    if (viewport && !/viewport-fit/.test(viewport.content)) viewport.content += ",viewport-fit=cover";
    const icon = head.querySelector('link[rel~="icon"]');
    if (!touchOnly || standalone || !icon || head.querySelector('link[rel="apple-touch-icon"]')) return;
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = Object.assign(document.createElement("canvas"), { width: 180, height: 180 }), ctx = canvas.getContext("2d");
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, 180, 180);
        ctx.drawImage(img, 0, 0, 180, 180);
        head.append(Object.assign(document.createElement("link"), { rel: "apple-touch-icon", href: canvas.toDataURL("image/png") }));
      } catch {}
    };
    img.src = icon.href;
  }

  // Full screen, however it was entered: F, the browser's own full screen or the Home Screen app.
  const filled = matchMedia("(display-mode: fullscreen)");
  const isFull = () => filled.matches || Boolean(document.fullscreenElement);

  // The display stays on meanwhile. The browser drops the lock itself when the page is hidden, so it's asked for again on return.
  let awake = null;
  async function keepAwake() {
    const installed = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
    if (document.visibilityState !== "visible" || !(installed || isFull())) {
      const lock = awake;
      awake = null;
      try { (await lock)?.release(); } catch {}
      return;
    }
    if (awake) return;
    const asked = awake = navigator.wakeLock?.request("screen");
    try { (await asked)?.addEventListener("release", () => { if (awake === asked) awake = null; }); } catch { if (awake === asked) awake = null; }
  }

  // The toolbar and the pointer leave a full-screen slide once the mouse has rested for a moment. A move, a tap or Tab brings them back.
  let quiet = 0;
  function stir() {
    clearTimeout(quiet);
    document.documentElement.classList.remove("is-quiet");
    if (isFull()) quiet = setTimeout(() => document.documentElement.classList.add("is-quiet"), 2500);
  }

  let hosting = false;
  const previewZoomed = () => hosting && (window.visualViewport?.width ?? Infinity) < document.documentElement.clientWidth * 0.99;

  // The browser prints the page around the frame, so the keys print the frame itself.
  const printKey = slides => addEventListener("keydown", e => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "p") return;
    try { slides.print(); e.preventDefault(); } catch {} // a file:// page can't reach into its frame
  });

  // Reloads the deck in a frame of exactly w×h so vw and vh resolve as they would on the projector.
  function hostPreview([w, h]) {
    hosting = true;
    const url = new URL(location.href);
    url.searchParams.set("framed", "1");
    document.head.insertAdjacentHTML("beforeend", `<style>html,body{margin:0;height:100%;overflow:hidden;background:#000}
      .res-frame{position:fixed;left:50%;top:50%;border:0;transform-origin:center;background:#000}
      @media print{html,body{background:#fff}.res-frame{display:none}body::after{color:#000;content:"To print the slides, click the deck and press Ctrl+P (⌘P on a Mac). The menu prints only this page around it.";font:40px sans-serif;margin:80px}}</style>`);
    const frame = document.createElement("iframe");
    frame.className = "res-frame";
    frame.title = document.title;
    frame.width = w;
    frame.height = h;
    frame.allow = "fullscreen; autoplay; encrypted-media; picture-in-picture; screen-wake-lock";
    frame.allowFullscreen = true;
    frame.src = url.href;
    document.body.replaceChildren(frame);
    const root = document.documentElement;
    // A transform-scaled frame goes black or crashes the tab when pinch-zoomed on iOS, so touch browsers scale natively; an explicit minimum-scale passes Safari's 0.25× floor.
    const meta = matchMedia("(pointer: coarse)").matches && document.querySelector('meta[name="viewport"]');
    const setMeta = content => { if (meta.content !== content) meta.content = content; };
    const fit = () => {
      if (meta) {
        const vv = visualViewport;
        const width = Math.max(w, Math.ceil(h * vv.width / vv.height)), fitScale = Math.floor(vv.width * vv.scale / width * 1000) / 1000;
        setMeta(`width=${width},minimum-scale=${fitScale},initial-scale=${fitScale}`);
        frame.style.transform = "translate(-50%,-50%)";
        return;
      }
      frame.style.transform = `translate(-50%,-50%) scale(${Math.min(root.clientWidth / w, root.clientHeight / h)})`;
    };
    fit();
    addEventListener("resize", fit);
    addEventListener("hashchange", () => { try { frame.contentWindow.location.hash = location.hash; } catch {} });
    frame.addEventListener("load", () => frame.contentWindow?.focus());
    document.addEventListener("pointerdown", () => frame.contentWindow?.focus());
    printKey(frame.contentWindow);
    addEventListener("keydown", e => {
      if (e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey || isOwnedByControl(e.target) || e.target?.closest?.("button, a, [role=button]")) return;
      if (e.key.toLowerCase() === "r") cycleSize(); else frame.contentWindow?.focus();
    });
  }

  function setSize(next) {
    const url = new URL(location.href);
    url.searchParams.delete("framed");
    if (next === defaultSize) url.searchParams.delete("res");
    else url.searchParams.set("res", next);
    try { (framed ? window.top : window).location.href = url.href; } catch { location.href = url.href; }
  }

  function cycleSize() { setSize(SIZES[(SIZES.indexOf(sizeKey(previewSize)) + 1) % SIZES.length]); }

  function start() {
    if (deck.started) return;
    deck.started = true;
    if (previewSize && !framed && window.top === window) { hostPreview(previewSize); return; }
    if (!$(".deck-nav")) document.body.insertAdjacentHTML("beforeend", CONTROLS);
    const nav = $(".deck-nav");
    nav.dataset.picker = PICKER;
    const measureNav = () => {
      const value = `${nav.getBoundingClientRect().bottom}px`;
      if (document.documentElement.style.getPropertyValue("--deck-nav-bottom") !== value) document.documentElement.style.setProperty("--deck-nav-bottom", value);
    };
    if (typeof ResizeObserver === "function") new ResizeObserver(() => requestAnimationFrame(measureNav)).observe(nav);
    addEventListener("resize", measureNav);
    // A new size, or an image that arrives late, gives the parts of a slide new heights.
    const remeasure = slide => {
      if (!slide?._parts) return;
      const groups = stepGroups(slide);
      measureParts(slide, groups);
      syncStepHides(slide, groups, Number(slide.dataset.shown) || 0);
    };
    const open = slide => slide === deck.active || slide === deck.over;
    addEventListener("resize", () => deck.all.forEach(slide => { if (open(slide)) remeasure(slide); else slide._parts = null; }));
    document.addEventListener("load", e => deck.all.forEach(slide => { if (open(slide) && slide.contains(e.target)) remeasure(slide); }), true);
    measureNav();
    if (PICKER === "none") nav.querySelector(".nav-picker")?.remove();
    const picker = nav.querySelector(".nav-picker");
    const options = $("#deck-options");
    Object.assign(ui, {
      nav,
      prev: nav.querySelector('[data-action="prev"]'),
      next: nav.querySelector('[data-action="next"]'),
      picker,
      pickerSelect: picker?.querySelector("select") || null,
      pickerNum: picker?.querySelector("b") || null,
      pickerTotal: picker?.querySelector(".picker-count span") || null,
      progress: $("#progress"),
      srStatus: $("#sr-status"),
      notesTitle: $("#notes-title"),
      notesBody: $("#notes-body"),
      notesPanel: $("#notes-panel"),
      notesBtn: nav.querySelector('[data-action="notes"]'),
      badge: $("#badge"),
      options,
      optionsBtn: nav.querySelector('[data-action="options"]'),
      optList: options.querySelector(".opt-list"),
      extrasBtn: options.querySelector('[data-action="extras"]') || $('[data-action="extras"]'),
      motionBtn: options.querySelector('[data-action="motion"]') || $('[data-action="motion"]')
    });
    pendingControls.splice(0).forEach(mountControl);
    sizeButtons();
    decorate();
    if (CONFIG.standby) {
      deck.standby = CONFIG.standby !== "black" && deck.all.find(slide => slide.id === CONFIG.standby) || null;
      if (!deck.standby && CONFIG.standby !== "black") console.warn(`"standby": no slide has the id "${CONFIG.standby}", so B shows the black screen.`);
      if (deck.standby) ui.standbyBtn = control({ label: deck.standby.dataset.title || "Standby slide", key: "b", yields: true, pressed: false, action: () => cover() });
    }
    deck.all.forEach(slide => {
      initialised++;
      emit("init", slide);
      // Native playback can begin asynchronously after a rapid Back or jump.
      slide.addEventListener("play", e => {
        const v = e.target;
        if (v instanceof HTMLVideoElement && !v.closest(".player,.video") && !mediaVisible(v)) v.pause();
      }, true);
      slide.querySelectorAll("details").forEach(fold => fold.addEventListener("toggle", () => {
        if (slide === current()) syncMedia(slide);
      }));
    });
    wire();
    toggleNotes(false);
    applyMotion();
    osMotion.addEventListener("change", applyMotion);
    if (framed) printKey(window);
    else homeScreen();
    addEventListener("beforeprint", () => paper(true));
    addEventListener("afterprint", () => paper(false));
    if (standalone) {
      if (!document.fullscreenEnabled) $('[data-action="fullscreen"]').hidden = true;
      document.addEventListener("pointerdown", keepAwake, { once: true });
    }
    const filledChanged = () => { stir(); keepAwake(); loadRest(); };
    filledChanged();
    document.addEventListener("fullscreenchange", filledChanged);
    filled.addEventListener("change", filledChanged);
    document.addEventListener("visibilitychange", keepAwake);
    addEventListener("load", loadRest);
    ["pointermove", "pointerdown"].forEach(type => document.addEventListener(type, stir, { passive: true, capture: true }));
    const entry = slideFromHash();
    deck.showExtras = entry?.hasAttribute("data-hidden") ?? false;
    refreshVisible(entry, { updateHash: false });
    touchHint();
  }

  // A plugin that comes late catches up. Inside another plugin's init the start is still under way, and does the rest.
  let initialised = 0;
  function use(plugin) {
    plugins.push(plugin);
    if (!deck.started || hosting) return;
    deck.all.slice(0, initialised).forEach(slide => {
      try { plugin.init?.(slide, api); } catch (e) { console.error(e); }
    });
    if (!deck.active) return;
    entrances = new WeakSet();
    prepareEntrances(current());
    try { plugin.enter?.(current(), api); } catch (e) { console.error(e); }
  }

  window.Deck = {
    use, start, goTo, next, prev, show, slides: () => deck.all, listSlides, stepGroups, still, current, control, toast, previewZoomed, isHosting: () => hosting, config: CONFIG,
    talk: () => deck.active, standby: () => deck.standby, cover, pick
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else queueMicrotask(start);
})();
