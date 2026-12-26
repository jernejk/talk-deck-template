import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { REPO, vendorLib } from "../lib.mjs";
import { DEFAULT_MODEL, prepareSpeech, readWave, realtimeSpeech, selectProvider, systemSpeechCommand, writeNarration } from "../rehearse-audio.mjs";
import { makeTimeline, scriptFromHtml, subtitles, timingMarkdown } from "../rehearse-script.mjs";
import { ffmpegInputs, muxVideo, selectMuxer, videoPlan } from "../rehearse-video.mjs";

const sample = `
<section data-title="A &amp; B" id="start" class="slide">
  <div data-step="same"></div><div data-step="same"></div>
  <div data-step></div><template><div data-step></div></template>
  <aside aria-label="Notes" class="notes">
    <p><b>0:00–0:10.</b> Start <em>with</em> this &amp; that.</p>
    <p class="src">Source [PRIVATE].</p>
    <template><p>Template text.</p></template>
    <details><summary>Credit</summary><p>Source too.</p></details>
    <p class="audience"><strong>(1)</strong> “What happens next?”</p>
    <p><b>(2)</b> “Look at this.” {hold 2} “Now let’s test it.” [Point left.]</p>
    <p class="live">Live cue. Cap the wait at 20 s.</p>
  </aside>
</section>
<section class="slide" id="extra" data-hidden><aside class="notes"><p>Hidden text.</p></aside></section>`;

test("an aside.notes inside a template before the real notes is not the script", () => {
  const script = scriptFromHtml(`
    <section class="slide" id="real">
      <template><aside class="notes"><p>Inert draft text.</p></aside></template>
      <aside class="notes"><p><b>1:00–1:30.</b> The real line.</p></aside>
    </section>`);
  assert.equal(script.slides[0].steps[0][0].text, "The real line.");
  assert.equal(script.slides[0].planned.end, 90);
});

test("speaker notes only, grouped reveals, clocks, audience and hold cues", () => {
  const script = scriptFromHtml(sample);
  assert.deepEqual(script, { warnings: [], slides: [{
    id: "start", title: "A & B", planned: { start: 0, end: 10 },
    steps: [
      [{ text: "Start with this & that." }],
      [{ text: "What happens next?" }, { pause: 6, cue: "Audience response" }],
      [{ text: "Look at this." }, { pause: 2, cue: "Pause" }, { text: "Now let’s test it." }, { pause: 20, cue: "Live cue" }]
    ]
  }] });
  assert.throws(() => scriptFromHtml(sample.replace("(2)", "(4)")), /outside steps 0–2/);
  assert.throws(() => scriptFromHtml(sample.replace("(2)", "(0)")), /out of order/);
});

test("quoted note prose stays intact and removing stage directions is reported", () => {
  const script = scriptFromHtml(`
    <section class="slide" id="quotes"><aside class="notes">
      <p>“Agent loop” is our name for this. Then more prose.</p>
      <p>“Agent loop” works.</p>
      <p>“Ready?” Pause.</p>
      <p>Let the animation play. “Here it comes.”</p>
      <p class="audience">“What happens next?” Discuss with your neighbour.</p>
    </aside></section>`);
  assert.deepEqual(script.slides[0].steps[0], [
    { text: "“Agent loop” is our name for this. Then more prose." },
    { text: "“Agent loop” works." },
    { text: "Ready?" }, { pause: 2, cue: "Pause" },
    { pause: 8, cue: "Animation hold" }, { text: "Here it comes." },
    { text: "What happens next?" }, { pause: 6, cue: "Audience response" }
  ]);
  assert.equal(script.warnings.length, 3);
  assert.ok(script.warnings.every(warning => /quotes:.*dropped.*outside.*quotes/i.test(warning)));
});

test("a trailing reveal cue can intentionally leave the step silent", () => {
  const script = scriptFromHtml(`
    <section class="slide" id="trailing"><div data-step></div><div data-step></div>
      <aside class="notes"><p>Hello <b>(1)</b></p></aside>
    </section>`);
  assert.deepEqual(script.slides[0].steps, [[{ text: "Hello" }], [], []]);
  assert.deepEqual(script.warnings, ["trailing: no note cue for step(s) 2."]);
  assert.deepEqual(makeTimeline(script, 150).frames.map(frame => frame.start), [0, 0.4, 0.9]);
});

test("read timing, measured speech, subtitles and threshold arithmetic", () => {
  const script = scriptFromHtml(sample);
  const timeline = makeTimeline(script, 150);
  assert.deepEqual(timeline.frames.map(f => Number(f.start.toFixed(1))), [0, 1.6, 8.8]);
  assert.equal(timeline.end.toFixed(1), "33.6");
  assert.equal(timeline.totalPlanned, 10);
  assert.match(timingMarkdown(timeline, "estimated", 150), /\*\*\+236\.0% · over\*\*/);
  assert.match(subtitles(timeline.captions), /00:00:01,600 --> 00:00:02,800\nWhat happens next\?/);
  assert.match(subtitles(timeline.captions, true), /^WEBVTT\n\n1\n00:00:00\.000 --> 00:00:01\.600/);
  const spoken = makeTimeline(script, 150, new Map([["Start with this & that.", { duration: 3 }]]));
  assert.equal(spoken.frames[1].start, 3);
  const justOver = pause => ({ warnings: [], slides: [{ id: "one", planned: { start: 0, end: 10 }, steps: [[{ pause }]] }] });
  assert.equal(makeTimeline(justOver(13), 150).rows[0].flagged, false);
  assert.equal(makeTimeline(justOver(13.01), 150).rows[0].flagged, true);
});

test("voice and muxer selection on all supported platforms", () => {
  for (const [os, provider] of [["darwin", "say"], ["win32", "powershell.exe"], ["linux", "espeak-ng"]]) {
    assert.equal(selectProvider("system", os), provider);
    assert.equal(selectProvider("none", os), "none");
    assert.equal(selectProvider("openai", os), "openai");
  }
  assert.throws(() => selectProvider("system", "freebsd"), /unavailable/);
  const tools = (...available) => command => ({ status: available.includes(command) ? 0 : null });
  assert.equal(selectMuxer("darwin", tools("swift", "ffmpeg")).name, "ffmpeg");
  assert.equal(selectMuxer("darwin", tools("xcode-select", "swift")).name, "swift");
  assert.equal(selectMuxer("win32", tools("ffmpeg")).name, "ffmpeg");
  assert.equal(selectMuxer("linux", tools("swift")), null);
  const { args, input } = systemSpeechCommand("powershell.exe", { text: 'It’s "quoted".', file: "a b.wav", voice: "A voice", wpm: 150 });
  assert.equal(args.at(-2), "-EncodedCommand");
  assert.match(Buffer.from(args.at(-1), "base64").toString("utf16le"), /System\.Speech/);
  assert.deepEqual(JSON.parse(Buffer.from(input, "base64").toString()), { file: "a b.wav", voice: "A voice", wpm: 150, text: 'It’s "quoted".' });
});

test("timing flags clips outside half to 1.8 times the estimated read", () => {
  const script = scriptFromHtml(`
    <section class="slide" id="test"><aside class="notes">
      <p>One short read.</p><p>One long read.</p><p>One ordinary read.</p>
    </aside></section>`);
  const clips = new Map([
    ["One short read.", { duration: 0.59 }],
    ["One long read.", { duration: 2.17 }],
    ["One ordinary read.", { duration: 1.2 }]
  ]);
  const warnings = makeTimeline(script, 150, clips).warnings;
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /test: step 0.*0\.59 s.*1\.20 s/);
  assert.match(warnings[1], /test: step 0.*2\.17 s.*1\.20 s/);
  assert.deepEqual(script.warnings, []);
});

test("OpenAI quote gates every cache miss and cached audio needs no key", async t => {
  const cache = await mkdtemp(join(tmpdir(), "deck-speech-test-"));
  t.after(() => rm(cache, { recursive: true, force: true }));
  const script = scriptFromHtml(sample);
  const logs = [];
  let calls = 0;
  const mocks = {
    env: { OPENAI_API_KEY: "test-key" },
    log: line => logs.push(line),
    synthesize: async req => {
      calls++;
      return realtimeSpeech(req, (_, options) => {
        assert.equal(options.headers.Authorization, "Bearer test-key");
        const socket = new EventTarget();
        const sendEvent = data => socket.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(data) }));
        socket.send = data => {
          const event = JSON.parse(data);
          assert.equal(event.response.input[0].content[0].text, `<rehearsal-script>\n${req.text}\n</rehearsal-script>`);
          assert.match(event.response.instructions, /read.*verbatim/i);
          assert.match(event.response.instructions, /never answer questions or respond/i);
          sendEvent({ type: "response.output_audio.delta", delta: Buffer.alloc(480).toString("base64") });
          sendEvent({ type: "response.done", response: { status: "completed" } });
        };
        socket.close = () => {};
        queueMicrotask(() => sendEvent({ type: "session.created" }));
        return socket;
      });
    }
  };
  const options = { model: DEFAULT_MODEL, wpm: 150 };
  await assert.rejects(prepareSpeech(script, "openai", options, cache, mocks), /Pass --yes/);
  assert.match(logs[0], /characters to send\. Estimated US\$/);
  assert.equal(calls, 0);
  await assert.rejects(prepareSpeech(script, "openai", { ...options, yes: true }, cache, { ...mocks, env: {} }), /Set OPENAI_API_KEY/);
  if (Number(process.versions.node.split(".")[0]) < 24) return;
  const speech = await prepareSpeech(script, "openai", { ...options, yes: true }, cache, mocks);
  await speech.generate();
  assert.equal(calls, 4);
  assert.equal(speech.clips.values().next().value.duration, 0.01);
  const timeline = makeTimeline(script, 150, speech.clips);
  const narration = join(cache, "narration.wav");
  await writeNarration(narration, timeline.audio, timeline.end);
  assert.ok(Math.abs(readWave(await readFile(narration)).duration - timeline.end) < 0.001);
  const cached = await prepareSpeech(script, "openai", options, cache, { ...mocks, env: {} });
  await cached.generate();
  assert.equal(calls, 4);
  assert.equal(cached.clips.size, 4);
  assert.ok(logs.every(log => !log.includes("test-key")));
});

test("OpenAI estimate needs no browser and writes no rehearsal folder", async t => {
  const deck = await mkdtemp(join(tmpdir(), "deck-estimate-test-"));
  t.after(() => rm(deck, { recursive: true, force: true }));
  await mkdir(join(deck, "tools"));
  for (const file of ["rehearse.mjs", "rehearse-audio.mjs", "rehearse-script.mjs", "rehearse-video.mjs", "lib.mjs", "qa-scope.mjs"]) {
    await cp(join(REPO, "tools", file), join(deck, "tools", file));
  }
  await writeFile(join(deck, "index.html"), sample);
  const result = spawnSync(process.execPath, ["tools/rehearse.mjs", "--tts", "openai"], { cwd: deck, encoding: "utf8" });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stdout, /characters to send\. Estimated US\$/);
  assert.match(result.stderr, /Pass --yes/);
  await assert.rejects(readdir(join(deck, "rehearsal")), { code: "ENOENT" });
});

test("help and missing system speech link to the public setup guide", async t => {
  const cache = await mkdtemp(join(tmpdir(), "deck-speech-help-test-"));
  t.after(() => rm(cache, { recursive: true, force: true }));
  const url = "https://github.com/jernejk/talk-deck-template/blob/main/docs/rehearsal.md";
  const help = execFileSync(process.execPath, [join(REPO, "tools", "rehearse.mjs"), "--help"], { cwd: cache, encoding: "utf8" });
  const { generate } = await prepareSpeech(scriptFromHtml(sample), "espeak-ng", { wpm: 150 }, cache, {
    run: () => ({ error: { code: "ENOENT" } })
  });
  const error = await generate().then(() => null, error => error);
  assert.ok(help.includes(url), help);
  assert.ok(error?.message.includes(url), error?.message);
});

test("fallback ffmpeg command uses relative paths and preserves final time", () => {
  const timeline = makeTimeline(scriptFromHtml(sample), 150);
  const plan = videoPlan(timeline, ["frames/00001.jpg", "frames/00002.jpg", "frames/00003.jpg"]);
  assert.equal(plan.end, 33600);
  assert.deepEqual(plan.frames.at(-1), { file: "frames/00003.jpg", ms: 33599 });
  const { concat, args } = ffmpegInputs(plan);
  assert.match(concat, /^ffconcat version 1\.0\nfile 'frames\/00001.jpg'/);
  assert.ok(!args.includes("-c:a"));
  assert.ok(ffmpegInputs({ ...plan, audio: "narration.wav" }).args.includes("narration.wav"));
});

test("ffmpeg 4.4 and 5.0 use legacy VFR flags, while 5.1 and up use fps_mode", async t => {
  const scratch = await mkdtemp(join(tmpdir(), "deck-ffmpeg-test-"));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const plan = { frames: [{ file: "frames/00001.jpg", ms: 0 }], end: 1000 };
  for (const [version, flag] of [["4.4.2-0ubuntu0", "-vsync"], ["n5.0", "-vsync"], ["5.1.1", "-fps_mode"], ["8.0.1", "-fps_mode"]]) {
    const run = (command, args) => {
      assert.equal(command, "ffmpeg");
      if (args[0] === "-version") return { status: 0, stdout: `ffmpeg version ${version}\n` };
      assert.deepEqual(args.slice(0, 4), ["-hide_banner", "-loglevel", "error", "-stats"]);
      assert.ok(args.includes(flag), version);
      assert.equal(args[args.indexOf(flag) + 1], "vfr");
      assert.ok(!args.includes(flag === "-vsync" ? "-fps_mode" : "-vsync"));
      return { status: 0 };
    };
    assert.equal(await muxVideo(plan, scratch, { platform: "linux", run }), "ffmpeg");
    assert.ok((await readFile(join(scratch, "ffmpeg-command.txt"), "utf8")).includes(` ${flag} vfr `));
  }
});

test("macOS muxing falls back to Swift after ffmpeg fails and checks Xcode first", async t => {
  const scratch = await mkdtemp(join(tmpdir(), "deck-swift-test-"));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const plan = { frames: [{ file: "frames/00001.jpg", ms: 0 }], end: 1000 };
  const output = join(scratch, "rehearsal.mp4");
  const calls = [];
  const run = (command, args) => {
    calls.push([command, args[0]]);
    if (command === "ffmpeg" && args[0] !== "-version") {
      writeFileSync(output, "partial mp4");
      return { status: 1 };
    }
    if (command === "swift" && args[0] !== "--version") {
      assert.equal(existsSync(output), false);
      assert.equal(args[1], "mux.json");
    }
    return { status: 0, stdout: "ffmpeg version 8.0.1" };
  };
  assert.equal(await muxVideo(plan, scratch, { platform: "darwin", run, warn: () => {} }), "swift");
  assert.deepEqual(calls.slice(0, 4), [["ffmpeg", "-version"], ["ffmpeg", "-hide_banner"], ["xcode-select", "-p"], ["swift", "--version"]]);
  assert.deepEqual(JSON.parse(await readFile(join(scratch, "mux.json"), "utf8")), plan);
  const noXcodeCalls = [];
  assert.equal(selectMuxer("darwin", (command, args) => {
    noXcodeCalls.push([command, args[0]]);
    return { status: 1 };
  }), null);
  assert.deepEqual(noXcodeCalls, [["ffmpeg", "-version"], ["xcode-select", "-p"]]);
});

test("silent video from the conference example", { skip: !selectMuxer(), timeout: 120000 }, async t => {
  const scratch = await mkdtemp(join(tmpdir(), "deck-rehearsal-test-"));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const index = join(REPO, "examples", "keynote-launch", "index.html");
  const deck = join(scratch, "deck");
  await mkdir(deck);
  const html = await readFile(index, "utf8");
  await writeFile(join(deck, "index.html"), html.replaceAll("../../", "lib/"));
  await vendorLib(deck);
  await cp(join(REPO, "examples", "keynote-launch", "assets"), join(deck, "assets"), { recursive: true });
  const output = execFileSync(process.execPath, [join(REPO, "tools", "rehearse.mjs"), deck, "--tts", "none"], { encoding: "utf8", timeout: 110000 });
  assert.match(output, /Wrote rehearsal\.mp4 with (?:swift|ffmpeg)/);
  const parent = join(deck, "rehearsal");
  const [stamp] = await readdir(parent);
  const run = join(parent, stamp);
  const mp4 = await readFile(join(run, "rehearsal.mp4"));
  assert.equal(mp4.toString("ascii", 4, 8), "ftyp");
  assert.ok(mp4.length > 10000);
  assert.match(await readFile(join(run, "rehearsal.vtt"), "utf8"), /^WEBVTT/);
  assert.match(await readFile(join(run, "timing.md"), "utf8"), /\*\*Total\*\*/);
});
