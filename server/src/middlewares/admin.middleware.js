import env from "../config/env.js";
import { sendError } from "../utils/response.js";

/**
 * Resolves the admin allowlist from ADMIN_EMAILS (comma-separated, case-insensitive).
 * Read at request time (process.env first) so integration tests can scope it per suite,
 * mirroring the PUBSUB_VERIFICATION_TOKEN pattern.
 *
 * @returns {string[]}
 */
export function getAdminEmails() {
  const raw = process.env.ADMIN_EMAILS ?? env.ADMIN_EMAILS ?? "";
  return raw
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Authorization gate for operator-only endpoints (queue / Dead-Letter inspection and replay).
 * Must run AFTER authMiddleware. Fail-closed: an empty or unset ADMIN_EMAILS allowlist means
 * nobody is an admin, so a deployment that forgets to configure it exposes nothing.
 */
export function requireAdmin(req, res, next) {
  const email = String(req.user?.email || "").toLowerCase();

  if (!email || !getAdminEmails().includes(email)) {
    return sendError(res, {
      statusCode: 403,
      message: "Forbidden: administrator privileges are required for this resource.",
      errors: [{ message: "Your account is not on the administrator allowlist." }],
    });
  }

  return next();
}

export default { getAdminEmails, requireAdmin };
