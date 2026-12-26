// changes/: every version has its page and its place in the list, and its films stay small, because Git keeps them for ever.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "changes");
const FILM = 4e6, POSTER = 150e3, VERSION = 10e6;
// Copies made with degit or Download ZIP come without the folder (.gitattributes), and anybody may delete it.
const options = { skip: !existsSync(ROOT) && "this copy has no changes/" };
const entries = () => readdirSync(ROOT).filter(f => f !== "README.md" && !f.startsWith("."));
const read = path => readFileSync(join(ROOT, path), "utf8");

test("changes: every version is in the list, newest first", options, () => {
  const names = entries(), list = read("README.md");
  for (const name of names) assert.match(name, /^\d{4}-\d{2}-\d{2}-[a-z0-9]+(-[a-z0-9]+)*(\.md)?$/, `${name}: call it <date>-<name>, a folder or an .md file`);
  const listed = [...new Set([...list.matchAll(/\]\((\d{4}-\d{2}-\d{2}-[^)/#]+?)(?:\/README)?(\.md)[)#]/g)].map(m => m[0].includes("/README.md") ? m[1] : m[1] + m[2]))];
  assert.deepEqual([...listed].sort(), [...names].sort(), "changes/README.md links the page of every version, and only versions that exist");
  const dates = listed.map(name => name.slice(0, 10));
  assert.deepEqual(dates, [...dates].sort().reverse(), "the newest version comes first in changes/README.md");
});

test("changes: a folder has a page, a film and a poster, and none of them is heavy", options, () => {
  for (const name of entries().filter(n => statSync(join(ROOT, n)).isDirectory())) {
    const files = readdirSync(join(ROOT, name), { recursive: true }), size = file => statSync(join(ROOT, name, file)).size;
    assert(files.includes("README.md"), `${name} needs a README.md`);
    const page = read(join(name, "README.md")), films = files.filter(f => f.endsWith(".mp4"));
    assert(films.length, `${name} has no film: a change without one is changes/${name}.md`);
    for (const film of films) {
      const poster = film.replace(/\.mp4$/, ".jpg");
      assert(size(film) <= FILM, `${name}/${film} is ${(size(film) / 1e6).toFixed(1)} MB, and ${FILM / 1e6} MB is the limit`);
      assert(files.includes(poster) && size(poster) <= POSTER, `${name}/${film} needs a poster ${poster} of ${POSTER / 1e3} kB or less`);
      assert(page.includes(`](${film})`), `${name}/README.md doesn't link ${film}`);
    }
    const all = files.reduce((sum, file) => sum + size(file), 0);
    assert(all <= VERSION, `${name} is ${(all / 1e6).toFixed(1)} MB, and ${VERSION / 1e6} MB is the limit`);
  }
});

test("changes: every link to a file goes somewhere", options, () => {
  const pages = ["README.md", ...entries().map(n => n.endsWith(".md") ? n : join(n, "README.md"))];
  for (const page of pages) for (const [, to] of read(page).replace(/```[\s\S]*?```/g, "").matchAll(/\]\((?!https?:|#|mailto:)([^)#]+)/g)) {
    assert(existsSync(join(ROOT, dirname(page), to)), `changes/${page} links ${to}, which isn't there`);
  }
});
