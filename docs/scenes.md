# Scenes: step-driven animations

A scene is an animation with its own page, shown on a slide in a frame. Each Space plays one step, and the arrows walk back through held frames. Use one when a slide has to show a mechanism move: requests crossing a network, a queue filling, a cache warming up. For a small diagram that only loops or draws in, `figure.motion` is enough ([motion.md](motion.md)).

A scene is a separate HTML file, so you can open it on its own, step it with the arrow keys and shoot each step with `npm run stills`. The deck owns the keys: the frame never takes focus, and the deck tells it which step to show.

The `scene` slide pattern (`slides/scene.html`) shows one: a page load that makes many round trips to the database, then one. Its scene is `slides/assets/scenes/round-trips.html`, and its numbers come from `slides/assets/data/round-trips.js`.

## On the slide

```html
<figure class="scene" data-steps="3" style="--ratio:2.667;--h:62vh">
  <iframe class="scene-frame" data-src="assets/scenes/round-trips.html" title="What the scene shows, for screen readers" tabindex="-1"></iframe>
  <img class="scene-poster" src="assets/scenes/round-trips.png" alt="What the last step shows">
  <figcaption><b>Drawn</b>a sample scene with sample numbers</figcaption>
</figure>
```

- `data-steps` is the scene's step count. The deck adds that many hidden `data-step` markers to the slide, so it counts the presses even before the frame has loaded. If the scene declares a different count, the deck logs an error and QA fails.
- `--ratio` is the frame's width over height; match it to the scene's stage. `--h` caps the height and `--w` the width.
- `.scene--full` makes the frame fill the slide. Keep a title on the slide (it can be visually hidden) for the overview and screen readers.
- Other `data-step` elements on the slide still work. The scene's step is the number of its own markers shown. To reveal a caption together with a scene step, write the markers yourself, `<i class="scene-step" data-step="name"></i>`, one per step, and give the caption the same `data-step` name.
- `img.scene-poster` is a still of the scene's last step, drawn in the frame's place. Give every scene one: print in the browser shows each slide at its end state, and a frame that was never opened prints blank, so print shows the poster instead (`npm run pdf` shows the scene itself, and each of its steps with `--steps`). It also stands behind Retry when the frame fails. It is an ordinary image, so it works before the frame loads, offline and in a single-file deck. Shoot it from the scene on its own (`?still&step=3` at the stage's size, so it carries the page's own light colours, which read well on paper), or copy the last still from `npm run stills`, and shoot it again when the scene changes.
- The frame loads when its slide or the slide before it opens. Off its slide, the scene stops all motion and holds its frame. A Space pressed while it loads plays once it is ready; arriving from the slide after, it opens on its last step, settled.
- A frame that doesn't say it is ready within 10 seconds, or 1.5 seconds after its page has loaded (a missing file, a page without `scene-frame.js`), fails: the figure shows "This scene didn’t load" with a Retry button, the console logs an error (so QA fails), and the scene's steps not yet shown leave the slide, so Space moves on, and a step back takes the one it hides off too. They come back only when the frame says it is ready (late, or after Retry), and then only the ones after the last thing revealed on the slide: a caption shown meanwhile stays shown. `data-timeout="20000"` on the figure gives a slow page longer.
- The deck listens only to its own frame, and only from the origin it loaded: a scene that redirects to another origin fails the same way. A `file://` deck and a single-file deck have opaque origins, which is the only origin accepted there.
- Say in the caption or the notes that the scene is drawn, and which numbers are real.

## The scene page

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Many round trips, then one</title>
<style>
  #stage{color:var(--ink,#1d1d1f);font-family:var(--sans,system-ui,sans-serif)}
  body{background:var(--bg,#fff)}
  .box{position:absolute;top:0;width:330px;height:160px;border-radius:var(--radius,18px);background:var(--panel,#f4f4f5)}
  .fill{width:0;transition:width .9s}          /* changes between held frames can transition */
  .at-2 .warning{opacity:1}                    /* shown from step 2 on */
</style>
</head>
<body>
<div id="stage" data-steps="3" data-width="1600" data-height="600">
  …the drawing, laid out in stage pixels…
</div>
<script src="../data/round-trips.js"></script>
<script src="scene-frame.js"></script>
<script>
Scene.define({
  init(s) { /* build what depends on data, once */ },
  render(step, s) { /* draw the held frame of this step, from the step number alone */ },
  play(step, s) { /* optional: motion into this step; end on render(step)'s frame */ }
});
</script>
</body>
</html>
```

- `#stage` is laid out in fixed pixels (`data-width` × `data-height`, default 1920 × 1080) and scaled to fit the frame, so text sizes and positions never reflow. Write type sizes for that canvas: 26 px is about the smallest that reads from the back of a room on a 1600-wide stage.
- `scene-frame.js` is the runtime. It sits beside the scene; `npm run add` and the build copy it there from `components/scene/`, and `npm run upgrade` refreshes the copy.
- Colour and type come from the deck's theme: the deck sends `--bg`, `--panel`, `--panel-2`, `--ink`, `--muted`, `--rule`, `--accent` (the slide's colour), `--on-accent`, `--a0`…`--a6`, `--ok`, `--signal`, `--sans`, `--mono`, `--display`, `--radius`, `--ease` and `--title-weight`. Give each a fallback, so the page also looks right on its own. In the deck the page background is transparent and the slide shows through.
- Keep it self-contained: no network, no CDN, no web fonts. It runs from `file://`, and `npm run inline` folds it into a single-file deck as a `data:` page. The deck marks the page as embedded with `#embed` in its fragment, so write `data-src` without `?query`.

## The step API

`Scene.define({ init, render, play })`, all optional:

| Hook | When | Rule |
|---|---|---|
| `init(s)` | once, before the first frame | build lists and read data |
| `render(step, s)` | every held frame: on entry, jumping, stepping back, after reduced motion, after motion is cut short | draw the step from the step number alone, so jumping to step N gives the same frame as stepping there |
| `play(step, s)` | one step forward, with motion on, on the open slide | starts from the held frame of `step − 1`, which the runtime has just drawn; must end on `render(step)`'s frame, usually by calling it last |

Without `render`, the stage's `data-step="N"` attribute and its `at-1` … `at-N` classes (every step reached so far) are enough for a scene in CSS alone. With `render` but no `play`, CSS transitions between the two held frames are the motion.

The runtime cancels motion it started for you, so a scene can never be left half way: use these instead of `setTimeout`, `requestAnimationFrame` and `el.animate`.

| `s.` | Does |
|---|---|
| `after(ms, fn)` | calls `fn` after `ms`, unless the step changes first |
| `loop(fn, ms)` | calls `fn(elapsed, progress)` every frame for `ms` (or until `fn` returns `false`) |
| `animate(el, keyframes, options)` | `el.animate()`, cancelled with the step, including a finished one that still holds its last keyframe (`fill: "forwards"`); returns a promise that resolves `true` when it ran to the end and `false` when it was cancelled, so `if (!await s.animate(…)) return;` stops a play that was cut short |
| `data(path, fallback)` | a value from `window.SCENE_DATA` by dotted path |
| `fill(root)` | fills every `[data-n="path"]` with its value; `data-fmt` adds a unit: `ms`, `x` (×) or `pct` (%). Runs once on `define` |
| `step`, `steps`, `stage` | the current step, the step count and the stage element |
| `reduced`, `active`, `embedded` | reduced motion is on, the slide is open, the page runs in a deck |
| `busy` | how much tracked motion is running; QA reads it |
| `go(n, { instant })`, `settle()` | jump to a step; cancel motion and redraw the held frame |

Every step change cancels the motion of the step before. Leaving the slide, the deck's idle rest (`idle` in the config) and reduced motion all settle the scene: motion stops, the held frame is drawn again, and CSS animations pause. Stepping back is always instant.

## Numbers from the deck

Keep the numbers a scene shows in a data file the deck owns, so the slide, the notes and the scene agree:

```js
// assets/data/round-trips.js
window.SCENE_DATA = Object.assign(window.SCENE_DATA || {}, {
  roundTrips: { rows: 6, msPerTrip: 20 }
});
```

The scene loads it with a `<script>` before `scene-frame.js` and reads it with `s.data("roundTrips.rows", 6)` or `<b data-n="roundTrips.msPerTrip" data-fmt="ms"></b>`. A missing value shows `?` and logs a warning. A `.js` file, not JSON, because `fetch` doesn't work from `file://`. Quote only measured numbers as measured; sample numbers say so in the caption.

## Pacing

- Animate the mechanism first, then the fix. Let the room see the problem move before you show the answer.
- One idea per step. If you say two things on a Space, make it two steps.
- Make motion a little slower than feels natural: about a second for one trip, with a beat before the result lands. You know what's coming; the room doesn't.
- Let the last frame of each step say it without the motion: the number, the label and the state are all there when the motion stops. That frame is what reduced motion, screenshots and a late arrival see.
- Count with the room. A counter that ticks as each trip lands beats a total that appears at the end.
- Keep looping motion (a pulse, a waiting spinner) for the held frame, and keep it quiet; the deck pauses it when idle.

## Check it

- Open the scene file on its own: Space, → or a click steps forward, ← steps back, Home and End jump, and a counter shows the step. `?step=2` opens on a step, and `?still` is the standalone preview switch: no motion and no counter, for looking at held frames or shooting a poster.
- `npm run stills` doesn't use `?still`: it shoots the embedded page through the real deck with reduced motion on, so each still is the held frame in the deck's template. It shoots every step of every scene, over `file://` with the network off, into `qa/stills/<deck>/<slide>-<step>.png`, with `sheet.png` beside them. `--theme`, `--slides`, `--scale 2`, and `--full` (the whole slide) narrow or widen it.
- `npm run qa` plays every scene, each by its own steps, so a slide can hold several scenes and other `data-step` elements: each step forward and back, with and without motion; leaves mid-motion and checks the frame settles; re-enters from before (step 0) and after (the last step); turns on Reduce motion from Options; and, on every scene slide, presses Space before the frame has loaded, which must play once it is ready (it holds each page back for half the figure's `data-timeout`, at most 1.5 s, so a short timeout still passes). A page error in the frame fails QA too.
- Read the stills at the size you present. Check the held frame of every step, not just the last.
