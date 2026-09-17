import app from "./src/app.js";
import env from "./src/config/env.js";
import prisma from "./src/lib/prisma.js";

const PORT = env.PORT || 3000;

const server = app.listen(PORT, () => {
  console.log(`🚀 InForge Server running in [${env.NODE_ENV}] mode on port ${PORT}`);
  console.log(`   Healthcheck: http://localhost:${PORT}/api/health`);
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
  }, 2000);
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));


