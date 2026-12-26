// npm run numbers -- [deck…] [--check] [--allow-tbd] [--init] [--json]
//
// Validates a deck's number ledger, data/numbers.json beside its index.html, and writes the file://-safe mirror
// data/numbers.js that the deck loads. It fails on:
//   - a data-n path that resolves to nothing, a format that doesn't fit its value, a missing data-n-max or data-n-per
//   - a value still unmeasured (TBD) on a main slide (--allow-tbd turns that into a notice while drafting)
//   - values in one data-n-group that come from different batches (one measurement batch per chart)
//   - a value declared to repeat another (sameAs) that disagrees with it
//   - commit ids, local paths or emails anywhere in the data
//   - with --check, a mirror that is stale (--check writes nothing; npm run qa uses it)
// --init creates data/numbers.json and loads the mirror in index.html. See docs/numbers.md.
import { readFile, realpath, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { decksFor } from "./checks-lib.mjs";
import { exists } from "./lib.mjs";
import { NOT_A_MIRROR, initLedger, isMirror, loadApi, mirrorText, usesNumbers, validateNumbers } from "./numbers-lib.mjs";

// Checks one deck. Returns { name, errors, notices, summary, skipped } and writes the mirror unless check is set.
export async function checkDeck(index, { check = false, allowTbd = false } = {}) {
  const dir = join(dirname(index), "data"), jsonFile = join(dir, "numbers.json"), jsFile = join(dir, "numbers.js");
  const html = await readFile(index, "utf8"), old = await exists(jsFile) ? await readFile(jsFile, "utf8") : null;
  if (old !== null && !isMirror(old)) return { errors: [], notices: [NOT_A_MIRROR], skipped: true, summary: NOT_A_MIRROR };
  if (!await exists(jsonFile)) {
    if (!usesNumbers(html)) return { errors: [], notices: [], skipped: true, summary: "no data/numbers.json, nothing to check" };
    return { errors: [`${relative(process.cwd(), index)} binds numbers with data-n, but there is no data/numbers.json. Run npm run numbers -- <deck> --init`], notices: [], summary: "" };
  }
  let data;
  try { data = JSON.parse(await readFile(jsonFile, "utf8")); }
  catch (e) { return { errors: [`data/numbers.json isn't valid JSON: ${e.message}`], notices: [], summary: "" }; }
  const api = await loadApi();
  const { errors, notices, stats } = validateNumbers({ data, html, api, allowTbd });
  const mirror = mirrorText(data);
  let mirrorState = "mirror up to date";
  if (old !== mirror) {
    // Validate first: a ledger with problems never reaches the mirror the deck ships, and --check writes nothing.
    if (check) { errors.push(`data/numbers.js is ${old === null ? "missing" : "stale"}; run npm run numbers`); mirrorState = "mirror stale"; }
    else if (errors.length) mirrorState = `mirror ${old === null ? "not written" : "left as it was"} until the errors are fixed`;
    else { await writeFile(jsFile, mirror); mirrorState = "mirror written"; }
  }
  const tbd = stats.tbdAll ? ` · ${stats.tbdAll} TBD (${stats.tbdMain} binding${stats.tbdMain === 1 ? "" : "s"} on main slides)` : "";
  return { errors, notices, stats, summary: `${stats.values} values · ${stats.bindings} binding${stats.bindings === 1 ? "" : "s"} on ${stats.slides} slide${stats.slides === 1 ? "" : "s"} · ${stats.groups} group${stats.groups === 1 ? "" : "s"} · ${mirrorState}${tbd}` };
}

if (process.argv[1] && await realpath(process.argv[1]) === await realpath(fileURLToPath(import.meta.url))) {
  const { values: o, positionals } = parseArgs({ allowPositionals: true, options: { check: { type: "boolean", default: false }, "allow-tbd": { type: "boolean", default: false }, init: { type: "boolean", default: false }, json: { type: "boolean", default: false } } });
  if (o.check && o.init) { console.error("--check writes nothing and --init writes files, so they can't be combined. Run --init first, then --check."); process.exit(2); }
  const decks = await decksFor(positionals, { numbers: true });
  const report = [];
  let failed = false;
  for (const deck of decks) {
    if (o.init) {
      const { data, scriptAdded, mirrorWritten } = await initLedger(deck.index);
      if (!data) failed = true; // the check below says why
      else console.log(`${deck.name}: data/numbers.json ready, ${mirrorWritten ? "mirror written" : "mirror not written, fix the errors below first"}${scriptAdded ? ", data/numbers.js now loads in index.html" : ""}.`);
    }
    const r = await checkDeck(deck.index, { check: o.check, allowTbd: o["allow-tbd"] });
    report.push({ deck: deck.name, ...r });
    if (r.errors.length) failed = true;
    if (o.json) continue;
    if (r.skipped) { console.log(`${deck.name}: ${r.summary}`); continue; }
    console.log(`${r.errors.length ? "✗" : "✓"} ${deck.name}: ${r.summary}`);
    for (const e of r.errors) console.error(`  error: ${e}`);
    for (const n of r.notices) console.error(`  notice: ${n}`);
  }
  if (o.json) console.log(JSON.stringify(report, null, 1));
  if (!decks.length) console.log("No deck with a number ledger found. Pass a deck folder, or run --init to start one.");
  process.exitCode = failed ? 1 : 0;
}
