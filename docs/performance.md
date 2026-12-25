# Performance

A deck sits idle on one slide for minutes at a time, often on a phone in someone's hand. Anything that keeps animating, repainting or running script while nobody is looking turns into heat and battery drain. `npm run perf` measures that.

## Measure

```sh
npm run perf                              # the catalog here, or site/ in a standalone deck
npm run perf -- examples/launch-night     # one deck
npm run perf -- <deck> --slide kickoff    # one slide, by id or number
npm run perf -- <deck> --size 390x844     # a phone-sized viewport
```

It opens each slide in headless Chromium with the GPU on, waits for the entrance to settle (`--settle`, 1500 ms), then records two seconds of idle (`--window`). Each row shows:

| Column | Meaning |
|---|---|
| `main%` | The page's main-thread time as a share of one core. An idle text slide sits near 0%. |
| `all%` | CPU across every browser process (renderer, GPU, browser), so compositing and raster work count. Any running animation costs about 4% here. |
| `layout/s` | Layouts per second. Above zero at idle means something keeps changing size or position. |
| `style/s` | Style recalculations per second. 60 means something updates every frame. |
| `anims` | CSS and Web Animations running in the page. |

Under each row, `repaints:` names any looping animation of a property other than `transform` or `opacity`, with the share of the screen it covers. Those repaint on every frame they change.

A slide is flagged when its main thread is over `--max-cpu` (5%), when all processes are over `--max-total` (25%), when style recalculates 30 or more times a second, when a looping animation repaints 10% of the screen or more, when animations run on a slide that isn't showing, when a hidden iframe keeps animating, or when an SVG with SMIL animation keeps running off-slide. Flags set exit code 1. A flag on a slide that animates on purpose, like a live graph, is fine once you've looked at it. Off-slide work never is. The summary converts the average into CPU-minutes an hour.

These are desktop Chromium numbers, and CPU time is not watts. A phone's cost differs by browser, screen and refresh rate rather than by a fixed factor. To check a real iPhone, connect it to a Mac, open Safari's Develop menu, pick the page and record a Timelines run. Without the GPU, headless Chromium composites in software and a full-screen glide looks ten times costlier than it is, which is why the tool asks for the GPU.

## Common causes and fixes

- **Animations on hidden slides.** The core pauses CSS animations on inactive slides and stops painting them once they fade out, so a deck gets this for free. Script-driven work doesn't: gate `requestAnimationFrame` loops, timers and canvas drawing on the slide's `is-active` class, or start and stop them from a `Deck.use` plugin.
- **SMIL inside SVG.** CSS can't pause it. Call `svg.pauseAnimations()` when the slide leaves and `unpauseAnimations()` when it returns.
- **Embedded pages.** An iframe keeps running its own animations whether or not its slide is showing. Load it when its slide opens, or have the embedded page pause itself when it isn't visible.
- **Full-screen effects that repaint every frame.** Animating a custom property, a gradient position or `box-shadow` repaints the whole area each frame. Draw the effect once on its own element and animate that element's `transform` or `opacity`, as the core's drifting glow does. `steps()` cuts repaints but not the per-frame style work, and it looks choppy.
- **Two animations on one property.** Chrome plays a `transform` or `opacity` loop on the compositor, for free, only while no other animation on that element has a hold on the same property. An entrance with `both` keeps its hold for good, so `animation: pop .8s both, bob 7s infinite` with a `transform` in each does style work on every frame, even on an idle slide. Let the entrance use `scale`, `rotate` or `translate` and leave `transform` to the loop, as `mascot-in` does. `tools/tests/idle.test.mjs` checks every pattern for it. (A `var()` in the keyframes is fine: measured at 0 recalculations a second.)
- **Background motion.** A slide of text lets the corner glow settle in 0.9 seconds. Covers, closing slides and slides with `data-chrome="off"` keep the continuous drift. Use `data-glow="drift"` on a slide where motion helps. Reduced motion still switches the effect off.
- **Long idle.** After 90 seconds without input the core pauses every looping animation on the active slide, and SMIL in its SVGs, until the next key, tap or mouse move. Set `"idle"` in the config block to change the seconds, or `0` to turn it off. Script-driven loops should check `document.documentElement.classList.contains("is-resting")`.
- **`backdrop-filter` over moving content.** The blur is recomputed every time anything behind it changes. Keep blurred panels over static backgrounds.
- **Slides far from the current one.** The browser skips every slide but the current one, the one before it and the two after it (`content-visibility` in the core), so a long deck opens as fast as a short one. A laptop then lays the far slides out one at a time, which loads the pictures in their styles; a phone doesn't. A far slide keeps its state but has no layout, so measure elements in a plugin's `enter`, not in `init`: measuring there makes the browser lay the slide out after all.
- **Pictures on load.** Put `loading="lazy"` on every `<img>` after the first slide, as the patterns do. On a phone the picture then loads when its slide comes near, so the first slide doesn't share the room's network with all the others. A laptop loads every picture as soon as the deck is up, and so does a tablet in full screen, so a talk never waits for the network. `npm run lint` names the slides that don't (`lazy-pictures`).
- **Big media on load.** `preload="auto"` on several videos downloads them all at once on a phone's connection. Video patterns keep the clip URL in `data-src` with `preload="none"` and a local `poster`. The engine sets `src` once, when the slide or step first appears. Existing `src` markup still works, but browsers can fetch those clips before the slide opens. A successful metadata QA probe is not a measurement of cold-start loading.

## Phones and zoom

Phones get the native portrait layout by default; a deck's `resolution` applies only where there's a mouse or trackpad. A forced preview (`?res=1920x1080`) on a phone draws a full projector-size page and shrinks it to fit, so pinch-zooming into it makes the browser redraw that page at a much higher resolution. Keep forced previews for checking the layout, not for reading the deck on a phone.
