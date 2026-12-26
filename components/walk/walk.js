// data-lines="3", "4-6", "2,5" or "all", counted as the listing numbers them. Returns the lines as indexes, in order.
function litLines(ref, count) {
  if (/^\s*all\s*$/i.test(ref)) return [];
  const lit = new Set();
  for (const part of String(ref ?? "").split(",")) {
    const m = part.trim().match(/^(\d+)(?:\s*[-–]\s*(\d+))?$/);
    if (m) for (let n = +m[1]; n <= Math.min(+(m[2] ?? m[1]), count); n++) lit.add(n - 1);
  }
  return [...lit].filter(i => i >= 0 && i < count).sort((a, b) => a - b);
}

function draw(walk, deck) {
  const list = walk.querySelector(".code ol"), box = walk.querySelector(".walk-notes");
  if (!list || !box) return;
  const rows = [...list.children], notes = [...box.querySelectorAll("[data-lines]")];
  const now = notes.filter(n => n.classList.contains("is-shown")).pop();
  // One note at a time, for a keyboard and a screen reader too.
  notes.filter(n => n.classList.contains("is-shown")).forEach(n => {
    n.classList.toggle("is-past", n !== now);
    n.inert = n !== now;
    n.setAttribute("aria-hidden", String(n !== now));
  });
  const lit = now ? litLines(now.dataset.lines, rows.length) : [];
  rows.forEach((row, i) => row.classList.toggle("is-lit", lit.includes(i)));

  // The light covers the first unbroken run of lines; any others named only stay bright.
  let end = 0;
  while (lit[end + 1] === lit[end] + 1) end++;
  const top = lit.length ? rows[lit[0]].offsetTop : 0;
  const height = lit.length ? rows[lit[end]].offsetTop + rows[lit[end]].offsetHeight - top : 0;
  if (lit.length) {
    list.style.setProperty("--light-y", `${top}px`);
    list.style.setProperty("--light-h", height / 100);
    if (!walk.classList.contains("is-walking")) void list.offsetHeight; // the first light fades in where it belongs, it doesn't travel there
  }
  walk.classList.toggle("is-walking", lit.length > 0);

  const room = list.scrollHeight - list.clientHeight;
  const scroll = room > 1 ? Math.max(0, Math.min(room, lit.length ? top + height / 2 - list.clientHeight / 2 : 0)) : 0;
  if (room > 1) list.scrollTo({ top: scroll, behavior: deck.reducedMotion() || !now ? "auto" : "smooth" });
  if (!now) return;
  if (getComputedStyle(now).position !== "absolute") { if (walk.closest(".slide") === deck.current()) now.scrollIntoView({ block: "nearest" }); return; }
  const centre = lit.length ? top + height / 2 - scroll : list.clientHeight / 2;
  const at = list.getBoundingClientRect().top - box.getBoundingClientRect().top + centre;
  const y = Math.max(0, Math.min(at - now.offsetHeight / 2, box.clientHeight - now.offsetHeight));
  now.style.setProperty("--at", `${y}px`);
  now.style.setProperty("--tie", `${at - y}px`);
}

const drawAll = (slide, deck) => slide.querySelectorAll(".walk").forEach(walk => draw(walk, deck));

Deck.use({
  name: "walk",
  init(slide, deck) {
    slide.querySelectorAll(".walk").forEach(walk => {
      if (typeof ResizeObserver === "function") new ResizeObserver(() => { if (slide.classList.contains("is-active")) draw(walk, deck); }).observe(walk);
    });
  },
  enter: drawAll,
  still: drawAll,
  step: (_, slide, deck) => drawAll(slide, deck),
  unstep: (_, slide, deck) => drawAll(slide, deck)
});
