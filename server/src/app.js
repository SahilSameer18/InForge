import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import env from "./config/env.js";
import prisma from "./lib/prisma.js";
import { sendSuccess, sendError } from "./utils/response.js";
import { errorHandler } from "./middlewares/errorHandler.middleware.js";
import authRoutes from "./routes/auth.routes.js";
import syncRoutes from "./routes/sync.routes.js";
import emailsRoutes from "./routes/emails.routes.js";
import accountsRoutes from "./routes/accounts.routes.js";
import recommendationsRoutes from "./routes/recommendations.routes.js";
import safetyRoutes from "./routes/safety.routes.js";
import auditRoutes from "./routes/audit.routes.js";
import dlqRoutes from "./routes/dlq.routes.js";
import webhookRoutes from "./routes/webhook.routes.js";
import unsubscribeRoutes from "./routes/unsubscribe.routes.js";
import repliesRoutes from "./routes/replies.routes.js";
import sendersRoutes from "./routes/senders.routes.js";
import analyticsRoutes from "./routes/analytics.routes.js";
import { getCurrentUser } from "./controllers/auth.controller.js";
import { authMiddleware } from "./middlewares/auth.middleware.js";
import { requireAdmin } from "./middlewares/admin.middleware.js";
import { authLimiter, syncLimiter, generalLimiter, webhookLimiter } from "./middlewares/rateLimit.middleware.js";
import { getRedisClient, getRedisState } from "./config/redis.js";
import { withRedisFallback, redisCircuitBreaker } from "./utils/circuitBreaker.js";

const app = express();

// Render/Vercel-style hosting terminates TLS at one reverse proxy. Without this, req.ip is the
// proxy's address, so every client shares ONE rate-limit bucket (and express-rate-limit warns about
// untrusted X-Forwarded-For). Trust exactly one hop in production only.
if (env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}

// Security & Parsing Middlewares
const allowedOrigins = [
  env.CLIENT_URL,
  env.CLIENT_URL?.replace(/\/+$/, ""),
  "http://localhost:5173",
].filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g. mobile apps, curl, server-to-server health checks)
      if (!origin) return callback(null, true);

      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    credentials: true,
  })
);
app.use(cookieParser());
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Healthcheck Endpoint
app.get("/api/health", async (req, res, next) => {
  try {
    const dbStartTime = Date.now();
    await prisma.$queryRaw`SELECT 1`;
    const dbLatencyMs = Date.now() - dbStartTime;

    // Probe Redis with circuit breaker protection
    const redisInfo = {
      state: getRedisState(),
      latencyMs: null,
      circuit: redisCircuitBreaker.getStatus().state,
    };

    const redis = getRedisClient();
    if (redis) {
      try {
        const pingLatency = await withRedisFallback(
          async () => {
            const start = Date.now();
            await redis.ping();
            return Date.now() - start;
          },
          () => null,
          1000
        );

        if (pingLatency !== null) {
          redisInfo.state = "connected";
          redisInfo.latencyMs = `${pingLatency}ms`;
        } else {
          redisInfo.state = "degraded";
        }
      } catch {
        redisInfo.state = "offline";
      }
    }

    const isFullyHealthy = redisInfo.state === "connected" || redisInfo.state === "unconfigured";

    return sendSuccess(res, {
      message: isFullyHealthy
        ? "InForge API server is healthy and operational"
        : "InForge API server is operational (queues degraded)",
      data: {
        status: isFullyHealthy ? "healthy" : "degraded",
        uptimeSeconds: Math.floor(process.uptime()),
        database: "connected",
        databaseLatencyMs: `${dbLatencyMs}ms`,
        redis: redisInfo,
        environment: env.NODE_ENV,
        timestamp: new Date().toISOString(),
      },
    });
  } catch (error) {
    return sendError(res, {
      statusCode: 503,
      message: "Service degraded — database unreachable",
      errors: [{ message: error.message }],
    });
  }
});

// Direct Sub-Router Mounting with Rate Limiting
app.use("/api/auth", authLimiter, authRoutes);
app.use("/api/sync", syncLimiter, syncRoutes);
app.use("/api/emails", generalLimiter, emailsRoutes);
app.use("/api/accounts", generalLimiter, accountsRoutes);
app.use("/api/recommendations", generalLimiter, recommendationsRoutes);
app.use("/api/safety", generalLimiter, safetyRoutes);
app.use("/api/audit", generalLimiter, auditRoutes);
app.use("/api/admin/queues", generalLimiter, authMiddleware, requireAdmin, dlqRoutes);
app.use("/api/webhooks", webhookLimiter, webhookRoutes);
app.use("/api/unsubscribe", generalLimiter, authMiddleware, unsubscribeRoutes);
app.use("/api/replies", generalLimiter, authMiddleware, repliesRoutes);
app.use("/api/senders", generalLimiter, authMiddleware, sendersRoutes);
app.use("/api/analytics", generalLimiter, authMiddleware, analyticsRoutes);
app.get("/api/me", generalLimiter, authMiddleware, getCurrentUser);

// 404 Route Handler
app.use((req, res) => {
  return sendError(res, {
    statusCode: 404,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
    errors: [{ message: "The requested API endpoint does not exist." }],
  });
});

// Centralized Error Handler
app.use(errorHandler);

export default app;
