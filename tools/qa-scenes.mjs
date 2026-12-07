// Scene checks (components/scene, docs/scenes.md): run once per deck, never in the template × size matrix.
// Every scene figure on a slide is watched, and each is driven by its own step markers, so a slide may hold several
// scenes and other data-step elements before, between or after them.
// 1. file://, offline, reduced motion: every slide step forward and back; each frame lands on its figure's step, no motion.
// 2. file://, offline, motion: the same with motion, then for each scene: leave while its first step moves (the frame
//    must settle on its held step and stop), re-enter from before (step 0) and from after (its last step, instantly),
//    and Reduce motion from Options.
// 3. over http, on every scene slide, with each scene page held back for half its own timeout (at most 1.5 s): a Space
//    that reaches the scene before its frame is ready is queued, not lost, and plays with motion once the frame is ready.
import { pathToFileURL } from "node:url";
import { attributes, htmlTags, slideSections } from "./qa-scope.mjs";

const classList = tag => (attributes(tag).get("class") || "").split(/\s+/).filter(Boolean);

const SETTLE_MS = 20000;

async function sceneFrames(host, id) {
  const handles = await host.$$(`[id="${id}"] .scene iframe.scene-frame`);
  return Promise.all(handles.map(h => h.contentFrame()));
}

const frameState = frame => frame.evaluate(() => window.Scene ? { step: Scene.step, busy: Scene.busy, active: Scene.active, reduced: Scene.reduced } : null).catch(() => null);

// Polls until test(state) holds; returns the last state either way.
async function until(page, frame, test, ms = 4000) {
  let s;
  for (const t0 = Date.now(); ; await page.waitForTimeout(40)) {
    s = await frameState(frame);
    if (s && test(s)) return { ok: true, s };
    if (Date.now() - t0 > ms) return { ok: false, s };
  }
}

// Each scene figure on the slide: its step count and how many of its own markers the deck shows.
const sceneInfo = (page, id) => page.evaluate(id => {
  const slide = document.getElementById(id);
  return [...slide.querySelectorAll(".scene")].map(fig => ({ steps: fig.querySelectorAll(".scene-step").length, shown: fig.querySelectorAll(".scene-step.is-shown").length, src: fig.querySelector("iframe.scene-frame")?.dataset.src }));
}, id);

const slideSteps = (page, id) => page.evaluate(id => Deck.stepGroups(document.getElementById(id)).length, id);
const currentId = page => page.evaluate(() => Deck.current()?.id);
const neighbour = (page, id, by) => page.evaluate(([id, by]) => {
  const all = [...document.querySelectorAll("section.slide:not(.is-excluded)")];
  return all[all.indexOf(document.getElementById(id)) + by]?.id ?? null;
}, [id, by]);
const goTo = (page, id) => page.evaluate(id => Deck.goTo(document.getElementById(id)), id);
// "#slide" for a slide with one scene, "#slide (scene 2 of 3)" otherwise.
const label = (id, i, n) => n > 1 ? `#${id} (scene ${i + 1} of ${n})` : `#${id}`;

// Presses → until scene i shows at least `want` of its own steps; false if the slide runs out of steps first.
async function pressUntil(page, id, i, want) {
  const groups = await slideSteps(page, id);
  for (let k = 0; k <= groups; k++) {
    if ((await sceneInfo(page, id))[i]?.shown >= want) return true;
    if (k === groups) break;
    await page.keyboard.press("ArrowRight");
    if (await currentId(page) !== id) return false;
  }
  return false;
}

async function openScene(page, id, errors) {
  await goTo(page, id);
  let frames = [];
  for (let i = 0; i < 80; i++) {
    frames = await sceneFrames(page, id);
    if (frames.length && frames.every(Boolean)) break;
    await page.waitForTimeout(50);
  }
  if (!frames.length || !frames.every(Boolean)) { errors.push(`#${id}: no scene frame`); return null; }
  for (const [i, frame] of frames.entries()) {
    const r = await until(page, frame, s => s.step === 0 && s.active);
    if (!r.ok) { errors.push(`${label(id, i, frames.length)}: the scene never opened on step 0 (${JSON.stringify(r.s)})`); return null; }
  }
  return frames;
}

// Walks every step of the slide forward, then back. After each press every scene must be on its own step; with motion,
// each forward step must finish its motion.
async function walk(page, id, frames, motion, errors, settleMs) {
  const groups = await slideSteps(page, id);
  for (const [dir, key] of [[1, "ArrowRight"], [-1, "ArrowLeft"]]) {
    for (let k = 0; k < groups; k++) {
      await page.keyboard.press(key);
      if (await currentId(page) !== id) { errors.push(`#${id}: ${key} left the slide at step ${k}`); return false; }
      const info = await sceneInfo(page, id);
      for (const [i, frame] of frames.entries()) {
        const { shown } = info[i], where = label(id, i, frames.length);
        const r = await until(page, frame, s => s.step === shown && (dir < 0 || !motion || s.busy === 0), motion && dir > 0 ? settleMs : 4000);
        if (!r.ok) { errors.push(`${where}: after ${key} the scene is ${JSON.stringify(r.s)}, expected step ${shown}${motion && dir > 0 ? " and its motion finished" : ""}`); return false; }
        if (!motion && r.s.busy) { errors.push(`${where}: reduced motion, yet step ${shown} started motion (${r.s.busy} running)`); return false; }
        if (dir < 0 && r.s.busy) { errors.push(`${where}: stepping back to ${shown} started motion; reverse steps are instant`); return false; }
      }
    }
  }
  return true;
}

// Re-opens the slide from a neighbour, so every scene is back on step 0.
async function reopen(page, id, other) {
  await page.evaluate(([id, other]) => { Deck.goTo(document.getElementById(other)); Deck.goTo(document.getElementById(id)); }, [id, other]);
}

async function midMotion(page, id, frames, errors) {
  const before = await neighbour(page, id, -1), after = await neighbour(page, id, 1), other = before ?? after;
  const n = frames.length;
  for (const [i, frame] of frames.entries()) {
    const { steps } = (await sceneInfo(page, id))[i], where = label(id, i, n);
    if (!steps || !other) continue;
    await reopen(page, id, other);
    let r = await until(page, frame, s => s.active && s.step === 0 && s.busy === 0);
    if (!r.ok) { errors.push(`${where}: could not reopen the scene on step 0 (${JSON.stringify(r.s)})`); continue; }
    // Leave while this scene's first step is still moving: the frame settles on step 1 and stops.
    if (!await pressUntil(page, id, i, 1)) { errors.push(`${where}: the slide's steps never reached this scene's first step`); continue; }
    await page.waitForTimeout(150);
    const moving = (await frameState(frame))?.busy > 0;
    await goTo(page, other);
    // Promptly: a frame that lets the motion run out on its own would also pass a long wait.
    r = await until(page, frame, s => !s.active && s.busy === 0 && s.step === 1, 400);
    if (!r.ok) errors.push(`${where}: left mid-motion${moving ? "" : " (no motion was running)"}, the scene is ${JSON.stringify(r.s)} 400 ms later; expected it settled and paused on step 1`);
    // Back from before: step 0, still.
    await goTo(page, id);
    r = await until(page, frame, s => s.active && s.step === 0 && s.busy === 0);
    if (!r.ok) errors.push(`${where}: re-entered from before, the scene is ${JSON.stringify(r.s)}; expected step 0 and still`);
    // From after: the last step, instantly.
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(150);
    if (after) { await goTo(page, after); await page.keyboard.press("ArrowLeft"); }
    else await page.evaluate(id => Deck.goTo(document.getElementById(id), { stepMode: "end" }), id);
    const { shown } = (await sceneInfo(page, id))[i];
    r = await until(page, frame, s => s.active && s.step === shown && s.busy === 0, 1500);
    if (!r.ok || shown !== steps) errors.push(`${where}: re-entered from after, the scene is ${JSON.stringify(r.s)}; expected step ${steps}, instantly`);
    // Reduce motion from Options: the frame hears it, and this scene's next step holds still.
    await reopen(page, id, other);
    r = await until(page, frame, s => s.active && s.step === 0);
    if (!r.ok) { errors.push(`${where}: could not reopen the scene on step 0 (${JSON.stringify(r.s)})`); continue; }
    await page.click('[data-action="options"]');
    await page.click('[data-action="motion"]');
    r = await until(page, frame, s => s.reduced);
    if (!r.ok) errors.push(`${where}: Reduce motion in Options did not reach the scene`);
    await pressUntil(page, id, i, 1);
    r = await until(page, frame, s => s.step === 1);
    if (!r.ok || r.s.busy) errors.push(`${where}: with Reduce motion on, step 1 is ${JSON.stringify(r.s)}; expected a still frame`);
    await page.click('[data-action="options"]');
    await page.click('[data-action="motion"]');
  }
}

async function offlineRun(browser, deck, ids, motion, found, settleMs) {
  const where = `${deck.name} scenes (file://, offline, ${motion ? "motion" : "reduced motion"})`;
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: motion ? "no-preference" : "reduce", offline: true });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  page.on("request", r => { if (!/^(file|data|blob|about):/.test(r.url())) errors.push(`left file://: ${r.url()}`); });
  try {
    await page.goto(pathToFileURL(deck.index).href + "?res=auto", { waitUntil: "load" });
    await page.waitForFunction(() => window.Deck?.current());
    for (const id of ids) {
      const frames = await openScene(page, id, errors);
      if (!frames || !await walk(page, id, frames, motion, errors, settleMs)) continue;
      if (motion) await midMotion(page, id, frames, errors);
    }
  } catch (e) { errors.push(e.message); found.completed = false; }
  finally { await context.close(); }
  if (errors.length) found.problems.push({ where, check: "scene-playback", errors: [...new Set(errors)] });
  found.checks.push({ check: `scene-playback-${motion ? "motion" : "reduced"}`, state: errors.length ? "failed" : "passed", slides: ids });
}

// The scene figures in a slide's HTML, in order: each frame's data-src and how long the figure gives it to say it is
// ready (data-timeout, as components/scene/scene.js reads it: 10 s by default, never under 1 s).
// A section regex stops at the first </section>, so a content section before the figure hid the scene (PR #25).
// Class matching goes through the shared parser so class order and quote style don't matter, and a figure inside
// a <template> is not a scene.
const TIMEOUT = 10000;
export function hasSceneMarkup(html) {
  for (const token of htmlTags(html, { strict: false })) {
    if (token.closing || token.inert || token.name !== "figure") continue;
    if (classList(token.tag).includes("scene")) return true;
  }
  return false;
}
export function sceneFigures(html, id) {
  const section = slideSections(html, { strict: false }).find(s => s.id === id);
  const source = section ? html.slice(section.start, section.end) : "";
  const figures = [];
  const tags = [...htmlTags(source, { strict: false })];
  for (let i = 0; i < tags.length; i++) {
    const token = tags[i];
    if (token.closing || token.inert || token.name !== "figure" || token.namespace !== "html") continue;
    if (!classList(token.tag).includes("scene")) continue;
    let depth = 1, frame = "";
    for (let j = i + 1; j < tags.length && depth; j++) {
      if (tags[j].name === "figure" && tags[j].namespace === "html") depth += tags[j].closing ? -1 : 1;
      if (depth === 0) break;
      if (!tags[j].closing && !tags[j].inert && tags[j].name === "iframe" && classList(tags[j].tag).includes("scene-frame")) frame = tags[j].tag;
    }
    const attrs = attributes(token.tag);
    const frameAttrs = frame ? attributes(frame) : new Map();
    figures.push({ src: frameAttrs.get("data-src") ?? "", timeout: Math.max(1000, parseInt(attrs.get("data-timeout"), 10) || TIMEOUT) });
  }
  return figures;
}
// How long the early-key check holds a scene's page back: long enough to press into it first, and well inside the
// scene's own timeout, so a valid short data-timeout never makes the held frame fail.
export const holdFor = timeout => Math.min(1500, Math.round(timeout / 2));

// Scene i's page arrives late: the presses that reach its first step before the frame is ready must stay on the slide,
// and that step must play once the frame is.
async function earlyKey(browser, deck, base, id, i, figs, errors) {
  const n = figs.length, { src, timeout } = figs[i], hold = holdFor(timeout);
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "no-preference" });
  await context.addInitScript(() => { if (window !== top) addEventListener("message", e => { if (e.source === parent && e.data?.deckScene === "step") (window.__sceneSteps ||= []).push({ step: e.data.step, instant: e.data.instant }); }); });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const where = label(id, i, n);
  page.on("pageerror", e => errors.push(`${where}: ${e.message}`));
  try {
    const file = src.split(/[?#]/)[0].split("/").pop();
    let held = false;
    await context.route(url => file && url.pathname.endsWith("/" + file), async route => { held = true; await new Promise(ok => setTimeout(ok, hold)); await route.continue(); });
    await page.goto(`${base}${deck.path}?res=auto#${id}`, { waitUntil: "commit" });
    await page.waitForFunction(id => window.Deck?.current()?.id === id, id);
    const early = await page.evaluate(([id, i]) => document.querySelectorAll(`#${CSS.escape(id)} .scene`)[i].dataset.state, [id, i]);
    const reached = await pressUntil(page, id, i, 1);
    if (early === "ready") errors.push(`${where}: the frame was ready before Space was pressed; the check did not hold it back`);
    if (!held) errors.push(`${where}: the scene page ${file} was never requested`);
    if (!reached) errors.push(`${where}: the slide's steps never reached this scene's first step`);
    const after = await currentId(page);
    if (after !== id) errors.push(`${where}: Space before the frame was ready left the slide for #${after}`);
    const frame = (await sceneFrames(page, id).catch(() => []))[i];
    const r = frame ? await until(page, frame, s => s.step === 1, hold + 4500) : { ok: false };
    const late = await page.evaluate(([id, i]) => document.querySelectorAll(`#${CSS.escape(id)} .scene`)[i].dataset.state, [id, i]);
    if (late !== "ready") errors.push(`${where}: held back ${hold} ms, inside its ${timeout} ms timeout, the scene is "${late}", not ready`);
    if (!r.ok) errors.push(`${where}: the queued press never reached the scene (${JSON.stringify(r.s)})`);
    const steps = frame ? await frame.evaluate(() => window.__sceneSteps || []).catch(() => []) : [];
    if (!steps.some(m => m.step === 1 && m.instant === false)) errors.push(`${where}: the queued press did not play with motion: ${JSON.stringify(steps)}`);
    if (steps.some(m => m.step === 1 && m.instant === true)) errors.push(`${where}: the queued press snapped to its held frame instead of playing: ${JSON.stringify(steps)}`);
  } catch (e) { errors.push(`${where}: ${e.message}`); return false; }
  finally { await context.close(); }
  return true;
}

// ids: the selected slides that hold a scene (in a main or extra slot; extras are switched on by goTo).
// settleMs: how long one forward step's motion may run (tests pass less).
export async function checkScenes({ browser, deck, base, ids, settleMs = SETTLE_MS }) {
  const found = { problems: [], checks: [], completed: true };
  if (!ids.length) { found.checks.push({ check: "scenes", state: "not-applicable", reason: "No scene slides in scope." }); return found; }
  await offlineRun(browser, deck, ids, false, found, settleMs);
  await offlineRun(browser, deck, ids, true, found, settleMs);
  // The early key on every scene slide, once for each of its scenes, each held back by its own timeout.
  let failedEarly = false;
  for (const id of ids) {
    const figs = sceneFigures(deck.html, id), errors = [];
    for (let i = 0; i < figs.length; i++) if (!await earlyKey(browser, deck, base, id, i, figs, errors)) found.completed = false;
    if (!figs.length) errors.push(`#${id}: no scene frame in the deck's HTML`);
    if (errors.length) { failedEarly = true; found.problems.push({ where: `${deck.name} scenes (#${id}, key before the frame is ready)`, check: "scene-early-key", errors }); }
  }
  found.checks.push({ check: "scene-early-key", state: failedEarly ? "failed" : "passed", slides: ids });
  return found;
}
