import { Router } from "express";
import {
  handleGmailPubSub,
  verifyWebhookEndpoint,
} from "../controllers/webhook.controller.js";

const router = Router();

router.post("/gmail/pubsub", handleGmailPubSub);
router.get("/gmail/pubsub", verifyWebhookEndpoint);

export default router;
