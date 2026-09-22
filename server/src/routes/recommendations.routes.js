import { Router } from "express";
import { authMiddleware } from "../middlewares/auth.middleware.js";
import {
  listRecommendations,
  approveRecommendation,
  rejectRecommendation,
} from "../controllers/recommendations.controller.js";

const router = Router();

// Enforce session authentication across all recommendations endpoints
router.use(authMiddleware);

// GET /api/recommendations - Lists action proposals for current user
router.get("/", listRecommendations);

// POST /api/recommendations/:id/approve - Concurrency-locked approval & execution
router.post("/:id/approve", approveRecommendation);

// POST /api/recommendations/:id/reject - Rejection
router.post("/:id/reject", rejectRecommendation);

export default router;
