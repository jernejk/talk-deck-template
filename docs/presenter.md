# Presenter guide: {{title}}

Target: {{url}}

{{event}}, {{date}}. Write one line about the audience: who they are, what they already know, and what came before your slot.

Speaker notes ship in the public HTML, so private links, IDs and anything you wouldn't show on a slide stay out of them. Keep those here or in a private notes file.

## Talk route

{{main}} main slides plus {{extraLine}}. Before a big rework, tag the current deck (`git tag pre-rework`) so you can roll back.

| # | Slide | Clock | Live or screenshot | Cue |
|---|---|---|---|---|
{{route}}

Budget: write the time for each part here, and which slide you'll skip first if you run long. To rehearse, press T: the timer checks your pace against each slide's clock in the notes and the deck's `duration`.

Every live beat has its screenshot on the slide. If a live step hasn't answered in 20 seconds, come back and narrate the slide.

## What's real

List every claim the deck makes and where it came from. The audience can't tell a real capture from a mock, so this list is how you stay honest.

- **Real runs:** which screenshots are real captures, the date they were taken and any timings.
- **Drawn illustrations:** which cards are drawn (`.mock`, `.composer`, `.memo`, `.cli`, `.threads`). Their captions and notes must say so.
- **Gags, not measurements:** anything played for a laugh, so you never quote it as data.

## Extras (H to show, or pick from O)

| Extra | Use when |
|---|---|
{{extras}}

## Controls

| Key | Does |
|---|---|
| → Space PageDown | The next step, or the next slide. One press is one move: holding the key down doesn't run on |
| ← PageUp | Back |
| B or . | What the deck chose for it (below): a black screen, so the room looks at you, or a slide in front of the talk. Video and sound pause with it, except in a page embedded from another site. The next B, Space or arrow key only goes back |
| Shift+B | Always the black screen |
| S | The presenter window: your notes on your own screen, not on the projector |
| N | Speaker notes, over the slide |
| O | The list of all slides |
| C, Home, End | The close, the title, the last slide |
| H | Presenter extras on or off |
| L | A live-demo slide goes live, and back |
| T | Rehearsal timer |
| M | Sound off or on, in a deck that has one |
| F | Full screen. If the browser refuses, use its own menu |
| R | The next preview size |

**B shows:** {{standby}}

**The bar** has the arrows, the slide counter, Slides, Notes, Options and Full. The counter opens a jump list grouped by section (`"picker"` in the config block: `"auto"`, `"visible"` or `"none"`). Options holds the size, Reduce motion (remembered on that device, and already on if the system setting is), extras, the jump to the close and tools such as Rehearse. In full screen the bar and the mouse pointer disappear once the mouse has rested for a moment, and moving the mouse brings them back. After a mouse click Space still belongs to the slides; press Tab first to work a button with it.

**Preview sizes.** R cycles Auto, 1920×1080, 1280×720 and 1024×768, letterboxed to fit your screen, so a phone or a small laptop shows exactly what the room will see. Options shows the current size. You can also add `?res=1920x1080`, `?res=16:9`, `?res=4:3` or `?res=auto` to the URL, and a deck can set its own default with `"resolution": "1920x1080"` in its config block. Touch-only devices ignore that default and show the native layout, so someone who scans the slides QR on a phone gets readable slides; the URL and R still override it.

**On an iPhone** Safari has no page full screen, so Full there says to add the deck to the Home Screen (Share, then Add to Home Screen). Opened from its icon, the deck runs without Safari's bars and hides Full.

**The display** stays awake in full screen and in the Home Screen app. After 90 seconds without input the slide's looping animations rest to save battery; any key, tap or mouse move wakes them.

**As a PDF**, for the organisers or as a handout: `npm run pdf -- <deck>` writes `slides.pdf` beside `index.html`, a picture of each slide with every step shown. You can search and copy its text, and links to the web and to other slides work. `--steps` makes a page for every press. A picture or scene that didn't load is named, and the command fails. Print in the browser works too: it leaves out shadows and glows, and has the extras only while H shows them. In a deck shown at a fixed size use the keys, Ctrl+P or ⌘P: the browser's menu prints the page around the slides.

Click any screenshot to enlarge it, and Esc to close. Each slide's footer shows "● Live: …" where a switch is possible.

## The presenter window

S opens a second window with your notes in large type, the slide on screen, what the next press will show, and the clock with the plan for this slide.

1. Connect the projector as a second display. Don't mirror it.
2. Press S. Drag the window with the slides onto the projector and press F there.
3. Click the presenter window and present from it. Space, the arrows, Home, End, B, C, H and L work there as they do on the slides. On a break, ↑ and ↓ move its end.

The clock starts with your first press, so you can set this up long before the talk. Reset makes it wait for the next first press. + and − change the size of the notes, the list jumps to any slide, and S closes the window. If the deck gave B a slide, a button with its name shows it to the room and takes it away again. The "next" picture appears about a second after you press, once the slide has come to rest. If no window opens, allow pop-ups for the page. It works offline, and it isn't there on phones.

## Before the talk

1. Open the live deck once so it's cached. It is self-contained and also runs offline from its `index.html`.
2. Reset every live demo to a known state, and write the reset command here.
3. Check the usage limits of anything you'll call live, and stop rehearsing it in the hour before your slot.
4. Turn on Do Not Disturb, check projector readability and keep the screenshots folder open.
5. Using the presenter window? Open it once at the venue, with the projector connected.

## Privacy

Published images are copies in `assets/`, cropped from originals kept elsewhere. Record what each crop removes: tab strip and URL bar (IDs), sidebars (chat and project titles), avatars, emails and prices. Use clearly marked mock data for anything personal. Before publishing, search the notes and alt text for URLs, IDs, emails and street names.

## Verification

Run `npm install` once, then `npm run qa`. It renders every slide with all steps revealed at 1920×1080 and 1280×720. It checks for overflow past the footer or edges, broken images and videos, failed requests and console errors, opens the deck from `file://`, and exercises the keyboard controls. Screenshots land in `qa/`, with one contact sheet per size; look at the ones you changed. `--slides <ids> --fast` checks a few slides at one size and skips most screenshots.
