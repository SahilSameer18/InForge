import jwt from "jsonwebtoken";
import env from "../config/env.js";
import prisma from "../lib/prisma.js";
import { sendError } from "../utils/response.js";

/**
 * Authentication Middleware
 * Validates JWT from 'inforge_session' HTTP-only cookie or Authorization header.
 * Resolves authenticated User and active EmailAccount, attaching them to the request context.
 */
export async function authMiddleware(req, res, next) {
  try {
    let token = null;

    // 1. Check HTTP-only signed/plain session cookie
    if (req.cookies && req.cookies.inforge_session) {
      token = req.cookies.inforge_session;
    }

    // 2. Fallback to Authorization: Bearer <token>
    if (!token && req.headers.authorization && req.headers.authorization.startsWith("Bearer ")) {
      token = req.headers.authorization.split(" ")[1];
    }

    if (!token) {
      return sendError(res, {
        statusCode: 401,
        message: "Authentication required. Please connect your account.",
        errors: [{ message: "Missing inforge_session cookie or authorization header" }],
      });
    }

    // 3. Verify JWT signature & expiration
    let decoded;
    try {
      decoded = jwt.verify(token, env.JWT_SECRET);
    } catch (err) {
      // Clear potentially expired or malformed cookie
      const isProduction = env.NODE_ENV === "production";
      res.clearCookie("inforge_session", {
        httpOnly: true,
        sameSite: isProduction ? "none" : "lax",
        secure: isProduction,
      });

      return sendError(res, {
        statusCode: 401,
        message: "Session expired or invalid. Please sign in again.",
        errors: [{ message: err.message }],
      });
    }

    if (!decoded.userId) {
      return sendError(res, {
        statusCode: 401,
        message: "Invalid session payload structure.",
        errors: [{ message: "Token does not contain a valid userId" }],
      });
    }

    // 4. Query database for user and connected accounts
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      include: {
        accounts: {
          select: {
            id: true,
            status: true,
            lastSyncedAt: true,
            historyId: true,
          },
        },
      },
    });

    if (!user) {
      const isProduction = env.NODE_ENV === "production";
      res.clearCookie("inforge_session", {
        httpOnly: true,
        sameSite: isProduction ? "none" : "lax",
        secure: isProduction,
      });

      return sendError(res, {
        statusCode: 401,
        message: "User account no longer exists.",
        errors: [{ message: "Referenced user record not found in database" }],
      });
    }

    // 5. Resolve active mailbox context (V1 single active mailbox)
    const activeAccount =
      user.accounts.find((acc) => acc.id === decoded.activeAccountId) ||
      user.accounts[0] ||
      null;

    // Attach to request context
    req.user = user;
    req.account = activeAccount;

    return next();
  } catch (error) {
    return next(error);
  }
}
