/* Options → Light code. The theme itself is set on <html> by core/theme.js (?code=, the saved choice, the "codeTheme"
   config key); this adds the switch, only on a deck that has a code card, and remembers the choice for this deck on this device. */
if (window.Deck?.control && window.DeckCodeTheme && document.querySelector(".code, .diff")) {
  Deck.control({
    label: "Light code",
    pressed: DeckCodeTheme.get() === "light",
    action: btn => btn.setAttribute("aria-pressed", String(DeckCodeTheme.set(DeckCodeTheme.get() === "light" ? "dark" : "light") === "light"))
  });
}
