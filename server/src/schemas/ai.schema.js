import { z } from "zod";

/**
 * Zod validation schema for Gemini structured classification outputs.
 * Enforces strict typing, range bounds, and non-empty reasons.
 */
export const GeminiClassificationSchema = z.object({
  category: z.enum(["NEWSLETTER", "RECEIPT", "PERSONAL", "PROTECTED", "UNCATEGORIZED"]),
  protectedCategory: z
    .enum(["FINANCIAL", "SECURITY_ALERT", "LEGAL", "EMPLOYMENT", "GOVERNMENT"])
    .nullable()
    .optional(),
  priority: z.enum(["HIGH", "MEDIUM", "LOW"]),
  confidence: z.number().min(0).max(1),
  riskLevel: z.enum(["SAFE", "LOW", "MEDIUM", "CRITICAL"]),
  requiresReply: z.boolean(),
  suggestedActions: z.array(z.enum(["LABEL", "ARCHIVE", "MARK_READ", "TRASH"])),
  reason: z.string().min(5).max(300),
});

/**
 * Standard JSON schema descriptor for Gemini responseSchema configuration.
 */
export const geminiResponseSchema = {
  type: "OBJECT",
  properties: {
    category: {
      type: "STRING",
      enum: ["NEWSLETTER", "RECEIPT", "PERSONAL", "PROTECTED", "UNCATEGORIZED"],
      description: "Primary classification category of the email.",
    },
    protectedCategory: {
      type: "STRING",
      enum: ["FINANCIAL", "SECURITY_ALERT", "LEGAL", "EMPLOYMENT", "GOVERNMENT"],
      nullable: true,
      description: "Specific reason if protected (Rule 1 immunity), otherwise null.",
    },
    priority: {
      type: "STRING",
      enum: ["HIGH", "MEDIUM", "LOW"],
      description: "Triage attention priority for the user.",
    },
    confidence: {
      type: "NUMBER",
      description: "Confidence level of classification between 0.0 and 1.0.",
    },
    riskLevel: {
      type: "STRING",
      enum: ["SAFE", "LOW", "MEDIUM", "CRITICAL"],
      description: "Risk of modifying or archiving this email.",
    },
    requiresReply: {
      type: "BOOLEAN",
      description: "True if the email directly expects an urgent or personal reply.",
    },
    suggestedActions: {
      type: "ARRAY",
      items: {
        type: "STRING",
        enum: ["LABEL", "ARCHIVE", "MARK_READ", "TRASH"],
      },
      description: "Proposed allowlisted actions to take on the email.",
    },
    reason: {
      type: "STRING",
      description: "Concise human-readable explanation of why this classification and actions were suggested.",
    },
  },
  required: [
    "category",
    "priority",
    "confidence",
    "riskLevel",
    "requiresReply",
    "suggestedActions",
    "reason",
  ],
};

/**
 * Zod validation schema for Gemini structured reply draft outputs (Phase 4.2).
 * Enforces string length caps, array bounds, and valid urgency/intent enums.
 */
export const GeminiDraftResponseZodSchema = z.object({
  urgency: z.enum(["CRITICAL", "TODAY", "THIS_WEEK", "FLEXIBLE"]),
  detectedIntent: z.enum(["QUESTION", "ACTION_ITEM", "SCHEDULING", "ACKNOWLEDGEMENT", "FYI"]),
  suggestedSubject: z.string().min(1).max(200),
  suggestedBody: z.string().min(1).max(5000),
  keyPointsAddressed: z.array(z.string().max(200)).max(8).default([]),
  confidence: z.number().min(0).max(1),
});

/**
 * Standard JSON schema descriptor for Gemini draft responseSchema configuration.
 */
export const geminiDraftResponseSchema = {
  type: "OBJECT",
  properties: {
    urgency: {
      type: "STRING",
      enum: ["CRITICAL", "TODAY", "THIS_WEEK", "FLEXIBLE"],
      description: "Urgency of replying to this thread.",
    },
    detectedIntent: {
      type: "STRING",
      enum: ["QUESTION", "ACTION_ITEM", "SCHEDULING", "ACKNOWLEDGEMENT", "FYI"],
      description: "Primary detected communicative intent of the inbound email.",
    },
    suggestedSubject: {
      type: "STRING",
      description: "Contextual reply subject line (e.g. 'Re: ...', max 200 chars).",
    },
    suggestedBody: {
      type: "STRING",
      description: "Polite, relevant, draft reply body text (max 5,000 chars).",
    },
    keyPointsAddressed: {
      type: "ARRAY",
      items: {
        type: "STRING",
      },
      description: "Summary list of key items addressed in the draft (max 8 points).",
    },
    confidence: {
      type: "NUMBER",
      description: "Confidence level of draft reply between 0.0 and 1.0.",
    },
  },
  required: [
    "urgency",
    "detectedIntent",
    "suggestedSubject",
    "suggestedBody",
    "keyPointsAddressed",
    "confidence",
  ],
};




