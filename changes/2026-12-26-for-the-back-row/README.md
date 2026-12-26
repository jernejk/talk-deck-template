# For the back row

26 December 2026 · from `768c530`

Slides that the last row can read, keys that are safe on stage, and decks that open sooner on a phone. And for a whole day with breaks: B shows a slide of your choice, and a break says until when.

In the films, the room, the laptop, the phones around their screens and the agent that asks a question are drawn. Everything else was recorded from the engine, before and after, with the sample slides of this repo.

## What the room sees

[![Play: the same slide before and after, seen from the last row](what-the-room-sees.jpg)](what-the-room-sees.mp4)

[Play the film](what-the-room-sees.mp4) · 1:10

| | Before | Now |
|---|---|---|
| Texts smaller than 24 px on a 1920×1080 screen, in the slides of the library | 689, on all 71 slides | 0 |
| The smallest text | 11.8 px | 24 px |
| A title, when the block under it makes room for another | jumps by 44 to 74 px | stays |
| 34 pairs of slides, shown to two AI models that didn't know which was new | | both chose the new slide 33 times |

- **Room text** lets the text on a slide grow with the screen, and charts, tables and drawings use the space. Phones keep their sizes. New decks have it, older ones when they ask for it. (The two rows about text leave out drawn app windows. With them, 734 texts were smaller than 24 px, and now it is 1.)
- **New ways to show something:** [`code-walk`](../../docs/slides.md) moves a light through a listing, `big-number` gives one number the whole slide, [`data-morph`](../../docs/slides.md#carrying-an-object-to-the-next-slide) lets an object travel to the next slide, and bars grow from zero.

## What you feel

[![Play: the same deck opens on two slow phones, before and after](what-you-feel.jpg)](what-you-feel.mp4)

[Play the film](what-you-feel.mp4) · 1:18

| | Before | Now |
|---|---|---|
| A new deck on a slow phone: first slide on the screen | 1.63 s, 86 files | 0.97 s, 9 files |
| The library, all its slides in one deck | 2.26 s, 105 files | 1.35 s, 13 files |
| A real talk with 57 slides | 3.95 s, loaded after 24.2 s (4.7 MB) | 2.03 s, loaded after 5.5 s (1.0 MB); the other pictures wait until their slide is near |
| Right arrow held for one second | 6 slides further | 1 |
| The library's closing slide, just standing there | 25.5% of one processor core | 10.3% |
| A 17-slide deck printed from the browser | 23 pages, slides cut off | 17 pages, one whole slide each |

- **On stage:** one key press is one move, however long you hold the key. In full screen the deck asks the computer to keep the display on, and Space goes on with the slides after a click on a button.
- **A presenter window on S:** your notes, the clock, and what the next press shows. Drag the deck to the projector and keep this one. [How](../../docs/presenter.md#the-presenter-window)
- **`npm run pdf`** writes the deck as slides, with links and text you can select.
- **One sound, only where a deck asks for it:** a bell when the time is up, or a recording on a step. M switches it off, phones start silent, and the deck works without it.

The slow phone is simulated in Chromium: 390×844, slow 4G and a processor four times slower. The times are medians of two rounds of 7 runs, and the film shows one run of each version at half speed. The real talk also got `loading="lazy"` on its pictures, which an upgrade alone doesn't add. A laptop still loads every picture, right after the first slide.

## On the day

[![Play: B takes the Wi-Fi slide away again, and the timer ran on behind it](on-the-day.jpg)](on-the-day.mp4)

[Play the film](on-the-day.mp4) · 0:58

| | Before | Now |
|---|---|---|
| B | nothing happened | a black screen, or a slide of your choice in front of the talk |
| A break | you typed the times | it starts when you get there and ↑ ↓ move its end, or it keeps to the schedule |
| What B should show | nobody asked | your agent asks before it finishes a deck, and QA warns until the deck says it |

- **B with a slide:** the Wi-Fi in the middle of an exercise, the thank-you slide with its QR code during questions, the sponsors in an empty minute. The talk waits behind it and a timer runs on. Shift+B is always black. [Ideas and options](../../docs/standby.md)
- **Breaks:** `data-minutes` for a day that runs loosely, `data-from` and `data-to` for a schedule. Nobody can move the second kind by accident; `data-adjust="on"` opens it. [How they work](../../docs/standby.md#breaks)
- **A made-up example that uses all of it:** [`examples/ai-hackfest/`](../../examples/ai-hackfest/PRESENTER.md).

## In a deck you already have

1. In a fresh copy of this repo, `npm run upgrade -- <your deck>` lists what it would replace: the library in `site/lib/`, the tools, the agent guide and the skills. `--write` does it. Your slides, notes and pictures stay as they are. Did you change something in `site/lib/`? Copy it out first.
2. In your deck, run `npm install`, then `npm run qa` and `npm run lint`.
3. Open `index.html?text=room` and look at every slide (the `?` part goes before a `#`). If you like it, put `"text": "room"` into the `#deck-config` block. QA finds what no longer fits.
4. Put `loading="lazy"` on the pictures after the first slide. The lint lists them.
5. Decide what B shows: `"standby": "<the id of a slide>"` or `"standby": "black"`.

**You get with the upgrade alone:** the keys, the presenter window, `npm run pdf` and the faster start. The new kinds of slides come with `npm run add -- <your deck> <slide>` from this repo, and a timer rings once you put a recording into it.

**What looks different after it:** a code card right under a title keeps its distance. The title of the closing slide shimmers twice and then rests. On a slide where one block takes another's place, the title stands still, unless the slide has a fold. Errors are a clearer red. In Blueprint, the bar behind the accent covers the whole letters, the grid lies behind every slide, and the QR code has one clean frame. In Terminal, the cursor no longer takes a line of its own, and screenshots have no more scan lines. On a phone, the pet and two faces no longer sit on the text, and a long line of code goes on under the code, not under the numbers. Printed from the browser, each slide gets its own page.

## If you write components or plugins

- Nothing was taken away or renamed: classes, settings, attributes, patterns, commands and `Deck` calls are all still there.
- `components/components.css` is one built file now, not a list of imports. In this repo, run `npm run build` after each change to see it.
- New hooks for `Deck.use`: `blank` when the room can't see the slide any more, and `still` for components that draw their steps themselves. New on the `deck` they get: the calls `talk()`, `ownsKeys()` and `forget()`, and `jump`, which is true while End reveals the steps that are left. All of them are in [components.md](../../docs/components.md).
- Slides far from the current one have no layout yet when `init` runs, so measure in `enter`.
- On a slide with `data-step-hide`, what comes after the next swap takes no room until then. A slide with a fold (`details`) gives everything its room, as before.
- A deck's own S or M control keeps its key.

## What nobody has tried yet

- A real projector, a real phone (turning it, zooming, sound) and a second screen for the presenter window.
- The pairs of slides were judged by AI models, not by people.

## Credits

Music: `drive`, made with ACE Music for [run-film](https://github.com/jernejk/jkstack/tree/main/skills/run-film), which cut the films. Effects: CC0 recordings from Freesound ([names](https://github.com/jernejk/jkstack/blob/main/skills/run-film/assets/CREDITS.md)), and the bell that comes with this repo.
