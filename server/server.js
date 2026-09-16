import app from "./src/app.js";
import env from "./config/env.js";
import prisma from "./lib/prisma.js";

const PORT = env.PORT || 3000;

const server = app.listen(PORT, () => {
  console.log(`🚀 InForge Server running in [${env.NODE_ENV}] mode on port ${PORT}`);
  console.log(`   Healthcheck: http://localhost:${PORT}/api/health`);
});

// Graceful Shutdown Handling
const shutdown = async (signal) => {
  console.log(`\n🛑 Received ${signal}. Gracefully shutting down InForge Server...`);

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

  // Force shutdown if cleanup takes too long
  setTimeout(() => {
    console.error("   ❌ Could not close connections in time, forcefully shutting down");
    process.exit(1);
  }, 10000);
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));


