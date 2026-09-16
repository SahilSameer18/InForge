/**
 * Unified API Response Utility
 * Enforces strict, consistent JSON envelopes across all endpoints.
 *
 * Success: { success: true, message: string, data: object }
 * Failure: { success: false, message: string, errors: array }
 */

export function sendSuccess(res, { statusCode = 200, message = "Success", data = {} } = {}) {
  return res.status(statusCode).json({
    success: true,
    message,
    data,
  });
}

export function sendError(res, { statusCode = 500, message = "Internal Server Error", errors = [] } = {}) {
  const formattedErrors = Array.isArray(errors)
    ? errors
    : typeof errors === "string"
    ? [{ message: errors }]
    : [errors];

  return res.status(statusCode).json({
    success: false,
    message,
    errors: formattedErrors,
  });
}


