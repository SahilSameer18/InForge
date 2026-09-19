import { Router } from "express";
import { authMiddleware } from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import {
  listEmailsQuerySchema,
  emailIdParamSchema,
} from "../validators/emails.schema.js";
import {
  listEmails,
  getEmailById,
  getEmailBody,
} from "../controllers/emails.controller.js";

const router = Router();

// Protect all email endpoints with session authentication
router.use(authMiddleware);

// GET /api/emails: Paginated, filterable email list
router.get("/", validate(listEmailsQuerySchema, "query"), listEmails);

// GET /api/emails/:id: Single email metadata and classification
router.get("/:id", validate(emailIdParamSchema, "params"), getEmailById);

// GET /api/emails/:id/body: Live on-demand Gmail body proxy (zero DB persistence)
router.get("/:id/body", validate(emailIdParamSchema, "params"), getEmailBody);

export default router;



