{
  const params = new URLSearchParams(location.search);
  const name = params.get("theme");
  const pet = params.get("pet");
  if (/^[\w-]+$/.test(pet || "")) document.documentElement.dataset.pet = pet;
  const link = document.getElementById("theme");
  if (link && /^[\w-]+$/.test(name || "")) link.href = link.getAttribute("href").replace(/templates\/[\w-]+\//, `templates/${name}/`);

  // Code theme: ?code=light|dark, then the choice saved for this deck, then the config's "codeTheme", then dark.
  // Set on <html> here, before the first paint; deck.js applies the config default once it has read the config.
  const KEY = "deck-code:" + location.pathname;
  const pick = v => v === "light" || v === "dark" ? v : null;
  const resolve = (url, saved, config) => pick(url) || pick(saved) || pick(config) || "dark";
  const saved = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const configured = () => { try { return JSON.parse(document.getElementById("deck-config")?.textContent || "{}").codeTheme; } catch { return null; } };
  const root = document.documentElement;
  const apply = config => { root.dataset.codeTheme = resolve(new URLSearchParams(location.search).get("code"), saved(), config ?? configured()); return root.dataset.codeTheme; };
  // The only other address a choice may touch: this deck's own wrapper, the same document shown at a fixed resolution,
  // which loads the deck with framed=1 in an iframe and keeps its own copy of the query. A parent counts only if it is
  // that document (same origin and path) and is hosting a frame right now. Any other page that embeds the deck, even
  // another deck, is not ours to rewrite.
  const wrapper = () => {
    try {
      const parent = window.parent;
      if (parent === window || new URLSearchParams(location.search).get("framed") !== "1" || parent.Deck?.isHosting?.() !== true) return null;
      const here = new URL(location.href), there = new URL(parent.location.href);
      return here.origin === there.origin && here.pathname === there.pathname ? parent : null;
    } catch { return null; }
  };
  // A choice made in Options is saved and replaces ?code= in the deck's own address (and the wrapper's), so a reload keeps it.
  const set = theme => {
    const next = pick(theme) || "dark";
    root.dataset.codeTheme = next;
    let stored = false;
    try { localStorage.setItem(KEY, next); stored = true; } catch {}
    for (const w of [window, wrapper()]) {
      if (!w) continue;
      try {
        const u = new URL(w.location.href);
        if (stored && !u.searchParams.has("code")) continue;
        if (stored) u.searchParams.delete("code");
        else u.searchParams.set("code", next); // Keep the choice across reloads when storage is blocked.
        if (u.href !== w.location.href) w.history.replaceState(w.history.state, "", u);
      } catch {}
    }
    return next;
  };
  window.DeckCodeTheme = { resolve, apply, set, get: () => root.dataset.codeTheme || "dark" };
  apply();
}
