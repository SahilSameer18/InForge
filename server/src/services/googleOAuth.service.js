import { OAuth2Client } from "google-auth-library";
import env from "../config/env.js";

/**
 * Full canonical Google OAuth 2.0 Scopes.
 * gmail.modify (Phase 2) covers label add/remove, archive (INBOX label removal),
 * and mark read/unread — but NOT permanent deletion, which the Safety Engine
 * hard-denies unconditionally in V1, so the broader mail.google.com scope is
 * never requested (least privilege).
 */
export const GOOGLE_OAUTH_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
];

/**
 * Initializes and returns an authorized Google OAuth2 client instance.
 * Validates that credentials are present in the environment.
 *
 * @returns {OAuth2Client}
 */
export function getOAuth2Client() {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    throw new Error(
      "OAuth Configuration Error: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set in .env to initiate Google authentication."
    );
  }

  return new OAuth2Client(
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
    env.GOOGLE_REDIRECT_URI
  );
}

/**
 * Generates the Google OAuth 2.0 consent URL.
 * Requests offline access and force-prompts consent to ensure a refresh token is issued.
 *
 * @param {string} [state] - Optional CSRF state string
 * @returns {string} Fully qualified Google consent URL
 */
export function generateAuthUrl(state) {
  const client = getOAuth2Client();

  return client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: GOOGLE_OAUTH_SCOPES,
    include_granted_scopes: true,
    state: state || undefined,
  });
}

/**
 * Exchanges an authorization code for access and refresh tokens.
 *
 * @param {string} code - Authorization code from Google redirect
 * @returns {Promise<import("google-auth-library").Credentials>}
 */
export async function exchangeCodeForTokens(code) {
  if (!code || typeof code !== "string") {
    throw new Error("Authorization code is required to exchange for tokens.");
  }

  const client = getOAuth2Client();
  const { tokens } = await client.getToken(code);
  return tokens;
}

/**
 * Fetches basic Google user profile using an issued token set.
 *
 * @param {import("google-auth-library").Credentials} tokens
 * @returns {Promise<{ googleId: string, email: string, name: string, picture: string }>}
 */
export async function getGoogleUserInfo(tokens) {
  const client = getOAuth2Client();
  client.setCredentials(tokens);

  const response = await client.request({
    url: "https://www.googleapis.com/oauth2/v2/userinfo",
  });
  const data = response.data;

  if (!data.id || !data.email) {
    throw new Error("Failed to retrieve essential user profile (id, email) from Google.");
  }

  return {
    googleId: data.id,
    email: data.email,
    name: data.name || "",
    picture: data.picture || "",
  };
}



