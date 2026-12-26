# Components

A component is a folder in `components/` holding `<name>.css`, plus `<name>.js` when it needs behaviour. `npm run build` adds it to `components/components.css` and `components/components.js`, the two files every deck loads, so build after each change to see it. The build also checks that some slide in `slides/` uses it, so every component appears in the catalog.

The core (`core/deck.css`, `core/deck.js`) owns the slide frame, base type (`.eyebrow`, `.title`, `.sub`, `.lede`, `.hint`, `.ask`), layout (`.split`, `.cols` with `.card`, `.flow`, `.stage`), step reveals, the controls and the plugin API. Everything else is a component.

## Adding a component

1. Create `components/<name>/<name>.css` and name the root class after the folder (`.cli`, `.code`).
2. Style it with theme tokens (see docs/styles.md) and `var(--accent)` for the slide's colour. Give any new token a fallback, such as `var(--cli-bg,#0b0d10)`, so existing templates keep working. A token that derives from the slide's colour must be declared on the component root, as `.cli{--cli-accent:var(--accent)}` is, because on `:root` it would freeze. Scale accent glows from `--shot-glow` so a theme can turn them off. Hard-coded colours belong only in drawn mock-ups of real apps.
3. Set `--rise:1` on the root to make it fade up with the slide. Entrances are staggered in document order, and elements inside a step wait for their step.
4. Add a `@media (prefers-reduced-motion:reduce)` rule for every animation, and a `@media screen and (max-aspect-ratio:1/1)` rule if it must stack on a phone.
5. Put behaviour in `<name>.js`. The build wraps each file in its own scope:

   ```js
   Deck.use({
     name: "cli",
     init(slide, deck) {},             // once per slide, before the first render; a far slide has no layout yet, so measure in enter
     enter(slide, deck) {},            // the slide became active
     leave(slide, deck) {},            // it stopped being active
     step(elements, slide, deck) {},   // Space revealed a step group; End reveals all that are left, each with deck.jump set
     unstep(elements, slide, deck) {}, // going back hid it again
     rest(slide, deck) {},             // the active slide entered idle rest
     wake(slide, deck) {},             // idle rest ended
     blank(slide, on, deck) {},        // the room can't see this slide any more (B: a black screen, or the standby slide in front of it), or it's back
     motion(reduced, deck) {},         // reduced motion turned on or off (Options or system setting)
     still(slide, deck) {}             // draw the steps that are shown, at once and without motion: on a copy of the slide for the presenter window, and on the slide itself before and after printing
   });
   ```

   `deck` provides `config`, `slides()`, `current()` (the slide the room sees, which can be the [standby slide](standby.md) in front of the talk), `talk()` (the slide the talk is on), `mediaVisible(element, slide)`, `ownsKeys(element)` (a field, a player or an editor that keeps its keys to itself), `forget(media)` (a sound or film that B stopped doesn't come back with its slide), `goTo(slide)`, `openDialog(dialog, invoker)`, `reducedMotion()` and `control({ label, key, action, bar, yields })`, which adds a button to the Options menu (or to the control bar with `bar: true`, for something used mid-talk) with a one-letter key (taken keys are refused with a warning). With `yields: true` a deck's own control may take the key, as it may for S and M. `components/rehearse/` uses it. Write `still` only if the component draws its steps itself, as `zoom` and `walk` do; steps that only appear need nothing. A hook that throws logs an error without stopping the deck, and QA fails on the error.
6. Use it in a slide pattern, new or existing (see docs/slides.md).
7. Run `npm run build`, then `npm run qa`, and look at the catalog screenshots in every template.

`components/cli/` is a compact worked example: tokens with fallbacks, `--rise`, a reduced-motion rule, a portrait rule, and a four-line plugin that numbers the lines so CSS can stream them in. For animated diagrams and custom motion that starts and stops with its slide, see [motion.md](motion.md). For a bigger animation that plays one step per Space in its own page, see [scenes.md](scenes.md).

## Reference

| Component | What it is | Markup and options | JS |
|---|---|---|---|
| `about` | Speaker slide layout | `.slide--about` with `.about-portrait`, `.about-panel`, `.about-logo`, `.about-name`, `.about-summary`, `.about-links`, `.about-pet` | |
| `agenda` | Numbered parts from config or sections, plus footer dots. Add `data-jump` for buttons to the first main slide of each section | `ol.agenda[data-auto]` (`--side`; `li.is-done/.is-current`; `.agenda-num`, `.agenda-title`, `.agenda-note`, `.agenda-time`), `data-agenda-current`, `.agenda-part > .text + .agenda-aside`, `.agenda-where > b + code`, `.slide--cover-split > .cover-panel + .cover-side`, `.cover-facts`; config `agenda`, `agendaDots` | yes |
| `agents` | Agent cards with a pet each, whose state and pose change on Space | `ol.agents > li.agent` (`--accent`, `--n`) with `.agent-head > .agent-avatar > i.pet` + `.agent-name` + `.agent-model`, `p.agent-task`, `ol.agent-log > li[data-state]` (`queued`, `thinking`, `coding`, `blocked`, `done`; optional `data-pose`, `data-step`) | yes |
| `backstage` | Presenter window on S: notes, the slide on screen, what the next press shows, and the clock, on your own display; see [presenter.md](presenter.md#the-presenter-window) | no markup; shares its clock with `rehearse`; adds a control through `Deck.control` | yes |
| `bleed` | Full-bleed image with the title on a scrim | `.slide--bleed`, `figure.bleed > img`, `.bleed-text`; pair with `data-ghost="off"` | |
| `bubbles` | Chat exchange | `.bubbles > .bubble` (`--me`, `small`) | |
| `callout` | Labelled aside with an accent rule | `.callout > b + p` | |
| `chapter` | Part divider with a huge outlined number | `.chapter > .chapter-num + .text` | |
| `cli` | Drawn terminal session whose lines stream in | `figure.cli > .cli-head + .cli-body > .cli-line` (`cli-user`, `cli-run`, `cli-out`, `cli-ok`, `cli-meta`; `code`, `ins`, `del`) | yes |
| `breaktime` | A break that says until when: 9:55 – 10:10, a bar that runs out and how long is left. With `data-minutes` it starts when you arrive on the slide, for a day that runs loosely; with `data-from` and `data-to` it is fixed, for a schedule. See [Breaks](standby.md#breaks) | `.breaktime[data-minutes="15"]`, `.breaktime[data-from="12:00"][data-to="13:00"]` or, from arrival until a time, only `data-to`; `.breaktime--stack` for a column; `data-adjust="on\|off"` (on for a break that starts on arrival, off for a fixed one), `data-clock="12\|24"`; an `audio.cue` inside rings at the end | yes |
| `close` | Closing slide with links and a QR code | `.slide--close`, `.close-grid`, `.close-title`, `.close-socials`, `a.close-qr > .qr-ring > .qr-card`, `.qr-label`, `.qr-url`, `.qm1`–`.qm5`, `.close-pet`; the slide id must be `close` | |
| `code` | Code card with a highlighted line | `figure.code > figcaption + ol > li` (`.hl`, `.c`; tokens `.k` `.s` `.f` `.n` `.t`, or `data-lang` to colour it with `highlight`); colours come from the `--code-*` tokens of `codetheme` | counts its lines and columns (`--lines`, `--cols`) |
| `codetheme` | Dark or light colours for every code card (`code`, `diff`, `highlight`), switched on the page; every text run, line numbers included (solid `--code-muted`, no opacity), is AA on the panel and on added, removed and highlighted lines; Paper's own colours are pale, and with Light code Paper switches to the shared light palette; `.cli` ignores the code theme and keeps its template styling | `data-code-theme="light"\|"dark"` on `<html>` (set for you), or on a slide or card to light just that part; config `"codeTheme": "dark"\|"light"` (default `dark`); `?code=light\|dark` in the URL, next to `?res=`; Options → **Light code** (saved for this deck on that device). Precedence: URL, then the saved choice, then config, then dark. Tokens `--code-bg/-ink/-muted/-border/-k/-s/-f/-n/-t/-c/-add/-del`; a template sets any of them on `:root`. `.cli` reads `--cli-*` instead: a dark drawn terminal in most templates, pale in Paper | yes |
| `compare` | Comparison table | `table.compare`, `.is-hero` column, `.is-total` row, `.num` on number cells and their headers | |
| `composer` | Drawn prompt box that types itself | `.composer > .composer-box > .composer-chips + .composer-text[data-type] + .composer-bar`; `.composer-mode`, `.composer-label` | |
| `count` | Numbers that count up when the slide opens | `[data-count="83"]` | yes |
| `cover` | Cover and section-opener layouts | `.slide--cover`, `.slide--opener`, `.cover-meta`, `data-fill` markers for `npm run new` | |
| `covers` | Cover variants: framed artwork, full-bleed photo, centred statement | `.cover--image` + `figure.cover-frame`, `.cover--photo` + `figure.cover-photo` + `.cover-links`, `.cover--center` + `.cover-rule` | |
| `cue` | One recorded sound at one moment: when a timer ends, or on a step (a payoff, a joke). It plays only on a press forwards, never on the way back, a jump or End, and stops when its step or slide goes. Behind B a step's sound waits for the slide to come back; the bell of a timer or a break rings all the same. M and Options → Sound switch the deck's sounds off and on. Phones start with them off, so a room that follows along stays quiet. A deck without a cue has no sound and no button | `audio.cue[src][preload="none"]` inside a `.timer` or a `.breaktime`, or elsewhere with `data-on="payoff"` (a step's name, or its number on the slide) | yes |
| `diff` | Code diff with added and removed lines and folded context | `figure.diff > details.diff-file` (summary: `b` + `.diff-stat` with `ins`/`del`) `+ .diff-hunk + ol > li.add/.del/(plain)` with `data-o`/`data-n` line numbers and `code`; `li.diff-fold > details` for unchanged lines; `data-step` on `li.add`; `.k .s .f .n .c` tokens; `figcaption` | yes |
| `embed` | A live HTML page in a browser frame, or a screenshot that goes live on L with a countdown | `figure.embed > .embed-bar > .embed-url` + `.embed-view > iframe.embed-frame[data-src]` (+ `img.embed-shot` for the screenshot fallback) + `figcaption > b`; `data-cap="20"` countdown; `data-logical="1080"` renders the page 1080 CSS pixels wide and scales it to fit, so a desktop page keeps its desktop layout; `--h`, `--w`, `--ratio` | yes |
| `facts` | Numbered list with rules | `ul.facts > li` | |
| `fan` | Three screenshots fanned out | `.fan > .shot.f1/.f2/.f3 + .fan-cap` | |
| `findings` | Findings with a severity dot | `ul.findings > li.is-high/is-med/is-low/is-ok > strong (span.sev) + span`; `data-step` on `li` | |
| `fold` | Collapsible block for long output that opens on click or on Space | `.folds > details.fold > summary (b + span meta) + .fold-body` (`is-prose`; lines `is-ok`/`is-bad`/`is-dim`; `--fold-h`), `p.fold-cap`; `data-step` on the body or a child opens the fold on Space and closes it on the way back | yes |
| `fx` | Orbs and rising sparks | `.fx > .orb` (`--c`, `--size`), `.sparks[data-n]` | yes |
| `ghost` | Faint outline of the slide's slot shape | added to every slide; opt out with `data-ghost="off"` | yes |
| `highlight` | Opt-in syntax colours for `.code`, `.diff` and `pre` blocks | `data-lang` on a block, a slide or `<body>`: `csharp`, `sql`, `js`/`ts`, `json`, `sh` or `auto`; `data-lang="off"` or `data-lang="none"` leaves a block, a row or a nested span untouched. Colours bare text only, keeping spans you wrote and `li.c`/`li.cm` lines; adds `.t` (type) to `.k .s .f .n .c`; colours follow the light or dark `codetheme` tokens `--code-k/-s/-f/-n/-t/-c`, and `--hl-k/-s/-f/-n/-t/-c` override one for a block. A coloured `pre` (not one inside a card) takes `--code-bg` and `--code-ink`, so its tokens sit on the panel they were chosen for. Outside the deck (a proto page): load `codetheme.css` and `highlight.css`, then `highlight.js`, and call `DeckHighlight.run(root)`, which adds `.hl-on` to the blocks it colours, or `DeckHighlight.html(text, lang)`, which returns only the spans, so put it in a wrapper with `.hl-on` or the token colours do not apply: `<pre class="hl-on"><code id="out"></code></pre>` then `out.innerHTML = DeckHighlight.html(code, "ts")` (an `off` or `none` language returns the escaped text, uncoloured); put `data-code-theme="light"` on `<html>` for the light set (without `codetheme.css` there are no `--code-*` tokens and nothing is coloured). An open `/* … */` comment carries across lines. Each file in a diff starts fresh and tracks additions and deletions separately. The `//`, `--` and `#` comments end with their line | yes |
| `kpis` | Boxed KPI cards | `.kpis > .kpi` (`strong` + `small` unit, `span` label, `em` note; `--n`, `--c`, `--w`); `.stats--cards > .stat` is an alias | |
| `ladder` | Approaches as columns | `ol.ladder > li` (`--c`; `b`, `strong`, `span`, `.tag`) | |
| `ledger` | Grid table whose columns reveal by step | `.ledger` (`--cols`) with `.h`, `.item`, `.num`, `.is-hot`, `data-step="name"` | |
| `log` | Timestamped event table with a bad row | `table.log` (thead, `tr[data-step]`, `tr.is-bad`) | |
| `mascots` | Five shapes with faces | `i.mascot.m-pentagon` (`m-octagon`, `m-diamond`, `m-hexagon`, `m-triangle`; `--s`, `--r`, `--mc`), `.mascots` cover cluster, `.mascot--corner`, `.mascot--top` | |
| `matrix` | Yes, no and partial cells for comparison tables | `table.compare.matrix`; `td.yes/.no/.part` with `span.sr` text, optional `small` | |
| `memo` | Transcript with annotated mistakes | `figure.memo > .label + .wave[data-n] + p > mark > i` | yes |
| `milestones` | Horizontal timeline of dots | `ol.milestones > li > time + strong + span` (`--n` columns, `--c` per item, `.is-now`, `data-step`) | |
| `mock` | Drawn app card with tiles | `.mock > .mock-title + .mock-sub + .tiles > .tile` (`--t`, `.is-hit`) | |
| `morph` | One object on two slides: an element travels from its place on the slide before to its place on this one, forwards and back | `data-morph="name"` on one element of each slide; see [slides.md](slides.md#carrying-an-object-to-the-next-slide) | |
| `motion` | Animated helpers for drawn SVG diagrams: strokes that draw in, a pulse, orbiting dots and dots that travel along a path; they stop off the slide and stand still with reduced motion. Recipes in [motion.md](motion.md) | `figure.motion > svg + figcaption > b` (`--w`, `--h`; `.mx-node`, `.mx-hub`, `.mx-line`); `path.mx-draw[pathLength="1"]` (`--t`, `--d`, on a step it draws when revealed); `.mx-pulse` (`--t`, `--d`, `--s`); `g.mx-orbit[transform] > circle` (`--r`, `--t`, `--i`); `g.mx-travel > path + circle` (`--t`, `--i`); `--c` colours any of them | yes |
| `numbers` | Number ledger: elements show values from the deck's `data/numbers.json`, so a story rewrite never touches a measurement; unmeasured values read TBD; `npm run numbers` checks them (docs/numbers.md) | `[data-n="path"]` (`data-n-format` `int` `decimal` `ms` `s` `duration` `percent` `ratio` `raw`, `data-n-digits`, `data-n-per`, `data-n-tbd`), `[data-n-width="path"]` (`data-n-max`, sets `--n-w`), `[data-n-hide-tbd="path"]`, `[data-n-group="chart"]`; `.numbers > .numbers-row > span + .numbers-track > .numbers-bar + b`, `.numbers-note` | yes |
| `pet` | Pixel sprite in four poses; templates bring their own images, and the default is a drawn robot | `i.pet[data-pose="wave"]` (`coding`, `thinking`, `facepalm`), `.pet--corner`, `--pw`; `p.pet-say` speech bubble (`--tail`); `ol.pets > li > p.pet-say + i.pet + b + span` lineup; `"petWalk": true` in the config walks the pet along the progress bar | yes |
| `phone` | Phone frame | `figure.phone > img` (`--ph`) | |
| `pillars` | Numbered parts with colour rules | `.pillars > .pillar` (`--c`; `i`, `strong`, `span`) | |
| `pipe` | Numbered pills, the last one lit | `ol.pipe > li > b` (`--text` variant) | |
| `player` | Video with sound and controls, trimmed with `data-start`/`data-end`, or a YouTube video that loads only on play | `figure.player[data-start][data-end] > video[controls]` (`data-autoplay` and `--h` on the figure too); the JS builds `.player-stage`, `.player-big` and `.player-bar`. YouTube: `figure.player[data-youtube][data-start] > .player-stage > img.player-poster + .player-meta (b, span, .player-note) + button.player-big`, `figcaption a.player-link`; over `file://` it opens YouTube in a new tab | yes |
| `presenter` | Presenter layouts: card, banner, facts, team | `.slide--presenter` with `.presenter-panel`, `.presenter-name`, `.presenter-links`, `.presenter-tags`; `.presenter--card` (`.presenter-side`, `.presenter-portrait`, `.presenter-badge`, `.presenter-coins`, `.presenter-focus`); `.presenter--banner`; `.presenter--facts` (`.presenter-fact`); `.presenter-team > .presenter-card` (`--n`, `--c`) | |
| `qmap` | Two-by-two quadrant map with items placed by position | `.qmap > p.qmap-y + ol.qmap-plane + p.qmap-x`; axis ends in two `span`s; `li.qmap-q` (`.is-hot`) `> b + ul > li` with `--x`, `--y` (0–100 inside the quadrant), `--c` and `data-step`; `--h` on the map | |
| `qr` | Standalone QR block for mid-talk | `.qr > a.qr-link > .qr-card > img`, `.qr-label`, `.qr-url`, `.qr-path` (with `.qr-key` for a word before it, such as “Password”); `.qr--sm`; QA decodes it against the link. For a code that isn't a link, such as the Wi-Fi's, write `span.qr-link[data-qr="WIFI:…"]`, and QA compares it with that text | |
| `quote` | Quote with an accent rule | `blockquote.quote > p + cite` (`--small`) | |
| `recipe` | Coloured takeaway rows | `.recipe > .recipe-row` (`--c`; `b`, `strong`, `span`) | |
| `rehearse` | Rehearsal timer on T: total, time on this slide, the planned window from the notes, and an on-time, behind or ahead status | no markup; optional config `duration`; adds a control through `Deck.control` | yes |
| `scene` | A step-driven animation page in a frame that advances with the deck's Space and arrows: one held frame per step, motion between them; see [scenes.md](scenes.md) | `figure.scene[data-steps] > iframe.scene-frame[data-src]` + `img.scene-poster` (the last step's still, for print and the failure fallback) + `figcaption` (`--ratio`, `--h`, `--w`; `.scene--full`; `data-timeout` ms before a silent frame shows its Retry fallback); the page loads `scene-frame.js` and calls `Scene.define()` | yes |
| `schedule` | Grid of event-day time blocks | `.schedule > .slot > time + strong + span` (`--n`, `--c`, `.is-now`) | |
| `scores` | Judge scorecards: a big score per row, the judge’s own pick flagged | `.scores` (`--n`) `> .scores-card` (`--accent`) `> h3 + p.scores-row > span + strong`; `.is-hot`; a `small` in the label adds a note | |
| `scrollshot` | Tall capture that scrolls itself | `figure.scrollshot > .scrollshot-view > img` (`--vh`), inside `.stage` | |
| `shot` | Screenshot with caption; click to zoom | `figure.shot > img + figcaption > b` (`--h`), `.swap`, `.inset` | yes |
| `srcline` | One line above the footer that names where the slide’s numbers came from | `p.srcline` with an optional `b` label | |
| `stages` | Stage cards with the current one lit | `ol.stages > li` (`strong`, `span`, `i.pin[aria-hidden]`); `li.is-current`, or with `data-step` the last revealed is current | |
| `stats` | Big numbers | `.stats > .stat` (`--n`, `--w`), `.counters`; `.stat--big > strong` for one number that fills the slide (`--size`) | |
| `sticker` | Tilted label | `.sticker` (`small`), often `data-step` | |
| `strip` | Three to five captioned images with a metric row | `.strip > figure > img + .strip-badge + figcaption > b` (`--n`, `--h`), `.strip-metrics > div > b + span` | |
| `tags` | Pills, ticks and colour legends | `.tags > span > b`, `.chips > span`, `.legend > span` (`--c`) | |
| `threads` | Drawn agent app: a thread list beside one open thread with messages and a tool call | `figure.threads > .threads-app > .threads-side` (`p.threads-name`, `p.threads-item` with its role in a `small`, `.is-on`, `.is-child`, `.is-run`, `--c`) `+ .threads-main` (`p.threads-head`, `p.threads-msg`, `.threads-msg--me`, `p.threads-tool`); `--h` | |
| `tilt` | Tilted paper or receipt | `.cover-art > figure.tilt > img` (`--rh`) | |
| `timeline` | Two-column timestamped log | `ol.timeline > li > time + span` (`--rows`) | |
| `timer` | Exercise countdown: a ring, big digits, Start/Pause, Reset and +1 min; keeps counting across slides and ends on “Time’s up”. Fires `timer:start` and `timer:end` | `.timer[data-time="5:00"]` (empty; the JS builds the face and buttons; `data-autostart` starts it when the slide opens) | yes |
| `titles` | Title configurations for any slide: stacked, extra large, centred, kicker, numeral | `.title--stack`, `.title--xl`, `.title--center`, `.title--kicker > small`, `.title--number > b` | |
| `tune` | Colourway tuner, only with `?tune` in the URL: a colour picker per surface, ink and palette token, the live contrast of each colour on `--bg` (and of `--ink` on each surface) flagged against 4.5:1 and 3:1, and Copy CSS for the changed tokens | no markup; open the deck with `?tune` and press P; without the flag it adds nothing | yes |
| `type` | Typing effect for any element | `[data-type="…"]` (`data-delay`, `data-ph`) | yes |
| `versus` | Two panels, such as a weak and a useful prompt | `.versus > .versus-panel × 2` (`.versus-chip`, `.versus-body` with `mark`, optional `.versus-verdict > b`) | |
| `video` | Muted clip that plays while its slide is open | `figure.video > video` (`--h`) | yes |
| `walk` | Code read one part at a time: each note is a step that moves the light to its lines, dims the others and ties the note to them | `.walk > figure.code + ol.walk-notes > li[data-step][data-lines]`: `3`, `4-6`, `2,5` or `all`; the code sizes itself to fill its card; on `.walk`, `--rows` shows part of a long listing and scrolls it, `--code-w` sets the code column (default `1.8fr`, beside `1fr` of notes) | yes |
| `zoom` | Screenshot that zooms to regions on Space, with captions that light up | `figure.zoom > .zoom-frame > img` (`--ar` frame ratio, default 16/10; keep it equal to the image's) beside `ol.zoom-steps > li[data-step][data-zoom="x% y% scale"]`; one per slide | yes |

## Interactive workshop regions

Put `data-deck-interactive` on a custom editor or control container to keep its keyboard and touch gestures inside the demo. Use only the interactive subtree, not the slide. Native form fields, editable content and media controls already own their input. Click or Tab outside to return slide keys and PageDown/PageUp clickers to the deck. Plain muted clips without controls still allow slide swipes.

Decorative muted looping `.video` clips started by the deck pause at idle rest and under Reduce motion, preserving their position. They resume only while active and revealed, after both pause reasons clear. User-paused clips and user playback after autoplay refusal stay under user control. Leaving or reversing a reveal stops and resets clips. Intentional `.player` playback is unaffected.
