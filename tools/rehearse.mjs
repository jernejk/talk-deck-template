import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { deckIndex } from "./lib.mjs";
import { DEFAULT_MODEL, prepareSpeech, REHEARSAL_DOCS, selectProvider, writeNarration } from "./rehearse-audio.mjs";
import { makeTimeline, scriptFromHtml, scriptMarkdown, subtitles, timingMarkdown } from "./rehearse-script.mjs";
import { captureSteps, muxVideo, openRehearsalDeck, selectMuxer, videoPlan } from "./rehearse-video.mjs";

const usage = `Usage: npm run rehearse -- <deck> [options]

<deck> can be a deck folder or its index.html. From a standalone deck, it defaults to ".".

  --script-only   Timed read with no browser, voice or muxer
  --tts           none (default), system or openai
  --wpm           Read speed for estimates and local speech (default: 150)
  --voice         Installed system voice or OpenAI voice (default: marin for OpenAI)
  --model         OpenAI speech model (default: ${DEFAULT_MODEL})
  --yes           Authorize sending uncached notes to OpenAI after the cost estimate
  --help          Show this help

See ${REHEARSAL_DOCS} for setup and note cues.`;

async function makeRun(folder) {
  await mkdir(folder, { recursive: true });
  const stamp = new Date().toISOString().replace(/:/g, "-");
  for (let n = 0; ; n++) {
    const directory = join(folder, n ? `${stamp}-${n}` : stamp);
    try {
      await mkdir(directory);
      return directory;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
  }
}

async function writeScript(out, script, timeline, options) {
  await Promise.all([
    writeFile(join(out, "script.md"), scriptMarkdown(script)),
    writeFile(join(out, "script.json"), JSON.stringify({ wpm: options.wpm, ...script }, null, 2) + "\n"),
    writeFile(join(out, "timing.md"), timingMarkdown(timeline, "estimated", options.wpm))
  ]);
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      "script-only": { type: "boolean" },
      tts: { type: "string", default: "none" },
      wpm: { type: "string", default: "150" },
      voice: { type: "string" },
      model: { type: "string", default: DEFAULT_MODEL },
      yes: { type: "boolean" },
      help: { type: "boolean", short: "h" }
    }
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  if (positionals.length > 1) throw new Error(usage);
  const wpm = Number(values.wpm);
  if (!Number.isFinite(wpm) || wpm <= 0) throw new Error("--wpm must be a positive number.");
  const options = { ...values, wpm };
  const scriptOnly = values["script-only"];
  const provider = selectProvider(scriptOnly ? "none" : values.tts);
  const deck = resolve(positionals[0] ?? ".");
  const index = await deckIndex(deck);
  const parent = dirname(index);
  const root = basename(parent) === "site" ? dirname(parent) : deck === index ? parent : deck;
  const folder = join(root, "rehearsal");
  const source = await readFile(index, "utf8");
  const cache = join(folder, ".cache");
  if (provider === "openai" && !options.yes) {
    await prepareSpeech(scriptFromHtml(source), provider, options, cache);
    return;
  }
  let browserDeck, script, timeline, out, speech, captured;
  try {
    if (!scriptOnly) browserDeck = await openRehearsalDeck(index);
    script = scriptFromHtml(browserDeck?.html ?? source, browserDeck?.groups);
    timeline = makeTimeline(script, wpm);
    if (!scriptOnly) speech = await prepareSpeech(script, provider, options, cache);
    out = await makeRun(folder);
    await writeScript(out, script, timeline, options);
    console.log(`Rehearsal files: ${out}`);
    if (scriptOnly) {
      console.log(`Timed read: ${timeline.end.toFixed(2)} s across ${script.slides.length} slides.`);
      return;
    }
    captured = await captureSteps(browserDeck, timeline.frames, out);
  } finally {
    await browserDeck?.browser.close();
  }
  await speech.generate();
  timeline = makeTimeline(script, wpm, speech.clips);
  const mode = speech.clips.size ? "measured" : "estimated";
  await Promise.all([
    writeFile(join(out, "timing.md"), timingMarkdown(timeline, mode, wpm)),
    writeFile(join(out, "rehearsal.srt"), subtitles(timeline.captions)),
    writeFile(join(out, "rehearsal.vtt"), subtitles(timeline.captions, true)),
    writeNarration(join(out, "narration.wav"), timeline.audio, timeline.end)
  ]);
  const muxer = selectMuxer();
  await muxVideo(muxer, videoPlan(timeline, captured), out);
  if (muxer) {
    console.log(`Wrote rehearsal.mp4 with ${muxer}: ${timeline.end.toFixed(2)} s, ${captured.length} slide states.`);
  } else {
    console.log("No ffmpeg or Swift muxer found. The frames, subtitles and any narration are ready. Run ffmpeg-command.txt from the run folder after installing ffmpeg.");
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
