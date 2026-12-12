// Static resource syntax shared by the single-file exporter and offline preflight.
// HTML styles are raw text. In SVG and MathML the closing tag is a separate token.
export function styleEnd(tags, index) {
  const token = tags[index];
  if (token.contentEnd != null) return token.contentEnd;
  if (/\/>$/.test(token.tag)) return token.end;
  for (let i = index + 1; i < tags.length; i++) {
    const next = tags[i];
    if (next.closing && next.name === "style" && next.namespace === token.namespace) return next.start;
  }
}

// A quoted image-set option is itself a URL. Quotes inside url() and type()
// belong to those functions and keep their existing handling.
export function stringImageSet(text) {
  const sets = /\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|((?:-webkit-)?\bimage-set\s*\()/gi;
  const tokens = /\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|[()]/g;
  for (const set of text.matchAll(sets)) {
    if (!set[1]) continue;
    tokens.lastIndex = set.index + set[0].length;
    let depth = 1;
    for (let token; depth && (token = tokens.exec(text));) {
      const value = token[0];
      if (depth === 1 && /^["']/.test(value)) return true;
      if (value === "(") depth++;
      if (value === ")") depth--;
    }
  }
  return false;
}

export const cssComment = /\/\*(?:[^*]|\*(?!\/))*(?:\*\/|$)/.source;
const cssEscape = /\\(?:[0-9a-f]{1,6}(?:\r\n|[ \t\r\n\f])?|\r\n|[\s\S])/.source;
const cssString = /"(?:\\(?:\r\n|[\s\S])|[^"\\\r\n\f])*"|'(?:\\(?:\r\n|[\s\S])|[^'\\\r\n\f])*'/.source;
const cssName = "(?:" + /[-\w\u0080-\uffff]/.source + "|" + cssEscape + ")+";
// Consume each space or comment exactly once, even when an import has no source.
const cssTrivia = "(?:[ \\t\\r\\n\\f]|" + cssComment + ")*";

function unescapeCss(value) {
  return value.replace(/\\(?:([0-9a-f]{1,6})(?:\r\n|[ \t\r\n\f])?|(\r\n|[\s\S]))/gi, (_, hex, escaped) => {
    if (!hex) return /[\r\n\f]/.test(escaped) ? "" : escaped;
    const point = Number.parseInt(hex, 16);
    return point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff)
      ? String.fromCodePoint(point) : "\ufffd";
  });
}

export function* cssReferences(text, imports) {
  // Consume complete names, comments and strings before looking for another token.
  const tokens = new RegExp(cssComment + "|" + cssString + "|[@#]?" + cssName + "|[{}]", "gi");
  const urlArgs = new RegExp("\\(([ \\t\\r\\n\\f]*)(?:(" + cssString + ")" + cssTrivia +
    "|((?:" + cssEscape + "|" + /[^"'()\\ \t\r\n\f]/.source + ")*)[ \\t\\r\\n\\f]*)\\)", "iy");
  const importSource = new RegExp(cssTrivia + "(" + cssString + "|" + cssName + ")", "iy");
  const importTail = new RegExp("(?:" + cssComment + "|" + cssString + "|" + cssEscape +
    "|" + /[^;{}"'\\/]|\/(?!\*)/.source + ")*(?:;|$)", "iy");
  function urlAt(at) {
    urlArgs.lastIndex = at;
    const url = urlArgs.exec(text);
    if (!url) return null;
    const arg = url[2] ?? url[3], start = at + 1 + url[1].length;
    return { start, end: start + arg.length, next: urlArgs.lastIndex, ref: unescapeCss(url[2]?.slice(1, -1) ?? arg) };
  }
  let depth = 0;
  for (let token; (token = tokens.exec(text));) {
    const value = token[0];
    if (value === "{") { depth++; continue; }
    if (value === "}") { depth = Math.max(0, depth - 1); continue; }
    if (/^["']|^\/\*/.test(value)) continue;
    const name = unescapeCss(value).toLowerCase();
    if (imports && depth === 0 && name === "@import") {
      importSource.lastIndex = tokens.lastIndex;
      const source = importSource.exec(text);
      if (!source) continue;
      const [, specifier] = source, end = importSource.lastIndex;
      const url = /^["']/.test(specifier)
        ? { start: end - specifier.length, end, next: end, ref: unescapeCss(specifier.slice(1, -1)) }
        : unescapeCss(specifier).toLowerCase() === "url" ? urlAt(end) : null;
      if (!url) continue;
      importTail.lastIndex = url.next;
      const tail = importTail.exec(text);
      if (!tail) continue;
      tokens.lastIndex = importTail.lastIndex;
      yield { ...url, importTail: tail[0].replace(/;$/, "") };
    } else if (name === "url") {
      const url = urlAt(tokens.lastIndex);
      if (!url) continue;
      tokens.lastIndex = url.next;
      yield url;
    }
  }
}

// Decode resource syntax at the HTML boundary, leaving CSS file text literal.
const htmlEntities = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: "\u00a0",
  AMP: "&", QUOT: '"', LT: "<", GT: ">", colon: ":", sol: "/", period: ".", num: "#", semi: ";", equals: "=", Tab: "\t", NewLine: "\n" };
export function decodeAttribute(text, record = () => {}) {
  return text.replace(/&(?:#(x[0-9a-f]+|\d+);?|([a-z][a-z\d]*);)/gi, (entity, numeric, named, offset) => {
    let value;
    if (numeric) {
      const hex = /^x/i.test(numeric);
      const point = Number.parseInt(hex ? numeric.slice(1) : numeric, hex ? 16 : 10);
      value = point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff)
        ? String.fromCodePoint(point) : "\ufffd";
    } else if (Object.hasOwn(htmlEntities, named)) value = htmlEntities[named];
    else return entity;
    record(offset, entity.length, value.length);
    return value;
  });
}
