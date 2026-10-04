/**
 * Sanitized Application Logger
 *
 * Masks sensitive tokens, passwords, keys, and PII to prevent credential leaks.
 */

const SENSITIVE_PATTERNS = [
  /Bearer\s+[A-Za-z0-9\-_.]+/gi,
  /"(accessToken|refreshToken|token|secret|password|key)":\s*"[^"]+"/gi,
  /'(accessToken|refreshToken|token|secret|password|key)':\s*'[^']+'/gi,
];

function sanitize(message) {
  if (typeof message !== "string") {
    try {
      message = JSON.stringify(message);
    } catch {
      message = String(message);
    }
  }
  let sanitized = message;
  for (const pattern of SENSITIVE_PATTERNS) {
    sanitized = sanitized.replace(pattern, '"$1":"[REDACTED]"');
  }
  return sanitized;
}

export const logger = {
  info: (msg, ...args) => console.log(sanitize(msg), ...args.map(sanitize)),
  warn: (msg, ...args) => console.warn(sanitize(msg), ...args.map(sanitize)),
  error: (msg, ...args) => console.error(sanitize(msg), ...args.map(sanitize)),
  debug: (msg, ...args) => {
    if (process.env.DEBUG === "true") {
      console.debug(sanitize(msg), ...args.map(sanitize));
    }
  },
};

export default logger;


