import { z } from "zod";
import dotenv from "dotenv";

import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const envSchema = z.object({
  PORT: z.coerce.number().default(3000),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  CLIENT_URL: z.string().default("http://localhost:5173"),
  // Explicit, fail-closed opt-in for exposing error messages/stack traces in API responses.
  // Independent of NODE_ENV (which defaults to "development" for local-dev convenience and
  // therefore can't safely gate this): defaults to false regardless of hosting platform, so a
  // deployment that forgets to configure anything never leaks internals.
  DEBUG_ERRORS: z
    .string()
    .optional()
    .default("false")
    .transform((val) => val === "true"),

  // Database
  DATABASE_URL: z.string({
    required_error: "DATABASE_URL is required in .env",
  }),
  DIRECT_URL: z.string().optional(),

  // Google OAuth (Optional on boot, validated on OAuth initialization in 1.4)
  GOOGLE_CLIENT_ID: z.string().optional().default(""),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(""),
  GOOGLE_REDIRECT_URI: z.string().default("http://localhost:3000/api/auth/google/callback"),

  // Security
  TOKEN_ENCRYPTION_KEY: z
    .string({
      required_error: "TOKEN_ENCRYPTION_KEY is required in .env",
    })
    .regex(
      /^[0-9a-fA-F]{64}$/,
      "TOKEN_ENCRYPTION_KEY must be a 64-character hexadecimal string (32 bytes). Generate one via 'openssl rand -hex 32'."
    ),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters. Generate one via 'openssl rand -hex 32'."),

  // External APIs & Queues (Parts 2 & 3)
  GEMINI_API_KEY: z.string().optional(),
  REDIS_URL: z
    .string()
    .optional()
    .transform((val) => (val ? val.trim().replace(/^["']|["']$/g, "") : val)),
  REDIS_TLS_REJECT_UNAUTHORIZED: z
    .string()
    .optional()
    .default("true")
    .transform((val) => val !== "false"),
  BULLMQ_PREFIX: z.string().default("bull"),
  GCP_PROJECT_ID: z.string().optional(),
  PUBSUB_TOPIC: z.string().optional(),
  WEBHOOK_BASE_URL: z.string().optional(),
  PUBSUB_VERIFICATION_TOKEN: z
    .string()
    .optional()
    .refine((val) => !val || val.length >= 16, "PUBSUB_VERIFICATION_TOKEN must be at least 16 characters when set."),
  // Comma-separated emails allowed to use /api/admin/* (queue/DLQ operations). Empty = nobody.
  ADMIN_EMAILS: z.string().optional().default(""),
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.error("❌ Environment validation error:");
  parsedEnv.error.issues.forEach((issue) => {
    console.error(`   - [${issue.path.join(".")}]: ${issue.message}`);
  });
  process.exit(1);
}

export const env = parsedEnv.data;
export default env;
