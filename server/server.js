import app from "./src/app.js";
import env from "./src/config/env.js";
import prisma from "./src/lib/prisma.js";
import {
  startSyncWorker,
  startClassifyWorker,
  startActionsWorker,
  startMaintenanceWorker,
  startUnsubscribeWorker,
  startReplyWorker,
  shutdownWorkers,
} from "./src/workers/index.js";
import {
  scheduleDailyMaintenanceJob,
  scheduleWeeklyAnalyticsJob,
  enqueueMaintenanceScan,
} from "./src/services/maintenance.service.js";

const PORT = env.PORT || 3000;

const server = app.listen(PORT, async () => {
  console.log(`🚀 InForge Server running in [${env.NODE_ENV}] mode on port ${PORT}`);
  console.log(`   Healthcheck: http://localhost:${PORT}/api/health`);

  // Start background queue workers if Redis is configured
  if (env.REDIS_URL) {
    try {
      await startSyncWorker();
      await startClassifyWorker();
      await startActionsWorker();
      await startMaintenanceWorker();
      await startUnsubscribeWorker();
      await startReplyWorker();
      console.log("   ⚡ Background workers initialized (Sync, Classify, Actions, Maintenance, Unsubscribe & Reply).");

      // Recurring Gmail watch-lease maintenance (03:00 UTC) plus an immediate scan: free-tier hosts
      // sleep, so a cold start must re-check leases instead of waiting for a cron that may be missed.
      await scheduleDailyMaintenanceJob();
      await scheduleWeeklyAnalyticsJob();
      await enqueueMaintenanceScan();
    } catch (err) {
      console.error("   ❌ Failed to initialize background workers:", err.message);
    }
  } else {
    console.warn("   ⚠️ [Workers] REDIS_URL not configured. Running in offline/synchronous mode.");
  }
});

// Graceful Shutdown Handling
let isShuttingDown = false;

const shutdown = async (signal) => {
  if (isShuttingDown) {
    console.log("   ⚡ Forcing immediate exit.");
    process.exit(0);
  }
  isShuttingDown = true;

  console.log(`\n🛑 Received ${signal}. Gracefully shutting down InForge Server...`);

  // Close idle HTTP keep-alive connections immediately
  if (typeof server.closeIdleConnections === "function") {
    server.closeIdleConnections();
  }

  // Gracefully close active HTTP server connections
  server.close(async () => {
    console.log("   ✓ HTTP server closed.");

    // Drain and close background workers, queues, and Redis connections
    try {
      await shutdownWorkers(signal, 5000);
      console.log("   ✓ Background workers & queues drained cleanly.");
    } catch (err) {
      console.error("   ❌ Error during worker shutdown:", err.message);
    }

    try {
      await prisma.$disconnect();
      console.log("   ✓ Database connection closed.");
    } catch (err) {
      console.error("   ❌ Error during database disconnect:", err.message);
    }
    process.exit(0);
  });

  // Fallback timer: force close if in-flight requests hang
  setTimeout(() => {
    if (typeof server.closeAllConnections === "function") {
      server.closeAllConnections();
    }
    process.exit(0);
  }, 10000);
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));


