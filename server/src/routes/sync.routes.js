import { Router } from "express";
import { triggerManualSync, getSyncStatus } from "../controllers/sync.controller.js";
import { authMiddleware } from "../middlewares/auth.middleware.js";

const router = Router();

// Protect all sync routes
router.use(authMiddleware);

// Trigger delta or backfill sync
router.post("/manual", triggerManualSync);

// Poll sync progress & cursor status
router.get("/:accountId/status", getSyncStatus);

export default router;

