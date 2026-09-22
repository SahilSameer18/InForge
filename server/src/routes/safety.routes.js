import { Router } from "express";
import { authMiddleware } from "../middlewares/auth.middleware.js";
import {
  getSafetyPolicies,
  updateSafetyPolicy,
} from "../controllers/safety.controller.js";

const router = Router();

// Enforce session authentication across all safety policy endpoints
router.use(authMiddleware);

// GET /api/safety/policies - Lists user safety policies
router.get("/policies", getSafetyPolicies);

// PUT /api/safety/policies/:category - Updates threshold and allowed actions for a protected category
router.put("/policies/:category", updateSafetyPolicy);

export default router;
