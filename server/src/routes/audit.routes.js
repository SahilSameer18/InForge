import { Router } from "express";
import { authMiddleware } from "../middlewares/auth.middleware.js";
import {
  listAuditLogs,
  undoAuditAction,
} from "../controllers/audit.controller.js";

const router = Router();

// Enforce session authentication across all audit endpoints
router.use(authMiddleware);

// GET /api/audit - Lists audit log entries for current user
router.get("/", listAuditLogs);

// POST /api/audit/:id/undo - 1-Click rollback of an executed action
router.post("/:id/undo", undoAuditAction);

export default router;
