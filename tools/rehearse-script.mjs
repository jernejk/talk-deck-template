import { markdownRow, slideSections } from "./lib.mjs";
import { attributes, htmlTags, selectSlides } from "./qa-scope.mjs";

const clean = text => text.replace(/[\s\u00a0]+/g, " ").trim();
const clockPattern = /^(\d+):([0-5]\d)\s*[–—-]\s*(\d+):([0-5]\d)\.?\s*/;
const namedEntities = { amp: "&", apos: "'", quot: '"', lt: "<", gt: ">", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", times: "×", rarr: "→" };
const classes = attrs => (attrs.get("class") || "").split(/\s+/);

function decode(text) {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, name) => {
    if (!name.startsWith("#")) return Object.hasOwn(namedEntities, name) ? namedEntities[name] : entity;
    const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "�";
  });
}

function plain(html) {
  return decode(html.replace(/<!--[\s\S]*?(?:-->|$)/g, ""));
}

function noteLines(html, tags) {
  const start = tags.findIndex(t => !t.inert && t.name === "aside" && !t.closing && classes(attributes(t.tag)).includes("notes"));
  if (start === -1) return [];
  const lines = [];
  let cursor = tags[start].end;
  let kind = "", text = "";
  const flush = () => {
    if (clean(text)) lines.push({ text: clean(text), kind });
    kind = "";
    text = "";
  };
  for (let i = start + 1; i < tags.length; i++) {
    const tag = tags[i];
    text += plain(html.slice(cursor, tag.start));
    cursor = tag.end;
    if (tag.name === "aside" && tag.closing) break;
    const attrs = classes(attributes(tag.tag));
    if (!tag.closing && (["details", "template", "script", "style"].includes(tag.name) || (tag.name === "p" && attrs.includes("src")))) {
      if (tag.name === "p") flush();
      if (["script", "style"].includes(tag.name)) {
        cursor = html.indexOf(">", tag.contentEnd) + 1 || html.length;
        continue;
      }
      let depth = 1;
      while (i + 1 < tags.length && depth) {
        const next = tags[++i];
        if (tag.name === "p" && (next.name === "aside" || (next.name === "p" && !next.closing))) {
          cursor = next.start;
          i--;
          break;
        }
        cursor = next.end;
        if (next.name === tag.name) depth += next.closing ? -1 : 1;
      }
    } else if (tag.name === "p" || tag.name === "br") {
      const previous = kind;
      flush();
      if (tag.name === "br") kind = previous;
      else if (!tag.closing) kind = ["live", "audience", "room"].find(name => attrs.includes(name)) || "";
    } else if (["b", "strong"].includes(tag.name) && !tag.closing && tags[i + 1]?.closing && tags[i + 1].name === tag.name) {
      const marker = /^\((\d+)\)$/.exec(clean(plain(html.slice(cursor, tags[i + 1].start))));
      if (marker) {
        text += `⟦${marker[1]}⟧`;
        cursor = tags[++i].end;
      }
    }
  }
  flush();
  return lines;
}

function spokenItems(text, kind, warn) {
  const audience = /^(?:room moment|audience(?: moment)?|poll|q\s*&\s*a)(?:\s*\([^)]*\))?\s*(?::\s*|$)/i;
  const isAudience = kind === "audience" || kind === "room" || audience.test(text);
  const items = [];
  const say = value => {
    const line = clean(value);
    if (line && wordCount(line)) items.push({ text: line });
  };
  const hold = (pause, cue) => {
    if (pause > 0) items.push({ pause, cue });
  };
  if (kind === "live") {
    const seconds = /(?:(?:cap|wait|hold)[^.]*?)(\d+(?:\.\d+)?)\s*(?:s\b|seconds?\b)/i.exec(text);
    hold(Number(seconds?.[1] ?? 5), "Live cue");
    return items;
  }
  text = text.replace(audience, "");
  const cues = /(\{(?:pause|hold)\s+(\d+(?:\.\d+)?)\}|\[([^\]]*)\])/gi;
  let cursor = 0;
  let hasExplicitPause = false;
  const read = value => {
    const parts = value.split(/“([^”]+)”/g);
    const directions = parts.filter((_, i) => i % 2 === 0);
    const silent = /\bsay nothing\b|\bin silence\b|\bsilently\b|\blet (?:it|the animation) (?:run|play)\b/i;
    const silentDirection = /^\s*(?:say nothing\b|let (?:it|the animation) (?:run|play)\b)/i;
    const pause = /(?:^|[.!?])\s*pause[.!]?\s*$/i;
    const shortDirection = /^\s*(?:pause|hold|wait|point|click|show|reveal|advance|ask|say|read|discuss|look|let)\b[^.!?]*[.!?]?\s*$/i;
    if (parts.length > 1 && directions.every(direction =>
      !wordCount(direction) || silentDirection.test(direction) || (wordCount(direction) <= 8 && shortDirection.test(direction)))) {
      const dropped = directions.reduce((total, direction) => total + wordCount(direction), 0);
      if (dropped) warn(`Dropped ${dropped} stage-direction word(s) outside the quotes. Use square brackets to mark silent directions explicitly.`);
      for (const [i, part] of parts.entries()) {
        if (i % 2) say(part);
        else if (silent.test(part)) hold(8, "Animation hold");
        else if (!isAudience && pause.test(part)) hold(2, "Pause");
      }
    } else if (parts.length === 1 && silentDirection.test(value)) {
      hold(8, "Animation hold");
    } else {
      say(value.replace(isAudience ? pause : /$^/, ""));
    }
  };
  for (const match of text.matchAll(cues)) {
    read(text.slice(cursor, match.index));
    const bracket = /^(?:pause|hold|wait)(?:\s+(\d+(?:\.\d+)?)\s*(?:s|seconds?)?)?\.?$/i.exec(match[3]?.trim() ?? "");
    if (match[2] || bracket) {
      hold(Number(match[2] ?? bracket[1] ?? (isAudience ? 6 : 2)), isAudience ? "Audience response" : "Pause");
      hasExplicitPause = true;
    }
    cursor = match.index + match[0].length;
  }
  read(text.slice(cursor));
  if (isAudience && !hasExplicitPause) hold(6, "Audience response");
  return items;
}

export const wordCount = text => (text.match(/[\p{L}\p{N}\p{M}]+(?:[’'\-][\p{L}\p{N}\p{M}]+)*/gu) || []).length;
export const readSeconds = (text, wpm) => wordCount(text) * 60 / wpm;
export const textCharacters = text => [...text].length;

export function scriptFromHtml(html, runtimeSteps) {
  const warnings = [];
  const slides = slideSections(html).filter(slide => !slide.hidden).map(slide => {
    const source = html.slice(slide.start, slide.end);
    const tags = [...htmlTags(source, { strict: false })];
    const attrs = attributes(slide.tag);
    const reveals = tags.slice(1).filter(t => !t.closing && !t.inert).map(t => attributes(t.tag)).filter(a => a.has("data-step"));
    const names = reveals.map(a => decode(a.get("data-step")));
    const groups = names.filter(name => !name).length + new Set(names.filter(Boolean)).size;
    const id = decode(slide.id);
    const count = runtimeSteps && Object.hasOwn(runtimeSteps, id) ? runtimeSteps[id] : groups;
    const steps = Array.from({ length: count + 1 }, () => []);
    const markedSteps = new Set();
    const lines = noteLines(source, tags);
    let planned = null, step = 0;
    for (const line of lines) {
      const clock = !planned && clockPattern.exec(line.text);
      if (clock) {
        const start = Number(clock[1]) * 60 + Number(clock[2]);
        const end = Number(clock[3]) * 60 + Number(clock[4]);
        if (end > start) planned = { start, end };
        else warnings.push(`${slide.id}: planned clock must end after it starts.`);
      }
      const parts = line.text.slice(clock ? clock[0].length : 0).split(/⟦(\d+)⟧/);
      for (let i = 0; i < parts.length; i += 2) {
        if (i) {
          const marker = Number(parts[i - 1]);
          if (marker < step || marker > count) {
            throw new Error(`${slide.id}: note cue (${marker}) is out of order or outside steps 0–${count}.`);
          }
          step = marker;
          markedSteps.add(step);
        }
        if (parts[i].trim()) {
          steps[step].push(...spokenItems(parts[i], line.kind, message => warnings.push(`${slide.id}: step ${step}. ${message}`)));
        }
      }
    }
    if (!steps.some(items => items.some(item => item.text))) warnings.push(`${slide.id}: no spoken notes.`);
    const uncued = steps.flatMap((items, i) => items.length || markedSteps.has(i) ? [] : [i]);
    if (uncued.length && count) warnings.push(`${slide.id}: no note cue for step(s) ${uncued.join(", ")}.`);
    return { id, title: decode(attrs.get("data-title") || slide.id), planned, steps };
  });
  if (!slides.length) throw new Error("The deck has no main slides.");
  selectSlides(slides.map(slide => slide.id));
  return { slides, warnings };
}

export function makeTimeline({ slides, warnings }, wpm, clips = new Map()) {
  const frames = [], captions = [], audio = [];
  const timelineWarnings = [...warnings];
  let end = 0;
  const rows = slides.map(slide => {
    const start = end;
    let words = 0;
    for (const [step, items] of slide.steps.entries()) {
      frames.push({ id: slide.id, step, start: end });
      if (!items.length) end += 0.5;
      for (const item of items) {
        const clip = clips.get(item.text);
        const expected = item.text ? readSeconds(item.text, wpm) : 0;
        const duration = item.text ? clip?.duration ?? Math.max(0.001, expected) : item.pause;
        if (clip) {
          audio.push({ clip, start: end });
          if (duration < expected * 0.5 || duration > expected * 1.8) {
            timelineWarnings.push(`${slide.id}: step ${step} narration lasts ${duration.toFixed(2)} s (estimated read ${expected.toFixed(2)} s). Listen to check the clip against the script.`);
          }
        }
        if (item.text) words += wordCount(item.text);
        captions.push({ start: end, end: end + duration, text: item.text || `[${item.cue}]` });
        end += duration;
      }
    }
    const duration = end - start;
    const planned = slide.planned ? slide.planned.end - slide.planned.start : null;
    const over = planned === null ? null : (duration - planned) / planned;
    return { id: slide.id, title: slide.title, clock: slide.planned, start, duration, planned, over, flagged: over > 0.3 + 1e-9, words };
  });
  const totalPlanned = rows.every(row => row.clock) ? Math.max(...rows.map(row => row.clock.end)) : null;
  return { rows, frames, captions, audio, end, totalPlanned, warnings: timelineWarnings };
}

function timestamp(seconds, separator = ".") {
  const ms = Math.round(seconds * 1000);
  return [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60]
    .map(n => String(n).padStart(2, "0")).join(":") + separator + String(ms % 1000).padStart(3, "0");
}

const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

export function timingMarkdown(timeline, mode, wpm) {
  const { rows, end, totalPlanned, warnings } = timeline;
  const basis = mode === "estimated" ? `Timed read at ${wpm} words per minute` : "Measured narration";
  const lines = ["# Rehearsal timing", "", `${basis}, including pauses. Total **${end.toFixed(2)} s** across ${rows.length} slides.`, "",
    "| # | Slide | Planned clock | Planned | Rehearsal start | Rehearsal duration | Difference |", "|---|---|---|---:|---:|---:|---:|"];
  for (const [i, row] of rows.entries()) {
    const range = row.clock ? `${clock(row.clock.start)}–${clock(row.clock.end)}` : "—";
    const delta = row.over === null ? "—" : `${row.over > 0 ? "+" : ""}${(row.over * 100).toFixed(1)}%`;
    lines.push(markdownRow([i + 1, row.title, range, row.planned === null ? "—" : `${row.planned} s`, timestamp(row.start),
      `${row.duration.toFixed(2)} s`, row.flagged ? `**${delta} · over**` : delta]));
  }
  const difference = totalPlanned === null ? "—" : `${end >= totalPlanned ? "+" : ""}${(end - totalPlanned).toFixed(2)} s`;
  lines.push(markdownRow(["", "**Total**", "", totalPlanned === null ? "—" : `${totalPlanned} s`, "", `**${end.toFixed(2)} s**`, difference]), "");
  if (warnings.length) lines.push("## Notes to check", "", ...warnings.map(warning => `- ${warning}`), "");
  return lines.join("\n");
}

export function scriptMarkdown({ slides }) {
  const lines = ["# Spoken rehearsal script", "", "Step 0 opens the slide. Each subsequent step follows a reveal.", ""];
  for (const [index, slide] of slides.entries()) {
    lines.push(`## ${index + 1}. ${slide.title}`, "");
    for (const [step, items] of slide.steps.entries()) {
      const text = items.map(item => item.text || `[${item.cue}, ${item.pause} s]`).join(" ");
      lines.push(`- **Step ${step}** ${text || "[Silent]"}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

export function subtitles(captions, vtt = false) {
  const separator = vtt ? "." : ",";
  const blocks = captions.map(({ start, end, text }, i) => {
    const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return `${i + 1}\n${timestamp(start, separator)} --> ${timestamp(end, separator)}\n${escaped}\n\n`;
  });
  return (vtt ? "WEBVTT\n\n" : "") + blocks.join("");
}
