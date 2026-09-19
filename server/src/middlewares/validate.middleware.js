import { sendError } from "../utils/response.js";

/**
 * Express middleware generator that validates request parts using a Zod schema.
 * Supports Express 5 where req.query is a getter.
 *
 * @param {import("zod").ZodSchema} schema
 * @param {"query" | "body" | "params"} [source="query"]
 */
export function validate(schema, source = "query") {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);

    if (!result.success) {
      const issues = result.error?.issues || result.error?.errors || [];
      const formattedErrors = issues.map((err) => ({
        field: Array.isArray(err.path) ? err.path.join(".") : source,
        message: err.message,
      }));

      return sendError(res, {
        statusCode: 400,
        message: `Validation failed for request ${source}`,
        errors: formattedErrors,
      });
    }

    if (source === "query") {
      req.validatedQuery = result.data;
      if (req.query && typeof req.query === "object") {
        try {
          Object.assign(req.query, result.data);
        } catch {
          // Ignore if req.query is frozen in Express 5
        }
      }
    } else if (source === "params") {
      req.validatedParams = result.data;
      if (req.params && typeof req.params === "object") {
        try {
          Object.assign(req.params, result.data);
        } catch {
          // Ignore if req.params is frozen in Express 5
        }
      }
    } else {
      req.body = result.data;
    }

    next();
  };
}
