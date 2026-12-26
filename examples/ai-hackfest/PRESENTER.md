# Presenter guide: AI HackFest

A made-up hackathon, Saturday 13 March 2027. These are the slides of its host: they open the day, run the breaks and the exercises, and keep time in the demos. Nothing in it happened. Take it as a start for your own event.

It shows three things in use:

| You want | Here | How |
|---|---|---|
| A slide you can show at any moment | B shows the Wi-Fi and the link to the slides | `"standby": "wifi"` in the config |
| A break that starts when you get there | Morning tea, 15 minutes from the moment you arrive | `<div class="breaktime" data-minutes="15">` |
| A break that is fixed | Lunch, 12:00 to 1:00 pm, whenever you arrive | `data-from="12:00" data-to="13:00"` |

The rest is in [docs/standby.md](https://github.com/jernejk/talk-deck-template/blob/main/docs/standby.md).

Speaker notes ship in the public HTML, so private links, IDs and anything you wouldn't show on a slide stay out of them.

## Make it yours

1. **Name and date:** the cover, `brand` and `title` in the config.
2. **Wi-Fi:** `swift tools/qr.swift 'WIFI:T:WPA;S:<name>;P:<password>;;' <deck>/assets/qr-wifi.png`, then the same text in `data-qr` and on the slide `wifi`. The password goes online with the slides, so use the guest network.
3. **The link to the slides:** a new `assets/qr-slides.png`, then the link on `close` and `wifi`, and the address under both codes.
4. **The times:** the slides `day`, `lunch` and `freeze`, and 3:30 on `cover`, `deadline`, `prompt` and `sentence`. Morning tea needs none.
5. **The host:** the pet is JK's own Codex pet. Take `data-pet="jk"` off `<html>` and the drawn robot hosts the day, or bring your own (`docs/styles.md`, "The pet").

## Talk route

16 main slides plus 2 extras.

| # | Slide | Clock | Live or screenshot | Cue |
|---|---|---|---|---|
| 1 | AI HackFest | 0:00–0:30 | Slide |  |
| 2 | At 3:30 you demo | 0:30–1:00 | Slide |  |
| 3 | The day | 1:00–2:00 | Slide |  |
| 4 | Stuck for ten minutes? | 2:00–2:30 | Slide |  |
| 5 | Three tracks, pick one | 2:30–3:30 | Slide |  |
| 6 | The first prompt is a plan | 3:30–4:30 | Slide |  |
| 7 | Two of you, three of them | 4:30–6:00 | Slide |  |
| 8 | Ten minutes, one sentence | 6:00–16:00 | Slide |  |
| 9 | Morning tea | 16:00–16:20 | Slide |  |
| 10 | Ugly and running beats pretty and planned | 16:20–17:40 | Slide |  |
| 11 | Lunch | 17:40–18:00 | Slide |  |
| 12 | Feature freeze | 18:00–18:30 | Slide |  |
| 13 | Open with the thing itself | 18:30–19:30 | Slide |  |
| 14 | Ten points, five for running | 19:30–20:30 | Slide |  |
| 15 | Three minutes, then the bell | 20:30–21:00 | Slide |  |
| 16 | Thank you | 21:00–22:00 | Slide |  |

The clocks count only what the host says, so T can time you. Hacking, the breaks and the teams' demos aren't in them.

## Breaks on the day

- **Morning tea** starts when its slide opens. The times stay when you leave the slide, reload or press B.
- **Talked on after the slide opened?** Start now. **Five more minutes?** ↑ moves the end to the next five minutes, ↓ back; the presenter window takes both keys too. The two time fields set anything else. The buttons leave a full-screen slide together with the mouse pointer.
- **Lunch** keeps its times. `data-adjust="on"` would let you change them too.
- The bell rings once when morning tea is over. M switches it off.

## What's real

Nothing: the event, its sponsors, the network and its password are made up.

- **Drawn:** the idea file and the prompt box on `prompt` (the caption says so), the three agents on `team` (the notes say so: no agents ran), the two openings on `first-line`.
- **Not measurements:** the ten points are this event's own rule.
- **From others:** the bell is a CC0 recording from Freesound (`docs/images.md`). The pet is JK's own.

## Extras (H to show, or pick from O)

| Extra | Use when |
|---|---|
| Wi-Fi and slides | On B, at any moment: latecomers, an exercise, the demos |
| The people who paid | Once before lunch and once before the demos. It would be a good slide for B too |

## Controls

Space and → go on, ← goes back, S opens the presenter window, N the notes, O the list of all slides, F full screen. Every key is in [docs/presenter.md](https://github.com/jernejk/talk-deck-template/blob/main/docs/presenter.md#controls).

**B shows:** the slide `wifi`, because at a hackathon somebody always needs the network. The next B, Space or arrow key only goes back. Shift+B is the black screen.

## Before the day

1. Scan both codes on `wifi` with a phone that isn't on the network yet.
2. Connect the projector, press S, and put the slides on the big screen.
3. Is the room quiet enough to hear the bell? Play it once: press Start on `demos`, wait, Reset.
4. Tell the kitchen what the lunch slide says.

## Verification

`npm run qa -- examples/ai-hackfest` checks every slide, `npm run lint` its rules. `npm run route -- examples/ai-hackfest` renews the table above.
