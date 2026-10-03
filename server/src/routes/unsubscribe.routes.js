import { Router } from "express";
import {
  getOptions,
  confirmUnsubscribe,
  getStatus,
} from "../controllers/unsubscribe.controller.js";

const router = Router();

router.get("/:emailId/options", getOptions);
router.post("/:emailId/confirm", confirmUnsubscribe);
router.get("/:emailId/status", getStatus);

export default router;