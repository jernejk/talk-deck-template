# Rehearse a deck from its speaker notes

Read the notes at talk pace, then watch the slide changes and reveals with the narration. If an agent can't write a good line that leads from one slide to the next, the presenter will struggle at that transition too. Use the script to rewrite the link, or reorder the slides so the next beat follows from what the audience just heard. Compare the total with your slot and use the overrun flags to find places to cut.

```sh
npm run rehearse -- examples/keynote-launch --script-only
npm run rehearse -- examples/keynote-launch --tts none
npm run rehearse -- examples/keynote-launch --tts system
```

Pass your own deck folder or HTML file in place of the example. From a standalone deck created or upgraded with this engine, run `npm run rehearse` in the deck folder. The output goes to `<deck>/rehearsal/<timestamp>/`, alongside `site/` in a standalone deck. Exporting an example skips its rehearsal folder.

## Check the offline demo before rehearsal

Run `npm run preflight -- examples/catalog` from the template repo. Replace the example with a draft folder, a standalone root containing `site/index.html`, or an HTML file. In a new or upgraded standalone deck, run `npm run preflight`. You can also use `node tools/preflight.mjs "path to draft"` directly with Node 20 or later. The check reads local files, runs no deck code, makes no network requests and writes nothing.

An error names the slide, the file containing the reference and a fix. For example, a missing image in an embedded page’s stylesheet points back to the slide that opens the page. Shared files appear under `deck`. A problem exits with code 1. A warning about an optional online demo leaves the exit code at 0.

- Preflight checks all slides, including extras. It follows local iframe pages, scripts, stylesheets, CSS imports and URLs, media and posters. It checks local link targets for existence. Keep paths relative to each document and files inside the deck folder. Repo examples can also use the shared core, components and templates.
- A live or capped `figure.embed` needs its own `img.embed-shot`, an `.embed-bar` for Back and an `iframe.embed-frame` with `data-src`. A lazy online frame with a local screenshot gets a warning. A local `try-it` can open directly. Preflight also checks scene and YouTube posters, video posters and a `data-deck-interactive` marker that would take over the whole slide.

After reviewing the screenshots against a working demo, save a clean report outside the published folder. Compare the draft with it before the talk.

```sh
node tools/preflight.mjs examples/catalog --json > reviewed.json
node tools/preflight.mjs examples/catalog --baseline reviewed.json
```

The report pairs each local embed or scene with its image and each direct `video[src]` or `video[data-src]` with its poster, by slide ID, kind and order. The comparison asks for review when a pair appears or disappears on a slide, or when the demo or its static dependencies change while the fallback bytes stay the same. It uses SHA-256, so copying files to another laptop preserves the comparison. Check the flagged pair and recapture if needed before replacing the reviewed report.

This is a static check. It flags unsupported forms such as `srcdoc`, `srcset`, `<base href>` and string options in `image-set()`. It cannot see requests made by scripts, decode media or tell whether a screenshot matches the result. Run full QA as well. With the network off, rehearse the reveal, Go live, Back and the next slide key. While the app has focus, use Back to return to the slide.

## Write the notes

```html
<aside class="notes">
  <p><b>0:40–1:10.</b> “We have the baseline. Let's see what changes.”</p>
  <p class="audience">“Which number do you expect to move?” {pause 6}</p>
  <p><b>(1)</b> “The queue shrank first. That gives us our next test.”</p>
  <p class="src">Source and measurement details.</p>
</aside>
```

- The opening clock sets the planned slot. Step 0 opens the slide. Put a bold `(1)`, `(2)` and so on before the lines for each reveal, in Space order. Elements that share a `data-step` name use a single cue.
- Plain prose and paragraphs that open with curly-quoted lines both work. Use one paragraph per spoken beat to keep subtitles short. Put silent stage directions in square brackets. A standalone `[Pause]` holds for two seconds. `{pause 4}` or `{hold 4}` inserts four seconds of silence where it appears.
- An audience paragraph (`p.audience` or a `Room moment:` line) reads the question and leaves six seconds for a response by default. Add an explicit pause to set a different wait. A `p.live` cue holds the fallback slide for the stated cap, or five seconds when it has no cap.
- Presenter extras, `p.src` and expandable provenance details stay out of the script. A reveal with no spoken notes holds for half a second. Put its bold cue at the end of the preceding line to mark it as intentionally silent. The timing report lists reveals that have no note cue.

## Options and output

| Option | What it does |
|---|---|
| `--script-only` | Reads the source HTML with Node alone. Writes `script.md`, `script.json` and `timing.md`. Notes filled by deck JavaScript are available in video mode. |
| `--tts none` | Default video mode. Silent with SRT and VTT subtitle files. Open the subtitle file in your player if it doesn't load automatically. |
| `--tts system` | Uses macOS `say` or `espeak-ng` on Linux or WSL2. Native Windows PowerShell `System.Speech` is experimental and untested. |
| `--tts openai` | Sends uncached spoken text to OpenAI. Reads an existing `OPENAI_API_KEY` from the environment and requires Node.js 24 or newer. |
| `--wpm <number>` | Default 150. Sets estimated read speed and system speech rate. PowerShell approximates the rate on its voice's scale. |
| `--voice <name>` | Selects an installed system voice or an OpenAI voice. OpenAI defaults to `marin`. |
| `--model <name>` | OpenAI model, either `gpt-realtime-2.1-mini` (default) or `gpt-realtime-2.1`. |
| `--yes` | Renders the OpenAI rehearsal and authorizes paid requests for uncached clips. Run without it first to see the estimate. |

Video mode opens the local deck in Chromium at 1920×1080 with `?res=1920x1080`. The tool advances through the same reveal groups as the presenter and captures a still for each state with reduced motion. Live sites, animations and interactions inside a slide need a presenter run to check their behaviour. The MP4 is accompanied by `rehearsal.srt`, `rehearsal.vtt` and `timing.md`. The report compares each slide's planned clock with the rehearsal, flags slides more than 30% over and shows the total. The actual clock uses WAV durations for narration and words per minute for a silent read. Both include pauses.

The tool tries ffmpeg on PATH first. On macOS with the Command Line Tools installed, it falls back to Swift and AVFoundation if ffmpeg is missing or fails. If neither is available, it keeps the captured JPEGs, subtitles and narration WAV (for a voiced run). Install ffmpeg, open a terminal in that run folder, and paste the command from `ffmpeg-command.txt`. The relative paths let you move the run folder before muxing.

## Speech costs

System and silent modes have no API cost. For OpenAI, the preflight prints total script characters, unique uncached characters to send and the estimated charge in US dollars. At the documented rates, audio output is roughly US$0.014 per spoken minute for the mini model and US$0.077 for the full model, plus text input. Actual speech length and token usage can change the bill. The estimate uses read speed and excludes pauses. See [OpenAI pricing](https://developers.openai.com/api/docs/pricing#realtime--audio).

```sh
npm run rehearse -- examples/keynote-launch --tts openai
npm run rehearse -- examples/keynote-launch --tts openai --yes
```

The first command estimates from the source HTML without opening a browser or writing files. The second uses the rendered slide notes, including any notes added by JavaScript. Supply your key through the environment to generate uncached clips. Audio is cached by a hash of the spoken text, provider, model and voice under `rehearsal/.cache/`, so an unchanged run with `--yes` can reuse it without a key. The cache and output are git-ignored. Disclose that the voice is AI-generated when sharing an OpenAI rehearsal. [OpenAI text-to-speech guide](https://developers.openai.com/api/docs/guides/text-to-speech)

## macOS

Install Node.js and optionally ffmpeg with Homebrew. The Swift path uses the macOS SDK. If you want that path, install the Apple Command Line Tools and confirm `swift --version`.

```sh
brew install node@24
export PATH="$(brew --prefix node@24)/bin:$PATH"
brew install ffmpeg
npm ci
npx playwright install --with-deps chromium
```

Use `xcode-select --install` for the Command Line Tools. To list the local voices, run `say -v '?'`.

## Windows (native)

From PowerShell on Windows 11, install Node.js LTS and ffmpeg with WinGet. Reopen PowerShell so the new commands are on PATH.

```powershell
winget install --exact --id OpenJS.NodeJS.LTS
winget install --exact --id Gyan.FFmpeg
node --version
ffmpeg -version
npm.cmd ci
npx.cmd playwright install --with-deps chromium
npm.cmd run rehearse -- examples/keynote-launch --tts system
```

The `.cmd` launchers work when PowerShell's execution policy blocks `npm.ps1` and `npx.ps1`. Experimental native narration uses a desktop speech voice from the bundled Windows PowerShell (`powershell.exe`). For Windows, use WSL2 with `espeak-ng` and the tested Ubuntu 24.04 instructions below. [Playwright system requirements](https://playwright.dev/docs/intro#system-requirements), [FFmpeg Windows builds](https://www.gyan.dev/ffmpeg/builds/)

## WSL2 and Ubuntu Linux

For WSL2, install Ubuntu 24.04 from Administrator PowerShell, restart if prompted, and launch Ubuntu. `wsl -l -v` should show version 2 for that distribution. [Microsoft WSL install guide](https://learn.microsoft.com/windows/wsl/install)

```powershell
wsl --install -d Ubuntu-24.04
wsl -l -v
```

In the Ubuntu terminal, install Linux-native tools and keep the repo or standalone deck under your Linux home directory. The same Ubuntu commands work on a Linux machine. [nvm installation guide](https://github.com/nvm-sh/nvm#installing-and-updating), [Playwright browser installation](https://playwright.dev/docs/browsers#install-system-dependencies)

```sh
sudo apt update
sudo apt install -y git curl ca-certificates ffmpeg espeak-ng
git clone https://github.com/nvm-sh/nvm.git ~/.nvm
. ~/.nvm/nvm.sh
nvm install 24
nvm use 24
git clone https://github.com/jernejk/talk-deck-template.git
cd talk-deck-template
npm ci
npx playwright install --with-deps chromium
```

Run the npm commands from the deck or engine folder. In a later shell, source `~/.nvm/nvm.sh` again before `nvm use 24` if nvm isn't in your shell startup file.

### Verify on WSL2

- In PowerShell, `wsl -l -v` reports version 2 for Ubuntu.
- In Ubuntu, `node -p process.platform` prints `linux`. `command -v node ffmpeg espeak-ng` resolves all three to Linux paths.
- Run `npm run rehearse -- examples/keynote-launch --script-only`. Check the script and planned and estimated total in `timing.md`.
- Run `npm run rehearse -- examples/keynote-launch --tts none`. The command selects ffmpeg and writes `rehearsal.mp4`, SRT and VTT. Check resolution with `ffprobe -v error -show_entries stream=codec_type,width,height rehearsal.mp4` from the run folder. Expect a 1920×1080 video stream.
- Run the same command with `--tts system`. Check that the MP4 has an audio stream and that a reveal and its subtitle change at the right time. Play the file in Ubuntu or open the run folder from Windows with `explorer.exe .`.

Script-only, silent MP4 and `espeak-ng` narration runs were verified on Ubuntu 24.04. The MP4 smoke test was also run on macOS.
