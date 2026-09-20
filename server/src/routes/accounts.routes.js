import { Router } from "express";
import { listAccounts, getAccountById, deleteAccount } from "../controllers/accounts.controller.js";
import { authMiddleware } from "../middlewares/auth.middleware.js";

const router = Router();

// All account endpoints require valid authenticated session
router.use(authMiddleware);

router.get("/", listAccounts);
router.get("/:id", getAccountById);
router.delete("/:id", deleteAccount);

export default router;
