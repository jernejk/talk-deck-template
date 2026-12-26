/* The presenter window (S): your notes, the slide on screen, what the next press shows, and the clock, on your own display.
   The slides stay in the first window. The two pictures are still copies of the deck's own slides. What the next press
   shows is already drawn when you press, so that picture becomes the current one at once. The new next one is drawn only
   when the slide has come to rest: both windows share one thread, and drawing must not cost the room a frame. */
const REST = 900;
const back = { win: null, frames: [], want: [], noted: null, flow: 0, dressed: false, armed: false, tick: 0, wait: 0 };
const FORWARD = /^( |ArrowLeft|ArrowRight|PageUp|PageDown|Home|End|[bchl.])$/i;

const inWindow = sel => back.win.document.querySelector(sel);
const say = (sel, text) => { const el = inWindow(sel); if (el.textContent !== text) el.textContent = text; };
const same = (a, b) => a?.slide === b?.slide && a?.shown === b?.shown;
// Closed by hand. For a moment its pictures are gone and the window doesn't say so yet.
const gone = () => back.win.closed || !inWindow(".backstage") || back.frames.some(frame => !frame.contentDocument);

// The window and its two frames have no address of their own: they start as an empty page and borrow the deck's stylesheets
// by full URL. Resolves when those have arrived.
function dress(doc, title = "") {
  doc.open();
  doc.write('<!doctype html><title></title><base target="_blank">');
  doc.close();
  doc.title = title;
  const root = document.documentElement;
  for (const { name, value } of root.attributes) if (/^(lang$|data-)/.test(name)) doc.documentElement.setAttribute(name, value);
  document.querySelectorAll('link[rel~="stylesheet"], style').forEach(el => {
    const copy = doc.importNode(el, true);
    if (el.href) copy.href = el.href;
    doc.head.append(copy);
  });
  return Promise.all([...doc.querySelectorAll("link")].map(link => new Promise(done => { link.onload = link.onerror = done; })));
}

function draw(frame, want) {
  const doc = frame.contentDocument, deck = doc.getElementById("deck");
  if (frame.has?.slide !== want.slide) {
    const copy = want.slide.cloneNode(true);
    copy.querySelectorAll("iframe, video, audio, source").forEach(el => ["src", "srcdoc", "autoplay"].forEach(a => el.removeAttribute(a)));
    copy.querySelectorAll(".breaktime-tools").forEach(el => { el.style.visibility = "hidden"; }); // nobody can press them in a picture; they keep their room
    // Styles count slides (on every third one the faint shape stands on the left), so the copy stands as far down its page.
    const before = [];
    for (let s = want.slide; (s = s.previousElementSibling);) before.unshift(Object.assign(doc.createElement(s.localName), { hidden: true }));
    deck.replaceChildren(...before, doc.adoptNode(copy));
  }
  Deck.still(deck.lastElementChild, want.shown, want.slide);
  frame.has = want;
}

// One picture at a time.
function drawWanted() {
  if (gone()) return close();
  const i = back.frames.findIndex((frame, i) => back.want[i] && !same(frame.has, back.want[i]));
  if (i < 0) return;
  draw(back.frames[i], back.want[i]);
  setRoles();
  back.wait = setTimeout(drawWanted, 100);
}

// The first frame shows the slide on screen, the second what comes next. They change places in the layout, not in the
// page, where a moved frame would load again.
function setRoles() {
  back.frames.forEach((frame, i) => {
    frame.parentElement.classList.toggle("is-next", i === 1);
    frame.parentElement.classList.toggle("is-waiting", !back.want[i] || !same(frame.has, back.want[i]));
  });
}

// Each picture is a full-size page, scaled down to its box.
function fit() {
  back.frames.forEach(frame => {
    const box = frame.parentElement;
    frame.width = innerWidth;
    frame.height = innerHeight;
    box.style.aspectRatio = `${innerWidth} / ${innerHeight}`;
    frame.style.scale = box.clientWidth / innerWidth;
  });
}

function refresh(delay = REST) {
  if (!back.win) return;
  if (gone()) return close();
  const slide = Deck.talk(), shown = Number(slide.dataset.shown) || 0, steps = Deck.stepGroups(slide).length, more = shown < steps;
  const over = Deck.current() === slide ? null : Deck.current(); // the standby slide, in front of the talk
  const flow = Deck.slides().filter(s => !s.classList.contains("is-excluded")), at = flow.indexOf(slide), after = flow[at + 1];
  const blank = document.documentElement.classList.contains("is-blank");
  inWindow(".backstage").classList.toggle("is-blank", blank);
  say(".backstage-now", blank ? "Black screen · any key brings the slide back" : over ? `In front of the talk · ${over.dataset.title || ""}` : `${at + 1} / ${flow.length} · ${slide.dataset.title || ""}`);
  say(".backstage-next", over ? `Next press · back to ${slide.dataset.title || "the talk"}` : more ? `Next press · step ${shown + 1} of ${steps}` : after ? `Next slide · ${after.dataset.title || ""}` : "The last slide");
  inWindow('[data-back="standby"]')?.setAttribute("aria-pressed", String(Boolean(over)));
  if (back.flow !== flow.length) { // the extras came or went: other numbers in the list and in the slides' footers
    back.flow = flow.length;
    back.want = [];
    back.frames.forEach(frame => { frame.has = null; });
    Deck.listSlides(inWindow(".backstage-jump"));
    back.noted = null;
  }
  if (back.noted !== slide) {
    const notes = inWindow(".backstage-notes");
    back.noted = slide;
    notes.innerHTML = slide.querySelector("aside.notes")?.innerHTML || "<p>No notes for this slide.</p>";
    notes.scrollTop = 0;
    inWindow(".backstage-jump").value = Deck.slides().indexOf(slide);
  }

  const clock = Deck.clock.read();
  say(".backstage-time", new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }));
  say(".backstage-total", clock.total + (clock.duration ? ` of ${clock.duration}` : ""));
  say(".backstage-status", clock.status);
  say(".backstage-plan", clock.plan ? `This slide ${clock.plan}` : "");
  say('[data-back="run"]', clock.running ? "Pause" : clock.started ? "Resume" : "Start");
  inWindow(".backstage").dataset.status = clock.status.replace(" ", "-");

  followClocks();
  const want = over ? [{ slide: over, shown: Deck.stepGroups(over).length }, { slide, shown }]
    : [{ slide, shown }, more ? { slide, shown: shown + 1 } : after ? { slide: after, shown: 0 } : null];
  if (!back.dressed || back.want.length && want.every((w, i) => same(w, back.want[i]))) return;
  back.want = want;
  if (same(back.frames[1].has, want[0]) || want[1] && same(back.frames[0].has, want[1])) back.frames.reverse();
  setRoles();
  clearTimeout(back.wait);
  back.wait = setTimeout(drawWanted, delay);
}

// An exercise's timer and a break run on while their pictures stand still, so each follows its own slide's. Whether it is
// shown is the picture's own affair.
const CLOCKS = { ".timer": [".timer-face", ".timer-buttons"], ".breaktime": [".breaktime-range", ".breaktime-left"] };
const STATES = ["is-running", "is-done", "is-started", "is-soon", "is-on", "is-over"];
function followClocks() {
  back.frames.filter(frame => frame.has).forEach(frame => Object.entries(CLOCKS).forEach(([clock, parts]) => {
    const own = frame.has.slide.querySelectorAll(clock);
    frame.contentDocument.querySelectorAll(clock).forEach((copy, i) => {
      STATES.forEach(name => copy.classList.toggle(name, own[i].classList.contains(name)));
      ["--left", "--fit"].forEach(name => copy.style.setProperty(name, own[i].style.getPropertyValue(name)));
      parts.forEach(part => { copy.querySelector(part).innerHTML = own[i].querySelector(part).innerHTML; });
    });
  }));
}

function resize(by) {
  const notes = inWindow(".backstage-notes");
  notes.style.setProperty("--notes", Math.min(3, Math.max(.6, (Number(notes.style.getPropertyValue("--notes")) || 1) * by)));
}

function close() {
  clearInterval(back.tick);
  clearTimeout(back.wait);
  if (!back.win.closed) back.win.close();
  Object.assign(back, { win: null, frames: [], want: [], noted: null, flow: 0, dressed: false });
  backstageButton.setAttribute("aria-pressed", "false");
}

function open() {
  if (back.win) close(); // closed by hand a moment ago
  const win = window.open("", "_blank", `popup,width=${Math.min(1440, screen.availWidth)},height=${Math.min(900, screen.availHeight)}`);
  if (!win) return Deck.toast("The browser blocked the presenter window. Allow pop-ups for this page, then try again.");
  back.win = win;
  back.armed = true;
  const doc = win.document;
  dress(doc, `Notes · ${document.title}`);
  doc.body.innerHTML = `
<main class="backstage">
  <header>
    <b class="backstage-time"></b>
    <span class="backstage-total"></span><span class="backstage-status"></span><span class="backstage-plan"></span>
    <button type="button" class="btn" data-back="run">Start</button><button type="button" class="btn" data-back="reset">Reset</button>
    <button type="button" class="btn" data-back="standby" aria-pressed="false"></button>
    <select class="backstage-jump btn" aria-label="Go to slide"></select>
    <button type="button" class="btn" data-back="smaller" aria-label="Smaller notes">A−</button><button type="button" class="btn" data-back="larger" aria-label="Larger notes">A+</button>
  </header>
  <section class="backstage-slides">
    <h2 class="backstage-now"></h2>
    <h2 class="backstage-next"></h2>
    <div class="backstage-picture is-waiting"><iframe tabindex="-1" aria-hidden="true"></iframe></div>
    <div class="backstage-picture is-waiting"><iframe tabindex="-1" aria-hidden="true"></iframe></div>
  </section>
  <section class="backstage-notes" tabindex="0" aria-label="Notes"></section>
</main>`;
  const standby = Deck.standby(), button = doc.querySelector('[data-back="standby"]');
  if (standby) button.append(standby.dataset.title || "Standby slide", Object.assign(doc.createElement("kbd"), { textContent: "B" }));
  else button.remove();
  back.frames = [...doc.querySelectorAll("iframe")];
  doc.addEventListener("click", e => {
    const job = e.target.closest("[data-back]")?.dataset.back;
    if (job === "run" || job === "reset" && Deck.clock.read().running) Deck.clock.toggle();
    if (job === "reset") { Deck.clock.reset(); back.armed = true; }
    if (job === "smaller" || job === "larger") resize(job === "larger" ? 1.12 : 1 / 1.12);
    if (job === "standby") Deck.cover();
    if (!job) return;
    if (e.detail > 0) doc.activeElement.blur(); // after a mouse click, Space belongs to the slides again
    refresh();
  });
  doc.querySelector(".backstage-jump").addEventListener("change", e => {
    Deck.pick(Deck.slides()[e.target.value]);
    e.target.value = Deck.slides().indexOf(Deck.talk());
    e.target.blur();
  });
  doc.addEventListener("keydown", e => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.("select")) return;
    if (e.key === "Enter" || e.key === " " && e.target.closest?.("button:focus-visible")) return;
    if (/^s$/i.test(e.key)) return close();
    if (e.key === "+" || e.key === "=") return resize(1.12);
    if (e.key === "-") return resize(1 / 1.12);
    // Esc takes the standby slide away, and ↑ and ↓ move a break. Otherwise they are this window's own.
    const here = Deck.current(), more = e.key === "Escape" ? here !== Deck.talk() : /^Arrow(Up|Down)$/.test(e.key) && here.querySelector(".breaktime.is-adjustable");
    if (!FORWARD.test(e.key) && !more) return;
    e.preventDefault();
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: e.key, shiftKey: e.shiftKey, repeat: e.repeat, bubbles: true, cancelable: true }));
    refresh();
  });
  const sizes = new win.ResizeObserver(() => win.requestAnimationFrame(fit)); // its styles arrive later, and its owner may resize it
  const dressed = back.frames.map(frame => {
    sizes.observe(frame.parentElement);
    const styles = dress(frame.contentDocument);
    frame.contentDocument.documentElement.classList.add("is-still");
    frame.contentDocument.body.innerHTML = '<main id="deck"></main>';
    return styles;
  });
  Promise.all(dressed).then(() => {
    if (back.win !== win) return;
    back.dressed = true;
    refresh(0);
  });
  refresh();
  back.tick = setInterval(refresh, 500);
  backstageButton.setAttribute("aria-pressed", "true");
}

const backstageButton = Deck.control({
  label: "Presenter window", key: "s", pressed: false, yields: true,
  action: () => back.win && !back.win.closed ? close() : open()
});
// A phone has no second window to put it in.
if (matchMedia("(any-pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches) backstageButton.hidden = true;

// The clock starts with the first press after the window opens (or after Reset), so it can be set up long before the talk.
function moved() {
  if (back.win && back.armed) {
    back.armed = false;
    if (!Deck.clock.read().started) Deck.clock.toggle();
  }
  refresh();
}
addEventListener("resize", fit);
addEventListener("pagehide", () => { if (back.win) close(); });

Deck.use({
  name: "backstage",
  enter: (slide, deck) => slide === deck.talk() ? moved() : refresh(), // the standby slide doesn't start the clock
  step: moved, unstep: moved,
  blank: () => refresh()
});
