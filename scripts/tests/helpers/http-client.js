import http from "node:http";
import jwt from "../../../server/node_modules/jsonwebtoken/index.js";
import app from "../../../server/src/app.js";
import env from "../../../server/src/config/env.js";

/**
 * Starts an ephemeral test HTTP server on 127.0.0.1 to avoid port collisions and IPv6 hangs.
 *
 * @returns {Promise<{ server: http.Server, baseUrl: string, close: () => Promise<void> }>}
 */
export async function startTestServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer(app);

    server.on("error", (err) => {
      reject(err);
    });

    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" ? address.port : 0;
      const baseUrl = `http://127.0.0.1:${port}`;

      const close = () =>
        new Promise((closeResolve) => {
          server.close(() => closeResolve());
        });

      resolve({ server, baseUrl, close });
    });
  });
}

/**
 * Generates an HTTP cookie header string containing a signed JWT session for testing.
 *
 * @param {Object} payload
 * @param {string} payload.userId
 * @param {string} payload.email
 * @param {string} [payload.activeAccountId]
 * @param {string} [expiresIn="1h"]
 * @returns {string} Cookie header value: "inforge_session=<token>"
 */
export function createSessionCookie(payload, expiresIn = "1h") {
  const token = jwt.sign(
    {
      userId: payload.userId,
      email: payload.email,
      activeAccountId: payload.activeAccountId,
    },
    env.JWT_SECRET,
    { expiresIn }
  );

  return `inforge_session=${token}`;
}
