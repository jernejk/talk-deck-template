---
name: deck-rehearse
description: Turn talk deck speaker notes into a timed read or narrated rehearsal video. Use when asked to rehearse a deck, check spoken slide transitions or fit a talk into its slot.
---

# Rehearse from speaker notes

Read `docs/rehearsal.md` for note cues, providers and platform setup. In the template repo, pass a deck folder, for example `npm run rehearse -- examples/keynote-launch --script-only`. In a standalone deck, run `npm run rehearse -- --script-only` from its root.

1. Read `script.md` aloud at the planned pace. Check the last spoken line of each slide against the first line of the next. A hard-to-write link is a reason to reconsider the slide order.
2. Check `timing.md` against the slot. Look at flagged overruns and missing reveal cues. Rewrite the notes in the deck, then rerun and compare the totals.
3. For a video, use `--tts none` with subtitles or `--tts system` for local narration. Check that the important reveals happen with their spoken lines and that audience waits feel natural.
4. For OpenAI speech, run without `--yes` to quote the uncached cost. Get approval for that spend before rerunning with `--yes`.

Give the presenter the timing report, the specific transitions that need work and the video or script from the latest run.
