import env from "./env.js";

export const GEMINI_MODELS = {
  PRIMARY: process.env.GEMINI_PRIMARY_MODEL || "gemini-3.5-flash-lite",
  FALLBACK: process.env.GEMINI_FALLBACK_MODEL || "gemini-3.1-flash-lite",
};

export const GEMINI_CONFIG = {
  temperature: 0.1, // Near-zero temperature for maximum classification determinism
  maxOutputTokens: 512,
  responseMimeType: "application/json",
};

let genAIClient = null;

/**
 * Returns an initialized Google Gen AI instance.
 * Lazily instantiates so that missing API keys during offline unit testing don't crash boot.
 */
export async function getGeminiClient() {
  if (genAIClient) return genAIClient;

  if (!env.GEMINI_API_KEY) {
    return null;
  }

  try {
    const { GoogleGenAI } = await import("@google/genai");
    genAIClient = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
    return genAIClient;
  } catch (err) {
    console.warn("⚠️ [@google/genai] SDK initialization warning:", err.message);
    return null;
  }
}

export default {
  GEMINI_MODELS,
  GEMINI_CONFIG,
  getGeminiClient,
};
