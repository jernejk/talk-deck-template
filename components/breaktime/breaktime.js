/* A break that says until when. data-minutes="15" starts when you arrive on its slide: land at 9:55 and the room reads
   9:55 – 10:10. data-from="12:00" data-to="13:00" is fixed, for a day that keeps to its schedule. The first kind can be
   changed on the slide while the room looks on: ↑ and ↓ move the end to the next five minutes, and the small buttons do
   the rest. data-adjust="off" locks it, data-adjust="on" opens a fixed one too. The times are the wall clock's, so a
   laptop that slept is right again at once, and they last until the break is over, also through a reload. */
const MINUTE = 60000, FIVE = 5 * MINUTE, HOUR = 60 * MINUTE;
const PASSING = 20000; // Seen for less, the slide was only passed on the way: the break starts when you arrive for real.
const OVER = 10 * MINUTE; // A break that has ended stays as it was for this long. After that, arriving starts the next one.
const SLIP = 18 * HOUR; // A typed end this far away is a slip: for a break that starts at 10:00, 9:50 would be tomorrow's.
// The audience's phones show how long the break is, never a start of their own.
const phone = matchMedia("(any-pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches;
const breaks = [];
let deck = null;

const minute = at => at - at % MINUTE;
const nextFive = at => (Math.floor(at / FIVE) + 1) * FIVE;
const lastFive = at => (Math.ceil(at / FIVE) - 1) * FIVE;
const clock = text => { const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(text || ""); return m && m[1] < 24 && m[2] < 60 ? [m[1], m[2]] : null; };
// "13:00" on the day of `near`, or some days later. By the calendar: twice a year a day has 23 or 25 hours.
const on = (text, near, days = 0) => { const d = new Date(near); d.setDate(d.getDate() + days); return d.setHours(...clock(text), 0, 0); };
// The first "13:00" after a moment, so the end of a break over midnight is right too.
const after = (text, from) => on(text, from) > from ? on(text, from) : on(text, from, 1);
const nearest = (all, away) => all.reduce((a, b) => away(b) < away(a) ? b : a);
const length = ms => {
  const min = Math.ceil(ms / MINUTE), h = Math.floor(min / 60);
  return min < 100 ? `${min} min` : `${h} h${min % 60 ? ` ${min % 60} min` : ""}`;
};
const digits = at => { const d = new Date(at); return [d.getHours(), d.getMinutes()].map(n => String(n).padStart(2, "0")).join(":"); };

// 12 or 24 hours: as the slide says (data-clock), else as the deck's country does (lang="en-AU"), else as this computer does.
function formatFor(el) {
  const { lang } = document.documentElement, country = lang.includes("-"), own = !country && navigator.languages.find(l => l.startsWith(`${lang}-`));
  const hourCycle = { 12: "h12", 24: "h23" }[el.dataset.clock] || (country ? undefined : new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hourCycle);
  return new Intl.DateTimeFormat(own || lang || undefined, { hour: "numeric", minute: "2-digit", hourCycle });
}
// 9:55 – 10:10 am: one "am" for both, in the order the language wants. A range over midnight would name the dates.
function partsOf(format, from, to) {
  if (new Date(from).toDateString() === new Date(to).toDateString()) return format.formatRangeToParts(from, to);
  return [...format.formatToParts(from), { value: " – " }, ...format.formatToParts(to).map(part => ({ ...part, source: "endRange" }))];
}

function build(slide, el, n) {
  const { minutes, from: first, adjust } = el.dataset, last = clock(el.dataset.to) && el.dataset.to;
  const fixed = Boolean(first), span = (Number(minutes) || 0) * MINUTE, adjustable = adjust ? adjust !== "off" : !fixed;
  if (!span && !last || fixed && !clock(first)) return void console.warn(`#${slide.id}: a .breaktime needs data-minutes="15", or data-from="12:00" and data-to="13:00".`);
  // Another schedule in the file is another break, also while the old one is still on.
  const format = formatFor(el), key = `breaktime ${location.pathname} ${slide.id} ${n}${fixed ? ` ${first} ${last || minutes}` : ""}`;
  const sounds = [...el.querySelectorAll("audio")]; // components/cue rings one when the break is over
  el.innerHTML = `
<p class="breaktime-range" aria-live="polite"><span class="breaktime-length"></span><span class="breaktime-times"><time class="breaktime-from"></time><time class="breaktime-to"></time></span></p>
<div class="breaktime-bar" aria-hidden="true"><i></i></div>
<p class="breaktime-left" role="timer"></p><p class="breaktime-end sr-only" aria-live="polite"></p>
<div class="breaktime-tools" data-min-text="0">
<button type="button" class="btn" data-break="less" aria-label="End 5 minutes earlier">−5 min</button><button type="button" class="btn" data-break="more" aria-label="End 5 minutes later">+5 min</button><button type="button" class="btn" data-break="now">Start now</button><span class="breaktime-exact"><input type="time" data-break="from" aria-label="The break starts at"> – <input type="time" data-break="to" aria-label="The break ends at"></span></div>`;
  el.append(...sounds);
  el.classList.toggle("is-fixed", fixed);
  el.classList.toggle("is-adjustable", adjustable);
  const part = name => el.querySelector(`.breaktime-${name}`), start = el.querySelector('input[data-break="from"]'), end = el.querySelector('input[data-break="to"]');
  const t = { el, slide, adjustable, from: 0, to: 0, since: 0, plan: 0, byHand: false, state: "", rang: 0, id: 0 };
  try { Object.assign(t, JSON.parse(sessionStorage.getItem(key))); } catch {}

  const open = () => slide.classList.contains("is-active");
  const endOf = from => {
    if (!last) return from + span;
    const today = on(last, from), next = after(last, from);
    // One that starts when you arrive ends today, or after midnight if that is less than half a day away. Else it is over.
    return fixed || next - from < 12 * HOUR ? next : today;
  };
  const done = () => !t.to || Date.now() > t.to + OVER;
  // A fixed one is the one that is on, else the one nearest to now. Times set by hand are for that one, not for tomorrow's.
  const keepTo = now => {
    const all = [1, 0, -1].map(day => on(first, now, day)).map(from => ({ plan: from, from, to: endOf(from), byHand: false }));
    const planned = nearest(all, ({ from, to }) => Math.max(from - now, now - to, 0));
    const runs = now < Math.min(t.to + OVER, planned.from); // until the next morning, say
    if (!t.byHand || t.plan !== planned.plan && !runs) Object.assign(t, planned);
  };
  const save = () => { try { sessionStorage.setItem(key, JSON.stringify({ from: t.from, to: t.to, since: t.since, plan: t.plan, byHand: t.byHand })); } catch {} };

  function render() {
    const now = Date.now(), { from, to } = t;
    t.state = !to ? "" : now >= to ? "over" : now >= from ? "on" : "soon";
    // Only the times: hours away, as in a rehearsal the evening before, and in the picture of the next slide.
    const near = open() && (t.state === "over" ? now - to < HOUR : t.state === "soon" ? from - now <= HOUR : true);
    el.classList.toggle("is-started", Boolean(to));
    for (const state of ["on", "over", "soon"]) el.classList.toggle(`is-${state}`, near && t.state === state);
    el.style.setProperty("--left", t.state === "on" ? ((to - now) / (to - from)).toFixed(3) : t.state === "over" ? 0 : 1);
    part("left").textContent = !near || !to ? "" : t.state === "over" ? "Time’s up" : t.state === "soon" ? `Starts in ${length(from - now)}` : to - now <= MINUTE ? "Last minute" : `${length(to - now)} left`;
    if (!to || t.shown === `${from} ${to}`) return;
    t.shown = `${from} ${to}`;
    let into = part("from"), gap = "";
    [["from", from], ["to", to]].forEach(([name, at]) => { part(name).replaceChildren(); part(name).dateTime = digits(at); });
    partsOf(format, from, to).forEach(({ type, value, source }, i, all) => {
      if (source === "endRange") into = part("to");
      if (!value.trim() && all[i + 1]?.type === "dayPeriod") return void (gap = value); // it goes with the "am", so it is as small
      const small = type === "dayPeriod" || /^\s\p{L}[\p{L}.]*\s?$/u.test(value); // " Uhr" too
      into.append(small ? Object.assign(document.createElement("small"), { textContent: gap + value }) : value.replace(/^\s*[–—~]\s*$/, " – "));
      gap = "";
    });
    if (document.activeElement !== start) start.value = digits(from);
    if (document.activeElement !== end) end.value = digits(to);
    if (open()) fit();
  }

  // One line at any width, whatever the language makes of the times. The browser says when the slide has a size, a new one too.
  function fit() {
    const range = part("range");
    if (!range.clientWidth) return;
    el.style.setProperty("--fit", 1);
    if (range.scrollWidth > range.clientWidth) el.style.setProperty("--fit", (range.clientWidth / range.scrollWidth * .99).toFixed(3));
  }
  new ResizeObserver(fit).observe(part("range"));

  function tick() {
    clearTimeout(t.id);
    const was = t.state, now = Date.now();
    if (fixed) keepTo(now); // left open overnight, it is today's break
    render();
    const ends = t.state === "over" && was && was !== "over";
    if (ends || t.state !== "over") part("end").textContent = ends ? "Time’s up" : ""; // read out, once
    // Once for each end: a laptop can sleep through the start, and a clock that is put right can come past the end again.
    if (ends && t.rang !== t.to && now - t.to < MINUTE) {
      t.rang = t.to;
      el.dispatchEvent(new CustomEvent("timer:end", { bubbles: true }));
    }
    if (open()) t.id = setTimeout(tick, 10010 - now % 10000);
  }
  t.tick = tick;

  t.arrive = () => {
    const now = Date.now();
    if (fixed) keepTo(now);
    else if (done()) {
      const to = phone ? 0 : endOf(minute(now));
      Object.assign(t, { from: Math.min(minute(now), to), to, since: now, seen: performance.now(), byHand: false });
      save();
    }
    t.state = "";
    tick();
  };
  // By two clocks: one stands still while the laptop sleeps, and the other can be put back.
  const passed = () => !fixed && !t.byHand && t.since && Math.max(Date.now() - t.since, performance.now() - t.seen) <= PASSING;
  t.forget = () => { try { if (passed()) sessionStorage.removeItem(key); } catch {} };
  t.leave = () => {
    clearTimeout(t.id);
    if (!passed()) return;
    t.from = t.to = 0;
    save();
    render();
  };

  function set(from, to) {
    Object.assign(t, { from, to, byHand: true });
    save();
    tick();
    if (!deck.reducedMotion()) part("times").animate([{ opacity: .25 }, { opacity: 1 }], { duration: 400, easing: "ease-out" });
  }
  t.more = () => set(t.from, nextFive(Math.max(t.to, Date.now())));
  t.less = () => {
    const to = Math.max(lastFive(t.to), nextFive(Math.max(t.from, Date.now())));
    if (to < t.to) set(t.from, to); // in the last five minutes there is no earlier one left
  };
  t.now = () => {
    const from = minute(Date.now()), to = t.to || endOf(from);
    set(from, fixed || !last ? from + (t.to ? t.to - t.from : span) : to > from ? to : nextFive(from));
  };
  // Typed times count when the field is left or Enter is pressed, not while the room could see half of one.
  const typed = input => {
    const { value } = input, ends = input === end;
    const at = !clock(value) ? 0 : ends ? after(value, t.from) : nearest([0, 1, -1].map(day => on(value, t.from, day)), at => Math.abs(at - t.from));
    if (at && ends && at !== t.to && at - t.from < SLIP) set(t.from, at);
    else if (at && !ends && at !== t.from) set(at, at < t.to ? t.to : at + t.to - t.from);
    start.value = digits(t.from);
    end.value = digits(t.to);
  };
  el.addEventListener("click", e => {
    const job = e.target.closest("button[data-break]")?.dataset.break;
    if (!job) return;
    t[job]();
    if (e.detail > 0) slide.focus({ preventScroll: true }); // after a mouse click, Space belongs to the slides again
  });
  for (const input of [start, end]) {
    input.addEventListener("blur", () => typed(input));
    input.addEventListener("keydown", e => {
      if (e.key === "Escape") input.value = digits(input === end ? t.to : t.from);
      if (e.key === "Escape" || e.key === "Enter") slide.focus({ preventScroll: true });
    });
  }
  part("length").textContent = last ? `until ${format.format(on(last, Date.now()))}` : length(span);
  // Nobody has looked at it since yesterday, and now it is printed, or shown as the next slide. The one on screen keeps its own time.
  t.today = () => {
    if (!fixed || open()) return;
    keepTo(Date.now());
    render();
  };
  t.today();
  return t;
}

addEventListener("keydown", e => {
  const job = { ArrowUp: "more", ArrowDown: "less" }[e.key];
  if (!job || e.defaultPrevented || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
  const t = breaks.find(t => t.slide === deck.current() && t.adjustable && t.to && deck.mediaVisible(t.el));
  if (!t || document.querySelector("dialog[open]") || deck.ownsKeys(e.target) || e.target.closest?.(".notes-panel")) return;
  e.preventDefault();
  t[job]();
});
const inView = job => breaks.filter(t => t.slide.classList.contains("is-active")).forEach(t => t[job]());
// A page in the background is late with its minutes. A reload is a way to leave, too.
document.addEventListener("visibilitychange", () => inView("tick"));
addEventListener("pagehide", () => inView("forget"));

const each = (slide, job) => breaks.filter(t => t.slide === slide).forEach(t => t[job]());
Deck.use({
  name: "breaktime",
  init(slide, api) { deck = api; breaks.push(...[...slide.querySelectorAll(".breaktime")].map((el, n) => build(slide, el, n)).filter(Boolean)); },
  enter: slide => each(slide, "arrive"),
  leave: slide => each(slide, "leave"),
  still: () => breaks.forEach(t => t.today()) // the picture of a slide is a copy, so it can be any of them
});
