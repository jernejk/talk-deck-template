import { spawnSync } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadPictures } from "./lib.mjs";

const viewport = { width: 1920, height: 1080 };
const swiftMuxer = fileURLToPath(new URL("./rehearse-mux.swift", import.meta.url));
const probe = { encoding: "utf8", windowsHide: true, timeout: 10000 };

function hasSwift(platform, run) {
  return platform === "darwin" && run("xcode-select", ["-p"], probe).status === 0 &&
    run("swift", ["--version"], probe).status === 0;
}

export function selectMuxer(platform = process.platform, run = spawnSync) {
  const ffmpeg = run("ffmpeg", ["-version"], probe);
  if (ffmpeg.status === 0) {
    const version = /^ffmpeg version n?(\d+)\.(\d+)/.exec(ffmpeg.stdout);
    const legacySync = version !== null && (+version[1] < 5 || (+version[1] === 5 && +version[2] === 0));
    return { name: "ffmpeg", legacySync };
  }
  if (hasSwift(platform, run)) return { name: "swift" };
  return null;
}

export async function openRehearsalDeck(index) {
  let chromium;
  try {
    ({ chromium } = await import("playwright"));
  } catch (error) {
    if (error.code !== "ERR_MODULE_NOT_FOUND") throw error;
    throw new Error("Install Playwright with npm install, then run npx playwright install --with-deps chromium.");
  }
  const env = { ...process.env };
  delete env.OPENAI_API_KEY;
  const browser = await chromium.launch({ env });
  try {
    const page = await browser.newPage({ viewport, reducedMotion: "reduce", serviceWorkers: "block" });
    await page.route(/^https?:\/\//, route => route.abort());
    const url = pathToFileURL(index);
    url.searchParams.set("res", "1920x1080");
    await page.goto(url.href);
    const ready = await Promise.any(page.frames().map(async frame => {
      await frame.waitForFunction(() => Boolean(window.Deck?.current?.()), null, { timeout: 10000 });
      return frame;
    })).catch(() => null);
    if (!ready) throw new Error("The slide engine did not start. Check that the deck opens locally and loads its engine files.");
    await ready.evaluate(() => document.fonts.ready);
    await loadPictures(ready);
    const { html, groups } = await ready.evaluate(() => {
      const slides = [...document.querySelectorAll("section.slide")];
      return {
        html: slides.map(slide => slide.outerHTML).join("\n"),
        groups: Object.fromEntries(slides.map(slide => [slide.id, window.Deck.stepGroups(slide).length]))
      };
    });
    return { browser, page, frame: ready, html, groups };
  } catch (error) {
    await browser.close();
    throw error;
  }
}

export async function captureSteps({ page, frame }, states, directory) {
  await mkdir(join(directory, "frames"), { recursive: true });
  const captured = [];
  for (const [index, state] of states.entries()) {
    const current = await frame.evaluate(async advance => {
      if (advance) window.Deck.next();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const slide = window.Deck.current();
      return { id: slide.id, step: Number(slide.dataset.shown) || 0 };
    }, index > 0);
    if (current.id !== state.id || current.step !== state.step) {
      throw new Error(`Capture expected ${state.id} step ${state.step}, but the engine was on ${current.id} step ${current.step}.`);
    }
    const file = `frames/${String(index + 1).padStart(5, "0")}.jpg`;
    await page.screenshot({ path: join(directory, file), type: "jpeg", quality: 92, animations: "disabled" });
    captured.push(file);
  }
  return captured;
}

// Repeat held frames periodically for seeking, with a last sample just before the end.
export function videoPlan(timeline, captured) {
  const end = Math.max(1, Math.round(timeline.end * 1000));
  const frames = [];
  for (const [i, frame] of timeline.frames.entries()) {
    const start = Math.round(frame.start * 1000);
    const next = i + 1 < timeline.frames.length ? Math.round(timeline.frames[i + 1].start * 1000) : end;
    for (let ms = start; ms < next; ms += 1000) frames.push({ file: captured[i], ms });
  }
  if (frames.at(-1).ms < end - 1) frames.push({ file: captured.at(-1), ms: end - 1 });
  return { ...viewport, end, frames, audio: timeline.audio.length ? "narration.wav" : null };
}

export function ffmpegInputs(plan, legacySync = false) {
  const { frames, end, audio } = plan;
  const concat = ["ffconcat version 1.0"];
  for (const [i, { file, ms }] of frames.entries()) {
    const duration = ((frames[i + 1]?.ms ?? end) - ms) / 1000;
    concat.push(`file '${file}'`, "option framerate 1000", `duration ${duration.toFixed(3)}`);
  }
  const args = ["-hide_banner", "-loglevel", "error", "-stats", "-y", "-f", "concat", "-safe", "0", "-i", "frames.ffconcat"];
  if (audio) args.push("-i", audio, "-c:a", "aac");
  args.push("-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "fast", "-tune", "stillimage",
    "-bf", "0", legacySync ? "-vsync" : "-fps_mode", "vfr", "-enc_time_base", "1:1000", "-movflags", "+faststart", "rehearsal.mp4");
  return { concat: concat.join("\n") + "\n", args };
}

export async function muxVideo(plan, directory, { platform = process.platform, run = spawnSync, warn = console.warn } = {}) {
  const muxer = selectMuxer(platform, run);
  const { concat, args } = ffmpegInputs(plan, muxer?.legacySync);
  await writeFile(join(directory, "frames.ffconcat"), concat);
  await writeFile(join(directory, "ffmpeg-command.txt"), `ffmpeg ${args.join(" ")}\n`);
  if (!muxer) return null;
  const options = { cwd: directory, stdio: "inherit", windowsHide: true };
  const failure = name => new Error(`${name} could not write the MP4. The frames and ffmpeg command are available in the run folder.`);
  if (muxer.name === "ffmpeg") {
    if (run("ffmpeg", args, options).status === 0) return "ffmpeg";
    if (!hasSwift(platform, run)) throw failure("ffmpeg");
    warn("ffmpeg could not write the MP4. Trying Swift with AVFoundation.");
    await rm(join(directory, "rehearsal.mp4"), { force: true });
  }
  await writeFile(join(directory, "mux.json"), JSON.stringify(plan) + "\n");
  if (run("swift", [swiftMuxer, "mux.json"], options).status !== 0) throw failure("Swift");
  return "swift";
}
