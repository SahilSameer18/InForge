import { ZodError } from "zod";
import { sendError } from "../utils/response.js";
import env from "../config/env.js";

/**
 * Custom Operational Application Error
 */
export class AppError extends Error {
  constructor(message, statusCode = 400, errors = []) {
    super(message);
    this.statusCode = statusCode;
    this.errors = errors;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * Centralized Global Error Handler Middleware
 * Guarantees unified response format: { success: false, message: string, errors: array }
 */
export function errorHandler(err, req, res, next) {
  // 0. Request from an origin that is not on the CORS allowlist
  if (err?.isCorsRejection) {
    return sendError(res, {
      statusCode: 403,
      message: "Origin not allowed.",
      errors: [],
    });
  }

  // Oversized request bodies (body-parser) are a client error, not a server fault
  if (err?.type === "entity.too.large") {
    return sendError(res, { statusCode: 413, message: "Request body is too large.", errors: [] });
  }

  // Malformed JSON bodies
  if (err?.type === "entity.parse.failed") {
    return sendError(res, { statusCode: 400, message: "Request body is not valid JSON.", errors: [] });
  }

  // 1. Zod Schema Validation Errors
  if (err instanceof ZodError) {
    const formattedErrors = err.issues.map((issue) => ({
      field: issue.path.join("."),
      message: issue.message,
    }));
    return sendError(res, {
      statusCode: 400,
      message: "Validation failed on input parameters",
      errors: formattedErrors,
    });
  }

  // 2. Prisma Known Request Errors
  if (err.code && typeof err.code === "string" && err.code.startsWith("P")) {
    switch (err.code) {
      case "P2002": {
        const target = Array.isArray(err.meta?.target) ? err.meta.target.join(", ") : "field";
        return sendError(res, {
          statusCode: 409,
          message: `A record with this ${target} already exists.`,
          errors: [{ field: target, message: "Duplicate value violates unique constraint" }],
        });
      }
      case "P2025":
        return sendError(res, {
          statusCode: 404,
          message: "The requested record was not found.",
          errors: [{ message: "Record does not exist in database" }],
        });
      default:
        return sendError(res, {
          statusCode: 400,
          message: "Database operation error",
          errors: env.DEBUG_ERRORS === true ? [{ message: err.message }] : [],
        });
    }
  }

  // 3. Custom Operational AppErrors
  if (err instanceof AppError) {
    return sendError(res, {
      statusCode: err.statusCode,
      message: err.message,
      errors: err.errors.length > 0 ? err.errors : [{ message: err.message }],
    });
  }

  // 4. Fallback / Unexpected Server Errors (500)
  console.error("Unhandled Error:", err);

  // Fail-closed: gated on the explicit DEBUG_ERRORS flag (defaults false), never on NODE_ENV.
  // NODE_ENV defaults to "development" for local-dev convenience, so it can't safely gate this —
  // a deploy that forgets to configure anything must never leak internals, on any platform.
  const isDev = env.DEBUG_ERRORS === true;

  const message = isDev ? err.message : "An unexpected server error occurred";
  const errors = isDev && err.stack ? [{ message: err.message, stack: err.stack }] : [];

  return sendError(res, {
    statusCode: err.statusCode || 500,
    message,
    errors,
  });
}