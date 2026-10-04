import express from "express";
import {
  getSenderProfiles,
  updateSenderOverride,
} from "../controllers/senders.controller.js";

const router = express.Router();

/**
 * Senders & Trust Score REST Endpoints
 * All routes are protected by authMiddleware at mount level.
 */

// GET /api/senders — List paginated sender profiles with advisory scores & overrides
router.get("/", getSenderProfiles);

// PUT /api/senders/:domain/override — Set ALWAYS_TRUST, ALWAYS_PROTECT, or null
router.put("/:domain/override", updateSenderOverride);

export default router;

