// Scene checks (components/scene, docs/scenes.md): run once per deck, never in the template × size matrix.
// 1. file://, offline, reduced motion: every scene step forward and back; the frame lands on the deck's step, no motion.
// 2. file://, offline, motion: the same with motion, then leave mid-motion (the frame must settle on its held step and
//    stop), re-enter from before (step 0) and from after (the last step, instantly), and Reduce motion from Options.
// 3. over http with the scene page held back: a Space pressed before the frame is ready is queued, not lost, and plays
//    with motion once the frame is ready.
import { pathToFileURL } from "node:url";

const settleMs = 20000;

async function sceneFrame(host, id, n = 0) {
  const handle = (await host.$$(`[id="${id}"] .scene iframe.scene-frame`))[n];
  return handle ? handle.contentFrame() : null;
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

async function openScene(page, id, errors) {
  await page.evaluate(id => Deck.goTo(document.getElementById(id)), id);
  let frame;
  for (let i = 0; i < 80 && !(frame = await sceneFrame(page, id)); i++) await page.waitForTimeout(50);
  if (!frame) { errors.push(`#${id}: no scene frame`); return null; }
  const r = await until(page, frame, s => s.step === 0 && s.active);
  if (!r.ok) { errors.push(`#${id}: the scene never opened on step 0 (${JSON.stringify(r.s)})`); return null; }
  return frame;
}

// Walks every step of the slide forward, then back. With motion, each forward step must finish its motion.
async function walk(page, id, frame, motion, errors) {
  const groups = await slideSteps(page, id);
  for (const [dir, key] of [[1, "ArrowRight"], [-1, "ArrowLeft"]]) {
    for (let k = 0; k < groups; k++) {
      await page.keyboard.press(key);
      if (await currentId(page) !== id) { errors.push(`#${id}: ${key} left the slide at step ${k}`); return false; }
      const [{ shown }] = await sceneInfo(page, id);
      const r = await until(page, frame, s => s.step === shown && (dir < 0 || !motion || s.busy === 0), motion && dir > 0 ? settleMs : 4000);
      if (!r.ok) { errors.push(`#${id}: after ${key} the scene is ${JSON.stringify(r.s)}, expected step ${shown}${motion && dir > 0 ? " and its motion finished" : ""}`); return false; }
      if (!motion && r.s.busy) { errors.push(`#${id}: reduced motion, yet step ${shown} started motion (${r.s.busy} running)`); return false; }
      if (dir < 0 && r.s.busy) { errors.push(`#${id}: stepping back to ${shown} started motion; reverse steps are instant`); return false; }
    }
  }
  return true;
}

async function midMotion(page, id, frame, errors) {
  const [{ steps }] = await sceneInfo(page, id);
  if (!steps) return;
  const before = await neighbour(page, id, -1), after = await neighbour(page, id, 1);
  // Leave while step 1 is still moving: the frame settles on step 1 and stops.
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(150);
  const moving = (await frameState(frame))?.busy > 0;
  await page.evaluate(to => to ? Deck.goTo(document.getElementById(to)) : Deck.goTo(Deck.slides()[0]), before ?? after);
  // Promptly: a frame that lets the motion run out on its own would also pass a long wait.
  let r = await until(page, frame, s => !s.active && s.busy === 0 && s.step === 1, 400);
  if (!r.ok) errors.push(`#${id}: left mid-motion${moving ? "" : " (no motion was running)"}, the scene is ${JSON.stringify(r.s)} 400 ms later; expected it settled and paused on step 1`);
  // Back from before: step 0, still.
  await page.evaluate(id => Deck.goTo(document.getElementById(id)), id);
  r = await until(page, frame, s => s.active && s.step === 0 && s.busy === 0);
  if (!r.ok) errors.push(`#${id}: re-entered from before, the scene is ${JSON.stringify(r.s)}; expected step 0 and still`);
  // From after: the last step, instantly.
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(150);
  await page.evaluate(([id, after]) => after ? Deck.goTo(document.getElementById(after)) : null, [id, after]);
  if (after) await page.keyboard.press("ArrowLeft");
  else await page.evaluate(id => Deck.goTo(document.getElementById(id), { stepMode: "end" }), id);
  const [{ shown }] = await sceneInfo(page, id);
  r = await until(page, frame, s => s.active && s.step === shown && s.busy === 0, 1500);
  if (!r.ok || shown !== steps) errors.push(`#${id}: re-entered from after, the scene is ${JSON.stringify(r.s)}; expected step ${steps}, instantly`);
  // Reduce motion from Options: the frame hears it and the next step holds still.
  await page.evaluate(([id, other]) => { Deck.goTo(document.getElementById(other)); Deck.goTo(document.getElementById(id)); }, [id, before ?? after]);
  r = await until(page, frame, s => s.active && s.step === 0);
  if (!r.ok) { errors.push(`#${id}: could not reopen the scene on step 0 (${JSON.stringify(r.s)})`); return; }
  await page.click('[data-action="options"]');
  await page.click('[data-action="motion"]');
  r = await until(page, frame, s => s.reduced);
  if (!r.ok) errors.push(`#${id}: Reduce motion in Options did not reach the scene`);
  await page.keyboard.press("ArrowRight");
  r = await until(page, frame, s => s.step === 1);
  if (!r.ok || r.s.busy) errors.push(`#${id}: with Reduce motion on, step 1 is ${JSON.stringify(r.s)}; expected a still frame`);
  await page.click('[data-action="options"]');
  await page.click('[data-action="motion"]');
}

async function offlineRun(browser, deck, ids, motion, found) {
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
      const frame = await openScene(page, id, errors);
      if (!frame || !await walk(page, id, frame, motion, errors)) continue;
      if (motion) await midMotion(page, id, frame, errors);
    }
  } catch (e) { errors.push(e.message); found.completed = false; }
  finally { await context.close(); }
  if (errors.length) found.problems.push({ where, check: "scene-playback", errors: [...new Set(errors)] });
  found.checks.push({ check: `scene-playback-${motion ? "motion" : "reduced"}`, state: errors.length ? "failed" : "passed", slides: ids });
}

// The scene page arrives late: Space pressed before the frame is ready must stay on the slide, and play once it is.
async function earlyKey(browser, deck, base, id, found) {
  const where = `${deck.name} scenes (#${id}, key before the frame is ready)`;
  const errors = [];
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "no-preference" });
  await context.addInitScript(() => { if (window !== top) addEventListener("message", e => { if (e.source === parent && e.data?.deckScene === "step") (window.__sceneSteps ||= []).push({ step: e.data.step, instant: e.data.instant }); }); });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.on("pageerror", e => errors.push(e.message));
  try {
    const html = deck.html.match(new RegExp(`<section[^>]*\\sid="${id}"[\\s\\S]*?</section>`))?.[0] || "";
    const src = html.match(/class="scene-frame"[^>]*data-src="([^"]+)"|data-src="([^"]+)"[^>]*class="scene-frame"/);
    const file = (src?.[1] || src?.[2] || "").split(/[?#]/)[0].split("/").pop();
    let held = false;
    await context.route(url => file && url.pathname.endsWith("/" + file), async route => { held = true; await new Promise(ok => setTimeout(ok, 1500)); await route.continue(); });
    await page.goto(`${base}${deck.path}?res=auto#${id}`, { waitUntil: "commit" });
    await page.waitForFunction(id => window.Deck?.current()?.id === id, id);
    const early = await page.evaluate(id => document.querySelector(`#${CSS.escape(id)} .scene`).dataset.state, id);
    await page.keyboard.press(" ");
    if (early === "ready") errors.push("the frame was ready before Space was pressed; the check did not hold it back");
    if (!held) errors.push(`the scene page ${file} was never requested`);
    const after = await currentId(page);
    if (after !== id) errors.push(`Space before the frame was ready left the slide for #${after}`);
    const frame = await sceneFrame(page, id).catch(() => null);
    const r = frame ? await until(page, frame, s => s.step === 1, 6000) : { ok: false };
    if (!r.ok) errors.push(`the queued press never reached the scene (${JSON.stringify(r.s)})`);
    const steps = frame ? await frame.evaluate(() => window.__sceneSteps || []).catch(() => []) : [];
    if (!steps.some(m => m.step === 1 && m.instant === false)) errors.push(`the queued press did not play with motion: ${JSON.stringify(steps)}`);
    if (steps.some(m => m.step === 1 && m.instant === true)) errors.push(`the queued press snapped to its held frame instead of playing: ${JSON.stringify(steps)}`);
  } catch (e) { errors.push(e.message); found.completed = false; }
  finally { await context.close(); }
  if (errors.length) found.problems.push({ where, check: "scene-early-key", errors });
  found.checks.push({ check: "scene-early-key", state: errors.length ? "failed" : "passed", slide: id });
}

// ids: the selected slides that hold a scene (in a main or extra slot; extras are switched on by goTo).
export async function checkScenes({ browser, deck, base, ids }) {
  const found = { problems: [], checks: [], completed: true };
  if (!ids.length) { found.checks.push({ check: "scenes", state: "not-applicable", reason: "No scene slides in scope." }); return found; }
  await offlineRun(browser, deck, ids, false, found);
  await offlineRun(browser, deck, ids, true, found);
  await earlyKey(browser, deck, base, ids[0], found);
  return found;
}
