import { Router } from "express";
import {
  initiateGoogleAuth,
  handleGoogleCallback,
  getCurrentUser,
  logout,
} from "../controllers/auth.controller.js";
import { authMiddleware } from "../middlewares/auth.middleware.js";

const router = Router();

// OAuth flow
router.get("/google", initiateGoogleAuth);
router.get("/google/callback", handleGoogleCallback);

// Session management
router.post("/logout", logout);
router.get("/me", authMiddleware, getCurrentUser);

export default router;
