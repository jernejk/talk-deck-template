// Elements with the same data-morph on two slides are one object to the eye. The new slide's element starts where the old
// one was and travels to its own place (FLIP), while the rest of the old slide fades out and the rest of the new one fades in.
const TRAVEL = { duration: 800, easing: "cubic-bezier(.4,0,.2,1)" }, FADE = { duration: 320, easing: "ease" };
const PICTURE = "img,video,svg,canvas,picture,figure";
let from = null, running = [], marked = [];

const shown = el => !el.closest("[data-step]:not(.is-shown), .is-step-hidden");
const named = slide => new Map([...slide.querySelectorAll("[data-morph]")].filter(shown).map(el => [el.dataset.morph, el]));
const run = (el, frames, timing) => running.push(el.animate(frames, timing));
const mark = (el, name) => { if (!el.classList.contains(name)) { el.classList.add(name); marked.push([el, name]); } };

function settle() {
  running.splice(0).forEach(a => a.cancel());
  marked.splice(0).forEach(([el, name]) => el.classList.remove(name));
}

// A picture is measured by its box, a text by its words, wherever they stand in the box.
function measure(el) {
  const style = getComputedStyle(el), picture = el.matches(PICTURE) || el.querySelector(PICTURE), range = document.createRange();
  range.selectNodeContents(el);
  const box = picture ? el.getBoundingClientRect() : range.getBoundingClientRect();
  return { box, picture, size: picture ? box.width : parseFloat(style.fontSize), color: style.color, text: el.textContent.trim(), src: el.currentSrc };
}

function travel(a, b) {
  const A = measure(a), B = measure(b), style = getComputedStyle(b), own = b.getBoundingClientRect();
  if (!A.box.width || !B.box.width) return;
  const same = A.text === B.text && A.src === B.src, scale = A.size / B.size;
  // The point that lands exactly: the start of the same words, else the edge the text is aligned to, or a picture's centre.
  const at = B.picture ? .5 : same ? 0 : { center: .5, right: 1, end: 1 }[style.textAlign] || 0;
  const x = r => r.left + r.width * at, y = r => B.picture ? r.top + r.height / 2 : r.top;
  const [ox, oy] = style.transformOrigin.split(" ").map(parseFloat);
  const dx = x(A.box) - own.left - ox - scale * (x(B.box) - own.left - ox), dy = y(A.box) - own.top - oy - scale * (y(B.box) - own.top - oy);
  run(b, [{ translate: `${dx}px ${dy}px`, scale: String(scale), color: A.color }, { translate: "0px 0px", scale: "1", color: B.color }], TRAVEL);
  if (same) run(a, [{ visibility: "hidden" }, { visibility: "hidden" }], TRAVEL);
  else run(b, [{ opacity: 0 }, { opacity: style.opacity }], FADE);
}

// Everything on the slide that neither travels nor holds a traveller.
const others = (root, travellers) => [...root.children].flatMap(el =>
  travellers.includes(el) ? [] : travellers.some(t => el.contains(t)) ? others(el, travellers) : [el]);

Deck.use({
  name: "morph",
  init(slide) {
    // An inline element can't be moved as one piece.
    slide.querySelectorAll("[data-morph]").forEach(el => { if (getComputedStyle(el).display === "inline") el.style.display = "inline-block"; });
  },
  leave(slide) { settle(); from = slide; },
  enter(slide, deck) {
    const old = from && named(from);
    from = null;
    if (!old?.size || deck.reducedMotion()) return;
    const pairs = [...named(slide)].filter(([name]) => old.has(name)).map(([name, b]) => [old.get(name), b]);
    if (!pairs.length) return;
    const travellers = pairs.map(([, b]) => b);
    mark(slide, "is-morphing");
    travellers.forEach(b => { for (let el = b; el !== slide; el = el.parentElement) mark(el, "is-traveller"); });
    pairs.forEach(([a, b]) => travel(a, b));
    // The slide is there at once, for the traveller's sake, so the rest of it fades in on its own.
    others(slide, travellers).forEach(el => { if (!el.matches("[data-r]") && !el.querySelector("[data-r]")) run(el, [{ opacity: 0 }, { opacity: getComputedStyle(el).opacity }], FADE); });
    for (const pseudoElement of ["::before", "::after"]) run(slide, [{ opacity: 0 }, { opacity: getComputedStyle(slide, pseudoElement).opacity }], { ...FADE, pseudoElement });
  },
  motion(reduced) { if (reduced) settle(); }
});
