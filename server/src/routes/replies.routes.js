import express from "express";
import {
  getReplyThreads,
  getReplyThreadDetail,
  generateReplyDraft,
  saveDraft,
  dismissThread,
} from "../controllers/replies.controller.js";
import { draftGenerateLimiter, draftSaveLimiter } from "../middlewares/rateLimit.middleware.js";

const router = express.Router();

/**
 * Reply Radar REST Endpoints
 * All routes are protected by authMiddleware at mount level.
 */

// GET /api/replies — List threads needing reply with lazy state inspection
router.get("/", getReplyThreads);

// GET /api/replies/:threadId — Thread summary, urgency, and draft status (polling target)
router.get("/:threadId", getReplyThreadDetail);

// POST /api/replies/:threadId/generate — Enqueue asynchronous draft generation
router.post("/:threadId/generate", draftGenerateLimiter, generateReplyDraft);

// POST /api/replies/:threadId/save-draft — Push to native Gmail Drafts via drafts.create (Rule 7)
router.post("/:threadId/save-draft", draftSaveLimiter, saveDraft);

// DELETE /api/replies/:threadId/dismiss — Dismiss thread and purge stored draft body
router.delete("/:threadId/dismiss", dismissThread);

export default router;
