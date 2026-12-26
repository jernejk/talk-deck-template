# What B shows, and breaks

## A slide on the B key

B puts something in front of the talk and takes it away again. Out of the box that is a black screen, so the room looks at you. A deck can name a slide instead, in its config block:

```json
"standby": "wifi"
```

The value is the id of a slide in the deck. Usually that is a presenter extra (`data-hidden`), so it isn't part of the talk, but any slide works. `"standby": "black"` says that somebody chose black.

`npm run add -- <deck> wifi` brings a ready one: the Wi-Fi and the slides as two QR codes. `npm run new` and `npm run outline` set the key by themselves when the deck has it.

### Ideas

| Where | B shows | Why |
|---|---|---|
| A hackathon or workshop | The Wi-Fi and the link to the slides: `wifi` | Somebody always arrives late. One key, and the exercise goes on |
| Questions after a talk | The thank-you slide with its QR code: `"standby": "close"` | You jump between slides to answer, and people still get their picture. No rush to the end |
| A workshop with code | The slide with the repo: `get-the-code` | “Where was that link again?” |
| A day with breaks | Lunch, or a break that starts when you press B: `lunch`, `break` | The room sees when to be back, whatever slide you stopped at |
| An event with sponsors | Their logos | For the empty minutes: before the start, and while the next speaker plugs in |
| A live demo | “Back in a minute”, or a joke | Something to look at while a build runs or the app restarts |
| A keynote | `"black"` | Nothing. That's the point: they look at you |

Pick the one thing people will ask for more than once. A deck has one such slide for now.

### Ask the presenter

Only the presenter knows what the room will need, so ask before the deck is finished:

> When you press B, should the room see black, or a slide? For example the Wi-Fi and the link, the thank-you slide with its QR code during questions, the sponsors, or a break.

Put the answer into `"standby"` and write it down in `PRESENTER.md`. Until the config says something, `npm run lint` and `npm run qa` ask too.

### How it behaves

- **B**, or the full stop that the black-screen button of a clicker sends, shows the slide with all its steps. B, Space, → or ←, a swipe or Esc takes it away, and does nothing else.
- **The talk stays where it was:** the slide, the step, the clock, the notes and the page number. Films, sounds and looping motion on its slide wait meanwhile. Only the bell of a timer or a break still rings.
- Links and buttons on the slide in front work. Its film or music stops when it goes.
- **Shift+B is always the black screen**, also over that slide.
- The presenter window (S) shows both slides, and has a button with the slide's name that does the same as B. So do the slide list (O), the counter's jump list and Options.
- While the talk is on that very slide, B does nothing.

The slide goes online with the deck, also when it is hidden. A Wi-Fi password on it is then public: use the guest network, or take the slide out before you publish.

## Breaks

A break slide says until when. `break` and `lunch` are ready to use; both are built on the `.breaktime` component.

| You want | Write | The room reads |
|---|---|---|
| A break that starts when you get there, for a hackathon or a workshop | `<div class="breaktime" data-minutes="15"></div>` | Arrive at 9:55, and it says **9:55 – 10:10 am**, “15 min left” |
| A break at a fixed time, for a conference | `<div class="breaktime" data-from="12:00" data-to="13:00"></div>` | **12:00 – 1:00 pm**, whenever you arrive |
| From now until a fixed time | `<div class="breaktime" data-to="10:30"></div>` | Arrive at 10:07, and it says **10:07 – 10:30 am** |

**Change it on the slide.** ↑ and ↓ move the end to the next or the previous five minutes, from the presenter window too. The small buttons under the times do the same, and also have Start now, for when you kept talking, and both times to type in. In full screen they fade out with the mouse pointer.

**Who may change it.** A break that starts on arrival can be changed, a fixed one can't. `data-adjust="off"` locks the first kind, and `data-adjust="on"` opens the second. What you change on a fixed one counts for that day: tomorrow it has its own times again.

**When it starts.** The minute you arrive on the slide. One that you only pass, in less than 20 seconds, doesn't start. A break that runs keeps its times when you go to another slide, press B or reload the page. Ten minutes after its end, arriving starts the next one. With only `data-to` it ends today, or after midnight when that is less than 12 hours away; if you arrive too late, the slide only names the time.

**When it ends.** The bar has run out, the slide says “Time’s up”, and a bell rings if there is one inside: `<audio class="cue" src="assets/bell.mp3" preload="none"></audio>`. It rings once, while the talk is on the break's slide, also behind B; it doesn't ring over another slide you went on to. M switches it off. In full screen the deck keeps the display on, as far as the computer lets it, for the whole break.

**How the times look.** As the deck's language writes them: `lang="en-AU"` says 1:00 pm, `lang="en-GB"` 13:00. A plain `en` follows your computer, and `data-clock="24"` or `"12"` decides it. `.breaktime--stack` puts the two times under each other, for a column.

**For a minute or two** take the exercise timer (`.timer`): it counts seconds from the press, while a break goes by the minutes on the clock.

**On phones and on paper.** A phone in the audience can't know when you arrived, so it shows how long the break is; so do print and the PDF. A fixed break shows its times everywhere.
