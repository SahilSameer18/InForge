import { z } from "zod";

/**
 * Validation schema for GET /api/emails query parameters.
 */
export const listEmailsQuerySchema = z.object({
  accountId: z.string().min(1, "Invalid accountId format").optional(),
  category: z
    .enum(["ALL", "NEWSLETTER", "RECEIPT", "PROTECTED", "PERSONAL", "UNCATEGORIZED"])
    .default("ALL"),
  search: z.string().max(100, "Search query exceeds maximum length of 100 characters").optional(),
  cursor: z.string().optional(),
  limit: z
    .coerce
    .number()
    .int("Limit must be an integer")
    .min(1, "Limit must be at least 1")
    .max(100, "Limit cannot exceed 100")
    .default(25),
});

/**
 * Validation schema for GET /api/emails/:id and /api/emails/:id/body route parameters.
 */
export const emailIdParamSchema = z.object({
  id: z.string().min(1, "Email ID parameter is required"),
});
