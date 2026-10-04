/**
 * Injection-Safe MIME Construction Utilities (Phase 4.2 & Phase 3.8)
 *
 * Implements strict RFC 5322 and RFC 2047 MIME formatting with fail-closed
 * header sanitization. Strips CR/LF control characters from every header value
 * to mathematically eliminate SMTP header injection attacks.
 */

export const ALL_CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;

export const EMAIL_PATTERN =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

export const MESSAGE_ID_PATTERN = /^<[^<>\s@]+@[^<>\s@]+>$/;

/**
 * Normalizes and cleans untrusted header text: removes all control characters
 * (especially \r and \n to eliminate CRLF injection), collapses whitespace, and bounds length.
 *
 * @param {string|null|undefined} value
 * @param {string} [fallback=""]
 * @param {number} [maxLength=500]
 * @returns {string}
 */
export function cleanHeaderValue(value, fallback = "", maxLength = 500) {
  const text = String(value ?? "")
    .replace(ALL_CONTROL_CHARS, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
  return text || fallback;
}

/**
 * Extracts and strictly validates a single email address from a header value
 * (e.g. "Support <support@domain.com>" -> "support@domain.com").
 * Throws a permanent error if the address is missing, malformed, or contains multiple recipients.
 *
 * @param {string} rawAddress
 * @returns {string}
 */
export function parseSingleEmailAddress(rawAddress) {
  if (!rawAddress || typeof rawAddress !== "string") {
    throw new Error("Refusing to send: recipient is not a single valid email address.");
  }

  if (/[\r\n]/.test(rawAddress)) {
    throw new Error("Refusing to send: recipient is not a single valid email address.");
  }

  const sanitized = rawAddress.trim();

  // Match email within angle brackets if present
  const angleMatch = sanitized.match(/<([^>]+)>/);
  let candidate = angleMatch ? angleMatch[1].trim() : sanitized;

  // Clean trailing punctuation or brackets
  candidate = candidate.replace(/[>)\s]/g, "");

  if (candidate.length > 254 || !EMAIL_PATTERN.test(candidate)) {
    throw new Error(`Refusing to send: recipient '${candidate}' is not a single valid email address.`);
  }

  return candidate;
}

/**
 * Encodes text according to RFC 2047 if non-ASCII characters are present.
 *
 * @param {string} text
 * @returns {string}
 */
export function encodeRfc2047(text) {
  const safeText = cleanHeaderValue(text, "", 300);
  if (/^[\x20-\x7e]*$/.test(safeText)) {
    return safeText;
  }
  return `=?UTF-8?B?${Buffer.from(safeText, "utf8").toString("base64")}?=`;
}

/**
 * Validates and formats a Message-ID header value for In-Reply-To and References.
 * Ensures the value is wrapped in angle brackets <...> and contains no control characters.
 *
 * @param {string|null|undefined} messageId
 * @returns {string|null}
 */
export function formatMessageIdHeader(messageId) {
  if (!messageId) return null;
  const cleaned = cleanHeaderValue(messageId, "", 300).trim();
  if (!cleaned) return null;

  const bracketed = cleaned.startsWith("<") && cleaned.endsWith(">") ? cleaned : `<${cleaned}>`;

  // A real RFC 5322 Message-ID looks like <local@domain>. Anything else (e.g. Gmail's internal
  // message id, which has no "@") would produce a bogus threading header, so it is dropped instead.
  return MESSAGE_ID_PATTERN.test(bracketed) ? bracketed : null;
}

/**
 * Validates a whitespace-separated list of Message-IDs (the References header) and returns only the
 * well-formed ones joined by a single space, or null if none are valid. Bounded to the last 20 ids.
 *
 * @param {string|null|undefined} value
 * @returns {string|null}
 */
export function formatMessageIdList(value) {
  if (!value) return null;
  const ids = String(value)
    .replace(ALL_CONTROL_CHARS, " ")
    .split(/\s+/)
    .map((id) => formatMessageIdHeader(id))
    .filter(Boolean);
  return ids.length > 0 ? ids.slice(-20).join(" ") : null;
}

/**
 * Builds an RFC 5322 MIME message for a mailto unsubscribe.
 * Preserved for complete backwards-compatibility with Subphase 3.8.
 *
 * @param {{ recipient: string, subject?: string, body?: string }} mailto
 * @returns {string}
 */
export function buildUnsubscribeMime({ recipient, subject, body }) {
  const to = parseSingleEmailAddress(recipient);
  const safeSubject = cleanHeaderValue(subject, "Unsubscribe", 200);
  const encodedSubject = encodeRfc2047(safeSubject);
  const encodedBody = Buffer.from(cleanHeaderValue(body, "Unsubscribe", 1000), "utf8")
    .toString("base64")
    .replace(/(.{76})/g, "$1\r\n");

  return [
    "MIME-Version: 1.0",
    `To: ${to}`,
    `Subject: ${encodedSubject}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    encodedBody,
  ].join("\r\n");
}

/**
 * Constructs an injection-safe RFC 5322 MIME message for a Gmail reply draft.
 *
 * @param {Object} options
 * @param {string} options.to - Recipient email address
 * @param {string} options.subject - Email subject line
 * @param {string} options.body - Plain-text reply body
 * @param {string} [options.inReplyTo] - Original Message-ID header
 * @param {string} [options.references] - Original References header
 * @param {string} [options.from] - Sender address (optional)
 * @returns {string} RFC 5322 formatted MIME string
 */
export function buildReplyMime({ to, subject, body, inReplyTo = null, references = null, from = null }) {
  const safeTo = parseSingleEmailAddress(to);

  let safeSubject = cleanHeaderValue(subject, "Re: Email", 200);
  if (!safeSubject.toLowerCase().startsWith("re:")) {
    safeSubject = `Re: ${safeSubject}`;
  }
  const encodedSubject = encodeRfc2047(safeSubject);

  const headers = [
    "MIME-Version: 1.0",
    `To: ${safeTo}`,
  ];

  if (from) {
    const safeFrom = cleanHeaderValue(from, "", 200);
    if (safeFrom) {
      headers.push(`From: ${safeFrom}`);
    }
  }

  headers.push(`Subject: ${encodedSubject}`);

  const safeInReplyTo = formatMessageIdHeader(inReplyTo);
  if (safeInReplyTo) {
    headers.push(`In-Reply-To: ${safeInReplyTo}`);
  }

  const safeReferences = formatMessageIdList(references) || safeInReplyTo;
  if (safeReferences) {
    headers.push(`References: ${safeReferences}`);
  }

  headers.push(
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64"
  );

  // Clean body and encode as base64 with 76-character line wrapping
  const cleanedBody = String(body ?? "").replace(ALL_CONTROL_CHARS, (c) => (c === "\n" || c === "\r" || c === "\t" ? c : ""));
  const encodedBody = Buffer.from(cleanedBody, "utf8")
    .toString("base64")
    .replace(/(.{76})/g, "$1\r\n");

  return `${headers.join("\r\n")}\r\n\r\n${encodedBody}`;
}

/**
 * Builds a URL-safe Base64 encoded RFC 5322 MIME message suitable for
 * passing directly into Gmail's `users.drafts.create` API payload:
 * `{ message: { threadId, raw: buildGmailDraftRaw(...) } }`.
 *
 * @param {Object} options
 * @returns {string} Base64url encoded MIME
 */
export function buildGmailDraftRaw(options) {
  const mimeText = buildReplyMime(options);
  return Buffer.from(mimeText, "utf8").toString("base64url");
}

export default {
  ALL_CONTROL_CHARS,
  EMAIL_PATTERN,
  MESSAGE_ID_PATTERN,
  cleanHeaderValue,
  parseSingleEmailAddress,
  encodeRfc2047,
  formatMessageIdHeader,
  formatMessageIdList,
  buildUnsubscribeMime,
  buildReplyMime,
  buildGmailDraftRaw,
};
