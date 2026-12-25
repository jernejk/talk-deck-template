import test from "node:test";
import assert from "node:assert/strict";
import { openDeck } from "./deck-page.mjs";

test("Terminal's cursor never pushes a title onto another line", async t => {
  for (const [width, height] of [[1920, 1080], [1280, 720], [390, 844]]) {
    const p = await openDeck(t, "chromium", "", { path: "/examples/catalog/index.html?theme=terminal", viewport: { width, height } });
    const taller = await p.evaluate(() => {
      const plain = Object.assign(document.createElement("style"), { textContent: ".title::after,.title *::after{content:none!important}" });
      return [...document.querySelectorAll("section.slide")].filter(slide => {
        const title = slide.querySelector(".title");
        if (!title) return false;
        Deck.goTo(slide);
        const withCursor = title.offsetHeight;
        document.head.append(plain);
        const without = title.offsetHeight;
        plain.remove();
        return withCursor > without + 1;
      }).map(s => s.id);
    });
    assert.deepEqual(taller, [], `${width}x${height}`);
  }
});
