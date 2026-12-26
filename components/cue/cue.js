/* A sound at one moment: <audio class="cue" src="assets/bell.mp3" preload="none">. Inside a .timer or a .breaktime it plays
   when the time is up, elsewhere on the step that data-on names (or its number on the slide). It plays only on a press forwards: never on
   the way back, on a jump or on End, and it stops when its step or its slide goes. M switches the deck's sounds off and on;
   the button is there only in a deck that has a cue. A phone starts with them off, so a room that follows along stays quiet. */
const phone = matchMedia("(any-pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches;
let sound = !phone, button = null, deck = null;

const CLOCK = ".timer, .breaktime";
const cues = slide => [...slide.querySelectorAll("audio.cue")];
const onStep = slide => cues(slide).filter(a => !a.closest(CLOCK));
const stop = a => { a.pause(); a.currentTime = 0; deck.forget(a); }; // B doesn't bring it back either
// Loading inside a press is also what lets Safari play the sound later without one, when a timer ends.
const ready = slide => { if (sound) cues(slide).filter(a => a.paused).forEach(a => { a.load(); a.preload = "auto"; }); };

function play(a) {
  if (!sound) return;
  a.currentTime = 0;
  a.play().catch(() => {}); // refused or missing: the deck goes on without it
}

function addControl() {
  button = Deck.control({
    label: "Sound", key: "m", pressed: sound, yields: true,
    action(btn) {
      sound = !sound;
      btn.setAttribute("aria-pressed", String(sound));
      if (sound) ready(Deck.current()); else Deck.slides().forEach(slide => cues(slide).forEach(stop));
      Deck.toast(sound ? "Sound on" : "Sound off", 1600);
    }
  });
}

const at = (slide, group) => {
  const groups = Deck.stepGroups(slide), n = groups.findIndex(g => g[0] === group[0]);
  return a => /^\d+$/.test(a.dataset.on) ? Number(a.dataset.on) === n + 1 : a.dataset.on === groups[n]?.[0].dataset.step;
};

Deck.use({
  name: "cue",
  init(slide, api) { deck = api; if (!button && cues(slide).length) addControl(); },
  enter: ready,
  step(group, slide, { jump }) {
    const mine = onStep(slide);
    if (jump) mine.forEach(stop); else mine.filter(at(slide, group)).forEach(play);
  },
  unstep(group, slide) { onStep(slide).filter(at(slide, group)).forEach(stop); },
  // A timer's bell stops when its timer leaves, whichever way the step went.
  media(slide) { cues(slide).filter(a => a.closest(CLOCK) && !deck.mediaVisible(a.closest(CLOCK))).forEach(stop); },
  leave(slide) { cues(slide).forEach(stop); }
});

addEventListener("timer:start", e => ready(e.target.closest(".slide")));
// Also from behind the standby slide: the exercise goes on while the room reads the Wi-Fi password.
addEventListener("timer:end", e => { if (deck.mediaVisible(e.target) || deck.mediaVisible(e.target, deck.talk())) cues(e.target).forEach(play); });
