/* Options → Light code. The theme itself is set on <html> by core/theme.js (?code=, the saved choice, the "codeTheme"
   config key); this adds the switch for code cards and standalone highlighted blocks. */
function usesCodeTheme() {
  if (document.querySelector(".code, .diff")) return true;
  // Highlight runs later, so bare pre blocks may not have their hl-on class yet.
  return [...document.querySelectorAll("pre")].some(pre => {
    const lang = pre.closest("[data-lang]")?.dataset.lang;
    return lang == null ? pre.classList.contains("hl-on") : !/^(off|none)$/i.test(lang);
  });
}

if (window.Deck?.control && window.DeckCodeTheme && usesCodeTheme()) {
  Deck.control({
    label: "Light code",
    pressed: DeckCodeTheme.get() === "light",
    action: btn => btn.setAttribute("aria-pressed", String(DeckCodeTheme.set(DeckCodeTheme.get() === "light" ? "dark" : "light") === "light"))
  });
}
