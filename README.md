# <img src="slides/assets/favicon.svg" alt="" width="36" align="top"> Talk deck template

![AI-first talks, polished in hours. Three example decks from this repo, running live.](docs/hero.jpg)

I used to spend 2–6 weeks getting a deck ready. Not writing it, mostly.

I'd redo slides every time a demo or the tech changed. I'd fine-tune animations and tiny design details, and reword titles until they flowed with the story in my head. Then there were the agenda slides, which I kept in sync by hand.

In the end I was copy-pasting whole old decks and remixing them, because starting clean took too long. I already knew what I wanted to say. Getting it onto slides was the slow part.

Now I work AI-first. I tell a coding agent what I know and what I want to say, and it builds the slides, notes and demo fallbacks while I steer the story. I often get only a few hours' heads-up before a talk, and I still walk in with something I'm happy to put my name on.

This template is the setup behind that. Decks are plain HTML and CSS with a small engine: no build step to present, no CDN, no web fonts, and every deck runs offline from `file://`. `AGENTS.md` teaches your agent the rules, `npm run new` scaffolds a talk, `npm run add` drops in any of 70-odd slide patterns, and `npm run qa` renders every slide and fails on overflow, broken media and console errors.

People at my talks kept asking about the slides more than the content, so here it is, for anyone presenting ideas, products or demos.

**[▶ Watch the film · 1:07](https://talk-deck-template.surge.sh/watch/?play)** · [Short cut · 0:34](https://talk-deck-template.surge.sh/watch/?cut=short&play) · [Download both MP4s](https://github.com/jernejk/talk-deck-template/releases/tag/encore)

<a href="https://talk-deck-template.surge.sh/watch/?play">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="https://talk-deck-template.surge.sh/watch/poster.jpg">
    <img src="https://talk-deck-template.surge.sh/watch/preview.webp" width="864" alt="Play the 67-second film. A speaker asks a coding agent to open with the receipt, then lets the audience choose how many people to feed.">
  </picture>
</a>

“Open with the receipt.” Watch the first slide change, try seven looks for the same talk, then let the room decide how many wraps to make. The prompts are illustrated. The slides and presenter controls are real. The scooter artwork was generated with gpt-image-2.

You can click through every example deck, and every pattern in all seven templates, in the [live gallery](https://talk-deck-template.surge.sh).

## Quickstart

You need Node.js 20 or later.

1. Click **Use this template** on GitHub and clone your new repo into `my-decks`, or copy this one without its history: `npx degit jernejk/talk-deck-template my-decks`.
2. `cd my-decks && npm install`
3. `npm run new -- ~/talks/my-talk --title "Big words.|Real demos.|*Honest fallbacks.*"`, then open `~/talks/my-talk/site/index.html` in a browser.

QA needs Playwright's browser once: `npx playwright install chromium webkit`.

## How I actually use it

![A pixel-art rider on an e-scooter at dusk while a checklist ticks off a tighter title, a refreshed demo fallback, QA and a deploy](docs/scooter.jpg)

**Figure: Still tweaking on the way to the venue. A slide made with this template; the rider and city were generated with gpt-image-2, and the checklist is illustrative.**

The scooter slide isn't a metaphor. When a talk lands with a few hours' notice, the deck is often still getting better on my way to the venue.

My MacBook's in my backpack, kept awake with `caffeinate`, on my phone's hotspot. The agent keeps going: a tighter title on slide 7, a refreshed demo fallback, another QA run, a fresh deploy. By the time I walk in, the deck behind the QR code is the latest one.

That's what AI-first means to me. Not writing less, but polishing right up to the last minute without it costing me the whole day. I'm not recommending you present like this. I'm saying the template holds up when I do.

## What's in it

Reusable talk decks in one style family: big type, one idea per slide, real screenshots with honest captions, live demos with a fallback on every slide, and presenter extras ready for questions.

![Slides from the library in six templates and three colourways](docs/showcase/hero.jpg)

The [showcase](docs/showcase/README.md) has pictures of every pattern, seven example talks, six colourways and the presenter tools.

**[What changed, version by version](https://github.com/jernejk/talk-deck-template/blob/main/changes/README.md)**, with films that show before and after. The newest: slides for the back row.

It's a blueprint, not a framework: fork it, keep what you like and change the rest. [docs/guide.md](docs/guide.md) walks through a talk from plan to publish, working with a coding agent, and how far you can take it.

## How it fits together

| Layer | Folder | What it is |
|---|---|---|
| Core | `core/` | The deck shell: slides, step reveals, notes, overview, extras, keyboard and touch controls, and the plugin API |
| Components | `components/<name>/` | Building blocks: CSS, plus JavaScript through `Deck.use` when they need behaviour |
| Slides | `slides/<name>.html` | Reusable slide patterns built from components |
| Templates | `templates/<name>/` | Styles: theme tokens, component overrides and assets |
| Examples | `examples/` | Complete decks, the slide catalog and a gallery |

A deck is one `index.html` of `<section class="slide">` elements. It links `core/deck.css`, `components/components.css` and one template, then loads `core/deck.js` and `components/components.js`. The engine adds the controls, so decks contain only slides.

## Look around

Open `examples/index.html`. It shows every example deck and the slide catalog in every template, live. In any deck:

| Key | Does |
|---|---|
| → Space PageDown | Next step or slide |
| ← PageUp | Back |
| B | Black screen, or a slide of your choice in front of the talk, until the next key ([what B shows](docs/standby.md)). Shift+B is always black |
| S | Presenter window: notes, the next press and the clock, on your own screen |
| N | Speaker notes |
| O | Overview of all slides |
| H | Show or hide presenter extras |
| C | Jump to the close |
| T | Rehearsal timer |
| L | Go live on a live-demo slide, and back |
| F | Fullscreen |
| Home / End | First / last slide |

Click a screenshot to enlarge it. Swipe on touch screens. `#slide-id` or `#5` deep-links a slide, and `?theme=paper` previews any deck in another template.

**Text for the back row.** `"text": "room"` in the config block sizes the slides so that the smallest text is 24 px on a 1920×1080 screen, and lets type grow on a larger one. New decks have it. To see an older deck with it, add `?text=room` to its URL. Phones keep their sizes.

Code cards are dark by default. For a washed-out projector, choose Options → **Light code**. It also works on standalone highlighted `pre` blocks. The browser remembers your choice for this deck on this device. If browser storage is blocked, the switch keeps the choice in the URL so it survives a reload.

Use `?code=light` or `?code=dark` to override the saved choice for one visit. Set `"codeTheme": "light"` in the config block to change the deck’s default. The URL wins over the saved choice, which wins over the config.

Both palettes keep text, line numbers, +/− markers and captions at WCAG AA (4.5:1) on the panel and on highlighted, added and removed lines. Terminal hides its scanlines on code slides to preserve contrast. `tools/tests/code-contrast.test.mjs` checks both palettes in every template in a browser.

Paper's own code colours are already pale, so with Light code on, Paper switches to the shared light palette (a close match), and with it off Paper keeps its own. The `.cli` terminal card ignores the code theme and keeps its template styling: a dark drawn terminal in most templates, but `.cli` is pale in Paper. **Migrating from an earlier version:** Community, Community Codex and Terminal define no token colours of their own, so the `.k` `.s` `.f` `.n` `.t` spans you coloured by hand inside `.code` and `.diff` now use the shared editor colours and follow Light code. To keep a template-specific look, set `--code-k`, `--code-s`, `--code-f`, `--code-n`, `--code-t`, `--code-c`, `--code-add` and `--code-del` on `:root` in the template's `theme.css` (or `--hl-k` … `--hl-c` on one block or slide), and keep each at 4.5:1 on the panel and on the tinted lines.

## Make a talk

```sh
npm install
npm run new -- ~/talks/my-talk --template community-codex \
  --title "Prompt it.|Run it.|*Ship it.*" \
  --event "Codex Community Brisbane · Lightning talk" \
  --date "Tuesday 17 November 2026" --speaker "Your Name" \
  --url https://my-talk.surge.sh
```

Outside this repo, `new` makes a self-contained folder: `site/` is the deck you publish, with the engine, components and templates copied into `site/lib/`. It also writes `PRESENTER.md`, `AGENTS.md`, the deck agent skills and its own tooling: `npm run qa`, `stills`, `perf`, `lint`, `inline`, `pdf` and `route`, which need no deck path there. `npm run upgrade` brings a standalone deck up to date with this repo later. Inside `examples/`, the deck links the shared library instead. In `--title`, `|` starts a new cover line and `*…*` marks the accent. Without `--slides`, the deck gets the template's default slide list.

| Task | Command |
|---|---|
| List slide patterns | `npm run add -- --list` |
| Add one to a deck | `npm run add -- ~/talks/my-talk numbers` (or `--before <id>`, `--after <id>`) |
| Build the slides from an outline | `npm run outline -- ~/talks/my-talk outline.json --force` (or `--dry-run`; see `docs/slides.md`) |
| Make an example standalone | `npm run export -- examples/codex-lightning ~/talks/codex` |
| Bring a standalone deck up to date | `npm run upgrade -- ~/talks/my-talk` (lists the changes; `--write` applies them; [what is new](https://github.com/jernejk/talk-deck-template/blob/main/changes/README.md)) |
| One offline HTML file to email or put on a USB stick | `npm run inline -- examples/codex-lightning` (writes `standalone.html` next to `index.html`) |
| A PDF for the organisers or as a handout | `npm run pdf -- examples/codex-lightning` (writes `slides.pdf` next to `index.html`: a page per slide with every step shown, and text you can search; `--steps` makes a page for every press, `--extras` adds the presenter extras) |
| Refresh the PRESENTER.md route table after editing slides | `npm run route -- examples/my-talk` (`--check` only reports) |
| Check offline demo files and fallbacks without opening the deck | `npm run preflight -- examples/catalog` ([compare with a reviewed run](docs/rehearsal.md#check-the-offline-demo-before-rehearsal)) |
| Time the notes or make a rehearsal video | `npm run rehearse -- examples/my-talk --script-only` ([rehearsal guide](docs/rehearsal.md)) |
| Check a deck | `cd ~/talks/my-talk && npm install && npm run qa` |
| Lint a deck's content | `npm run lint -- ~/talks/my-talk` (no screenshots, about a second) |
| One PNG per step of every scene, plus a contact sheet | `npm run stills -- ~/talks/my-talk` (see `docs/scenes.md`) |
| Publish | `npx surge ~/talks/my-talk/site my-talk.surge.sh` |

Single-file export packages static local styles, classic scripts, media and iframe documents. Each iframe resolves its own relative resources. Build modules and runtime-loaded dependencies into the demo before export. The exporter rejects unsupported static markup such as string-form `image-set()`, `srcset`, `srcdoc`, local navigation to another page and recursive iframes.

Route refresh records slide IDs for repeated titles in Markdown comments. For a legacy table with repeated titles, check that the rows still follow the deck order before the first refresh. The command prints each occurrence-to-ID binding to stderr when it first writes those markers. After an ID rename, it rebinds a marked row only when one unmatched marked row and one unmatched slide share that title. Resolve ambiguous mappings in the Markdown before retrying. Escape pipes inside cells as `\|`.

### Patterns for each part of a talk

| Part | Patterns |
|---|---|
| [Cover](docs/showcase/README.md#covers-and-titles) | `cover`, `cover-image`, `cover-photo`, `cover-center`, `cover-split`, and `title-styles` for title shapes any slide can use |
| [Presenter](docs/showcase/README.md#about-the-presenter) | `speaker`, `speaker-card`, `speaker-banner`, `speaker-facts`, `speakers` |
| [Agenda](docs/showcase/README.md#agendas-and-chapters) | `agenda`, `agenda-list`, `agenda-schedule`, `chapter`, `chapter-agenda` |
| [Hook](docs/showcase/README.md#hooks) | `statement`, `opener`, `photo`, `question`, `pets` |
| [Demo](docs/showcase/README.md#demos) | `prompt`, `cli-run`, `demo-map`, `before-after`, `zoom`, `video`, `versus`, `get-the-code` |
| [Live and interactive](docs/showcase/README.md#live-and-interactive) | `try-it`, `live-demo`, `player`, `youtube`, `exercise` |
| [Breaks and the B key](docs/showcase/README.md#breaks-and-the-b-key) | `break`, `lunch`, `wifi` |
| [How it works](docs/showcase/README.md#how-it-works) | `pipeline`, `agents`, `delegation`, `how-its-made`, `code`, `diff`, `fold`, `long-page`, `transcript`, `rule` |
| [Evidence](docs/showcase/README.md#evidence) | `numbers`, `at-a-glance`, `poll`, `quote`, `findings`, `log-trace`, `matrix`, `sourced-table`, `question-map`, `blind-test`, `milestones`, `photo-strip`, `iterations` |
| [Wrap-up](docs/showcase/README.md#summaries-and-wrap-ups) | `options`, `takeaways`, `questions`, `follow-up`, `close` |
| [Extras](docs/showcase/README.md#presenter-extras) | `x-timeline`, `x-compare`, `x-ladder`, `x-limits`, `x-cost` |

`docs/slides.md` says what each one is for, and each part links to its pictures.

### Agenda and timing

List the parts once in `#deck-config`:

```json
"duration": "15:00",
"agenda": [
  { "section": "Demo", "title": "The demo", "note": "A real run, start to finish.", "time": "2:00" }
]
```

Every `ol.agenda[data-auto]` fills from that list, with past parts done and the current one lit, and each footer gets a dot per part (`"agendaDots": false` hides them). Without `agenda`, the parts are the deck's sections in slide order. T opens a rehearsal timer that compares your pace with each slide's clock in its notes and with `duration`. `examples/workshop/` uses all of it.

Add `data-jump` to a generated agenda to let the audience choose a section. For example, `<ol class="agenda" data-auto data-jump></ol>` makes each available section title a keyboard and touch target. Swipe across a title to turn the page. It opens the first main slide in that section. An extra, a missing destination or the agenda slide itself never becomes a shortcut.

### Breaks, and a slide on the B key

![Morning tea opened at 10:47 says 10:47 to 11:02 am, lunch says 12:00 to 1:00 pm, and B shows the Wi-Fi in the middle of an exercise](docs/showcase/breaks.jpg)

**A break says until when.** Arrive on `break` at 9:55 and it reads 9:55 – 10:10; ↑ and ↓ move the end while the room looks on. `lunch` keeps to its times, 12:00 – 1:00 pm, for a day with a schedule.

**B can show a slide.** `"standby": "wifi"` in the config block lets B lay the Wi-Fi and the link to the slides over the talk, from any slide, and take them away again. In questions that can be the thank-you slide with its QR code, in an empty minute the sponsors. Without the setting B is the black screen. [docs/standby.md](docs/standby.md) has the ideas, the options and the question to ask the presenter. [`examples/ai-hackfest/`](examples/ai-hackfest/) uses all three.

## Templates

| Template | Look |
|---|---|
| `community` | Black canvas, a loud palette, mascots that pop in, glows and a dot grid. The reference style |
| `community-codex` | The Community look with the Codex Community mascots |
| `paper` | Warm paper, serif headlines with italic accents, print-style shadows, tape stickers and cut-out mascots |
| `terminal` | Phosphor on black, all mono: scanlines, a blinking cursor, ASCII mascots and dev glyphs |
| `keynote` | Clean and light for work and product talks: big system type, one confident accent, soft shadows |
| `aurora` | Dark conference style: slow aurora light, glass panels and gradient accents |
| `blueprint` | Technical drawing for architecture talks: blueprint grid, white line work and drafting labels |

![The same cover in every template](docs/showcase/templates.jpg)

`docs/styles.md` explains how to make your own, from a five-line brand tweak to a full restyle with your own mascots, pet and fonts. The showcase has six [colourways](docs/showcase/README.md#colourways), each a short stylesheet you can copy.

## Extend it

- **A component:** add `components/<name>/` with CSS, plus JavaScript if it needs behaviour. See `docs/components.md`.
- **A slide pattern:** add `slides/<name>.html` and list it in `slides/index.json` with its layout. See `docs/slides.md`.
- **A template:** add `templates/<name>/`. See `docs/styles.md`.

Then run `npm run build`. It regenerates `components/components.css` and `components/components.js`, the catalog and the gallery, and checks that every component appears in a slide, that every component and slide is documented, and that every slide has a known layout. QA fails while any of that is stale. `npm run showcase` re-renders the pictures in `docs/showcase/`; run it when a pattern or template changes how it looks.

## Writing slides

`AGENTS.md` is the authoring guide for people and coding agents: the rules, the slide anatomy and every `data-` attribute. Coding agents that read `SKILL.md` folders also get one skill for each job in `skills/`: see "Agent skills" in [docs/guide.md](docs/guide.md#agent-skills). For pictures and fonts, `docs/images.md` lists free sources, how to generate an image, and how to caption each kind. In short:

- One idea per slide: an eyebrow, then a title with one `<em>` on the payoff.
- Captions say what's real (`<b>Real run</b>names hidden`) and notes say what's drawn.
- Every live demo has its screenshot on the slide, `data-live` in the footer and a 20-second cap in the notes.
- Questions you expect get a presenter extra (`data-hidden`).
- Notes ship with the published slides, so keep private links out of them.

Each deck's `PRESENTER.md` is its route and timings, honesty ledger, extras, pre-talk checklist and privacy notes. `new` writes it from `docs/presenter.md`.

## Check it

```sh
npm run qa                                    # build check, every example, the catalog in every template
npm run qa -- examples/catalog --theme paper  # one deck in one template
npm run qa -- examples/starter --sizes 1280x720,430x932 --motion
npm run qa -- examples/starter --slides cover,3-5 --fast  # quick check of a few slides while you work
npm run qa -- --changed                       # only what your uncommitted changes touch
npm run qa -- --since upstream/main           # only what your branch changes
npm run perf -- examples/starter              # idle CPU and stray animations per slide
npm run numbers -- examples/starter --check   # every figure comes from data/numbers.json, one batch per chart
npm run words -- examples/starter             # visible words per slide and per step
npm run contrast -- examples/starter --min 7  # WCAG contrast of every text run, AAA for a bright room
npm run textsize -- examples/starter          # the smallest rendered text on each slide
npm run qa -- --readability                   # words, text size and contrast as QA warnings
```

QA renders every slide with all steps revealed at 1920×1080 and 1280×720 and screenshots it into a fresh `qa/runs/<run-id>/<deck>/<template>/<size>/`. It fails on overflow past the footer or edges, landscape slides that scroll, broken images or videos, failed requests and console errors. It also opens each deck from `file://`, drives the keyboard controls, plays every scene (`docs/scenes.md`) forward and back with and without motion, leaves it mid-motion and presses Space before its frame has loaded, and, on macOS, decodes each QR code that has a link and checks it matches. Portrait sizes scroll by design, so they're only checked for errors and media. `--motion` waits for animations instead of using reduced motion. It warns when a title wraps past two lines; `--titles` also flags an `<em>` payoff that breaks across lines, for a polish pass.

Each deck × template × size runs as a separate job, up to four at a time; `--jobs 1` runs them one after another. Task-owned QA processes share a four-slot budget with a bounded queue (180 seconds by default); use `--jobs 1` for parallel helpers. Perf reserves the budget exclusively. Every non-fast run also writes a contact sheet beneath its fresh run directory, all the screenshots of that run on one image. `--slides` takes slide ids or numbers (`cover,3-5`) and checks only those slides; normal runs keep full-deck `file://` and keyboard coverage. `--fast` explicitly defers those two gates in its pending record and can never satisfy final acceptance. `--fast` checks only the first size, defers offline/keyboard gates, and skips normal screenshots/contact sheets except QR captures. The JSON output lists failures under `problems` and non-fatal notes under `warnings`.

`numbers`, `words`, `contrast` and `textsize` are described in `docs/numbers.md`. QA runs the numbers check for every deck that has a `data/numbers.json`; `--readability` adds the other three as warnings.

`--changed` reads `git diff` against `HEAD`, plus untracked files, and checks the least that covers them. `--since <ref>` does the same against the point where your branch left `<ref>`. It prints what it picked, and why, before it runs. The build check always runs.

| Changed | QA checks |
|---|---|
| `templates/<name>/` | The catalog and every example, in that template only |
| `slides/<pattern>.html` | The catalog in every template, that pattern's slides only |
| other `slides/` files | The catalog in every template |
| `components/<name>/` | The catalog in every template, plus the examples that use the component, in their own template |
| `examples/<deck>/` | That deck in its own template |
| Markdown files, `docs/` | Nothing to shoot: it says so and exits |
| `core/`, `tools/`, anything else | Everything, as plain `npm run qa` |

`components/components.*` and `examples/catalog/` are build output, so they count only when their source did not change. Outside a git repo, or when git fails, `--changed` runs everything. In a standalone deck it checks the whole deck.

### Evidence and bounded edits

Read [change tiers](skills/deck-check/tiers.md) before choosing iteration checks. Plain prose needs no browser; generated guidance needs a scratch-copy check. Deferred final gates remain in the pending record.

Explicit QA targets must live in the fingerprinted `examples/` tree in this repository or in `site/` in a standalone deck. Local resources requested during QA must also appear in the input snapshot. A symlink cannot make a resource outside the snapshot eligible.

Each QA result includes `receipt`, `artifactRoot`, checked slide IDs, task timings and screenshot counts. Read only the artifacts named in that receipt. `npm run qa -- --status --out <same-output-root>` verifies current inputs, tools, browser configuration and artifact hashes without launching QA; scoped or fast evidence cannot become full evidence. Unknown slide IDs fail. WebKit, forced-resolution, touch, nested embeds, posters and lifecycle contracts run once for relevant feature slides. Physical-phone behavior remains unverified. In macOS WebKit mobile emulation, three anonymous native video-control icon failures also reproduce on a bare video page; QA retains these exact diagnostics as `webkit-native-controls` warnings. Application-origin console errors remain failures, and media/poster checks still run.

```sh
npm run lint -- <deck> --out /tmp/deck-lint-before.json
# Edit supplied wording, then enforce only selected warning classes on owned slides:
npm run lint -- <deck> --slides cover --baseline /tmp/deck-lint-before.json --checks curly-quotes,one-em
```

`npm run accept -- fragment-out <deck> --slides <stable-id> --text <targets.json> --out <new-contract-folder>` freezes one fragment and supplied `{slide, selector, text, attribute?}` targets. The integrator runs `fragment-in --contract <contract.json> --fragment <returned.html>`, fresh scoped QA, then `check --contract <contract.json> --receipt <receipt.json>`. It recomputes scope, exact text, shared-library stability, lint delta and current captures. `--allow-pending` reports partial acceptance while full QA and senior visual review remain due; it never declares the batch complete. See [helper contracts](skills/deck-slides/delegate.md).

### Content lint

`npm run lint -- <deck>` reads a deck's HTML and checks the authoring rules in `AGENTS.md`, without screenshots. QA runs it on every deck it checks and adds the findings to `warnings`, each with its check id. Findings are advisory by default. Opt into a scoped no-new-warning contract with a saved baseline; historical warnings remain advisory.

| Check | Warns when |
|---|---|
| `clock-order` | A main slide has no clock in its notes, a clock ends before it starts, or it starts before the previous slide's clock ends. It reads the first `m:ss–m:ss` in a `<b>` in the notes, like the rehearsal timer, and skips presenter extras |
| `live-cap` | A `data-live` slide has no `img`, `picture`, video poster, `.cli`, `.mock` or `.threads` on it, or its notes don't say 20 s, 20s, 20-second or 20 seconds |
| `one-em` | A `.title` has more than one `<em>` |
| `curly-quotes` | Visible slide text has a straight `'` or `"`. Attributes, notes, `code`, `pre`, `kbd`, `samp`, `.cli`, `.code`, `.diff` and `.log` are skipped, because they often quote code |
| `private-data` | Notes, or links in them, have an email, `localhost` or a private IP address, a URL with a `token=`, `key=` or similar parameter, an API key, a UUID or a hex ID of 24 characters or more. Reserved example domains such as `example.com` are fine |
| `drawn-disclosure` | A slide has a `.mock`, `.composer`, `.memo`, `.cli` or `.threads`, but no caption or note on it says “drawn” or “illustration”. Or a caption says **Generated**, but the notes have no prompt |
| `fixed-colour` | An inline `style` on a slide has a hex, `rgb()`, `hsl()` or similar colour outside a drawn mock-up. Named colours are not checked |
| `layout-variety` | Two main slides in a row have the same `data-layout`. Slides without one are skipped |
| `step-refs` | A `data-step-hide` or a slide's `data-chrome-off` names a step that isn't on its slide, or a step number past the slide's last step, so it would never fire |
| `break-times` | A `.breaktime` never says when it ends, or a time isn't written as `12:00` |
| `standby` | The config doesn't say what B shows, or names a slide that isn't there. Ask the presenter ([what B shows](docs/standby.md)) |
| `scene-poster` | A `figure.scene` has no `img.scene-poster`, so a printed deck and a failed load show a blank frame |
| `lazy-pictures` | An `img` after the first slide has no `loading="lazy"`, so every phone downloads it before the deck opens |

The catalog lists patterns, not a talk, so it skips `clock-order`, `layout-variety` and the question about B.

## Layout

```
core/          deck.js, deck.css, theme.js
components/    one folder per component; components.css and components.js are generated
slides/        slide patterns, index.json and sample assets
templates/     one folder per style: theme.css, template.json, optional assets/
examples/      example decks, catalog/ (generated) and index.html (generated gallery)
tools/         build, new, add, outline, export, upgrade, qa, lint, perf, inline, route, showcase, qr.swift (macOS QR generator that decodes what it writes)
skills/        agent skills, one folder per job; .claude/skills and .agents/skills link here
docs/          guide.md, images.md, styles.md, components.md, slides.md, presenter.md, standby.md, showcase/ (generated pictures)
changes/       what changed from version to version, with films (only on GitHub and in a full clone)
AGENTS.md      authoring guide; CLAUDE.md links here
MAINTAINING.md reviewing, merging, device testing and harvesting from decks
```

## Licence and credits

[MIT](LICENSE) © Jernej Kavka. The code, docs, logo, sample images, mascots and the drawn robot pet were made for this repo and share that licence.

- **Fonts:** none bundled. Templates use system font stacks.
- **Big Buck Bunny** (the `youtube` pattern's sample) © Blender Foundation, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). It plays from YouTube; the poster is drawn.
- **`docs/generated-example.jpg`** was generated with gpt-image-2; the prompt is in `docs/images.md`.
- **`docs/scooter.jpg`:** the rider and city were generated with gpt-image-2. The hero image is a render of `docs/hero/index.html`, which shows the example decks live.
- **“Laserpack”** by Kevin MacLeod ([incompetech.com](https://incompetech.com)), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), trimmed, faded and levelled for both films.
- **Playwright** ([Apache-2.0](https://github.com/microsoft/playwright/blob/main/LICENSE)) runs QA and the showcase as a dev dependency.
- **Codex pets:** this repo doesn't bundle other people's pets from Codex or community galleries such as [Petdex](https://petdex.crafter.run), because their artwork isn't licensed for redistribution. Make your own in the Codex app and add its spritesheet to your template (`docs/styles.md`, "The pet").

Codex is a trademark of OpenAI. The `community-codex` template follows the look of a Codex community meetup; this project isn't affiliated with or endorsed by OpenAI.
