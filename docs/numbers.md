# Numbers and readability checks

A talk that quotes measurements is only as good as its numbers. This page covers the number ledger, which keeps every figure on a slide in one data file and checks it, and three readability checks that catch what a rewrite quietly breaks: too many words, text too small for the back row, and text that can't be read.

## Why a ledger

- **A story rewrite never touches a measurement.** Slides say `data-n="run.ms"`; the value lives in `data/numbers.json`. You can reword, reorder and re-cut a slide without retyping a number, and a number can't drift between the slide, the notes and the handout.
- **One source per claim.** If the same measurement appears on two slides, both bind the same path. If it must be written twice, declare it with `sameAs` and the check fails when the two disagree.
- **Label what each number measures.** Give the bar or card a caption that says *what* was timed, *how many* runs and *which* batch (“median request time, 50 runs, laptop”). A bare “840 ms” invites the question you can't answer. Put the longer version in the value's `source`.
- **Counts before milliseconds when timings are noisy.** Round trips, rows, queries, bytes and pages are the same every run; milliseconds change with the machine, the cache and the hour. Lead with the count (“41 queries”), then show the timing and say it is a median of N runs.
- **One measurement batch per chart.** Values drawn side by side must come from the same run, on the same machine, in the same session. Tag each value with a `batch` and mark the chart with `data-n-group`: the check fails when a chart mixes batches.
- **Unmeasured means TBD, visibly.** Write the slide first, measure later. An unmeasured value shows a hatched, outlined **TBD**, and the check refuses it on a main slide so it can't reach the stage by accident.

## The data file

`data/numbers.json` sits beside `index.html`. `npm run numbers` validates it and writes `data/numbers.js`, a mirror that the deck loads with a plain script tag, because browsers block `fetch()` from `file://`. Commit both.

```json
{
  "schema": 1,
  "batches": {
    "run-1": "Laptop, quiet network, 50 runs, median"
  },
  "request": {
    "batch": "run-1",
    "source": "bench/run-1.csv, column p50",
    "runs": 50,
    "baseline": { "ms": 840 },
    "cached":   { "ms": 35 },
    "rate": { "value": 0.125, "source": "access log, 7 days" },
    "tuned": { "ms": null, "placeholder": true, "note": "Measure after the index lands" }
  }
}
```

- A **value** is a number, text, `true`/`false`, or `null` (unmeasured). To attach detail, write `{ "value": 840, "source": "…", "batch": "…", "note": "…" }`; `sameAs` and `placeholder` live there too.
- **`batch`** and **`source`** on a group apply to everything under it; a value's own wins. `batches` at the top is optional: declare the names and a typo in a `batch` fails.
- **`placeholder: true`** on a value, a group or the root marks everything under it unmeasured, as does `null`.
- **`sameAs: "path"`** says this value repeats another; the check fails if they differ.
- Paths are dotted (`request.baseline.ms`); an array item is a number (`curve.before.2`). Keys can't contain dots or spaces. `value`, `source`, `batch`, `placeholder`, `note` and `sameAs` are reserved for the fields above.
- Public data only: the check fails on emails, local paths (`/Users/…`, `/Volumes/…`, `C:\…`, `C:/…`, `~/…`, `file://`) and commit ids that are certain (40 hex digits, `commit 9aaa155`, a `/commit/<id>` link, or a bare short id). Public URLs, such as a release page, are left alone. A token that only looks like an id (`release-a1b2c3d4`, `2026dec`) is a notice for you to read, not an error.

## Binding a slide

```html
<div class="numbers" data-n-group="request-time">
  <div class="numbers-row">
    <span>Baseline</span>
    <span class="numbers-track"><i class="numbers-bar" data-n-width="request.baseline.ms" data-n-max="1000"></i></span>
    <b data-n="request.baseline.ms" data-n-format="ms"></b>
  </div>
  <p class="numbers-note">Median over <span data-n="request.runs" data-n-format="int"></span> runs.
     <b data-n="request.baseline.ms" data-n-per="request.cached.ms" data-n-format="ratio"></b> faster.</p>
</div>
```

| Attribute | Effect |
|---|---|
| `data-n="path"` | Shows the value. A path starts with a letter; the engine's own `data-n="46"` counters are left alone |
| `data-n-format` | `raw` (the default: text as written), `int` (1,234,567), `decimal` (`data-n-digits`, default 1), `ms` (840 ms; 1,200 ms), `s` (milliseconds shown as seconds, 9.1 s), `duration` (ms below a second, seconds above), `percent` (the value is a fraction: 0.125 is 13%, `data-n-digits="1"` gives 12.5%), `ratio` (×4.2, with `data-n-per` as the divisor) |
| `data-n-digits="2"` | Decimals for `decimal`, `percent`, `s` and `ratio`: a whole number from 0 to 6. Anything else fails the check, and the browser ignores it and uses the format's default |
| `data-n-per="path"` | The divisor for `ratio` |
| `data-n-tbd="?"` | Replaces the word TBD for an unmeasured value |
| `data-n-width="path"` + `data-n-max="1000"` | Sets `--n-w` (value ÷ max, capped at 1) for a bar; `.is-over` marks a capped bar |
| `data-n-hide-tbd="path"` | The element stays hidden until the value is measured |
| `data-n-group="name"` | On a slide or a chart: every value inside must come from one `batch` |

Spaces around a path or a precision are ignored (`data-n=" a.b "` is `a.b`), and one bad binding is reported in the console without stopping the others on the slide.

Timings are stored in milliseconds, whatever they are shown in. The formats are the only place a number is rounded, so the data file keeps full precision.

## npm run numbers

```sh
npm run numbers -- examples/my-talk            # validate, then write data/numbers.js (only when there are no errors)
npm run numbers -- examples/my-talk --check    # validate only; fails on a stale mirror (QA runs this)
npm run numbers -- site --init                 # start a ledger and load it in index.html
npm run numbers -- site --allow-tbd            # while drafting: TBD on a main slide is a notice, not an error
```

It fails on:

1. a `data-n` (or `-width`, `-per`) path that resolves to nothing, or a group instead of a value;
2. a format that doesn't exist, doesn't fit the value (`ms` on text), a bar with no `data-n-max`, a `ratio` with no `data-n-per` or a divisor of zero;
3. an unmeasured value on a main (non-hidden) slide. Presenter extras may keep TBD;
4. values in one `data-n-group` that come from different batches, or a batch mixed with an unlabelled value;
5. a `sameAs` that disagrees, a batch that isn't declared in `batches`, bad field names, commit ids, local paths or emails;
6. a page that doesn't load `data/numbers.js` with a real script tag (not one in a comment or a `<template>`, either quote style, `./` allowed), or loads it after the components script;
7. with `--check`, a `data/numbers.js` that doesn't match the JSON.

`--check` writes nothing, and can't be combined with `--init`.

It also notes values no slide shows. `npm run qa` runs the check for every deck that has a ledger. `npm run add` and `npm run new` bring a pattern's sample data into the ledger and load the mirror, so adding the `measured` slide works at once; replace its sample values with your own, and give them a `batch` name of their own: `add` stops when a sample would join measurements of yours under the same name. Where your ledger already has the group with another `batch` or `source`, the values it lacks arrive as TBD, so a sample never passes for a measurement.

A deck can have a number script of its own that writes `data/numbers.js`. These tools never write over such a file: `npm run numbers` and QA say that it isn't checked, and `add`, `outline` and `--init` stop before they change anything.

## Readability checks

All three open the deck at 1920×1080 with reduced motion, so fades and entrances can't skew a measurement, show every slide with all its steps revealed, and print a table. They exit 0 unless you pass `--strict` (or a deck can't open), because a limit is a prompt to look, not a build failure. Pass a deck folder, `--slides cover,3-5` to pick slides, `--extras` to include presenter extras, `--json` for machine output.

```sh
npm run words    -- examples/my-talk                # visible words per slide and per step
npm run contrast -- examples/my-talk                # WCAG AA; --min 7 for a bright projector room
npm run textsize -- examples/my-talk                # smallest rendered text per slide
npm run qa -- --readability                         # the three of them, as QA warnings
```

- **words:** counts the words a viewer can see at each Space, and code lines separately. Figures (`17`, `4,000`, `87 ms`, `×57`) aren't words. Speaker notes, source lines, the footer and presenter extras are left out. Limits: 12 on a statement slide, 30 on cover, speaker and close slides, 40 on the rest (`--max`), 8 code lines (`--code`). A slide sets its own with `data-words="60"` or `data-code-lines="12"`. Run it after rewriting a story: the slide that grew is the one to cut.
- **contrast:** the ratio of every visible text run against what's behind it, down to the first opaque layer. Normal text needs `--min` (4.5 is AA, 7 is AAA); large text (24 px, or 18.66 px bold) needs 3, or 4.5 at `--min 7`. A background image can't be sampled, so those runs are listed as unsure: check them by eye. An element or slide with `data-contrast-min="3"` sets its own threshold (a decorative watermark, say).
- **textsize:** the smallest text on each slide as rendered, so a scaled or `vw`-sized caption that looks fine on a laptop shows up. `--min` defaults to 24 px (12 pt on a slide) for a deck with `"text": "room"`, and to 16 px without it. Drawn mock-ups (`.mock`, `.composer`, `.memo`, `.threads`, `.phone`) copy a real app's small labels and are skipped unless you pass `--drawn`. `data-min-text="14"` on a slide or an element sets its own floor; `0` exempts it (source credits, legal lines).

Known limits: `clip-path: inset()` is measured exactly, but other clip shapes (circles, polygons) are checked at each word's centre, so a word clipped only at its edge may still count. Only background images on the text's ancestors make a contrast run unsure; a gradient drawn by a `::before` or `::after` pseudo-element isn't seen, so check those by eye.

In a standalone deck the same commands work: `npm run new` and `npm run upgrade` copy the tools.
