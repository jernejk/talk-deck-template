// A slide at rest should cost nothing. A loop runs on the compositor for free, unless a second animation on the same element
// has a hold on the same property, as an entrance with fill-mode both does: then every frame of an idle slide is style work.
import test from "node:test";
import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { openDeck } from "./deck-page.mjs";

const clashes = ids => {
  const props = a => new Set(a.effect.getKeyframes().flatMap(k => Object.keys(k)).filter(p => !["offset", "computedOffset", "easing", "composite"].includes(p)));
  const found = [];
  for (const id of ids) {
    const slide = document.getElementById(id);
    Deck.goTo(slide);
    const byTarget = new Map();
    for (const a of slide.getAnimations({ subtree: true })) {
      const key = a.effect.target, pseudo = a.effect.pseudoElement || "";
      const list = byTarget.get(key)?.[pseudo] || [];
      list.push(a);
      byTarget.set(key, { ...byTarget.get(key), [pseudo]: list });
    }
    for (const [el, lists] of byTarget) for (const list of Object.values(lists)) {
      for (const loop of list.filter(a => a.effect.getTiming().iterations === Infinity)) {
        for (const other of list) {
          if (other === loop) continue;
          const shared = [...props(loop)].filter(p => props(other).has(p));
          if (shared.length) found.push(`#${id} .${el.className}: ${loop.animationName} and ${other.animationName} both animate ${shared.join(", ")}`);
        }
      }
    }
  }
  return [...new Set(found)];
};

const themes = (await readdir(new URL("../../templates/", import.meta.url), { withFileTypes: true })).filter(d => d.isDirectory()).map(d => d.name);

test("no loop shares a property with another animation on its element, in any template", async t => {
  const found = [];
  for (const theme of themes) {
    const p = await openDeck(t, "chromium", "", { path: `/examples/catalog/index.html?theme=${theme}`, reducedMotion: "no-preference" });
    // Every pattern once; the other templates restyle the mascots, so those slides in each.
    const ids = theme === "community" ? await p.evaluate(() => [...document.querySelectorAll("section.slide")].map(s => s.id)) : ["cover", "pets", "close"];
    found.push(...(await p.evaluate(clashes, ids)).map(x => `${theme} ${x}`));
  }
  assert.deepEqual(found, []);
});

// Every slide with its steps shown and its entrance over: what is there and can't be seen. Sparks come and go.
const unseen = () => Deck.slides().flatMap(slide => {
  Deck.goTo(slide, { stepMode: "end" });
  slide.getAnimations({ subtree: true }).forEach(a => { if (a.effect.getComputedTiming().endTime !== Infinity) a.finish(); });
  return [...slide.querySelectorAll("*")].flatMap((el, i) =>
    el.checkVisibility() && getComputedStyle(el).opacity < .05 && !el.closest(".sparks") ? [`#${slide.id} ${i} .${el.getAttribute("class")}`] : []);
});

test("an entrance ends with everything the slide shows without motion, in any template", async t => {
  const lost = [];
  for (const theme of themes) {
    const open = reducedMotion => openDeck(t, "chromium", "", { path: `/examples/catalog/index.html?theme=${theme}`, reducedMotion });
    const [moving, still] = await Promise.all([open("no-preference"), open("reduce")]);
    const without = new Set(await still.evaluate(unseen));
    lost.push(...(await moving.evaluate(unseen)).filter(x => !without.has(x)).map(x => `${theme} ${x}`));
  }
  assert.deepEqual(lost, []);
});
