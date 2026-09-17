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
  TOKEN_ENCRYPTION_KEY: z.string().optional().default(""),
  JWT_SECRET: z.string().min(16, "JWT_SECRET must be at least 16 characters").default("dev_jwt_secret_inforge_local_change_in_prod"),

  // External APIs & Queues (Parts 2 & 3)
  GEMINI_API_KEY: z.string().optional(),
  REDIS_URL: z.string().optional(),
  GCP_PROJECT_ID: z.string().optional(),
  PUBSUB_TOPIC: z.string().optional(),
  WEBHOOK_BASE_URL: z.string().optional(),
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
