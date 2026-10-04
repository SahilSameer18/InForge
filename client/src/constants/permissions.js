/**
 * Single description of what InForge asks Google for and what it does with it.
 * Every page that mentions permissions reads from here so the copy cannot drift.
 */
export const GMAIL_SCOPES = ["gmail.readonly", "gmail.modify"];

export const PERMISSIONS_SUMMARY =
  "InForge reads your mail headers and can apply labels and archive. It cannot delete mail. It never sends email on its own.";

export const PERMISSIONS_DETAIL = [
  "Read: message headers and a short preview. Full bodies are fetched live when you open a message and are never stored.",
  "Change: apply InForge labels, archive, and mark as read, only after you approve a suggestion. Each change can be undone.",
  "Drafts: replies are saved as Gmail drafts for you to review. InForge never sends them.",
  "Send: the only email InForge sends is an unsubscribe request that you confirm yourself.",
  "Delete: not requested. InForge cannot permanently delete mail.",
];

export const SCOPE_LABEL = "gmail.readonly + gmail.modify";
