# Talk deck: agent guide

Talk decks in plain HTML and CSS with a small engine: no build step to present, no CDN, no web fonts. A deck is one `index.html` of `<section class="slide">` elements that loads the core, the components and one template; the engine adds the controls. `PRESENTER.md` beside a deck is its route, timings and honesty ledger.

In the template repo, `core/`, `components/`, `slides/` and `templates/` are the library, and decks live in `examples/`. In a standalone deck the library is copied into `site/lib/`, and `site/` is the folder you publish.

## Rules

- Keep decks self-contained: no external scripts, styles, fonts or images.
- Speaker notes (`aside.notes`) ship in the public HTML. Keep private links, IDs, emails and anything you wouldn't show on a slide out of them.
- One idea per slide: an eyebrow, then a title of one or two lines with a single `<em>` on the payoff. If it needs a third line, make two slides.
- Prefer real captures, and label them in the caption: `<figcaption><b>Real run</b>names hidden</figcaption>`. Drawn illustrations (`.mock`, `.composer`, `.memo`, `.cli`, `.threads`) are fine when the caption or notes say they're drawn. Generated images (`<b>Generated</b> by gpt-image-2`) are fine for backgrounds and illustrations, never for screenshots or results; keep the prompt in the notes. Sources and credits: `docs/images.md`.
- Put `loading="lazy"` on every `<img>` after the first slide, as the patterns do: a phone then opens the deck without downloading all its pictures first (`docs/performance.md`).
- Workshop demos: keep local posters and screenshot fallbacks, lazy `data-src` embeds and `preload="none"` video patterns. Reverse reveals must stop their media; custom editors can claim their local keys/swipes with `data-deck-interactive`. Deep-link to the slide section ID, not an unrevealed child.
- Every live beat gets `data-live="App name"`, its screenshot on the same slide, and a 20-second cap in the notes.
- Sound only where it does a job the slide can't, such as the bell when an exercise timer ends: `audio.cue`, recordings only, source in the notes (`docs/images.md`). The deck must work without it.
- Quote only numbers someone measured. Gags must read as gags, and PRESENTER.md lists which is which.
- Keep measured numbers in `data/numbers.json` and bind them with `data-n="path"` (`docs/numbers.md`), so a rewrite never touches a measurement. Label what each number measures, put values from one batch in one `data-n-group` per chart, and show an unmeasured value as TBD, never a guess.
- Crop screenshots before they go into `assets/`: tab strip and URL bar, sidebars with chat or project titles, avatars, emails, IDs and private prices. Keep originals outside the deck.
- Notes open with the clock (`<b>2:20–3:20.</b>`), then the line to say. Use `p.live` for live cues and `p.src` for provenance. Keep the clocks in talk order, because the rehearsal timer (T) reads them; patterns arrive with sample clocks.
- Likely questions get a presenter extra (`data-hidden`) and a row in PRESENTER.md.
- A break says until when: `.breaktime` with `data-minutes` starts when the presenter arrives, with `data-from` and `data-to` it is fixed (`docs/standby.md`). Never type the times into a slide that should follow the day.
- Colour slides with palette slots (`var(--a1)` … `var(--a6)`) so every template can recolour them. Fixed colours belong only inside drawn mock-ups.
- Slide text uses curly quotes and apostrophes.
- Vary the layout between neighbouring slides. Each pattern’s `data-layout` names its shape; two slides in a row with the same shape read as one.
<!-- repo-only -->
- Don't edit generated files (`components/components.css`, `components/components.js`, `examples/catalog/`, `examples/index.html`, `docs/agent-index.md`); run `npm run build`. `docs/showcase/` is generated too, by `npm run showcase`.
<!-- /repo-only -->

## Slide anatomy

```html
<section class="slide" id="real-answer" data-section="Demo" data-title="What changed this week?" data-live="Your app">
  <div class="eyebrow"><span class="n">02</span>Demo · real answer</div>
  <h2 class="title">Click once. <em>Watch it change.</em></h2>
  <p class="sub" data-step>Revealed on Space.</p>
  <aside class="notes"><p><b>4:00–5:00.</b> The line to say.</p></aside>
</section>
```

| Attribute | Effect |
|---|---|
| `data-section` | Footer label and colour slot (see the config block) |
| `data-title` | Overview, document title and screen readers |
| `data-live` | "● Live: …" in the footer and overview |
| `data-layout` | The slide’s shape (`statement`, `media`, `split`, `columns` …, listed in `docs/slides.md`). A label for people and tools; it doesn’t change rendering |
| `data-hidden` | Presenter extra: skipped until H, or picked from O |
| `data-chrome="off"` | No footer (cover, speaker, close) |
| `data-ghost="off"` | No faint background shape |
| `data-step`, `data-step="name"` | Reveal on Space; elements sharing a name reveal together |
| `data-step-hide="name"` | Fades and leaves the layout when that step is shown (or the n-th step: `"2"`), so the step can take its place; back on the way back. The title stays still |
| `data-chrome-off="name"` on a slide | The footer steps aside from that step on, for late content near the bottom |
| `data-lang="ts"` | On a `.code` or `.diff` card, a slide or `<body>`: colours its code for you (`csharp`, `sql`, `js`/`ts`, `json`, `sh`, `auto`; `off` opts out). Colours follow the dark or light code theme (`data-code-theme="light"` on a slide or card lights just that part) |
| `data-morph="name"` | On one element of two neighbouring slides: it travels from its place on the first to its place on the second, and back |
| `data-count="83"` | Counts up from zero when the slide opens |
| `data-type="…"` | Types the text when shown (`data-delay` ms, `data-ph` placeholder) |
| `data-pose` on `.pet` | Which pet pose the template shows: `wave`, `coding`, `thinking`, `facepalm` |
| `data-agenda-current="Demo"` | Lights that agenda part on this slide, instead of the part its section belongs to |
| `style="--accent:var(--a3)"` | Overrides the slot colour for a slide or one element |

The `#deck-config` block in the head sets `title`, footer `brand` and `sections`, which map section names to slots 1–6 (0 is muted). Unlisted sections cycle through slots 1–5, the ones with a ghost shape. Optional keys: `standby`, what B shows: the id of a slide that it lays over the talk, such as a hidden one with the Wi-Fi, or `"black"` (`docs/standby.md`); `agenda`, the parts (`section`, `title`, `note`, `time`) behind agenda lists and footer dots, which otherwise come from the sections in slide order; `"agendaDots": false` to hide the dots; `duration` (`"15:00"`) for the rehearsal timer; `"petWalk": true` to walk the template's pet along the progress bar; and `resolution` (`"1920x1080"`, `"16:9"` or `"auto"`, the default) to show the deck at that size, letterboxed, wherever there's a mouse or trackpad (phones keep the native layout); `?res=` in the URL overrides it; `text` (`"room"` sizes the slides for the back row: the smallest text is 24 px on a 1920×1080 screen, and type grows with a larger one; new decks set it, `?text=room` tries it on a deck without it and `?text=off` shows a deck without; phones keep their sizes); `codeTheme` (`"dark"` by default, or `"light"`) for the code cards, which `?code=light|dark` overrides, then the choice saved by Options → Light code for this deck on that device (precedence: URL, saved choice, config, dark); `idle` (seconds without input before looping motion rests, default `90`, `0` for never); `picker`, the slide counter between the arrows that opens a jump list grouped by section: `"auto"` (default) keeps it a quiet counter, `"visible"` draws it as an obvious dropdown, `"none"` removes it; `"timings": true` adds each slide's planned clock from its notes to that list and the overview; and `"disableEndArrows": true` greys out ‹ on the first slide and › once the last step of the last slide is shown. The close slide's id must be `close`; C jumps to it.

To pick patterns, read `docs/agent-index.md` first: one line for each pattern and component, grouped by layout. Component classes and options are in `docs/components.md`, slide patterns in `docs/slides.md`, and template tokens in `docs/styles.md`. The catalog (`examples/catalog/index.html`) shows every pattern, and its notes say how each works. For pictures, open `docs/showcase/`: every pattern in a mix of templates, seven example talks and six colourways, labelled pattern · template.

Agent skills in `skills/` give the steps for each job, from shaping the story to publishing the deck. `.claude/skills` and `.agents/skills` link to them. See "Agent skills" in `docs/guide.md`.

## Telling the story

- Know the one idea the audience must leave with. Each main slide serves it; the rest become presenter extras.
- Open with the most surprising real thing you have: a clip, a number, or a joke on yourself. Not the agenda.
- Show the problem before the fix. Show more than you tell: a picture, a drawn app or one big number beats a paragraph.
- End each slide's notes with the line that leads into the next slide.
- Make it readable from the back row: big content, little text, checked at the projector size.
- Close with one action, a way to take it (a link or QR), and a bonus for after questions.

## Working with the presenter

- Before you build, ask once for what only the presenter has: real numbers and stories, photos, logos, their current title, the venue and the slot. List what is still missing in PRESENTER.md, not in the notes. For a day with breaks, ask which ones are fixed, as at a conference, and which start when you get there, as at a hackathon.
- Before you finish, ask what B should show: black, or the one slide the room may need at any moment, such as the Wi-Fi and the link to the slides, the thank-you slide with its QR code during questions, the sponsors or a break. Set `"standby"` in the config (`"black"` is an answer too) and write it down in PRESENTER.md. `docs/standby.md` has more ideas.
- Hand over a whole draft that you checked yourself, with the contact sheet and the open questions. The presenter must not be the first to see a cut-off title or a clashing logo.
- Do every point of their feedback, and write each decision in PRESENTER.md so that later agents keep it.

## Changing a deck

- Add a reusable slide with `npm run add -- <deck> <pattern>` from the template repo rather than hand-copying; it keeps ids unique and copies assets.
- After editing notes or timings, run `npm run route -- <deck folder>` to refresh the route table in PRESENTER.md.
- To show a mechanism move step by step (the problem, then the fix), write a scene: a page in a frame that plays one step per Space. `docs/scenes.md` has the template, the step API and pacing; `npm run stills` shoots every step.
- If a deck runs hot, drains a phone or stutters, run `npm run perf` and follow `docs/performance.md`.
- A standalone deck keeps the library it was made with. To take later fixes, run `npm run upgrade -- <path to the deck>` from the template repo; it lists the changes before `--write` applies them.

<!-- repo-only -->
## Changing the library

- **Component:** a folder in `components/`, root class named after it, theme tokens with fallbacks for anything new, `--rise:1` to enter with the slide, reduced-motion and portrait rules, behaviour through `Deck.use`. Use it in a slide pattern and add a row to `docs/components.md`.
- **Slide pattern:** `slides/<name>.html` with a `data-layout`, plus an entry in `slides/index.json` with the same `layout` and a row in `docs/slides.md`.
- **Template:** `templates/<name>/theme.css` and `template.json`; follow `docs/styles.md`.
- Run `npm run build`, then `npm run qa`, and look at the catalog screenshots in every template. If a pattern or template looks different, run `npm run showcase` too.
- A change that people see, hear or feel brings its page in the same pull request: a folder in `changes/` with a before → after film when it is big, one Markdown file when it is smaller. `changes/README.md` says how, and `npm test` checks it.
<!-- /repo-only -->

## Before calling a deck done

1. `npm run qa` reports no problems. In the template repo it covers every example, the catalog in every template and the build check; pass a deck path to check one. While you work, `--slides <ids> --fast` checks only the slides you changed and normally omits screenshots (QR captures are the exception); run it in full before you finish. In the template repo, `--changed` checks only what your git changes touch.
2. Read the `warnings` in the QA output. The content lint lists there what breaks the rules above: clocks out of order, live beats without a cap or a screenshot, extra `<em>`, straight quotes, private data in notes, undisclosed drawings, fixed colours and repeated layouts. Fix each one, or know why it stays.
   If the deck has a number ledger, `npm run numbers -- <deck folder> --check` must pass: no missing keys, no stale mirror, no TBD on a main slide, one batch per chart. Then run `npm run words`, `npm run textsize` and `npm run contrast` on the deck (add `--min 7` to `contrast` for a projector room) and look at each slide they list; they only fail with `--strict`, and `npm run qa -- --readability` reports them as warnings.
3. For a phone-facing workshop, also check dense code/schedules/demos in native portrait and short landscape, rotate after scrolling/expanding an embed, and test Notes, overview and Back/Close. Emulation never clears the physical-phone row.
4. Look at the screenshots from that full run of every slide you touched, in each template you ship. `sheet-<size>.png` beside them shows the whole deck at once.
5. If the slides URL changed, regenerate the QR with `swift tools/qr.swift <url> <deck folder>/assets/qr-slides.png` (it decodes what it wrote and fails on a mismatch), then update the link and the address under it (`.qr-url`, `.qr-path`) on every slide that shows it, and `CNAME`.
6. Read the notes as a stranger would: nothing private, and every drawn illustration disclosed.
7. The presenter has said what B shows, and `"standby"` in the config says it too. QA warns until it does.
8. Update PRESENTER.md: route table, timings, what's real, extras, what B shows.

Some of these checks can wait until a batch of changes is done; `skills/deck-check/tiers.md` says which. Write each one you put off into `PENDING.json` and clear it only with its output. A batch with an open row isn't done.
