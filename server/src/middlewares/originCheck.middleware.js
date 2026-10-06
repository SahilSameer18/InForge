import { sendError } from "../utils/response.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Defence in depth for cookie-authenticated, state-changing routes.
 *
 * The session cookie is `SameSite=None` in production (Vercel <-> Render), so the browser attaches it to
 * cross-site requests. CORS stops another site reading responses, but this rejects the write itself:
 *   - an `Origin` header that is not on the allowlist is refused;
 *   - a request the browser marks `Sec-Fetch-Site: cross-site` with no usable Origin is refused.
 * Requests with neither header (curl, server-to-server, Google Pub/Sub push) are not browser requests and
 * pass; they are authenticated by their own means. Webhook routes are exempt for the same reason.
 *
 * @param {string[]} allowedOrigins
 * @param {{ exemptPrefixes?: string[] }} [options]
 * @returns {import("express").RequestHandler}
 */
export function requireTrustedOrigin(allowedOrigins, { exemptPrefixes = ["/api/webhooks"] } = {}) {
  const allowed = new Set(allowedOrigins);

  return (req, res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    if (exemptPrefixes.some((prefix) => req.originalUrl.startsWith(prefix))) return next();

    const origin = req.get("origin");
    if (origin) {
      if (allowed.has(origin)) return next();
      return sendError(res, { statusCode: 403, message: "Origin not allowed.", errors: [] });
    }

    if (req.get("sec-fetch-site") === "cross-site") {
      return sendError(res, { statusCode: 403, message: "Cross-site request not allowed.", errors: [] });
    }

    return next();
  };
}

export default requireTrustedOrigin;

