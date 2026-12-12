// Read-only, Node-only check of the files a deck can carry into a room.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { REPO, deckIndex, exists, inside } from "./lib.mjs";
import { attributes, htmlTags, slideSections } from "./qa-scope.mjs";
import { cssReferences, decodeAttribute, stringImageSet, styleEnd } from "./resource-refs.mjs";

const USAGE = "Usage: npm run preflight -- <deck folder or HTML> [--json] [--baseline reviewed.json]";
const SCHEMA = "talk-deck-preflight/v1";
const digest = value => createHash("sha256").update(value).digest("hex");
const online = value => /^(?:https?:)?\/\//i.test(value);
const imageData = value => /^data:image\/[^,]+,.+/i.test(value);

function styles(text, issue, imports = true) {
  if (stringImageSet(text)) issue("unsupported", "Use url() in image-set() so every option can be checked.");
  return Array.from(cssReferences(text, imports), ({ ref, importTail }) => importTail === undefined
    ? { value: ref, label: "CSS url()" }
    : { value: ref, label: "@import", kind: "css" });
}

// Match fallbacks inside their own figure. An unrelated logo elsewhere on the
// slide must never qualify an embed for the optional, network-only live path.
function resources(html, slide, issue) {
  const refs = [], figures = [], demos = [], counts = new Map();
  // Reserve the local demo's position before checking either file. A broken
  // frame or poster must not move the following demo into its reviewed slot.
  function pair(kind, source, poster) {
    const number = (counts.get(kind) ?? 0) + 1;
    if (!online(source?.value)) counts.set(kind, number);
    if (source && poster?.value) source.pair = { kind, poster, number };
  }
  let video;
  let notes = false, live = false, fallback = false;
  const tags = [...htmlTags(html)];
  for (const [i, token] of tags.entries()) {
    const { name, closing, tag, inert } = token;
    if (inert) continue;
    if (closing) {
      if (name === "figure") figures.pop();
      if (name === "aside") notes = false;
      if (name === "video") {
        if (video && !video.source) issue("demo-path", "Set video[src] or video[data-src], or supply a local source[src] inside the video.");
        video = null;
      }
      continue;
    }
    const a = attributes(tag);
    const get = key => decodeAttribute(a.get(key) ?? "").trim();
    const classes = get("class").split(/\s+/);
    const has = cls => classes.includes(cls);
    const add = (key, kind) => {
      const ref = { value: get(key), label: `${name}[${key}]`, kind };
      refs.push(ref);
      return ref;
    };
    if (name === "aside" && has("notes")) notes = true;
    if (slide && name === "section" && has("slide")) {
      live = a.has("data-live");
      if (a.has("data-deck-interactive")) issue("slide-keys", "Move data-deck-interactive to the editor so the slide keeps its navigation keys.");
    }
    if (name === "figure") {
      const kind = slide && !notes && (has("embed") ? "embed" : has("scene") ? "scene" : a.has("data-youtube") ? "player" : null);
      const fig = { kind, capped: a.has("data-cap") };
      figures.push(fig);
      if (kind) demos.push(fig);
    }
    const fig = figures.at(-1);
    if (a.has("style")) refs.push(...styles(get("style"), issue, false));
    if (name === "style") {
      const end = styleEnd(tags, i);
      if (end === undefined) issue("unsupported", "Close the foreign <style> tag so its resources can be checked.");
      else refs.push(...styles(html.slice(token.end, end), issue));
    }
    if (name === "base" && a.has("href")) issue("unsupported", "Remove <base href> and use paths relative to each document.");
    if (get("srcset") || get("imagesrcset") || a.has("srcdoc")) issue("unsupported", `Use a single local file for <${name}> so preflight can check it.`);
    if (name === "script" && a.has("src")) add("src");
    if (name === "link" && /\b(?:stylesheet|icon|preload|modulepreload)\b/i.test(get("rel"))) add("href", /\bstylesheet\b/i.test(get("rel")) ? "css" : undefined);
    if (name === "a" && !notes && get("href") && !/^(?:#|\/\/|[a-z][\w+.-]*:)/i.test(get("href"))) add("href", "link");
    if (["image", "use"].includes(name) && (a.has("href") || a.has("xlink:href"))) add(a.has("href") ? "href" : "xlink:href");
    if (name === "object" && a.has("data")) add("data");
    if (["img", "audio", "video", "source", "track"].includes(name)) {
      const src = a.has("src") ? add("src") : null;
      const lazy = a.has("data-src") ? add("data-src") : null;
      if (name === "source" && video && src) video.source = true;
      const poster = name === "video" && a.has("poster") && add("poster");
      if (name === "video" && slide && !notes) {
        const source = src ?? lazy;
        video = { source: !!source };
        if (!poster) issue("missing-fallback", "Add a local poster to the video for a cold start.");
        else fallback = true;
        if (source) pair("video", source, poster);
      }
      if (name === "img" && !notes && !a.has("hidden")) {
        if (src?.value) fallback = true;
        if (fig?.kind && has(fig.kind === "embed" ? "embed-shot" : fig.kind + "-poster")) fig.poster = src;
      }
    }
    if (!notes && ["cli", "mock", "threads"].some(has)) fallback = true;
    if (fig?.kind === "embed" && has("embed-bar") && !a.has("hidden")) fig.bar = true;
    if (name === "iframe") {
      if (a.has("src") && get("src") !== "about:blank") {
        add("src", "html");
        if (fig?.kind && a.has("data-src")) issue("eager-demo", "Remove iframe[src] so the engine loads data-src only when the demo opens.");
      }
      const lazy = a.has("data-src") && add("data-src", "html");
      if (fig?.kind && has(fig.kind + "-frame")) fig.frame = lazy;
    }
  }
  if (live && !fallback && !demos.length) issue("missing-fallback", "Add a local screenshot or a disclosed drawn fallback to the live slide, outside its notes.");
  for (const { kind, capped, poster, frame, bar } of demos) {
    if (kind === "embed" && !bar) issue("embed-controls", "Add .embed-bar so the engine can install Go live and Back.");
    if (kind !== "player" && !frame) issue("demo-path", `Set iframe.${kind}-frame[data-src] to the demo page in this figure.`);
    if (kind === "embed" && poster === undefined && !live && !capped && !online(frame?.value)) continue; // In-slide try-it.
    if (!poster?.value) {
      const cls = kind === "embed" ? "embed-shot" : kind + "-poster";
      issue("missing-fallback", `Put a local img.${cls}[src] in this ${kind} figure.`);
    }
    if (kind !== "player") pair(kind, frame, poster);
  }
  return { refs, counts };
}

async function preflight(index, baseline) {
  const root = dirname(index), roots = [root];
  if (inside(root, join(REPO, "examples"))) roots.push(...["core", "components", "templates"].map(name => join(REPO, name)));
  const allowed = path => roots.some(dir => inside(path, dir));
  const label = path => relative(root, path).split(sep).join("/");
  const html = await readFile(index, "utf8");
  const slides = slideSections(html);
  if (!slides.length) throw new Error("No section.slide found in the selected HTML.");
  const problems = [], warnings = [], pairs = [], files = new Set(), hashes = new Map();
  const unmatched = new Set(baseline?.pairs);
  // Hash only paired demos and fallbacks. Stream recordings rather than buffering a whole clip.
  async function hashFile(path) {
    if (!hashes.has(path)) {
      const hash = createHash("sha256");
      for await (const chunk of createReadStream(path)) hash.update(chunk);
      hashes.set(path, hash.digest("hex"));
    }
    return hashes.get(path);
  }

  async function scan(text, slide) {
    const issue = (check, message, from = index, list = problems) => {
      const file = label(from);
      if (!list.some(p => p.slide === slide && p.file === file && p.check === check && p.message === message)) list.push({ slide, file, check, message });
    };
    async function visit(ref, from, seen, parents) {
      const { value, kind } = ref;
      const report = (check, detail) => issue(check, `${ref.label} ${detail}`, from);
      if (!value) return report("empty-path", "is empty. Supply a local file.");
      if (value.startsWith("#") && (ref.label === "CSS url()" || ref.label.startsWith("use["))) return;
      if (/^data:/i.test(value) && !kind) {
        if (["img[src]", "video[poster]"].includes(ref.label) && !imageData(value)) report("invalid-asset", "needs an image. Check the inline data or supply a local file.");
        return;
      }
      if (/^[?#]/.test(value)) return report("empty-path", "points back to this document. Supply a filename.");
      if (online(value)) {
        if (ref.pair?.kind === "embed") {
          issue("online-demo", "The live page needs a network. Rehearse returning to its local screenshot with Back.", from, warnings);
        } else report("online-asset", "needs a network. Bundle a local copy or use a lazy live embed with its own screenshot.");
        return;
      }
      let path, actual;
      const outside = () => report("nonportable-path", "must be relative and stay inside the deck. Copy the file into assets/.");
      try {
        if (/^(?:[a-z][\w+.-]*:|[\\/])/i.test(value)) return outside();
        const url = new URL(value, pathToFileURL(from));
        if (url.host || url.protocol !== "file:") return outside();
        path = fileURLToPath(url);
        if (!allowed(path)) return outside();
        actual = await realpath(path);
        if (!allowed(actual)) return outside();
        const info = await stat(actual);
        if (!info.isFile() || !info.size) return report("invalid-asset", `needs a non-empty file at ${label(path)}.`);
      } catch {
        return report("missing-asset", path ? `cannot open ${label(path)}. Restore it or correct the relative path.` : "has an invalid file URL. Check the path and escaping.");
      }
      if (parents.includes(actual) && kind === "html") return report("recursive-frame", `opens ${label(path)} recursively. Break the frame cycle.`);
      if (parents.includes(actual) && kind === "css") return; // CSS ignores circular imports.
      files.add(path);
      if (kind === "link") return; // A navigation target is not an input to the demo rendering.
      const key = (kind || "asset") + ":" + label(path);
      if (seen.has(key)) return path;
      seen.set(key, actual);
      if (kind === "html" || kind === "css") {
        const source = await readFile(actual, "utf8");
        const note = (check, message) => issue(check, message, path);
        const children = kind === "css" ? styles(source, note) : resources(source, null, note).refs;
        for (const child of children) await visit(child, path, seen, [...parents, actual]);
      }
      return path;
    }

    const { refs, counts } = resources(text, slide, issue);
    const shared = new Map(), skipped = new Map(), reviewed = baseline?.pairs.filter(p => p.slide === slide);
    for (const ref of refs) {
      const graph = ref.pair ? new Map() : shared;
      const file = await visit(ref, index, graph, [index]);
      if (!file || !ref.pair) continue;
      const { kind, poster, number: position } = ref.pair;
      const image = await visit(poster, index, shared, [index]);
      if (!image && !imageData(poster.value)) continue;
      const inputs = [ref.value];
      for (const [key, path] of graph) inputs.push(key, await hashFile(path));
      const source = digest(JSON.stringify(inputs)), fallback = image ? await hashFile(image) : digest(poster.value);
      let number = position + (skipped.get(kind) ?? 0);
      if (reviewed) {
        // If entire figures were removed there is no slot to reserve. Match
        // surviving pairs in order, leaving room for the remaining figures.
        const prior = reviewed.filter(p => p.kind === kind);
        const last = prior.length - (counts.get(kind) - position);
        if (last > number) {
          const candidates = prior.filter(p => p.number >= number && p.number <= last);
          const match = candidates.find(p => p.source === source && p.fallback === fallback) ??
            candidates.find(p => p.source === source) ?? candidates.find(p => p.fallback === fallback);
          if (match) {
            number = match.number;
            skipped.set(kind, number - position);
          }
        }
        const previous = prior.find(p => p.number === number);
        unmatched.delete(previous);
        if (!previous) issue("fallback-review", `Review the new ${kind} ${number} and its fallback before updating the baseline.`);
        else if (previous.source !== source && previous.fallback === fallback) {
          issue("fallback-review", `${label(file)} or its dependencies changed. Check the unchanged ${image ? label(image) : "inline fallback"} against the demo, then recapture or confirm it.`);
        }
      }
      pairs.push({ slide, kind, number, source, fallback });
    }
  }

  // Keep shared resources separate so failures in a slide are attributed to that slide alone.
  let shared = "", end = 0;
  for (const s of slides) {
    shared += html.slice(end, s.start);
    end = s.end;
    await scan(s.html, s.id);
  }
  await scan(shared + html.slice(end), null);
  for (const { slide, kind, number } of unmatched) {
    problems.push({ slide, file: label(index), check: "fallback-review",
      message: `The reviewed local ${kind} ${number} and its fallback are no longer paired. Check the demo path and fallback on this slide.` });
  }
  return { schema: SCHEMA, slides: slides.length, files: files.size, pairs, problems, warnings };
}

async function readBaseline(path) {
  let report;
  try { report = JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, "")); } catch {}
  if (report?.schema !== SCHEMA || !Array.isArray(report.problems) || report.problems.length || !Array.isArray(report.pairs) ||
      !report.pairs.every(p => p?.slide && p.kind && Number.isInteger(p.number) && [p.source, p.fallback].every(s => /^[a-f0-9]{64}$/.test(s)))) {
    throw new Error("Use a clean, reviewed preflight --json report for --baseline.");
  }
  return report;
}

try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    json: { type: "boolean" }, baseline: { type: "string" }, help: { type: "boolean", short: "h" }
  } });
  if (values.help) { console.log(USAGE); process.exit(0); }
  if (positionals.length > 1 || (!positionals.length && await exists(join(REPO, "examples")))) throw new Error(USAGE);
  const index = await realpath(await deckIndex(positionals[0] ?? REPO));
  const report = await preflight(index, values.baseline !== undefined ? await readBaseline(values.baseline) : null);
  if (values.json) console.log(JSON.stringify(report, null, 2));
  else {
    for (const [level, rows] of [["FAIL", report.problems], ["WARN", report.warnings]]) {
      for (const r of rows) console.log(`${level} ${r.slide ? "#" + r.slide : "deck"} ${r.file} [${r.check}] ${r.message}`);
    }
    console.log(`Preflight checked ${report.slides} slides, ${report.files} local files and ${report.pairs.length} demo/fallback pairs. ${report.problems.length} problems, ${report.warnings.length} warnings.`);
  }
  if (report.problems.length) process.exitCode = 1;
} catch (error) {
  if (error.code?.startsWith("ERR_PARSE_ARGS")) console.error(USAGE);
  else console.error(error.code ? "Preflight could not read the deck files. Check the input path and permissions." : error.message);
  process.exitCode = 1;
}
