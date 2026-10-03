import jwt from "jsonwebtoken";
import env from "../config/env.js";
import prisma from "../lib/prisma.js";
import { encrypt } from "../services/crypto.service.js";
import {
  generateAuthUrl,
  exchangeCodeForTokens,
  getGoogleUserInfo,
} from "../services/googleOAuth.service.js";
import { sendSuccess, sendError } from "../utils/response.js";
import { enqueueWatchRegistration } from "../services/maintenance.service.js";

/**
 * Default Safety Policies seeded upon new user signup
 * Enforces hard protection invariants for sensitive categories from Day 1.
 */
const DEFAULT_SAFETY_POLICIES = [
  { category: "FINANCIAL", isProtected: true, minConfidence: 0.9, allowedActions: ["LABEL"] },
  { category: "SECURITY_ALERT", isProtected: true, minConfidence: 0.9, allowedActions: ["LABEL"] },
  { category: "LEGAL", isProtected: true, minConfidence: 0.9, allowedActions: ["LABEL"] },
  { category: "EMPLOYMENT", isProtected: true, minConfidence: 0.9, allowedActions: ["LABEL"] },
  { category: "GOVERNMENT", isProtected: true, minConfidence: 0.9, allowedActions: ["LABEL"] },
];

/**
 * Initiates the Google OAuth 2.0 flow.
 * Redirects the client to Google's consent screen.
 */
export async function initiateGoogleAuth(req, res, next) {
  try {
    const authUrl = generateAuthUrl();
    return res.redirect(authUrl);
  } catch (error) {
    return next(error);
  }
}

/**
 * Handles Google OAuth callback redirect.
 * Exchanges authorization code, encrypts tokens, upserts user and account,
 * seeds default safety policies on signup, sets session cookie, and redirects to client.
 */
export async function handleGoogleCallback(req, res, next) {
  try {
    const { code, error } = req.query;

    if (error) {
      return res.redirect(
        `${env.CLIENT_URL}/?error=${encodeURIComponent(String(error))}`
      );
    }

    if (!code || typeof code !== "string") {
      return res.redirect(
        `${env.CLIENT_URL}/?error=missing_authorization_code`
      );
    }

    // 1. Exchange code for Google tokens
    const tokens = await exchangeCodeForTokens(code);

    if (!tokens.access_token) {
      return res.redirect(
        `${env.CLIENT_URL}/?error=no_access_token_received`
      );
    }

    // 2. Fetch basic user profile from Google
    const profile = await getGoogleUserInfo(tokens);

    // 3. Encrypt tokens with AES-256-GCM
    const encryptedAccessToken = encrypt(tokens.access_token);
    const encryptedRefreshToken = tokens.refresh_token
      ? encrypt(tokens.refresh_token)
      : null;

    // 4. Atomic database upsert transaction
    const { user, account } = await prisma.$transaction(async (tx) => {
      // Find or create User
      let existingUser = await tx.user.findFirst({
        where: {
          OR: [{ googleId: profile.googleId }, { email: profile.email }],
        },
        include: {
          accounts: true,
          policies: true,
        },
      });

      let isNewUser = false;

      if (!existingUser) {
        isNewUser = true;
        existingUser = await tx.user.create({
          data: {
            googleId: profile.googleId,
            email: profile.email,
            policies: {
              create: DEFAULT_SAFETY_POLICIES.map((policy) => ({
                category: policy.category,
                isProtected: policy.isProtected,
                minConfidence: policy.minConfidence,
                allowedActions: policy.allowedActions,
              })),
            },
          },
          include: {
            accounts: true,
            policies: true,
          },
        });
      } else if (existingUser.policies.length === 0) {
        // Backfill policies if existing user had none
        await tx.safetyPolicy.createMany({
          data: DEFAULT_SAFETY_POLICIES.map((policy) => ({
            userId: existingUser.id,
            category: policy.category,
            isProtected: policy.isProtected,
            minConfidence: policy.minConfidence,
            allowedActions: policy.allowedActions,
          })),
          skipDuplicates: true,
        });
      }

      // Upsert EmailAccount
      let existingAccount = existingUser.accounts[0];

      if (existingAccount) {
        // Existing account: Update access token and refresh token if a new one was issued
        const updatePayload = {
          accessToken: encryptedAccessToken,
          status: "CONNECTED",
        };
        if (encryptedRefreshToken) {
          updatePayload.refreshToken = encryptedRefreshToken;
        }

        existingAccount = await tx.emailAccount.update({
          where: { id: existingAccount.id },
          data: updatePayload,
        });
      } else {
        // New account: Requires refresh token
        if (!encryptedRefreshToken) {
          throw new Error(
            "Initial Google consent did not return a refresh token. Please revoke access in Google Account Settings and retry."
          );
        }

        existingAccount = await tx.emailAccount.create({
          data: {
            userId: existingUser.id,
            accessToken: encryptedAccessToken,
            refreshToken: encryptedRefreshToken,
            status: "CONNECTED",
            syncState: {
              create: {
                lastStatus: "IDLE",
              },
            },
          },
        });
      }

      return { user: existingUser, account: existingAccount };
    });

    // 4b. Start real-time Pub/Sub delivery for this mailbox immediately (best-effort; the daily
    // maintenance scan is the safety net). Never blocks or fails the sign-in.
    enqueueWatchRegistration(account.id).catch((err) =>
      console.warn("[Auth] Could not enqueue Gmail watch registration:", err.message)
    );

    // 5. Generate signed JWT session
    const sessionToken = jwt.sign(
      {
        userId: user.id,
        email: user.email,
        activeAccountId: account.id,
      },
      env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    // 6. Set HTTP-only secure cookie (cross-site compatible for Vercel <-> Render in production)
    const isProduction = env.NODE_ENV === "production";
    res.cookie("inforge_session", sessionToken, {
      httpOnly: true,
      secure: isProduction,
      sameSite: isProduction ? "none" : "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    });

    // 7. Redirect to frontend inbox
    return res.redirect(`${env.CLIENT_URL}/inbox`);
  } catch (error) {
    console.error("OAuth Callback Error:", error);
    return res.redirect(
      `${env.CLIENT_URL}/?error=${encodeURIComponent(error.message || "oauth_callback_failed")}`
    );
  }
}

/**
 * Returns current authenticated user and connected accounts.
 * Safe public representation (no tokens or raw credentials exposed).
 */
export async function getCurrentUser(req, res, next) {
  try {
    return sendSuccess(res, {
      message: "Authenticated user profile retrieved",
      data: {
        user: {
          id: req.user.id,
          email: req.user.email,
          createdAt: req.user.createdAt,
        },
        activeAccountId: req.account?.id || null,
        accounts: (req.user.accounts || []).map((acc) => ({
          id: acc.id,
          status: acc.status,
          lastSyncedAt: acc.lastSyncedAt,
        })),
      },
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * Terminates user session by clearing the HTTP-only auth cookie.
 */
export async function logout(req, res, next) {
  try {
    const isProduction = env.NODE_ENV === "production";
    res.clearCookie("inforge_session", {
      httpOnly: true,
      sameSite: isProduction ? "none" : "lax",
      secure: isProduction,
    });

    return sendSuccess(res, {
      message: "Logged out successfully",
    });
  } catch (error) {
    return next(error);
  }
}
