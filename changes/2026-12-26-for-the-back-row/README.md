# For the back row

26 December 2026 · from `768c530`

Slides that the last row can read, keys that are safe on stage, and decks that open sooner on a phone. And for a whole day with breaks: B shows a slide of your choice, and a break says until when.

In the films, the room, the laptop, the phones around their screens and the agent that asks a question are drawn. Everything else was recorded from the engine, before and after, with the sample slides of this repo.

## What the room sees

[![Play: the same slide before and after, seen from the last row](what-the-room-sees.jpg)](what-the-room-sees.mp4)

[Play the film](what-the-room-sees.mp4) · 1:10

| | Before | Now |
|---|---|---|
| Texts smaller than 24 px on a 1920×1080 screen, in the pattern library | 689, on all 71 slides | 0 |
| The smallest text | 11.8 px | 24 px |
| A title, when the block under it makes room for another | jumps by 44 to 74 px | stays |
| 34 pairs of slides, shown to two AI models that didn't know which was new | | both chose the new slide 33 times |

- **Room text** makes every size grow with the screen, and charts, tables and drawings use the space. New decks have it. Older decks keep their sizes until they ask for it. (Text inside drawn app windows isn't counted above. With it: 734 before, 1 now.)
- **New ways to show something:** [`code-walk`](../../docs/slides.md) moves a light through a listing, `big-number` gives one number the whole slide, [`data-morph`](../../docs/slides.md#carrying-an-object-to-the-next-slide) lets an object travel to the next slide, and bars grow from zero.

## What you feel

[![Play: the same deck opens on two slow phones, before and after](what-you-feel.jpg)](what-you-feel.mp4)

[Play the film](what-you-feel.mp4) · 1:18

| | Before | Now |
|---|---|---|
| First slide on a slow phone: a new deck | 1.63 s, 86 files | 0.93 s, 9 files |
| The pattern library | 2.25 s, 105 files | 1.27 s, 13 files |
| A real talk with 57 slides | 3.96 s, and it loads on for 24.2 s (4.7 MB) | 1.95 s, done after 5.5 s (1.0 MB); the other pictures wait for their slide |
| Right arrow held for one second | 6 slides further | 1 |
| Closing slide, just standing there | 29.8% of one processor core | 13.7% |
| A 17-slide deck printed from the browser | 23 pages, slides cut off | 17 pages, one whole slide each |

- **On stage:** one key press is one move, however long you hold the key. The display stays awake in full screen, and Space goes on with the slides after a click on a button.
- **A presenter window on S:** your notes, the clock, and what the next press shows. Drag the deck to the projector and keep this one. [How](../../docs/presenter.md#the-presenter-window)
- **`npm run pdf`** writes the deck as slides, with links and text you can select.
- **One sound, only where a deck asks for it:** a bell when the time is up. M switches it off, phones start silent, and the deck works without it.

The slow phone is simulated in Chromium: 390×844, slow 4G and a processor four times slower. The times are medians of two rounds of 7 runs, and the film shows one run of each version at half speed. The real talk also got `loading="lazy"` on its pictures.

## On the day

[![Play: B takes the Wi-Fi slide away again, and the timer ran on behind it](on-the-day.jpg)](on-the-day.mp4)

[Play the film](on-the-day.mp4) · 0:58

| | Before | Now |
|---|---|---|
| B | nothing happened | a black screen, or a slide of your choice in front of the talk |
| A break | you typed the times | it starts when you get there, or keeps the times you set, and ↑ ↓ move its end |
| What B should show | nobody asked | your agent asks before it finishes a deck, and QA warns until there is an answer |

- **B with a slide:** the Wi-Fi in the middle of an exercise, the thank-you slide with its QR code during questions, the sponsors in an empty minute. The talk waits behind it and a timer runs on. Shift+B is always black. [Ideas and options](../../docs/standby.md)
- **Breaks:** `data-minutes` for a day that runs loosely, `data-from` and `data-to` for a schedule. [How they work](../../docs/standby.md#breaks)
- **A made-up example that uses all of it:** [`examples/ai-hackfest/`](../../examples/ai-hackfest/PRESENTER.md).

## In a deck you already have

1. In this repo, `npm run upgrade -- <your deck>` lists what it would replace, and `--write` does it. Your slides, notes and pictures stay as they are.
2. Add `?text=room` to the deck's address and look at every slide. If you like it, put `"text": "room"` into the `#deck-config` block. Then `npm run qa` finds what no longer fits.
3. Put `loading="lazy"` on the pictures after the first slide. `npm run lint` lists them.
4. Decide what B shows: `"standby": "<the id of a slide>"` or `"standby": "black"`.

You get the rest with the upgrade alone: the keys, the presenter window, the PDF, the faster start, a clearer red for errors, one clean frame around Blueprint's QR code, and no more scan lines over Terminal's screenshots.

## If you write components or plugins

- Nothing was taken away or renamed: classes, settings, attributes, patterns, commands and `Deck` calls are all still there.
- `components/components.css` is one built file now, not a list of imports. Run `npm run build` after each change to see it.
- New hooks for `Deck.use`: `blank` when the room can't see the slide any more, and `still` for components that draw their steps themselves. New on `deck`: `talk()`, `ownsKeys()`, `forget()` and `jump`. All of them are in [components.md](../../docs/components.md).
- Slides far from the current one have no layout yet when `init` runs, so measure in `enter`.
- A deck's own S or M control keeps its key.

## What nobody has tried yet

- A real projector, a real phone (turning it, zooming, sound) and a second screen for the presenter window.
- The pairs of slides were judged by AI models, not by people.

## Credits

Music: `drive`, made with ACE Music for [run-film](https://github.com/jernejk/jkstack/tree/main/skills/run-film), which cut the films. Effects: CC0 recordings from Freesound ([names](https://github.com/jernejk/jkstack/blob/main/skills/run-film/assets/CREDITS.md)), and the bell that comes with this repo.
