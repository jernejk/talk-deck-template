import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { REPO } from "../lib.mjs";
import { hasSceneMarkup, sceneFigures } from "../qa-scenes.mjs";

// PR #25: the section regex stopped at the first </section>, and stills only
// noticed a scene when class="scene was the start of the attribute.
test("a nested section before the scene no longer hides the frame (PR #25)", () => {
  const html = `<section class="slide" id="trips">
    <section class="content"><p>Seven round trips.</p></section>
    <figure class="stage scene" data-timeout="4000">
      <iframe class="frame scene-frame" data-src="assets/scenes/x.html"></iframe>
    </figure>
  </section>`;
  assert.equal(hasSceneMarkup(html), true);
  assert.deepEqual(sceneFigures(html, "trips"), [{ src: "assets/scenes/x.html", timeout: 4000 }]);
});

test("a scene class in single quotes is still a scene (PR #25 stills prefilter)", () => {
  const html = `<section class="slide" id="one"><figure class='scene'><iframe class='scene-frame' data-src='assets/scenes/y.html'></iframe></figure></section>`;
  assert.equal(hasSceneMarkup(html), true);
  assert.deepEqual(sceneFigures(html, "one"), [{ src: "assets/scenes/y.html", timeout: 10000 }]);
});

test("scenery, and a scene inside a template, are not scenes", () => {
  const html = `<section class="slide" id="one">
    <template><figure class="scene"><iframe class="scene-frame" data-src="hidden.html"></iframe></figure></template>
    <figure class="scenery"></figure>
  </section>`;
  assert.equal(hasSceneMarkup(html), false);
  assert.deepEqual(sceneFigures(html, "one"), []);
});

test("the shipped scene pattern still yields its frame", async () => {
  const html = await readFile(join(REPO, "slides/scene.html"), "utf8");
  assert.deepEqual(sceneFigures(html, "scene"), [{ src: "assets/scenes/round-trips.html", timeout: 10000 }]);
});
