/**
 * Text normalisation helpers for data that arrives from Gmail.
 */

const NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  copy: "©",
  reg: "®",
  trade: "™",
  rupee: "₹",
  euro: "€",
  pound: "£",
};

/**
 * Decodes HTML entities in plain text in a single pass (so `&amp;lt;` becomes `&lt;`, never `<`).
 *
 * Gmail's `snippet` field is HTML-escaped (`you&#39;re`, `Terms &amp; Conditions`) even though the
 * rest of the application treats it as plain text, so it is decoded once at ingest.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function decodeHtmlEntities(value) {
  if (value === null || value === undefined) return "";
  const text = String(value);
  if (!text.includes("&")) return text;

  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,10});/gi, (match, entity) => {
    const lower = entity.toLowerCase();

    if (lower.startsWith("#x")) {
      return safeCodePoint(parseInt(lower.slice(2), 16), match);
    }
    if (lower.startsWith("#")) {
      return safeCodePoint(parseInt(lower.slice(1), 10), match);
    }
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, lower) ? NAMED_ENTITIES[lower] : match;
  });
}

function safeCodePoint(codePoint, fallback) {
  if (!Number.isInteger(codePoint) || codePoint < 0x20 || codePoint > 0x10ffff) return fallback;
  if (codePoint >= 0xd800 && codePoint <= 0xdfff) return fallback; // lone surrogate
  try {
    return String.fromCodePoint(codePoint);
  } catch {
    return fallback;
  }
}

export default { decodeHtmlEntities };
