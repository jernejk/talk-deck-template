let items = null;
const positions = new Map();
const targets = new Map();
const indices = new Map();

function agendaItems(deck) {
  if (items) return items;
  const config = deck.config;
  const slides = deck.slides();
  const slots = new Map();
  for (const slide of slides) {
    const section = slide.dataset.section || "";
    if (!slots.has(section)) slots.set(section, slide.dataset.slot);
    if (!slide.hasAttribute("data-hidden") && !targets.has(section)) targets.set(section, slide);
  }
  let list = Array.isArray(config.agenda) ? config.agenda : null;
  if (!list) {
    list = [...targets.keys()].filter(section => section && section !== "Welcome" && config.sections?.[section] !== 0)
      .map(section => ({ section }));
  }
  items = list.map((it, i) => {
    if (!indices.has(it.section)) indices.set(it.section, i);
    return { ...it, title: it.title || it.section, slot: slots.get(it.section) ?? config.sections?.[it.section] ?? 1 };
  });
  // A slide between listed sections inherits the last listed part. Resolve
  // that once in talk order instead of rescanning the prefix for every footer.
  let pos = -1;
  for (const slide of slides) {
    pos = indices.get(slide.dataset.section || "") ?? pos;
    positions.set(slide, pos);
  }
  return items;
}

function positionOf(slide) {
  if (slide.dataset.agendaCurrent !== undefined) return indices.get(slide.dataset.agendaCurrent) ?? -1;
  if (slide.classList.contains("slide--cover") || slide.classList.contains("slide--cover-split")) return -1;
  return positions.get(slide) ?? -1;
}

const stateOf = (i, pos) => i < pos ? "is-done" : i === pos ? "is-current" : "is-upcoming";

function fillList(ol, list, pos, slide, deck) {
  ol.replaceChildren(...list.map((it, i) => {
    const li = document.createElement("li");
    li.className = stateOf(i, pos);
    li.style.setProperty("--c", `var(--a${it.slot})`);
    if (i === pos) li.setAttribute("aria-current", "step");
    const parts = [["b", "agenda-num", String(i + 1).padStart(2, "0")], ["strong", "agenda-title", it.title]];
    if (it.note) parts.push(["span", "agenda-note", it.note]);
    if (it.time) parts.push(["time", "agenda-time", it.time]);
    parts.forEach(([tag, cls, text]) => {
      const el = document.createElement(tag);
      el.className = cls;
      const target = cls === "agenda-title" && ol.hasAttribute("data-jump") && targets.get(it.section);
      if (target && target !== slide) {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.deckSwipe = ""; // A tap jumps, a horizontal swipe still turns the page.
        button.textContent = text;
        button.addEventListener("click", () => deck.goTo(target));
        el.append(button);
      } else el.textContent = text;
      li.append(el);
    });
    return li;
  }));
}

function addDots(slide, list, pos) {
  const foot = slide.querySelector(".slide-foot");
  if (!foot || foot.querySelector(".foot-agenda")) return;
  const dots = document.createElement("span");
  dots.className = "foot-agenda";
  dots.setAttribute("role", "img");
  dots.setAttribute("aria-label", pos >= 0 ? `Part ${pos + 1} of ${list.length}: ${list[pos].title}` : `${list.length} parts`);
  list.forEach((it, i) => {
    const dot = document.createElement("i");
    dot.className = stateOf(i, pos);
    dot.style.setProperty("--c", `var(--a${it.slot})`);
    dots.append(dot);
  });
  foot.insertBefore(dots, foot.querySelector(".foot-count"));
}

Deck.use({
  name: "agenda",
  init(slide, deck) {
    const list = agendaItems(deck);
    if (!list.length) return;
    const pos = positionOf(slide);
    slide.querySelectorAll("ol.agenda[data-auto]").forEach(ol => fillList(ol, list, pos, slide, deck));
    if (deck.config.agendaDots !== false) addDots(slide, list, pos);
  }
});
