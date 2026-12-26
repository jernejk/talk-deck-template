import { cp, lstat, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { REPO, SCENE_RUNTIME, docsBase, exists, fail, inside, vendorLib, writeTooling } from "./lib.mjs";

const USAGE = `Usage: npm run upgrade -- <standalone deck folder> [--write]

Refreshes a deck made by npm run new or npm run export from this repo: the library in
site/lib/, the tools, AGENTS.md, the agent skills and the npm scripts. Without --write it
only lists what would change. It never touches index.html, PRESENTER.md or the assets, except
the scene runtime (scene-frame.js) beside the deck's scenes.`;

const { values: o, positionals } = parseArgs({ allowPositionals: true, options: { write: { type: "boolean", default: false }, help: { type: "boolean", short: "h" } } });
if (o.help || positionals.length !== 1) { console.log(USAGE); process.exit(o.help ? 0 : 1); }

const target = resolve(positionals[0]);
if (inside(target, REPO)) fail("That folder is inside this repo. Decks in examples/ already use the library directly.");
if (!await exists(join(target, "site", "lib", "core", "deck.js"))) fail(`${target} is not a standalone deck: it has no site/lib/core/deck.js.`);

const LINKS = ["CLAUDE.md", join(".claude", "skills"), join(".agents", "skills")];
const MERGED = ["package.json", ".gitignore"];

async function files(root, dir = root) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await files(root, path));
    else if (entry.isFile()) out.push(relative(root, path));
  }
  return out;
}

const isLink = async path => { try { return (await lstat(path)).isSymbolicLink(); } catch { return false; } };

// A deck's scenes each load a copy of components/scene/scene-frame.js from their own folder; refresh those copies too.
async function sceneRuntimes(dir = join(target, "site", "assets")) {
  if (!await exists(dir)) return [];
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await sceneRuntimes(path));
    else if (entry.isFile() && entry.name === SCENE_RUNTIME) out.push(relative(target, path));
  }
  return out;
}

async function upgrade(fresh) {
  await vendorLib(join(fresh, "site"));
  await writeTooling(fresh, basename(target));
  for (const rel of await sceneRuntimes()) {
    await mkdir(dirname(join(fresh, rel)), { recursive: true });
    await cp(join(REPO, "components/scene", SCENE_RUNTIME), join(fresh, rel));
  }

  // Local themes survive an upgrade. The default syntax colours assume a dark code panel.
  const themes = join(target, "site", "lib", "templates");
  if (await exists(themes)) for (const entry of await readdir(themes, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const rel = join("site", "lib", "templates", entry.name, "theme.css");
    const file = join(target, rel);
    if (!await exists(file) || await isLink(file)) continue;
    const css = (await readFile(file, "utf8")).replace(/\/\*[\s\S]*?\*\//g, "");
    if (!/--code-bg\s*:/.test(css) || /--code-k\s*:/.test(css)) continue;
    const shipped = join(fresh, rel);
    const background = text => text.match(/--code-bg\s*:\s*([^;}]+)/)?.[1].trim();
    if (await exists(shipped) && background(css) === background(await readFile(shipped, "utf8"))) continue;
    console.warn(`Check ${rel} before presenting. It sets --code-bg and inherits dark-panel syntax colours. For a pale panel, set --code-k and the other code tokens or use Light code.`);
  }

  const added = [], changed = [];
  for (const rel of await files(fresh)) {
    if (MERGED.includes(rel) || LINKS.some(l => rel === l || rel.startsWith(l + sep))) continue;
    if (!await exists(join(target, rel))) added.push(rel);
    else if (!(await readFile(join(target, rel))).equals(await readFile(join(fresh, rel)))) changed.push(rel);
  }

  const pkgPath = join(target, "package.json");
  const pkg = await exists(pkgPath) ? JSON.parse(await readFile(pkgPath, "utf8")) : { name: basename(target), private: true };
  const ours = JSON.parse(await readFile(join(fresh, "package.json"), "utf8"));
  // A command that differs from this repo's is the owner's and stays: so far each of ours has only ever had one form,
  // node tools/<name>.mjs. If one of them ever changes, its old form has to be replaced here.
  const own = Object.entries(pkg.scripts ?? {}).filter(([name, run]) => Object.hasOwn(ours.scripts, name) && run !== ours.scripts[name]);
  const nextPkg = { ...pkg, type: ours.type, scripts: { ...pkg.scripts, ...ours.scripts, ...Object.fromEntries(own) }, devDependencies: { ...pkg.devDependencies, ...ours.devDependencies } };
  const pkgChanged = JSON.stringify(pkg) !== JSON.stringify(nextPkg);

  const ignorePath = join(target, ".gitignore");
  const ignore = await exists(ignorePath) ? await readFile(ignorePath, "utf8") : "";
  const ignoreAdd = (await readFile(join(fresh, ".gitignore"), "utf8")).split("\n").filter(l => l && !ignore.split(/\r?\n/).includes(l));

  const links = [];
  for (const l of LINKS) if (!await isLink(join(target, l)) && !await exists(join(target, l))) links.push(l);

  const lib = changed.filter(f => f.startsWith(join("site", "lib") + sep));
  const other = changed.filter(f => !lib.includes(f));
  const total = added.length + changed.length + links.length + (pkgChanged ? 1 : 0) + (ignoreAdd.length ? 1 : 0);
  if (!total) return console.log(`${target} is up to date with this repo.`);

  console.log(`${o.write ? "Updating" : "Would update"} ${target}:`);
  if (added.length) console.log(`  ${added.length} new file(s), for example ${added.slice(0, 4).join(", ")}`);
  if (lib.length) console.log(`  ${lib.length} changed file(s) in site/lib/:\n${lib.map(f => `    ${f}`).join("\n")}`);
  if (other.length) console.log(`  ${other.length} changed file(s) elsewhere: ${other.join(", ")}`);
  if (pkgChanged) console.log("  package.json: the scripts it lacks and this repo's devDependencies; everything else stays");
  for (const [name] of own) console.log(`  package.json: "${name}" stays as you wrote it. This repo has one too: ${ours.scripts[name]}`);
  if (ignoreAdd.length) console.log(`  .gitignore: adds ${ignoreAdd.join(", ")}`);
  if (links.length) console.log(`  new link(s): ${links.join(", ")}`);
  const docs = await docsBase();
  if (docs) console.log(`\nWhat is new, version by version, with films of the bigger changes: ${docs}changes/README.md`);

  if (!o.write) {
    console.log(`\nNothing changed. Changed files are replaced, so copy out any edits you made to them in this deck.
Then run: npm run upgrade -- ${positionals[0]} --write`);
    return;
  }

  for (const rel of [...added, ...changed]) {
    await mkdir(dirname(join(target, rel)), { recursive: true });
    await cp(join(fresh, rel), join(target, rel));
  }
  if (pkgChanged) await writeFile(pkgPath, JSON.stringify(nextPkg, null, 2) + "\n");
  if (ignoreAdd.length) await writeFile(ignorePath, ignore + (ignore && !ignore.endsWith("\n") ? "\n" : "") + ignoreAdd.join("\n") + "\n");
  for (const l of links) {
    await mkdir(dirname(join(target, l)), { recursive: true });
    await symlink(l === "CLAUDE.md" ? "AGENTS.md" : "../skills", join(target, l));
  }
  console.log(`\nDone. In ${target}, run npm install if the devDependencies changed, then npm run qa.`);
}

const fresh = await mkdtemp(join(tmpdir(), "deck-upgrade-"));
try { await upgrade(fresh); } finally { await rm(fresh, { recursive: true, force: true }); }
