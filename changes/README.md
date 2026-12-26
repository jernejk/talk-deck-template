# What changed, version by version

Newest first. A big change has films that show before and after, and a page with the numbers. A smaller one has a page.

Your own deck changes only when you ask for it: `npm run upgrade -- <your deck>` lists what it would replace, and `--write` does it.

## [For the back row](2026-12-26-for-the-back-row/README.md)

26 December 2026 · three films, 3 minutes 25 together

| [![The same slide before and after, seen from the last row](2026-12-26-for-the-back-row/what-the-room-sees.jpg)](2026-12-26-for-the-back-row/README.md#what-the-room-sees) | [![The same deck opens on two slow phones, before and after](2026-12-26-for-the-back-row/what-you-feel.jpg)](2026-12-26-for-the-back-row/README.md#what-you-feel) | [![B takes the Wi-Fi slide away again, and the timer ran on behind it](2026-12-26-for-the-back-row/on-the-day.jpg)](2026-12-26-for-the-back-row/README.md#on-the-day) |
|:-:|:-:|:-:|
| What the room sees · 1:10 | What you feel · 1:18 | On the day · 0:58 |

Slides that the last row can read. Keys that are safe on stage, a presenter window, a PDF with whole slides, and decks that open sooner on a phone. B shows a slide of your choice, and a break says until when.

## Before this list

The [merged pull requests](https://github.com/jernejk/talk-deck-template/pulls?q=is%3Apr+is%3Amerged) tell what changed up to 12 December 2026. [The film of that day](https://talk-deck-template.surge.sh/watch/?play) shows the engine as it was then.

## Add a version

A change that people see, hear or feel when they present, watch or build a deck brings its page in the same pull request.

| The change | What it brings |
|---|---|
| Big: a new way to work, or a difference you see at once | a folder `<date>-<name>/` with a `README.md` and at least one film |
| Smaller: a new pattern, a new option, a fix people notice | a page `<date>-<name>.md` |
| A typo, a test, tidying up inside | nothing |

Link it at the top of this list. `tools/tests/changes.test.mjs`, a part of `npm test`, checks the names, the links and the sizes. That a page is missing, only a reviewer can see.

**The page** answers five questions, in this order. What changed, in one or two sentences? What was before and what is now, with numbers that somebody measured? What do I do in a deck I already have? What is new for people who write components? What has nobody tried yet? [For the back row](2026-12-26-for-the-back-row/README.md) is an example.

**The film** shows the old version and the new one:

- The same slide, the same input and the same size in both, recorded from the running engine. `git worktree add ../old <commit>` puts the old version beside the new one.
- What is drawn, simulated or slowed down says so on the picture.
- Only slides from this repo. No real talk, no private names or numbers.
- About a minute, and it makes sense without sound. Use only music and effects that you may share, and credit them on the page.
- An H.264 MP4 in 1080p of at most 4 MB, and a poster of the same name (`.jpg`, at most 150 kB). A folder stays under 10 MB. Git keeps every file for ever, so commit a film once, when it is final.

Any tool will do. These were made with [run-film](https://github.com/jernejk/jkstack/tree/main/skills/run-film), an agent skill that cuts recordings to music, and made small with:

```sh
ffmpeg -i film.mp4 -vf "scale=-2:1080,fps=30" -c:v libx264 -preset veryslow -tune animation -crf 34 -pix_fmt yuv420p -c:a aac -b:a 96k -movflags +faststart small.mp4
```

GitHub plays a film inside a page only when it was uploaded there. Attach it to your pull request (`gh pr comment <number> --attach film.mp4`, or drop it into a comment) and put the address it gets on a line of its own in the page, in the place of the poster and above the link to the file. The poster stays in the list.

Can't make a film? Send the page alone, as `<date>-<name>.md`, and say so in the pull request. When somebody adds the film, the page moves into a folder of the same name.

Copies of this repo made with `degit` or Download ZIP come without this folder. After “Use this template” you can delete it: nothing else needs it.
