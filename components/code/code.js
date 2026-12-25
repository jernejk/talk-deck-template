/* How long the longest line is and how many there are, so a stylesheet can size a listing to fill its card (.walk, and
   every card in a deck with "text": "room"). Counted once: the size itself follows the card's width in CSS. */
Deck.use({
  name: "code",
  init(slide) {
    slide.querySelectorAll(".code ol").forEach(list => {
      const tab = list.textContent.includes("\t") ? " ".repeat(parseFloat(getComputedStyle(list).tabSize) || 8) : "";
      const lines = [...list.children].map(li => li.textContent.replaceAll("\t", tab).length);
      list.style.setProperty("--cols", Math.max(24, ...lines));
      list.style.setProperty("--lines", lines.length);
    });
  }
});
