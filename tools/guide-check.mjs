// Hand-copied inventories drift: the README pattern count and table, the content-lint
// table, the drawn-class sentences, and the standalone-command sentence in the skills.
// tools/lint.mjs is the source for check ids and drawn classes. npm run build fails
// with the edit that fixes each miss.

export function lintCatalog(source) {
  const checksBlock = source.match(/export const CHECKS = \{([\s\S]*?)\n\};/);
  const drawnBlock = source.match(/const DRAWN_CLASSES = \[([^\]]*)\]/);
  if (!checksBlock || !drawnBlock) throw new Error("tools/lint.mjs no longer has export const CHECKS or const DRAWN_CLASSES where tools/guide-check.mjs reads them. Keep those two lists, or teach guide-check.mjs the new shape.");
  const checks = [...checksBlock[1].matchAll(/"([\w-]+)"\s*:/g)].map(m => m[1]);
  const drawn = [...drawnBlock[1].matchAll(/"([^"]+)"/g)].map(m => m[1]);
  if (!checks.length || !drawn.length) throw new Error("tools/lint.mjs CHECKS or DRAWN_CLASSES parsed empty. guide-check.mjs could not read the lists.");
  return { checks, drawn };
}

const STALE_STANDALONE = "has `qa`, `perf`, `lint`, `inline` and `route`";

function namesDrawn(label, text, drawn, problems) {
  for (const cls of drawn) {
    if (!text.includes("." + cls)) problems.push(`${label} omits .${cls}. List every class in tools/lint.mjs DRAWN_CLASSES.`);
  }
}

export function guideProblems({ readme, agents, mediaSkill, checkSkill, skillBodies, patternNames, checks, drawn }) {
  const problems = [];
  const said = [...readme.matchAll(/(\d+) slide patterns/g)];
  const count = String(patternNames.length);
  if (!said.length) problems.push(`README.md has no "N slide patterns" count. Say "${count} slide patterns" (slides/index.json has ${count}).`);
  else if (said.some(m => m[1] !== count)) problems.push(`README.md says "${said.map(m => m[1]).join(", ")} slide patterns" but slides/index.json has ${count}. Change it to "${count} slide patterns".`);

  const table = readme.split("### Patterns for each part of a talk")[1]?.split("### Agenda")[0] ?? "";
  if (!table) problems.push("README.md is missing the heading \"### Patterns for each part of a talk\".");
  for (const name of patternNames) {
    if (!table.includes("`" + name + "`")) problems.push("README.md pattern table has no `" + name + "`. Add it under \"Patterns for each part of a talk\".");
  }

  const lintTable = readme.split("### Content lint")[1]?.split("\n## ")[0] ?? "";
  if (!lintTable.includes("| Check |")) problems.push("README.md is missing the \"### Content lint\" table.");
  for (const id of checks) {
    if (!lintTable.includes("| `" + id + "` |")) problems.push("README.md content-lint table has no row for `" + id + "`. Add one; tools/lint.mjs CHECKS is the list.");
  }
  const drawnRow = lintTable.split("\n").find(line => line.includes("`drawn-disclosure`")) ?? "";
  namesDrawn("README.md drawn-disclosure row", drawnRow, drawn, problems);

  const agentsBullet = agents.split("\n").find(line => line.includes(".mock") && line.includes(".composer")) ?? "";
  namesDrawn("AGENTS.md drawn-illustration rule", agentsBullet, drawn, problems);
  const mediaLine = mediaSkill.split("\n").find(line => line.includes(".mock") && line.includes(".composer")) ?? "";
  namesDrawn("skills/deck-media/SKILL.md", mediaLine, drawn, problems);

  if (checkSkill.includes("`clock-order`")) {
    for (const id of checks) {
      if (!checkSkill.includes("`" + id + "`")) problems.push("skills/deck-check/SKILL.md names some lint checks but not `" + id + "`. Name every tools/lint.mjs CHECKS id, or name none and point at the README content-lint table.");
    }
  }

  for (const [file, body] of skillBodies) {
    if (body.includes(STALE_STANDALONE)) problems.push(`${file} says a standalone deck ${STALE_STANDALONE}. That list went stale as tools were added. Point at the deck's package.json scripts instead.`);
  }
  return problems;
}
