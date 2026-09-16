import crypto from "crypto";
import env from "../config/env.js";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH_BYTES = 16;

/**
 * Validates and converts a 64-character hex key into a 32-byte Buffer.
 */
function getKeyBuffer(keyHex) {
  const key = keyHex || env.TOKEN_ENCRYPTION_KEY;

  if (!key || typeof key !== "string" || key.length !== 64) {
    throw new Error(
      "Cryptographic Vault Error: TOKEN_ENCRYPTION_KEY must be a 64-character hexadecimal string (32 bytes). Generate one via 'openssl rand -hex 32'."
    );
  }

  return Buffer.from(key, "hex");
}

/**
 * Encrypts plaintext using authenticated AES-256-GCM.
 *
 * @param {string} text - Plaintext to encrypt (e.g. OAuth refresh token)
 * @param {string} [customKeyHex] - Optional 32-byte hex key override
 * @returns {string} Encrypted composite string: "iv:authTag:encryptedHex"
 */
export function encrypt(text, customKeyHex) {
  if (text === null || text === undefined) {
    throw new Error("Cannot encrypt null or undefined value.");
  }

  const keyBuffer = getKeyBuffer(customKeyHex);
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, keyBuffer, iv);

  let encrypted = cipher.update(String(text), "utf8", "hex");
  encrypted += cipher.final("hex");

  const authTag = cipher.getAuthTag().toString("hex");

  return `${iv.toString("hex")}:${authTag}:${encrypted}`;
}

/**
 * Decrypts an authenticated AES-256-GCM composite string.
 *
 * @param {string} ciphertext - Composite string: "iv:authTag:encryptedHex"
 * @param {string} [customKeyHex] - Optional 32-byte hex key override
 * @returns {string} Decrypted plaintext
 * @throws {Error} If format is invalid or ciphertext/tag has been tampered with
 */
export function decrypt(ciphertext, customKeyHex) {
  if (!ciphertext || typeof ciphertext !== "string") {
    throw new Error("Invalid ciphertext provided for decryption.");
  }

  const parts = ciphertext.split(":");
  if (parts.length !== 3) {
    throw new Error(
      "Malformed ciphertext format. Expected composite format: 'iv:authTag:encryptedHex'."
    );
  }

  const [ivHex, authTagHex, encryptedHex] = parts;

  if (!ivHex || !authTagHex || !encryptedHex) {
    throw new Error("Malformed ciphertext: missing IV, authTag, or encrypted payload.");
  }

  const keyBuffer = getKeyBuffer(customKeyHex);
  const iv = Buffer.from(ivHex, "hex");
  const authTag = Buffer.from(authTagHex, "hex");

  const decipher = crypto.createDecipheriv(ALGORITHM, keyBuffer, iv);
  decipher.setAuthTag(authTag);

  let decrypted = decipher.update(encryptedHex, "hex", "utf8");
  decrypted += decipher.final("utf8");

  return decrypted;
}

/**
 * Generates a fresh, cryptographically secure 256-bit (32-byte) hex key.
 * Useful for initializing or rotating TOKEN_ENCRYPTION_KEY.
 *
 * @returns {string} 64-character hexadecimal key
 */
export function generateEncryptionKey() {
  return crypto.randomBytes(32).toString("hex");
}

export default {
  encrypt,
  decrypt,
  generateEncryptionKey,
};


