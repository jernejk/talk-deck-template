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

test("Terminal's cursor follows the title's last word, also when the payoff wraps", async t => {
  const p = await openDeck(t, "chromium", "", { path: "/examples/catalog/index.html?theme=terminal", viewport: { width: 390, height: 844 } });
  const wrong = await p.evaluate(() => [...document.querySelectorAll("section.slide")].filter(slide => {
    const title = slide.querySelector(".title");
    if (!title) return false;
    Deck.goTo(slide);
    const cursors = [title, ...title.querySelectorAll("*")].filter(el => {
      const after = getComputedStyle(el, "::after");
      return after.content !== "none" && after.display !== "none";
    });
    let last = title;
    while (last.lastElementChild && !last.lastElementChild.nextSibling?.data?.trim()) last = last.lastElementChild;
    // A box of its own between the word and the cursor would hold the cursor at its edge.
    for (; last !== cursors[0] && last !== title; last = last.parentElement) if (getComputedStyle(last).display !== "inline") return true;
    return cursors.length !== 1 || last !== cursors[0];
  }).map(s => s.id));
  assert.deepEqual(wrong, []);
});

test("Blueprint's grid covers every slide", async t => {
  const p = await openDeck(t, "chromium", "", { path: "/examples/catalog/index.html?theme=blueprint" });
  assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll("section.slide")].filter(s => getComputedStyle(s, "::after").maskImage !== "none").map(s => s.id)), []);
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

test("on a phone the arrow of a flow points down, in the gap between its two cards", async t => {
  const p = await openDeck(t, "chromium", "#prompt", { path: "/examples/catalog/index.html", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const [card, arrow, next] = await p.locator("#prompt .flow > *").evaluateAll(els => els.map(el => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, middle: r.left + r.width / 2 }; }));
  assert.ok(card.bottom <= arrow.top && arrow.bottom <= next.top, JSON.stringify([card, arrow, next]));
  assert.ok(Math.abs(arrow.middle - card.middle) < 2, "in the middle");
});
