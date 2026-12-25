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

test("on a phone the pet and the mascots stay off the text", async t => {
  const p = await openDeck(t, "chromium", "", { path: "/examples/catalog/index.html", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const covered = await p.evaluate(() => {
    const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    const range = document.createRange();
    return Deck.slides().flatMap(slide => {
      Deck.goTo(slide, { stepMode: "end" });
      const lines = [], walk = document.createTreeWalker(slide, NodeFilter.SHOW_TEXT);
      for (let node; (node = walk.nextNode());) {
        if (!node.data.trim() || !node.parentElement.checkVisibility()) continue;
        range.selectNodeContents(node);
        lines.push(...range.getClientRects());
      }
      return [...slide.querySelectorAll(".pet, .mascot")].filter(el => el.checkVisibility() && lines.some(line => hit(el.getBoundingClientRect(), line))).map(el => `${slide.id}: ${el.className}`);
    });
  });
  assert.deepEqual(covered, []);
  assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll(".about-pet, .close-pet")].map(el => getComputedStyle(el).display)), ["none", "none"], "hidden by their own rules, which come before .pet in components.css");
});
