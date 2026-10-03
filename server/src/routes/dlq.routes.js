import { Router } from "express";
import {
  listFailedJobs,
  getDLQSummary,
  getFailedJobDetails,
  retryFailedJob,
  purgeFailedJob,
} from "../controllers/dlq.controller.js";

const router = Router();

// Administrative Dead-Letter Queue inspection and management
router.get("/failed", listFailedJobs);
router.get("/failed/summary", getDLQSummary);
router.get("/failed/:queue/:id", getFailedJobDetails);
router.post("/failed/:queue/:id/retry", retryFailedJob);
router.delete("/failed/:queue/:id", purgeFailedJob);

export default router;
