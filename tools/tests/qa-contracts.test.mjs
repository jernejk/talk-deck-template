import test from "node:test";
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { join, resolve, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import { selectSlides, slideSections, outsideSlides, insertFragment } from "../qa-scope.mjs";
import { acquireOutputLock, acquireResourceLock } from "../qa-lock.mjs";
import { nativeWebkitControlDiagnostic } from "../qa-features.mjs";
import { assertDeckInput, assertOutputBoundary, fingerprint, fingerprintPlan, hash, matchesSnapshot, snapshot } from "../qa-receipt.mjs";
import { lint } from "../lint.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const tools = ["qa.mjs", "lint.mjs", "qa-scope.mjs", "qa-receipt.mjs", "qa-features.mjs", "qa-scenes.mjs", "qa-lock.mjs", "accept.mjs", "qr.swift"];
const artifacts = process.env.QA_TEST_ARTIFACTS ? resolve(process.env.QA_TEST_ARTIFACTS) : tmpdir();
await mkdir(artifacts, { recursive: true });

async function fixture(t, { missingWebkit = false } = {}) {
  const root = await mkdtemp(join(artifacts, "qa-contract-"));
  if (!process.env.QA_TEST_ARTIFACTS) t.after(() => rm(root, { recursive: true, force: true }));
  else console.log(`Fixture evidence: ${root}`);
  await mkdir(join(root, "tools"));
  await mkdir(join(root, "site/lib/components"), { recursive: true });
  await mkdir(join(root, "site/lib/templates"), { recursive: true });
  await mkdir(join(root, "logs"));
  for (const name of tools) await cp(join(ROOT, "tools", name), join(root, "tools", name));
  await cp(join(ROOT, "core"), join(root, "site/lib/core"), { recursive: true });
  await cp(join(ROOT, "components"), join(root, "site/lib/components"), { recursive: true });
  await cp(join(ROOT, "templates/community"), join(root, "site/lib/templates/community"), { recursive: true });
  for (const ext of ["css", "js"]) await cp(join(ROOT, `components/components.${ext}`), join(root, `site/lib/components/components.${ext}`));
  await cp(join(ROOT, "slides/assets/sample/demo.mp4"), join(root, "site/demo.mp4"));
  await cp(join(ROOT, "slides/assets/sample/demo-poster.png"), join(root, "site/poster.png"));
  await cp(join(ROOT, "tools/tests/fixtures/qa-deck.html"), join(root, "site/index.html"));
  await writeFile(join(root, "site/child.html"), '<!doctype html><title>Child</title><iframe src="grandchild.html" title="Grandchild"></iframe>');
  await writeFile(join(root, "site/grandchild.html"), "<!doctype html><title>Grandchild</title><p>Ready.</p>");
  await writeFile(join(root, "package.json"), '{"type":"module","private":true}\n');
  if (!missingWebkit) await symlink(join(ROOT, "node_modules"), join(root, "node_modules"));
  else {
    await mkdir(join(root, "node_modules/playwright"), { recursive: true });
    await symlink(join(ROOT, "node_modules/playwright-core"), join(root, "node_modules/playwright-core"));
    const pkg = JSON.parse(await readFile(join(ROOT, "node_modules/playwright/package.json"), "utf8"));
    await writeFile(join(root, "node_modules/playwright/package.json"), JSON.stringify({ type: "module", version: pkg.version, exports: { ".": "./index.mjs", "./package.json": "./package.json" } }));
    const playwrightURL = pathToFileURL(join(ROOT, "node_modules/playwright/index.mjs")).href;
    await writeFile(join(root, "node_modules/playwright/index.mjs"), `import { chromium, webkit as real } from ${JSON.stringify(playwrightURL)}; export { chromium }; export const webkit = { executablePath: () => real.executablePath(), launch: async () => { throw new Error("seeded WebKit unavailable"); } };`);
  }
  return root;
}

let serial = 0;
async function run(root, tool, args = [], { code } = {}) {
  const log = join(root, "logs", `${String(++serial).padStart(2, "0")}-${tool}`);
  const r = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(root, `tools/${tool}.mjs`), ...args], { cwd: root, env: { ...process.env }, timeout: 90000 });
    let stdout = "", stderr = "";
    child.stdout.on("data", s => { stdout += s; }); child.stderr.on("data", s => { stderr += s; });
    child.on("error", reject); child.on("close", (code, signal) => resolve({ code, signal, stdout, stderr }));
  });
  await writeFile(`${log}.stdout`, r.stdout); await writeFile(`${log}.stderr`, r.stderr);
  let json;
  try { json = JSON.parse(r.stdout); } catch {}
  if (code !== undefined) assert.equal(r.code, code, JSON.stringify(r, null, 1));
  return { ...r, json };
}
const qa = (root, out, args = [], options = {}) => run(root, "qa", [...args, "--jobs", "1", "--out", join(root, "qa", out)], options);
const status = (root, out) => qa(root, out, ["--status"]);

test("selector contract rejects unknown, mixed, partial ranges and empty selectors", () => {
  const ids = ["intro", "embed", "close"];
  assert.deepEqual(selectSlides(ids, ["close", "1-2"]), ids);
  for (const selectors of [["typo"], ["intro", "typo"], ["1-9"], ["0"], ["2-1"], [""]]) assert.throws(() => selectSlides(ids, selectors), /slides/);
  assert.throws(() => selectSlides(["a", "a"]), /unique/);
});

test("WebKit native-control classification excludes application and unrelated errors", () => {
  const text = "Button failed to load, iconName = pip-placard, layoutTraits = [MacOSLayoutTraits Inline], src = blob:http://fixture.test/native-icon";
  const message = (value, url = "") => ({ type: () => "error", text: () => value, location: () => ({ url }) });
  assert.equal(nativeWebkitControlDiagnostic(message(text)), true);
  assert.equal(nativeWebkitControlDiagnostic(message(text, "http://fixture.test/app.js")), false);
  assert.equal(nativeWebkitControlDiagnostic(message("Video did not start")), false);
  assert.equal(nativeWebkitControlDiagnostic(message(text.replace("pip-placard", "unknown-icon"))), false);
});

test("output boundaries reject a new path through a symlink into served inputs", async t => {
  const root = await mkdtemp(join(artifacts, "qa-boundary-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "site"));
  await symlink(join(root, "site"), join(root, "alias"));
  await assert.rejects(assertOutputBoundary(join(root, "site", "captures"), [join(root, "site")]), /outside served/);
  await assert.rejects(assertOutputBoundary(join(root, "alias", "new", "captures"), [join(root, "site")]), /outside served/);
  await assertOutputBoundary(join(root, "qa", "captures"), [join(root, "site")]);
});

test("fragment parser preserves outside bytes, handles nested sections and ignores quoted fake sections", () => {
  const before = '<style>x{content:"<section>"}</style><!-- <section> --><section class="slide" id="one"><section>Nested</section><p>Old.</p></section><script>const x="</section>";</script><section class="slide" id="two">Keep.</section>';
  const fragment = '<section class="slide" id="one"><section>Nested</section><p>Exact.</p></section>';
  const after = insertFragment(before, "one", fragment);
  assert.equal(slideSections(before).length, 2);
  assert.equal(outsideSlides(before, ["one"]), outsideSlides(after, ["one"]));
  assert.notEqual(outsideSlides(before, ["one"]), outsideSlides(after.replace("Keep.", "Escaped ownership."), ["one"]));
  assert.throws(() => insertFragment(before, "one", fragment + "<style>body{color:red}</style>"), /exactly one/);
});

test("task resource locks coordinate QA and exclusive perf without touching other processes", async t => {
  const directory = await mkdtemp(join(artifacts, "qa-lock-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const a = await acquireResourceLock({ kind: "qa", slots: 1, directory });
  const b = await acquireResourceLock({ kind: "qa", slots: 3, directory });
  await assert.rejects(acquireResourceLock({ kind: "qa", slots: 1, directory, waitMs: 0 }), /budget busy/);
  await assert.rejects(acquireResourceLock({ kind: "perf", directory, waitMs: 0 }), /budget busy/);
  await a(); await b();
  const perf = await acquireResourceLock({ kind: "perf", directory });
  await assert.rejects(acquireResourceLock({ kind: "qa", directory, waitMs: 0 }), /budget busy/);
  await perf();
  const out = join(directory, "output"), release = await acquireOutputLock(out);
  await assert.rejects(acquireOutputLock(out), /in use/);
  await release(); await (await acquireOutputLock(out))();
});

test("resource contention queues within its bound and recovers a dead guard owner", async t => {
  const directory = await mkdtemp(join(artifacts, "qa-queue-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const held = await acquireResourceLock({ slots: 4, directory });
  const start = Date.now();
  const waiting = acquireResourceLock({ slots: 1, directory, waitMs: 2000 });
  const release = setTimeout(held, 120);
  t.after(() => clearTimeout(release));
  const done = await waiting;
  assert(Date.now() - start >= 100);
  await done();
  await writeFile(join(directory, "guard"), JSON.stringify({ pid: 2147483647, token: "dead-owner" }));
  await (await acquireResourceLock({ directory, waitMs: 0 }))();
});

test("scoped clock acceptance catches the overlap attributed to the next slide", { timeout: 90000 }, async t => {
  const root = await fixture(t), index = join(root, "site/index.html"), baseline = join(root, "lint-before.json");
  await run(root, "lint", ["--out", baseline], { code: 0 });
  await writeFile(index, (await readFile(index, "utf8")).replace("0:00–0:10", "0:00–0:15"));
  const result = await run(root, "lint", ["--slides", "intro", "--baseline", baseline, "--checks", "clock-order"], { code: 1 });
  assert(result.json.newWarnings.some(w => w.slide === "embed" && w.check === "clock-order"));
});

test("lazy video metadata is probed and a failed slide retains the rest of the captures", { timeout: 90000 }, async t => {
  const root = await fixture(t), index = join(root, "site/index.html");
  await writeFile(index, (await readFile(index, "utf8")).replace('preload="auto"', 'preload="none"'));
  let result = await qa(root, "preload-none", ["--slides", "intro,media", "--sizes", "1920x1080"], { code: 0 });
  assert.deepEqual(result.json.screenshotCounts, { slides: 2, sheets: 1, total: 3 });
  const video = await readFile(join(root, "site/demo.mp4"));
  await writeFile(join(root, "site/demo.mp4"), "HTTP 200 but not a playable video");
  result = await qa(root, "invalid-lazy-video", ["--slides", "media", "--fast"], { code: 1 });
  assert(result.json.problems.length > 0);
  await writeFile(join(root, "site/demo.mp4"), video);
  await writeFile(join(root, "site/child.html"), '<!doctype html><script>Object.defineProperty(document,"readyState",{get:()=>"loading"})</script><p>Seeded never-ready child</p>');
  await writeFile(index, (await readFile(index, "utf8")).replace('<img class="embed-shot" src="poster.png" alt="Fixture fallback capture">', ""));
  result = await qa(root, "readiness-failure-captures", ["--slides", "intro,embed,close", "--sizes", "1920x1080"], { code: 1 });
  assert.deepEqual(result.json.screenshotCounts, { slides: 3, sheets: 1, total: 4 });
  assert(result.json.problems.some(p => p.check === "readiness"));
});

test("a slide that swaps blocks is checked before the swap as well as after", { timeout: 90000 }, async t => {
  const root = await fixture(t), index = join(root, "site/index.html"), deck = await readFile(index, "utf8");
  // The last slide: the deck hasn't opened or prepared it when its turn comes.
  const write = (height, more = "") => writeFile(index, deck.replace(/(?<=<\/section>)(?![\s\S]*<\/section>)/, () => `
<section class="slide" id="swap" data-title="Swap" data-section="Test"><h2 class="title">Swap</h2><div class="callout" data-step-hide="after" style="flex:none;height:${height}"><b>Before</b><p>Leaves on Space.</p></div><p class="sub" data-step="after">After.</p>${more}</section>`));
  await write("120vh");
  let result = await qa(root, "swap-too-tall", ["--slides", "swap", "--fast"], { code: 1 });
  assert.equal(result.json.problems.length, 1);
  assert.match(result.json.problems[0].where, /community 1920x1080 #swap, step 0$/);
  const box = (text, overflow = "hidden") => `<p style="height:1.5lh;overflow:${overflow}">A whole line<br>${text}</p>`;
  await write("20vh", '<p data-step-hide="9">No step has this number, so I stay.</p>' + box("half a line") + `<div data-step-hide="after">${box("half a line that leaves")}</div>` + box("outside its box and whole", "clip visible"));
  result = await qa(root, "swap-fits", ["--slides", "swap", "--fast"], { code: 0 });
  assert.deepEqual(result.json.problems, []);
  const warned = check => result.json.warnings.filter(w => w.check === check);
  assert.match(warned("step-refs")[0].message, /="9" names no step/);
  assert.deepEqual(warned("cut-text").map(w => [w.where.split("#")[1], w.message.match(/“(.*)”/)[1]]), [["swap, step 0", "half a line"], ["swap, step 0", "half a line that leaves"]]);
});

test("real QA receipts distinguish full/scoped/fast, stale and tampered evidence", { timeout: 90000 }, async t => {
  const root = await fixture(t);
  const full = await qa(root, "full", [], { code: 0 });
  assert.equal(full.json.problems.length, 0);
  assert.deepEqual(full.json.screenshotCounts, { slides: 8, sheets: 2, total: 10 });
  let s = await status(root, "full");
  assert.equal(s.json.currentFull, true, JSON.stringify(s.json)); assert.equal(s.json.state, "current-full");
  const pointer = join(root, "qa/full/latest.json");
  const correctPointer = await readFile(pointer);
  await writeFile(pointer, JSON.stringify({ ...JSON.parse(correctPointer), schema: "wrong" }));
  s = await status(root, "full");
  assert.equal(s.json.latest.valid, false);
  assert.equal(s.json.full.valid, true);
  await writeFile(pointer, correctPointer);
  const receipt = JSON.parse(await readFile(full.json.receipt, "utf8"));
  assert.deepEqual(receipt.tasks.filter(t => t.kind === "render").map(t => t.checkedIds), Array(2).fill(["intro", "embed", "media", "close"]));
  assert(receipt.tasks.filter(t => t.kind.startsWith("features-")).every(t => t.completed), JSON.stringify(receipt.problems));
  assert.equal(receipt.physicalPhone.status, "unverified");
  const pending = join(root, "pending.json");
  await run(root, "accept", ["pending", root, "--pending", pending, "--add", "full-qa", "--reason", "Full evidence owed", "--allow-pending"], { code: 0 });
  let pendingResult = await run(root, "accept", ["pending", "--pending", pending, "--receipt", full.json.receipt], { code: 0 });
  assert.equal(pendingResult.json.complete, true);
  const partial = await qa(root, "partial", ["--slides", "intro"], { code: 0 });
  assert.deepEqual(partial.json.screenshotCounts, { slides: 2, sheets: 2, total: 4 });
  s = await status(root, "partial"); assert.equal(s.json.currentFull, false); assert.equal(s.json.state, "current-scoped");
  const fast = await qa(root, "fast", ["--slides", "intro", "--fast"], { code: 0 });
  assert.equal(fast.json.screenshotCounts.total, 0);
  s = await status(root, "fast"); assert.equal(s.json.currentFull, false); assert.equal(s.json.state, "incomplete-fast");
  pendingResult = await run(root, "accept", ["pending", "--pending", pending, "--receipt", fast.json.receipt], { code: 1 });
  assert.equal(pendingResult.json.complete, false);
  for (const picks of ["missing", "intro,missing", "1-99"]) {
    const bad = await qa(root, "unknown", ["--slides", picks], { code: 1 });
    assert.match(bad.stderr, /unknown slide|outside slides/);
  }
  const png = join(receipt.artifactRoot, receipt.artifacts[0].path), original = await readFile(png);
  await writeFile(png, Buffer.concat([original, Buffer.from("tampered")]));
  s = await status(root, "full"); assert.equal(s.json.currentFull, false); assert(s.json.full.reasons.some(r => r.includes("Artifact altered")));
  await run(root, "accept", ["pending", "--pending", pending, "--receipt", full.json.receipt], { code: 1 });
  await writeFile(png, original);
  const html = await readFile(join(root, "site/index.html"), "utf8");
  await writeFile(join(root, "site/index.html"), html.replace("Original wording.", "Changed after QA."));
  s = await status(root, "full"); assert.equal(s.json.currentFull, false); assert(s.json.full.reasons.some(r => r.includes("inputs changed")));
  await run(root, "accept", ["pending", "--pending", pending, "--receipt", full.json.receipt], { code: 1 });
  await writeFile(join(root, "site/index.html"), html);
  const bytes = await readFile(full.json.receipt);
  await writeFile(full.json.receipt, bytes.toString().replace('"kind": "full"', '"kind": "scoped"'));
  s = await status(root, "full"); assert.equal(s.json.currentFull, false); assert(s.json.full.reasons.some(r => r.includes("digest mismatch")));
});

test("readability runs in the template QA was asked for, and a setup failure is a warning, not a failed run", { timeout: 90000 }, async t => {
  const root = await fixture(t);
  const stub = (name, body) => writeFile(join(root, `tools/${name}.mjs`), `export async function ${name}(browser, index, options) { ${body} }\n`);
  const said = name => `return { over: [{ where: "#intro", check: "${name}", message: "${name} theme=" + options.theme + " slides=" + options.slides }], errors: [] };`;
  await stub("words", said("words"));
  await stub("textsize", said("textsize"));
  await stub("contrast", 'throw new Error("setup exploded");');
  const r = await qa(root, "readability", ["--slides", "intro", "--fast", "--readability", "--theme", "community"], { code: 0 });
  assert(r.json.warnings.some(w => w.check === "words" && w.message === "words theme=community slides=intro"), "the requested theme and slides reach the check");
  assert(r.json.warnings.some(w => w.check === "textsize" && w.message.startsWith("textsize theme=community")));
  assert(r.json.warnings.some(w => w.check === "contrast" && w.message.includes("could not run") && w.message.includes("setup exploded")), "a setup error is one more warning");
  assert(!r.json.problems.some(p => /contrast|setup exploded/.test(JSON.stringify(p))), "and not a problem");
});

test("missing lint is visible; missing WebKit is a full problem and a scoped warning", { timeout: 90000 }, async t => {
  const root = await fixture(t, { missingWebkit: true });
  let r = await qa(root, "full-missing-webkit", [], { code: 1 });
  assert(r.json.problems.some(p => p.check === "webkit-missing"));
  r = await qa(root, "scoped-missing-webkit", ["--slides", "intro", "--fast"], { code: 0 });
  assert(r.json.warnings.some(p => p.check === "webkit-missing")); assert(r.json.pending.length);
  await rename(join(root, "tools/lint.mjs"), join(root, "tools/lint.unavailable"));
  r = await qa(root, "missing-lint", ["--slides", "intro", "--fast"], { code: 0 });
  assert(r.json.warnings.some(w => w.check === "lint-missing" && w.message.includes("upgrade")));
  assert.equal((await status(root, "missing-lint")).json.currentFull, false);
});

test("deferred plugin scripts initialize the framed deck without entering the empty host", { timeout: 90000 }, async t => {
  const root = await fixture(t), index = join(root, "site/index.html");
  const html = await readFile(index, "utf8");
  const scripts = '<script src="lib/core/deck.js"></script><script src="lib/components/components.js"></script>';
  assert(html.includes(scripts));
  await writeFile(index, html.replace(scripts, "").replace("</head>", scripts.replaceAll("<script ", "<script defer ") + "</head>"));
  const result = await qa(root, "deferred", ["--slides", "embed,media", "--fast"], { code: 0 });
  assert.equal(result.json.problems.length, 0);
});

test("broken decoded posters, nested embeds, lifecycle handlers and forced host geometry fail", { timeout: 90000 }, async t => {
  const root = await fixture(t);
  const poster = await readFile(join(root, "site/poster.png"));
  await writeFile(join(root, "site/poster.png"), "HTTP 200 but not an image");
  let r = await qa(root, "broken-poster", ["--slides", "media", "--fast"], { code: 1 });
  assert(r.json.problems.some(p => p.check === "poster-decode"), JSON.stringify(r.json));
  await writeFile(join(root, "site/poster.png"), poster);
  await writeFile(join(root, "site/child.html"), '<!doctype html><title>Child</title><iframe src="missing-nested.html" title="Broken nested child"></iframe>');
  r = await qa(root, "broken-nested", ["--slides", "embed", "--fast"], { code: 1 });
  assert(JSON.stringify(r.json.problems).includes("missing-nested"));
  await writeFile(join(root, "site/child.html"), '<!doctype html><title>Child</title><iframe src="grandchild.html" title="Grandchild"></iframe>');
  const html = await readFile(join(root, "site/index.html"), "utf8");
  await writeFile(join(root, "site/index.html"), html.replace("</head>", '<script>document.addEventListener("visibilitychange",()=>{throw new Error("seeded lifecycle failure")})</script></head>'));
  r = await qa(root, "broken-lifecycle", ["--slides", "embed", "--fast"], { code: 1 });
  assert(JSON.stringify(r.json.problems).includes("seeded lifecycle failure"));
  await writeFile(join(root, "site/index.html"), html);
  const core = await readFile(join(root, "site/lib/core/deck.js"), "utf8");
  assert(core.includes("frame.width = w;"));
  await writeFile(join(root, "site/lib/core/deck.js"), core.replace("frame.width = w;", "frame.width = w - 20;"));
  r = await qa(root, "broken-host", ["--slides", "embed", "--fast"], { code: 1 });
  assert(JSON.stringify(r.json.problems).includes("frame geometry"));
});

test("fragment acceptance recomputes exact wording, ownership, library, lint delta and deferred gates", { timeout: 90000 }, async t => {
  const root = await fixture(t), index = join(root, "site/index.html");
  await mkdir(join(root, "contracts"));
  const text = join(root, "text.json");
  await writeFile(text, JSON.stringify([{ slide: "intro", selector: ".sub", text: "Exact final wording." }]));
  const contractDir = join(root, "contracts", "wording");
  const made = await run(root, "accept", ["fragment-out", root, "--slides", "intro", "--text", text, "--out", contractDir], { code: 0 });
  const contract = made.json.contract, fragment = made.json.fragment;
  const original = await readFile(fragment, "utf8");
  await writeFile(fragment, original.replace("Original wording.", "Paraphrased wording."));
  let r = await run(root, "accept", ["fragment-in", "--contract", contract, "--fragment", fragment], { code: 1 });
  assert(r.json.problems.some(p => p.includes("exactly")));
  await writeFile(fragment, original.replace("Original wording.", "Exact final wording.") + "<style>body{color:red}</style>");
  r = await run(root, "accept", ["fragment-in", "--contract", contract, "--fragment", fragment], { code: 1 });
  assert.match(r.stderr, /exactly one/);
  await writeFile(fragment, original.replace("Original wording.", "Exact final wording."));
  r = await run(root, "accept", ["fragment-in", "--contract", contract, "--fragment", fragment], { code: 0 });
  assert.equal(r.json.inserted, true); assert.equal(r.json.complete, false);
  const scoped = await qa(root, "acceptance-scoped", ["--slides", "intro"], { code: 0 });
  r = await run(root, "accept", ["check", "--contract", contract, "--receipt", scoped.json.receipt, "--allow-pending"], { code: 0 });
  assert.equal(r.json.accepted, true); assert.equal(r.json.complete, false);
  assert(r.json.pending.some(c => c.id === "full-qa" && c.state === "pending"));
  assert.deepEqual(r.json.checkedIds, ["intro"]);
  await run(root, "accept", ["check", "--contract", contract, "--receipt", scoped.json.receipt], { code: 1 });
  const pendingPath = made.json.pending, savedPending = await readFile(pendingPath, "utf8");
  await writeFile(pendingPath, JSON.stringify({ schema: "talk-deck-pending/v1", checks: [] }));
  r = await run(root, "accept", ["check", "--contract", contract, "--receipt", scoped.json.receipt, "--allow-pending"], { code: 1 });
  assert.match(r.stderr, /altered or deleted/);
  await writeFile(pendingPath, savedPending);
  const current = await readFile(index, "utf8");
  await writeFile(index, current.replace("<body>", '<body data-outside="changed">'));
  r = await run(root, "accept", ["check", "--contract", contract, "--receipt", scoped.json.receipt, "--allow-pending"], { code: 1 });
  assert(r.json.problems.some(p => p.includes("outside the owned slide")));
  await writeFile(index, current);
  const lib = join(root, "site/lib/core/deck.js");
  await writeFile(lib, (await readFile(lib, "utf8")) + "\n// seeded shared change\n");
  r = await run(root, "accept", ["check", "--contract", contract, "--receipt", scoped.json.receipt, "--allow-pending"], { code: 1 });
  assert(r.json.problems.some(p => p.includes("Shared library changed")));
});

test("new selected lint warnings fail only the explicit baseline/fragment contract", { timeout: 90000 }, async t => {
  const root = await fixture(t), index = join(root, "site/index.html");
  const baseline = join(root, "lint-before.json");
  await run(root, "lint", ["--out", baseline], { code: 0 });
  const html = await readFile(index, "utf8");
  await writeFile(index, html.replace("Original wording.", "Don't paraphrase."));
  let r = await run(root, "lint", [], { code: 0 });
  assert(r.json.warnings.some(w => w.check === "curly-quotes"));
  r = await run(root, "lint", ["--slides", "intro", "--baseline", baseline, "--checks", "curly-quotes"], { code: 1 });
  assert(r.json.newWarnings.some(w => w.slide === "intro"));
  await run(root, "lint", ["--slides", "close", "--baseline", baseline], { code: 0 });
  await qa(root, "advisory", ["--slides", "intro", "--fast"], { code: 0 });
  r = await qa(root, "strict", ["--slides", "intro", "--fast", "--lint-baseline", baseline, "--lint-checks", "curly-quotes"], { code: 1 });
  assert(r.json.problems.some(p => p.check === "new-lint-warning"));
  await writeFile(index, html);
  await mkdir(join(root, "contracts"));
  const text = join(root, "text.json");
  await writeFile(text, JSON.stringify([{ slide: "intro", selector: ".sub", text: "Don't paraphrase." }]));
  const made = await run(root, "accept", ["fragment-out", root, "--slides", "intro", "--text", text, "--out", join(root, "contracts", "lint")], { code: 0 });
  await writeFile(made.json.fragment, (await readFile(made.json.fragment, "utf8")).replace("Original wording.", "Don't paraphrase."));
  r = await run(root, "accept", ["fragment-in", "--contract", made.json.contract, "--fragment", made.json.fragment], { code: 1 });
  assert(r.json.problems.some(p => p.includes("New lint warning")));
});


test("step-refs warns when data-step-hide or data-chrome-off names no step on its slide", { timeout: 60000 }, async () => {
  const notes = clock => `<aside class="notes"><p><b>${clock}.</b> Line.</p></aside>`;
  const deck = `<!doctype html><title>Step refs</title>` +
    `<section class="slide" id="good" data-chrome-off="last"><p data-step-hide="results">Setup</p><p data-step-hide="2">By number</p><ul data-step="results"><li>One</li></ul><p data-step="last">Last</p>${notes("0:00–0:30")}</section>` +
    `<section class="slide" id="bad" data-chrome-off="3"><p data-step-hide="result">Typo</p><p data-step-hide="0">Zero</p><p data-step>One</p><p data-step>Two</p>${notes("0:30–1:00")}</section>`;
  const found = (await lint(deck)).filter(w => w.check === "step-refs");
  assert.deepEqual(found.map(w => w.slide), ["bad", "bad", "bad"]);
  assert(found.some(w => w.message.includes('data-step-hide="result"')));
  assert(found.some(w => w.message.includes('data-chrome-off="3"')));
});

test("full keyboard QA traverses a stepped nested embed and rejects its broken revealed child", { timeout: 90000 }, async t => {
  const root = await fixture(t);
  const file = join(root, "site/index.html");
  const source = (await readFile(file, "utf8")).replace('<figure class="embed"', '<figure class="embed" data-step').replace(/<img class="embed-shot"[^>]*>/, "");
  await writeFile(file, source);
  const valid = await qa(root, "stepped-valid", [], { code: 0 });
  const receipt = JSON.parse(await readFile(valid.json.receipt, "utf8"));
  assert.equal(receipt.tasks.find(x => x.kind === "keyboard").completed, true);
  await writeFile(join(root, "site/grandchild.html"), '<!doctype html><title>Broken revealed child</title><img src="missing-grandchild.png" alt="Broken">');
  const broken = await qa(root, "stepped-broken", [], { code: 1 });
  assert.ok(broken.json.problems.some(p => JSON.stringify(p).includes("404")));
});

async function authoringFixture(t) {
  const dir = await mkdtemp(join(artifacts, "authoring-contract-"));
  if (!process.env.QA_TEST_ARTIFACTS) t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function author(tool, dir, ...args) {
  const r = spawnSync(process.execPath, [join(ROOT, "tools", tool + ".mjs"), dir, ...args], { encoding: "utf8" });
  assert.ifError(r.error);
  return r;
}

test("upgrade adds the commands a deck lacks and keeps every one its owner wrote", async t => {
  const deck = join(await authoringFixture(t), "talk"), file = join(deck, "package.json");
  assert.equal((await author("new", deck, "--title", "A talk")).status, 0);
  const { words, ...scripts } = JSON.parse(await readFile(file, "utf8")).scripts;
  const mine = { qa: "node tools/qa.mjs --jobs 1", pdf: "node tools/pdf.mjs && node tools/watermark.mjs", inline: "node tools/my-handout.mjs", deploy: "surge site" };
  await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, "utf8")), scripts: { ...scripts, ...mine } }));
  const r = await author("upgrade", deck, "--write");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /"pdf" stays as you wrote it\. This repo has one too: node tools\/pdf\.mjs/);
  assert.match(r.stdout, /What is new.*https:.*\/changes\/README\.md/);
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")).scripts, { ...scripts, ...mine, words });
  assert.match((await author("upgrade", deck)).stdout, /up to date/);
});

test("outline preserves the deck boundary and config, and rejects ambiguous markup before writing", async t => {
  const dir = await authoringFixture(t), index = join(dir, "index.html"), outline = join(dir, "outline.json");
  await writeFile(outline, JSON.stringify({ agenda: true, slides: [{ pattern: "statement", section: "Q&A", title: "Questions" }] }));
  const head = '<head><title>Retain</title><script>const fake = "<main id=deck></main>"</script><script id="deck-config" type="application/json">{"brand":"Keep","agenda":[{"section":"Q&A","title":"Your questions","note":"Keep"}]}</script></head>';
  const end = "</MAIN><main id=other>Keep this main</main><footer>Keep</footer>";
  for (const opener of ['<MAIN class="x > y" id="deck">', "<main id='deck'>"]) {
    await writeFile(index, "<!doctype html>" + head + "<!-- <main id=deck></main> -->" + opener + "Old" + end);
    const r = await author("outline", dir, outline, "--force");
    assert.equal(r.status, 0, r.stderr);
    const html = await readFile(index, "utf8");
    assert.ok(html.includes(opener) && html.endsWith(end));
    assert.ok(html.includes('<title>Retain</title><script>const fake = "<main id=deck></main>"'));
    assert.match(html, /data-section="Q&amp;A"/);
    const config = JSON.parse(html.match(/<script id="deck-config"[^>]*>([\s\S]*?)<\/script>/)[1]);
    assert.equal(config.brand, "Keep");
    assert.deepEqual(config.agenda, [{ section: "Q&A", title: "Your questions", note: "Keep", time: "0:00" }]);
  }
  for (const main of ["<main>Other</main>", "<main id=deck>", "<main id=deck></main><main id='deck'></main>", "<main id=deck></main></main>"]) {
    const html = head + main;
    await writeFile(index, html);
    const r = await author("outline", dir, outline, "--force");
    assert.equal(r.status, 1, r.stdout);
    assert.equal(await readFile(index, "utf8"), html);
  }
});

test("add and route share nested boundaries and preserve repeated cues, use cases and pipes", async t => {
  const dir = await authoringFixture(t), index = join(dir, "index.html"), presenter = join(dir, "PRESENTER.md");
  const section = (id, title, body = "", attrs = "") => '<section class=slide id="' + id + '" data-title="' + title + '" ' + attrs + '>' + body + '</section>';
  const notes = clock => '<aside class="notes"><b>' + clock + '.</b></aside>';
  const one = section("one", "Demo", '<section>Nested</section><!-- </section> -->' + notes("0:00–1:00"));
  const two = section("two", "Demo", notes("1:00–2:00"));
  const pipe = section("pipe", "A | B");
  const extra1 = section("extra-one", "Extra: More | detail", "", "data-hidden");
  const extra2 = section("extra-two", "Extra: More | detail", "", "data-hidden");
  const writeDeck = (...slides) => writeFile(index, '<main id="deck">' + slides.join("\n") + '</main>');
  const original = '| # | Slide | Clock | Live or screenshot | Cue |\n|---|---|---|---|---|\n' +
    '| 1 | Demo | 0:00–1:00 | Illustration | FIRST \\| both |\n| 2 | Demo | 1:00–2:00 | Slide | SECOND |\n| 3 | A \\| B |  | Slide | THIRD\n\n' +
    '| Extra | Use when |\n|---|---|\n| More \\| detail | Extra FIRST |\n| More \\| detail | Extra SECOND |\n';
  await writeFile(presenter, original);
  await writeDeck(two, one, pipe, extra1, extra2);
  let r = await author("route", dir);
  assert.match(r.stderr, /ambiguous legacy/);
  assert.equal(await readFile(presenter, "utf8"), original);

  await writeDeck(one, two, pipe, extra1, extra2);
  r = await author("route", dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal((await author("route", dir, "--check")).status, 0);
  await writeDeck(two, one, pipe, extra2, extra1);
  r = await author("route", dir);
  assert.equal(r.status, 0, r.stderr);
  const md = await readFile(presenter, "utf8");
  assert.match(md, /\| 1 \| Demo .* \| 1:00–2:00 \| Slide \| SECOND \|/);
  assert.match(md, /\| 2 \| Demo .* \| 0:00–1:00 \| Illustration \| FIRST \\\| both \|/);
  assert.match(md, /\| A \\\| B \|  \| Slide \| THIRD \|/);
  assert.match(md, /Extra SECOND[^\n]*\n[^\n]*Extra FIRST/);
  r = await author("add", dir, "statement", "--after", "one");
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(slideSections(await readFile(index, "utf8")).map(s => s.id), ["two", "one", "statement", "pipe", "extra-two", "extra-one"]);
});

test("route rebinds one marked main and extra rename and rejects ambiguous edits without writes", async t => {
  const dir = await authoringFixture(t), index = join(dir, "index.html"), presenter = join(dir, "PRESENTER.md");
  async function writeDeck(mainIds, extraIds) {
    const main = mainIds.map(id => '<section class="slide" id="' + id + '" data-title="Demo"></section>');
    const extras = extraIds.map(id => '<section class="slide" id="' + id + '" data-title="Extra: Why" data-hidden></section>');
    await writeFile(index, "<main>" + [...main, ...extras].join("") + "</main>");
  }
  const initial = '| # | Slide | Clock | Live or screenshot | Cue |\n|---|---|---|---|---|\n' +
    '| 1 | Demo |  | Slide | Cue one |\n| 2 | Demo |  | Screenshot | Cue two |\n\n' +
    '| Extra | Use when |\n|---|---|\n| Why | Extra one |\n| Why | Extra two |\n';
  await writeDeck(["one", "two"], ["first", "second"]);
  await writeFile(presenter, initial);
  let r = await author("route", dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /Legacy route binding by order: "Demo" occurrence 1 → #one/);
  assert.match(r.stderr, /Legacy route binding by order: "Demo" occurrence 2 → #two/);
  assert.match(r.stderr, /Legacy extra binding by order: "Why" occurrence 1 → #first/);
  assert.match(r.stderr, /Legacy extra binding by order: "Why" occurrence 2 → #second/);

  await writeDeck(["one", "renamed"], ["first", "newextra"]);
  r = await author("route", dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, "");
  const rebound = await readFile(presenter, "utf8");
  assert.match(rebound, /deck-slide:renamed --> \|  \| Screenshot \| Cue two/);
  assert.match(rebound, /deck-slide:newextra --> \| Extra two/);
  assert.match(rebound, /deck-slide:one --> .*Cue one/);
  assert.match(rebound, /deck-slide:first --> \| Extra one/);
  assert.equal((await author("route", dir, "--check")).status, 0);

  for (const [main, extras, title] of [
    [["three", "four"], ["first", "newextra"], "Demo"],
    [["one", "renamed"], ["third", "fourth"], "Why"],
    [["one"], ["first", "newextra"], "Demo"]
  ]) {
    await writeDeck(main, extras);
    r = await author("route", dir);
    assert.equal(r.status, 1);
    assert.match(r.stderr, new RegExp('ambiguous route ID for "' + title + '"'));
    assert.equal(await readFile(presenter, "utf8"), rebound);
  }
});

test("strict scan and add preserve boundaries around SVG and MathML titles", async t => {
  const dir = await authoringFixture(t), index = join(dir, "index.html");
  const a = '<section class="slide" id="a"><svg><title/></svg>' +
    '<math><annotation><title/></annotation><mtext><textarea><section class="slide" id="fake"></section></textarea></mtext></math></section>';
  const b = '<section class="slide" id="b"></section>';
  const c = '<section class="slide" id="c"><svg><title>Chart</title><desc><![CDATA[<section id="fake">]]></desc></svg></section>';
  for (const [markup, ids] of [[a + b, ["a", "b"]], [a + b + c, ["a", "b", "c"]], [c + b, ["c", "b"]]]) {
    const html = '<html><head><title><section class="slide" id="fake"></title></head><body><main id="deck">' + markup + '</main></body></html>';
    assert.deepEqual(slideSections(html).map(s => s.id), ids);
    await writeFile(index, html);
    const result = await author("add", dir, "statement", "--after", ids[0]);
    assert.equal(result.status, 0, result.stderr);
    const output = await readFile(index, "utf8");
    assert.deepEqual(slideSections(output).map(s => s.id), [ids[0], "statement", ...ids.slice(1)]);
    assert.ok(output.indexOf('id="statement"') < output.indexOf("</main>"));
  }
  assert.throws(() => slideSections(a + '<script>unclosed'), /Unclosed <script>/);
  assert.throws(() => slideSections(a + a), /unique id/);
});

test("QA inventory keys use the platform file paths served to offline demos", async t => {
  const dir = await authoringFixture(t), nested = join(dir, "demo", "panel.html");
  await mkdir(dirname(nested));
  await writeFile(nested, "<p>Local page</p>");
  const file = (await snapshot([dir])).files.find(f => f.sha256);
  assert.equal(file.path, nested);
  assert.equal(file.target, undefined);
});

test("Windows accepts frozen fragment paths without overlooking asset edits or alias changes", { skip: process.platform !== "win32" }, async t => {
  const dir = await authoringFixture(t), index = join(dir, "index.html"), nested = join(dir, "demo/panel.html");
  await mkdir(dirname(nested));
  await writeFile(index, "before");
  await writeFile(nested, "panel");
  const files = [
    { path: dir + "/", directory: true },
    { path: dir + "/demo/", directory: true },
    { path: dir + "/demo/panel.html", target: nested, bytes: 5, sha256: hash("panel") },
    { path: dir + "/index.html", target: index, bytes: 6, sha256: hash("before") }
  ];
  const frozen = { digest: hash(files), files };
  const current = await snapshot([dir]);
  assert.ok(matchesSnapshot(current, frozen));
  const assets = { digest: hash(current.files.filter(f => f.path !== index)) };
  assert.ok(matchesSnapshot(assets, frozen, index));
  const alias = files.with(2, { ...files[2], target: join(dir, "other.html") });
  assert.ok(!matchesSnapshot(assets, { files: alias, digest: hash(alias) }, index));
  await writeFile(nested, "updated");
  assert.ok(!matchesSnapshot(await snapshot([dir]), frozen));
});

async function demoFixture(t) {
  const dir = await authoringFixture(t);
  await cp(join(ROOT, "tools/tests/fixtures/preflight"), join(dir, "site"), { recursive: true });
  return dir;
}

test("preflight follows inline SVG styles in frames and fingerprints their imports", async t => {
  const dir = await demoFixture(t), demo = join(dir, "site/demo"), baseline = join(dir, "reviewed.json");
  await writeFile(join(demo, "panel.html"), `<svg><style/><style>@import /* theme */ "theme.css";</style>
    <style>rect { fill: url(missing.svg) }</style></svg>
    <template><svg><style>@import "inert.css";</style></svg></template>`);
  const missing = await author("preflight", dir, "--json");
  assert.equal(missing.status, 1);
  const { problems } = JSON.parse(missing.stdout);
  for (const slide of ["walkthrough", "extra"]) {
    const rows = problems.filter(p => p.slide === slide);
    assert.equal(rows.length, 2);
    assert.ok(rows.every(p => p.file === "demo/panel.html" && p.check === "missing-asset"));
    assert.match(rows[0].message, /@import .*demo\/theme\.css/);
    assert.match(rows[1].message, /CSS url\(\) .*demo\/missing\.svg/);
  }
  await writeFile(join(demo, "theme.css"), '@import "layout.css";');
  await writeFile(join(demo, "missing.svg"), "<svg/>");
  const clean = await author("preflight", dir, "--json");
  assert.equal(clean.status, 0, clean.stdout);
  assert.equal(JSON.parse(clean.stdout).files, 5);
  await writeFile(baseline, clean.stdout);
  await writeFile(join(demo, "layout.css"), "rect { fill: teal }");
  const stale = await author("preflight", dir, "--baseline", baseline);
  assert.equal(stale.status, 1);
  assert.match(stale.stdout, /#walkthrough .*fallback-review.*panel\.html/);
});

test("preflight skips malformed imports promptly and still reads commented imports", async t => {
  const dir = await demoFixture(t);
  await writeFile(join(dir, "site/demo/layout.css"), '@import' + " ".repeat(1000) + '; @import' + "/* gap */ ".repeat(40) +
    '; @import /* a */  /* b */ url("lost.css" /* c */); /* @import "ignored.css"; */');
  const result = spawnSync(process.execPath, [join(ROOT, "tools/preflight.mjs"), dir, "--json"], { encoding: "utf8", timeout: 5000 });
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  const { problems } = JSON.parse(result.stdout);
  assert.equal(problems.length, 2);
  assert.ok(problems.every(p => p.file === "demo/layout.css" && p.message.includes("demo/lost.css")));
});

test("preflight reports reviewed pairs even when their slide was deleted", async t => {
  const dir = await demoFixture(t), index = join(dir, "site/index.html"), baseline = join(dir, "reviewed.json");
  await writeFile(baseline, (await author("preflight", dir, "--json")).stdout);
  await writeFile(index, '<section class="slide" id="extra"></section>');
  const lost = await author("preflight", dir, "--baseline", baseline, "--json");
  assert.equal(lost.status, 1);
  const { problems } = JSON.parse(lost.stdout);
  assert.deepEqual(problems.map(p => [p.slide, p.file, p.check]), [["walkthrough", "index.html", "fallback-review"]]);
  assert.match(problems[0].message, /embed 1/);
});

test("preflight keeps the second pair in its reviewed slot when the first goes missing", async t => {
  const dir = await demoFixture(t), site = join(dir, "site"), baseline = join(dir, "reviewed.json");
  const embed = (page, shot = "screen.svg") => `<figure class="embed" data-cap="20"><div class="embed-bar"></div>
    <img class="embed-shot" src="${shot}"><iframe class="embed-frame" data-src="${page}"></iframe></figure>`;
  const write = first => writeFile(join(site, "index.html"), `<section class="slide" id="two">${first}${embed("demo/panel.html")}</section>`);
  await writeFile(join(site, "first.html"), "<p>First</p>");
  await write(embed("first.html"));
  const clean = await author("preflight", dir, "--json");
  assert.equal(clean.status, 0);
  const second = JSON.parse(clean.stdout).pairs[1];
  await writeFile(baseline, clean.stdout);
  for (const first of [embed("missing.html"), embed("first.html", "missing.svg"), embed("first.html", ""), embed("https://example.invalid"), ""]) {
    await write(first);
    const lost = await author("preflight", dir, "--baseline", baseline, "--json");
    assert.equal(lost.status, 1);
    const { pairs, problems } = JSON.parse(lost.stdout);
    assert.deepEqual(pairs, [second]);
    const reviews = problems.filter(p => p.check === "fallback-review");
    assert.equal(reviews.length, 1);
    assert.match(reviews[0].message, /embed 1 .*no longer paired/);
  }
  await write(embed("missing.html"));
  assert.deepEqual(JSON.parse((await author("preflight", dir, "--json")).stdout).pairs, [second]);
  await writeFile(join(site, "first.svg"), "<svg/>");
  await write(embed("first.html", "first.svg"));
  await writeFile(baseline, (await author("preflight", dir, "--json")).stdout);
  await write("");
  await writeFile(join(site, "demo/layout.css"), "p { color: blue }");
  const stale = await author("preflight", dir, "--baseline", baseline);
  assert.match(stale.stdout, /embed 1 .*no longer paired/);
  assert.match(stale.stdout, /panel\.html .*unchanged screen\.svg/);
});

test("preflight is read-only and compares portable hashes across nested CSS, demo and poster edits", async t => {
  const dir = await demoFixture(t), site = join(dir, "site"), baseline = join(dir, "reviewed.json");
  const before = await snapshot([dir]);
  const result = await author("preflight", dir, "--json");
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal((await snapshot([dir])).digest, before.digest);
  const report = JSON.parse(result.stdout);
  assert.equal(report.slides, 2);
  assert.equal(report.files, 3);
  assert.deepEqual(report.pairs.map(p => [p.slide, p.kind]), [["walkthrough", "embed"]]);
  assert.ok(!result.stdout.includes(dir) && !result.stdout.includes("small"));
  await writeFile(baseline, result.stdout);
  const moved = join(dir, "new folder");
  await rename(site, moved);
  const check = () => author("preflight", join(moved, "index.html"), "--baseline", baseline);
  assert.equal((await check()).status, 0);
  await writeFile(join(moved, "demo/layout.css"), "#queue { color: teal }");
  const stale = await check();
  assert.equal(stale.status, 1);
  assert.match(stale.stdout, /#walkthrough .*fallback-review.*demo\/panel\.html.*screen\.svg/);
  await writeFile(join(moved, "screen.svg"), '<svg xmlns="http://www.w3.org/2000/svg"><text>New queue</text></svg>');
  assert.equal((await check()).status, 0);
  const index = join(moved, "index.html");
  const original = await readFile(index, "utf8");
  await writeFile(index, original.replace('data-live="Queue"', "").replace('data-cap="20"', "").replace('class="embed-shot"', ""));
  const lost = await check();
  assert.equal(lost.status, 1);
  assert.match(lost.stdout, /#walkthrough .*fallback-review.*no longer paired/);
  const reduced = await author("preflight", moved, "--json");
  await writeFile(baseline, reduced.stdout);
  await writeFile(index, original);
  assert.match((await check()).stdout, /#walkthrough .*fallback-review.*new embed/);
  await writeFile(baseline, "{}");
  assert.match((await check()).stderr, /reviewed preflight/);
});

test("preflight traces broken nested dependencies back to each slide, including extras", async t => {
  const dir = await demoFixture(t), demo = join(dir, "site/demo");
  await writeFile(join(demo, "layout.css"), '@import "layout.css"; div { background: url("art%20work.png?v=2#x") }');
  await writeFile(join(demo, "panel.html"), '<link rel="stylesheet" href="layout.css"><iframe src="child.html"></iframe>');
  await writeFile(join(demo, "child.html"), '<script src="missing.js"></script><iframe src="panel.html"></iframe>');
  const result = await author("preflight", join(dir, "site"), "--json");
  assert.equal(result.status, 1);
  const { problems } = JSON.parse(result.stdout);
  for (const slide of ["walkthrough", "extra"]) {
    const rows = problems.filter(p => p.slide === slide);
    assert.equal(rows.length, 3);
    assert.ok(rows.some(p => p.file === "demo/layout.css" && p.message.includes("demo/art work.png")));
    assert.ok(rows.some(p => p.file === "demo/child.html" && p.message.includes("demo/missing.js")));
    assert.ok(rows.some(p => p.check === "recursive-frame"));
  }
});

test("preflight ties each optional live page to its own screenshot without disclosing online URLs", async t => {
  const dir = await demoFixture(t), index = join(dir, "site/index.html");
  const live = (await readFile(index, "utf8")).replace(/demo\/panel\.html\?[^']+/, "https://example.invalid/online?mode=test");
  await writeFile(index, live);
  const optional = await author("preflight", dir, "--json");
  assert.equal(optional.status, 0);
  assert.equal(JSON.parse(optional.stdout).warnings[0].check, "online-demo");
  assert.doesNotMatch(optional.stdout, /example\.invalid|mode=test/);
  await writeFile(index, live.replace('class="embed-shot"', 'class="logo"').replace("<aside", '<img src="screen.svg"><aside'));
  const missing = await author("preflight", dir);
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, /#walkthrough .*missing-fallback.*embed-shot/);
  assert.match(missing.stdout, /online-asset/);
  assert.doesNotMatch(missing.stdout, /example\.invalid|mode=test/);
});

test("preflight rejects empty, remote and escaping dependencies and points to the broken controls", async t => {
  const dir = await demoFixture(t), site = join(dir, "site");
  await writeFile(join(site, "empty.js"), "");
  await writeFile(join(dir, "outside.html"), "<p>Outside the site</p>");
  await writeFile(join(site, "index.html"), `
    <script src="empty.js"></script><link rel="stylesheet" href="//example.invalid/font.css">
    <section class="slide" id="door" data-live="Demo" data-deck-interactive>
      <figure class="embed"><iframe class="embed-frame" src="../outside.html"></iframe></figure>
      <a href="missing.html">Try it</a><video src="missing.mp4"></video>
      <aside class="notes"><img class="embed-shot" src="screen.svg"></aside>
    </section>
    <section class="slide" id="story">
      <figure class="scene"><iframe class="scene-frame" data-src=""></iframe></figure>
    </section>`);
  const result = await author("preflight", dir, "--json");
  assert.equal(result.status, 1);
  const { problems } = JSON.parse(result.stdout);
  const checks = id => problems.filter(p => p.slide === id).map(p => p.check);
  assert.deepEqual(checks(null), ["invalid-asset", "online-asset"]);
  for (const code of ["slide-keys", "embed-controls", "nonportable-path", "demo-path", "missing-fallback", "missing-asset"]) {
    assert.ok(checks("door").includes(code), code);
  }
  assert.ok(checks("story").includes("empty-path"));
  assert.ok(problems.some(p => p.slide === "story" && p.message.includes("scene-poster")));
});

test("preflight preserves the reviewed poster pair for lazy clips and flags a changed recording", async t => {
  const dir = await demoFixture(t), site = join(dir, "site"), baseline = join(dir, "reviewed.json");
  const write = attr => writeFile(join(site, "index.html"), `<section class="slide" id="clip">
    <video ${attr}="demo.mp4" poster="screen.svg" preload="none"></video></section>`);
  await cp(join(ROOT, "slides/assets/sample/demo.mp4"), join(site, "demo.mp4"));
  await write("src");
  const original = await author("preflight", dir, "--json");
  assert.equal(original.status, 0);
  await writeFile(baseline, original.stdout);
  await write("data-src");
  const lazy = await author("preflight", dir, "--baseline", baseline, "--json");
  assert.equal(lazy.status, 0, lazy.stdout);
  assert.equal(JSON.parse(lazy.stdout).pairs[0].kind, "video");
  assert.deepEqual(JSON.parse(lazy.stdout).pairs, JSON.parse(original.stdout).pairs);
  await writeFile(join(site, "demo.mp4"), "Changed recording");
  const changed = await author("preflight", dir, "--baseline", baseline, "--json");
  assert.equal(changed.status, 1);
  assert.deepEqual(JSON.parse(changed.stdout).problems.map(p => p.check), ["fallback-review"]);
});

test("preflight checks video sources, eager loading and fallback data within each slide", async t => {
  const dir = await demoFixture(t), site = join(dir, "site");
  await writeFile(join(site, "index.html"), `
    <section class="slide" id="clip"><video poster="screen.svg"></video></section>
    <section class="slide" id="recording"><video poster="screen.svg"><source src="clip.webm"></video></section>
    <section class="slide" id="backup" data-live="Queue">
      <figure class="embed">
        <div class="embed-bar"></div>
        <img class="embed-shot" src="data:,">
        <iframe class="embed-frame" src="demo/panel.html" data-src="demo/panel.html"></iframe>
      </figure>
    </section>`);
  const result = await author("preflight", dir, "--json");
  assert.equal(result.status, 1);
  const { problems } = JSON.parse(result.stdout);
  assert.deepEqual(problems.map(p => [p.slide, p.check]), [
    ["clip", "demo-path"], ["recording", "missing-asset"], ["backup", "eager-demo"], ["backup", "invalid-asset"]
  ]);
});

test("preflight refuses a demo folder redirected outside the published tree", async t => {
  const dir = await demoFixture(t), site = join(dir, "site");
  await rename(join(site, "demo"), join(dir, "elsewhere"));
  await symlink(join(dir, "elsewhere"), join(site, "demo"), "junction");
  const result = await author("preflight", dir, "--json");
  assert.equal(result.status, 1);
  assert.deepEqual(JSON.parse(result.stdout).problems.map(p => p.check), ["nonportable-path", "nonportable-path"]);
  assert.doesNotMatch(result.stdout, /elsewhere/);
});

test("inline resolves static resources per iframe document and fails before overwriting output on cycles", async t => {
  const dir = await authoringFixture(t), out = join(dir, "standalone.html");
  await mkdir(join(dir, "demo/nested"), { recursive: true });
  await writeFile(join(dir, "index.html"), "<iframe data-src='demo/child.html' title='Child'></iframe>");
  await writeFile(join(dir, "demo/child.html"), "<script src='run.js'></script><link rel=stylesheet href=look.css><iframe src=nested/grandchild.html></iframe>");
  await writeFile(join(dir, "demo/run.js"), 'document.title = "child";');
  await writeFile(join(dir, "demo/look.css"), "body { background: url(nested/icon.svg); }");
  await writeFile(join(dir, "demo/nested/icon.svg"), '<svg xmlns="http://www.w3.org/2000/svg" />');
  await writeFile(join(dir, "demo/nested/grandchild.html"), "<img src=icon.svg alt=Icon>");
  let r = await author("inline", dir);
  assert.equal(r.status, 0, r.stderr);
  const exported = await readFile(out, "utf8");
  const unstuff = (text, type) => Buffer.from(text.match(new RegExp("data:" + type + "[^,]*,([A-Za-z0-9+/=]+)"))[1], "base64").toString();
  const child = unstuff(exported, "text/html");
  assert.equal(unstuff(child, "text/javascript"), 'document.title = "child";');
  assert.match(unstuff(child, "text/css"), /data:image\/svg\+xml;base64/);
  assert.match(unstuff(child, "text/html"), /data:image\/svg\+xml;base64/);
  for (const [body, diagnostic] of [["<iframe src=../child.html></iframe>", /Circular iframe/], ["<img srcset='icon.svg 1x'>", /grandchild.html.*unsupported/]]) {
    await writeFile(join(dir, "demo/nested/grandchild.html"), body);
    r = await author("inline", dir);
    assert.equal(r.status, 1);
    assert.match(r.stderr, diagnostic);
    assert.equal(await readFile(out, "utf8"), exported);
  }
});

test("inline rejects string image-set options before replacing an export", async t => {
  const dir = await authoringFixture(t), out = join(dir, "standalone.html");
  await writeFile(join(dir, "index.html"), '<iframe src="child.html"></iframe>');
  await writeFile(join(dir, "child.html"), '<link rel="stylesheet" href="demo.css"><p>Demo</p>');
  await writeFile(join(dir, "icon.svg"), '<svg xmlns="http://www.w3.org/2000/svg"><title/></svg>');
  await writeFile(join(dir, "demo.css"), '/* image-set("ignored.png") */ p { background: image-set(url("icon.svg") type("image/svg+xml") 1x); }');
  let r = await author("inline", dir);
  assert.equal(r.status, 0, r.stderr);
  const before = await readFile(out, "utf8");
  await writeFile(join(dir, "demo.css"), 'p { background: image-set(url("icon.svg") 1x, /* retina */ "icon.svg" 2x); }');
  r = await author("inline", dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /demo.css.*unsupported string-form image-set/);
  assert.equal(await readFile(out, "utf8"), before);
  await writeFile(join(dir, "child.html"), '<p style="background: -webkit-image-set(&quot;icon.svg&quot; 1x)">Demo</p>');
  r = await author("inline", dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /child.html.*unsupported string-form image-set/);
  assert.equal(await readFile(out, "utf8"), before);
});

test("QA rejects an explicit repository deck outside the fingerprinted examples", async t => {
  const root = await fixture(t);
  await mkdir(join(root, "examples"));
  await mkdir(join(root, "core"));
  await writeFile(join(root, "core/deck.js"), "");
  const output = join(root, "outside");
  const r = await run(root, "qa", ["site", "--out", output], { code: 1 });
  assert.match(r.stderr, /inside the fingerprinted examples/);
  await assert.rejects(readFile(join(output, "latest.json")), { code: "ENOENT" });
});

test("repository QA fingerprints ignore generated rehearsal folders, PDFs and single-file decks", async t => {
  const root = await authoringFixture(t);
  const deck = join(root, "examples", "keynote");
  const index = join(deck, "index.html");
  const out = join(deck, "rehearsal");
  await mkdir(deck, { recursive: true });
  await writeFile(index, "<title>Keynote</title>");
  const plan = fingerprintPlan(root, true);
  const before = await fingerprint(plan, {});
  await mkdir(out);
  await writeFile(join(out, "rehearsal.mp4"), "generated video");
  await writeFile(join(deck, "slides.pdf"), "generated PDF");
  await writeFile(join(deck, "standalone.html"), "<title>Keynote</title>");
  assert.equal((await fingerprint(plan, {})).digest, before.digest);
  // The same names further down are the deck's own: a demo it embeds, a paper it links to.
  await mkdir(join(deck, "assets"));
  for (const name of ["standalone.html", "slides.pdf"]) {
    const was = (await fingerprint(plan, {})).digest;
    await writeFile(join(deck, "assets", name), "embedded");
    assert.notEqual((await fingerprint(plan, {})).digest, was, name);
  }
  const excluded = join(out, "index.html");
  await writeFile(excluded, "<title>Excluded</title>");
  await assert.rejects(assertDeckInput(root, true, excluded), /fingerprinted examples/);
  const { digest } = await fingerprint(plan, {});
  await writeFile(index, "<title>Edited keynote</title>");
  assert.notEqual((await fingerprint(plan, {})).digest, digest);
});

test("QA refuses uncovered resources through HTTP and reports file requests, including symlink aliases", { timeout: 90000 }, async t => {
  const root = await fixture(t);
  await mkdir(join(root, "examples"));
  const deck = join(root, "examples/workshop");
  await rename(join(root, "site"), deck);
  await mkdir(join(root, "core"));
  await writeFile(join(root, "core/deck.js"), "");
  await mkdir(join(root, "docs"));
  const resource = join(root, "docs/x.png");
  await cp(join(deck, "poster.png"), resource);
  await symlink(resource, join(deck, "alias.png"));
  await symlink(join(deck, "poster.png"), join(deck, "covered-alias.png"));
  const index = join(deck, "index.html");
  const fixtureHtml = await readFile(index, "utf8");
  await writeFile(index, fixtureHtml.replace("</h2>", '</h2><img src="../../docs/x.png" width="5" height="5" alt="Outside"><img src="../../docs/absent.png" width="5" height="5" alt="Absent"><img src="alias.png" width="5" height="5" alt="Outside alias"><img src="covered-alias.png" width="5" height="5" alt="Covered alias">'));
  const result = await qa(root, "outside-resources", [deck], { code: 1 });
  assert.equal(result.json.scope, "full");
  for (const where of ["QA HTTP server", "workshop file://"]) {
    const denied = result.json.problems.filter(p => p.where === where && p.check === "resource-input-scope")
      .flatMap(p => p.errors).map(message => message.replaceAll("\\", "/"));
    assert.ok(denied.some(message => message.endsWith("/docs/x.png")) && denied.some(message => message.endsWith("/docs/absent.png")), JSON.stringify(result.json.problems));
    assert.ok(denied.some(message => message.endsWith("/workshop/alias.png")), JSON.stringify(result.json.problems));
    assert.ok(denied.every(message => !message.endsWith("/covered-alias.png")), JSON.stringify(denied));
  }
  const report = await qa(root, "outside-resources", [deck, "--status"], { code: 1 });
  assert.equal(report.json.currentFull, false);
  await writeFile(resource, "changed outside resource");
  const changed = await qa(root, "outside-resources", [deck, "--status"], { code: 1 });
  assert.equal(changed.json.currentFull, false);
});

test("inline rewrites only real CSS resource tokens across styles, imports, frames and attributes", async t => {
  const dir = await authoringFixture(t), out = join(dir, "standalone.html");
  await mkdir(join(dir, "demo"));
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>';
  const encoded = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString("base64");
  const fake = String.raw`/* @import "retired.css"; url(removed.png) */
p::after { content: "escaped \"quote\" url(nope.png)"; --custom:curl(missing.png); }
p { --remote: url("data:image/svg+xml,<svg>( )</svg>"); }
`;
  const css = fake + String.raw`p { background: URL(  'art).svg' /* retained */); mask: url(art\).svg); }`;
  const styled = '<p style = " background:url(&quot;art).svg&quot;); --label:&quot;url(nope.png) R&amp;D&quot;; /* url(missing.png) */ ">';
  const linked = '@import /* kept */ "inner.css";\n' + fake;
  const inner = fake + 'p { background:url("a&amp;b.svg"); }';
  await writeFile(join(dir, "index.html"), '<style>' + css + '</style>' + styled +
    '<link rel=" stylesheet " href="linked&#46;css"><iframe src="demo/child.html"></iframe><img src="art&#41;&#46;svg">');
  await writeFile(join(dir, "art).svg"), svg);
  await writeFile(join(dir, "a&amp;b.svg"), svg);
  await writeFile(join(dir, "a&b.svg"), "different bytes");
  await writeFile(join(dir, "linked.css"), linked);
  await writeFile(join(dir, "inner.css"), inner);
  await writeFile(join(dir, "demo/child.html"), '<style>' + fake + 'p { background: url(child.svg); }</style>');
  const childSvg = svg.replace('width="10"', 'width="19"');
  await writeFile(join(dir, "demo/child.svg"), childSvg);
  let r = await author("inline", dir);
  assert.equal(r.status, 0, r.stderr);
  const exported = await readFile(out, "utf8");
  const unstitch = (text, mime) => Buffer.from(text.match(new RegExp("data:" + mime + "[^,]*,([A-Za-z0-9+/=]+)"))[1], "base64").toString();
  assert.ok(exported.includes('<style>' + fake + 'p { background: URL(  "' + encoded +
    '" /* retained */); mask: url("' + encoded + '"); }</style>'));
  assert.ok(exported.includes(styled.replace('art).svg', encoded)));
  assert.ok(exported.includes('<img src="' + encoded + '">'));
  const encodedLinked = unstitch(exported, "text/css");
  assert.ok(encodedLinked.startsWith('@import /* kept */ "data:text/css;') && encodedLinked.endsWith(fake));
  assert.equal(unstitch(encodedLinked, "text/css"), inner.replace("a&amp;b.svg", encoded));
  assert.equal(unstitch(exported, "text/html"), '<style>' + fake + 'p { background: url("data:image/svg+xml;base64,' +
    Buffer.from(childSvg).toString("base64") + '"); }</style>');
  await writeFile(join(dir, "inner.css"), fake + 'p { background:url(genuinely-missing.svg); }');
  r = await author("inline", dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /genuinely-missing\.svg/);
  assert.equal(await readFile(out, "utf8"), exported);
  await writeFile(join(dir, "inner.css"), fake);
  await writeFile(join(dir, "linked.css"), fake + '@import "genuinely-missing.css";');
  r = await author("inline", dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /genuinely-missing\.css/);
  assert.equal(await readFile(out, "utf8"), exported);
});

test("inline keeps import order and raw-text boundaries, rejects local refresh and stylesheet integrity", async t => {
  const dir = await authoringFixture(t), out = join(dir, "standalone.html");
  const page = join(dir, "index.html"), blue = 'data:text/css,p%7Bcolor:blue%7D';
  const base = 'p{color:red} p::after{content:"</style>"}';
  await writeFile(join(dir, "base.css"), base);
  await writeFile(page, '<meta http-equiv="refresh" content="120"><style>@import "base.css";@import "' + blue + '";</style><p>Test</p>');
  let r = await author("inline", dir);
  assert.equal(r.status, 0, r.stderr);
  const before = await readFile(out, "utf8");
  assert.equal(before, '<meta http-equiv="refresh" content="120"><style>@import "data:text/css;charset=utf-8;base64,' +
    Buffer.from(base).toString("base64") + '";@import "' + blue + '";</style><p>Test</p>');
  for (const [markup, error] of [
    ['<meta http-equiv="Refr&#101;sh" content="0; URL=&#39;next.html&#39;">', /local page/],
    ['<link rel=stylesheet href=base.css integrity="sha256-digest">', /integrity.*stylesheet/],
    ['<script type="mod&#117;le" src="a.js"></script>', /module scripts/]
  ]) {
    await writeFile(page, markup);
    r = await author("inline", dir);
    assert.equal(r.status, 1);
    assert.match(r.stderr, error);
    assert.equal(await readFile(out, "utf8"), before);
  }
});

test("route protects moved marked IDs and conflicting clocks, then round-trips GFM and multiline titles", async t => {
  const dir = await authoringFixture(t), index = join(dir, "index.html"), presenter = join(dir, "PRESENTER.md");
  const slide = (id, title, clock, attrs = "") => '<section class="slide" id="' + id + '" data-title="' + title + '" ' + attrs +
    '><aside class="notes"><b>' + clock + '.</b></aside></section>';
  const header = "| # | Slide | Clock | Live or screenshot | Cue |\n|---|---|---|---|---|\n";
  const markedA = "| 1 | Demo <!-- deck-slide:a --> | 0:00–1:00 | Slide | FIRST |\n";
  const a = slide("a", "Demo", "0:00–1:00"), b = slide("b", "Demo", "1:00–2:00"), c = slide("c", "Demo", "2:00–3:00");
  for (const [body, table, error] of [
    [a.replace("class=", "data-hidden class=") + b + c, markedA + "| 2 | Demo <!-- deck-slide:b --> | 1:00–2:00 | Slide | SECOND |\n", /#a moved/],
    [a + b.replace('title="Demo"', 'title="Logs"') + c, markedA + "| 2 | Demo | 1:00–2:00 | Slide | SECOND |\n", /conflicting clock/],
    [a + b.replace('id="b"', 'id="a"'), "| 1 | Demo | 0:00–1:00 | Slide | FIRST |\n| 2 | Demo | 1:00–2:00 | Slide | SECOND |\n", /duplicate slide IDs/]
  ]) {
    await writeFile(index, body);
    await writeFile(presenter, header + table);
    const r = await author("route", dir);
    assert.equal(r.status, 1);
    assert.match(r.stderr, error);
    assert.equal(await readFile(presenter, "utf8"), header + table);
  }
  const backtick = String.fromCharCode(96);
  const codeCue = "Use " + backtick + "grep 'a\\\\|b'" + backtick + " and A \\| B";
  await writeFile(index, a.replace('title="Demo"', "title='Two\n  lines'") + b);
  await writeFile(presenter, header + "| 1 | Two lines | 0:00–1:00 | Slide | " + codeCue + " |\n| 2 | Demo | 1:00–2:00 | Slide |\n");
  const r = await author("route", dir);
  assert.equal(r.status, 0, r.stderr);
  assert.ok((await readFile(presenter, "utf8")).includes("| Two lines | 0:00–1:00 | Slide | " + codeCue + " |"));
  assert.equal((await author("route", dir, "--check")).status, 0);
});

test("outline ignores inert deck markup and script lookalikes and persists absent config", async t => {
  const dir = await authoringFixture(t), index = join(dir, "index.html"), outline = join(dir, "outline.json");
  const template = '<template><main id="deck"><section class="slide" id="preview"></section></main><script id="deck-config">{}</script></template>';
  const script = '<script>const sample = "< /script><main id=deck></main>".replace("< ", "<"); const raw = "< /script>"; const fake="<'+
    '/ script><main id=deck></main>";</script >';
  await writeFile(index, '<head><title>Deck</title>' + script + '</head><body>' + template + '<main id="deck"></main></body>');
  await writeFile(outline, JSON.stringify({ duration: "2:00", agenda: true, slides: [{ pattern: "statement", title: "Questions", section: "Q&A" }] }));
  const r = await author("outline", dir, outline, "--force");
  assert.equal(r.status, 0, r.stderr);
  const html = await readFile(index, "utf8");
  assert.ok(html.includes(template) && html.includes(script));
  assert.match(html, /"duration": "2:00"/);
  assert.match(html, /"section": "Q&A"/);
  assert.deepEqual(slideSections(html).map(s => s.id), ["statement"]);
  assert.deepEqual(slideSections('<section class="slide" id="real"><math><annotation-xml encoding="application/xml"><section class="slide" id="foreign"></section></annotation-xml></math></section>').map(s => s.id), ["real"]);
});

test("QA pins alias requests to the snapshot target and accepts canonical checkout aliases", { timeout: 60000 }, async t => {
  const root = await fixture(t), site = join(root, "site");
  const alias = join(site, "retarget.png"), first = join(site, "poster.png"), second = join(site, "second.png");
  await cp(first, second);
  await symlink(first, alias);
  const firstSnapshot = await snapshot([site]);
  const originalTarget = await realpath(first);
  assert.equal(firstSnapshot.files.find(f => f.path === alias)?.target, originalTarget);
  const qaTool = join(root, "tools/qa.mjs");
  // Simulate a covered-to-covered alias change strictly during each HTTP request.
  const source = await readFile(qaTool, "utf8");
  await writeFile(qaTool, 'import { unlinkSync, symlinkSync } from "node:fs";\n' + source.replace(
    'server = createServer(async (req, res) => {',
    'server = createServer(async (req, res) => {\n' +
    'if (req.url === "/retarget.png") { const alias = ' + JSON.stringify(alias) + '; unlinkSync(alias); symlinkSync(' +
    JSON.stringify(second) + ', alias); res.once("finish", () => { unlinkSync(alias); symlinkSync(' + JSON.stringify(first) + ', alias); }); }\n'
  ));
  const index = join(site, "index.html");
  await writeFile(index, (await readFile(index, "utf8")).replace("</h2>", '</h2><img src="retarget.png" alt="Alias">'));
  const captured = await qa(root, "retarget", ["--slides", "intro", "--fast"], { code: 1 });
  assert.ok(captured.json.problems.some(p => p.check === "resource-input-scope" && p.errors.some(e => e.endsWith("retarget.png"))), JSON.stringify(captured.json.problems));
  assert.equal((await snapshot([site])).files.find(f => f.path === alias)?.target, originalTarget);
  assert.ok(!captured.json.problems.some(p => p.where === "fingerprint"));
  const aliasRoot = join(root, "checkout-alias");
  await symlink(root, aliasRoot);
  await assertDeckInput(aliasRoot, false, join(aliasRoot, "site/index.html"));
});

test("inline rejects browser-supported local refresh variants without replacing the existing export", async t => {
  const dir = await authoringFixture(t), index = join(dir, "index.html"), out = join(dir, "standalone.html");
  const markup = content => '<meta http-equiv="refresh" content="' + content + '"><p id="here">Test</p>';
  const previous = "Previous export\n";
  await writeFile(out, previous);
  await writeFile(join(dir, "next.html"), "<p>Other page</p>");
  for (const content of [
    "0 url=next.html", "0 next.html", "1.2.3; url=next.html", ".5; url=next.html",
    "0; url=next.html", "0&#59; URL=&#39;next.html&#39;", "0, next.html"
  ]) {
    await writeFile(index, markup(content));
    const r = await author("inline", dir);
    assert.equal(r.status, 1, content);
    assert.match(r.stderr, /unsupported meta refresh to a local page/, content);
    assert.equal(await readFile(out, "utf8"), previous, content);
  }
  for (const content of ["5", "5 ; ", "5 url=#here", "5; url=&#39; #here&#39;"]) {
    const html = markup(content);
    await writeFile(index, html);
    const r = await author("inline", dir);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(await readFile(out, "utf8"), html);
  }
});

test("route reads and preserves Windows line endings when refreshing speaker cues", async t => {
  const dir = await authoringFixture(t), presenter = join(dir, "PRESENTER.md");
  await writeFile(join(dir, "index.html"), '<section class="slide" id="alpha" data-title="Alpha"><aside class="notes"><p><b>0:00–1:00.</b> Test</p></aside></section>');
  await writeFile(presenter, "| # | Slide | Clock | Kind | Cue |\r\n|---|---|---|---|---|\r\n| 1 | Alpha | | Slide | My cue |\r\n");
  const result = await author("route", dir);
  assert.equal(result.status, 0, result.stderr);
  const text = await readFile(presenter, "utf8");
  assert.match(text, /My cue/);
  assert.match(text, /0:00–1:00/);
  assert.doesNotMatch(text, /(?<!\r)\n/);
  assert.equal((await author("route", dir, "--check")).status, 0);
});

test("route only pads an omitted cue when clock or Kind identifies the generated cells", async t => {
  const dir = await authoringFixture(t), index = join(dir, "index.html"), presenter = join(dir, "PRESENTER.md");
  const header = "| # | Slide | Clock | Kind | Cue |\n|---|---|---|---|---|\n";
  const slide = '<section class="slide" id="alpha" data-title="Alpha"';
  await writeFile(index, slide + '><aside class="notes"><p><b>0:00–1:00.</b> Test</p></aside></section>');
  const before = header + "| 1 | Alpha | Illustration | my cue text |\n";
  await writeFile(presenter, before);
  let r = await author("route", dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /expected 5 columns, found 4/);
  assert.equal(await readFile(presenter, "utf8"), before);

  for (const [cells, body, expected] of [
    ["0:00–1:00 | Illustration", '><aside class="notes"><p><b>0:00–1:00.</b></p></aside></section>', "0:00–1:00 | Illustration"],
    [" | Slide", "></section>", " | Slide"],
    [" | **Live:** Demo", ' data-live="Demo"></section>', " | **Live:** Demo"]
  ]) {
    await writeFile(index, slide + body);
    await writeFile(presenter, header + "| 1 | Alpha | " + cells + " |\n");
    r = await author("route", dir);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(await readFile(presenter, "utf8"), header + "| 1 | Alpha | " + expected + " |  |\n");
    assert.equal((await author("route", dir, "--check")).status, 0);
  }
});

test("template changes include transitive descendants and terminate on cycles", async () => {
  const { inheritedTemplates } = await import("../qa-scope.mjs");
  const themes = [{ id: "child", name: "Display name", extends: "community" }, { id: "grandchild", extends: "child" }, { id: "community", extends: "grandchild" }, { id: "other" }];
  assert.deepEqual(inheritedTemplates(["community"], themes), ["community", "child", "grandchild"]);
  assert.deepEqual(inheritedTemplates(["removed"], themes), ["removed"]);
});

test("video lifecycle revokes pending play on leave/unstep and preserves manual fallback ownership", async()=>{
  const { runInNewContext }=await import('node:vm');
  const source=await readFile(join(ROOT,'components/video/video.js'),'utf8');
  let plugin, pending=[], playing=false, resting=false, reduced=false;
  const slide={querySelectorAll:()=>[v]}, other={querySelectorAll:()=>[]};
  let current=slide,hidden=false,holdPause=false;
  const listeners={};
  const v={muted:true,loop:true,currentTime:5,controls:false,
    get paused(){return !playing;},
    matches:()=>true,closest:s=>s==='.slide'?slide:hidden?{}:null,
    addEventListener:(e,fn)=>listeners[e]=fn,
    play(){playing=true;listeners.play?.();return new Promise((resolve,reject)=>pending.push({resolve,reject}));},
    pause(){if(playing){playing=false;if(!holdPause)listeners.pause?.();}}
  };
  const deck={current:()=>current,reducedMotion:()=>reduced,mediaVisible:el=>el===v && current===slide && !hidden};
  runInNewContext(source,{Deck:{use:p=>plugin=p},document:{documentElement:{classList:{contains:()=>resting}}},console});
  const flush=async()=>{await new Promise(r=>setImmediate(r));};
  plugin.media(slide,deck); current=other;plugin.leave(slide);pending.shift().resolve();await flush();
  assert.equal(playing,false);assert.equal(v.currentTime,0);
  // A late frame can land between the stop and resolution of the pending play.
  holdPause=true;
  current=slide; plugin.media(slide,deck); current=other; plugin.leave(slide);
  v.currentTime=0.25; listeners.pause(); holdPause=false;
  assert.equal(v.currentTime,0);
  pending.shift().resolve(); await flush();
  assert.equal(v.currentTime,0);
  current=slide;plugin.media(slide,deck);hidden=true;plugin.media(slide,deck);pending.shift().resolve();await flush();
  assert.equal(playing,false);
  hidden=false;plugin.media(slide,deck);pending.shift().reject({name:'NotAllowedError'});await flush();
  assert.equal(v.controls,true);
  // A manual start after refusal must survive rest and reduced motion.
  playing=true;listeners.play();resting=true;plugin.rest(slide,deck);reduced=true;plugin.motion();
  assert.equal(playing,true);
  playing=false;listeners.pause();resting=false;reduced=false;plugin.wake(slide,deck);
  assert.equal(pending.length,0);
});
