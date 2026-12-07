import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { REPO } from "../lib.mjs";
import { guideProblems, lintCatalog } from "../guide-check.mjs";

const drawn = ["mock", "composer", "memo", "cli", "threads", "scene"];
const checks = ["clock-order", "scene-poster"];

function docs(over = {}) {
  return {
    readme: [
      "any of 68 slide patterns",
      "### Patterns for each part of a talk",
      "| How it works | `pipeline` |",
      "### Agenda",
      "### Content lint",
      "| Check | Warns when |",
      "| `clock-order` | clocks |",
      "| `drawn-disclosure` | A slide has a `.mock`, `.composer`, `.memo`, `.cli` or `.threads` |",
      "## Layout"
    ].join("\n"),
    agents: "- Drawn illustrations (`.mock`, `.composer`, `.memo`, `.cli`, `.threads`) are fine.",
    mediaSkill: "`.mock`, `.composer`, `.memo`, `.cli` and `.threads` are drawn.",
    checkSkill: "The check ids are `clock-order`.",
    skillBodies: [["skills/deck-check/SKILL.md", "it has `qa`, `perf`, `lint`, `inline` and `route`"]],
    patternNames: ["pipeline", "scene"],
    checks,
    drawn,
    ...over
  };
}

test("a stale pattern count, a missing pattern, a missing lint row and a partial drawn list are each named", () => {
  const problems = guideProblems(docs());
  assert.ok(problems.some(p => p.includes('says "68 slide patterns"') && p.includes("has 2")));
  assert.ok(problems.some(p => p.includes("no `scene`")));
  assert.ok(problems.some(p => p.includes("no row for `scene-poster`")));
  assert.ok(problems.some(p => p.startsWith("README.md drawn-disclosure row omits .scene")));
  assert.ok(problems.some(p => p.startsWith("AGENTS.md drawn-illustration rule omits .scene")));
  assert.ok(problems.some(p => p.startsWith("skills/deck-media/SKILL.md omits .scene")));
  assert.ok(problems.some(p => p.includes("not `scene-poster`")));
  assert.ok(problems.some(p => p.includes("skills/deck-check/SKILL.md says a standalone deck has `qa`")));
});

test("the shipped README, AGENTS.md and skills match the pattern list and the linter", async () => {
  const catalog = lintCatalog(await readFile(join(REPO, "tools/lint.mjs"), "utf8"));
  assert.ok(catalog.checks.includes("scene-poster"));
  assert.ok(catalog.drawn.includes("scene"));
  const index = JSON.parse(await readFile(join(REPO, "slides/index.json"), "utf8"));
  const skillBodies = [];
  const { readdir } = await import("node:fs/promises");
  for (const dir of await readdir(join(REPO, "skills"))) {
    const file = join(REPO, "skills", dir, "SKILL.md");
    try { skillBodies.push([`skills/${dir}/SKILL.md`, await readFile(file, "utf8")]); } catch { /* not a skill folder */ }
  }
  const problems = guideProblems({
    readme: await readFile(join(REPO, "README.md"), "utf8"),
    agents: await readFile(join(REPO, "AGENTS.md"), "utf8"),
    mediaSkill: await readFile(join(REPO, "skills/deck-media/SKILL.md"), "utf8"),
    checkSkill: await readFile(join(REPO, "skills/deck-check/SKILL.md"), "utf8"),
    skillBodies,
    patternNames: index.map(p => p.name),
    checks: catalog.checks,
    drawn: catalog.drawn
  });
  assert.deepEqual(problems, []);
});
