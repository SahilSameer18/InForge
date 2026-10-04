import { Router } from "express";
import { getWeeklyReports, getSummary } from "../controllers/analytics.controller.js";

const router = Router();

// GET /api/analytics/weekly - List timeseries reports (weeks clamped 1-52)
router.get("/weekly", getWeeklyReports);

// GET /api/analytics/summary - Lifetime aggregated health metrics
router.get("/summary", getSummary);

export default router;
