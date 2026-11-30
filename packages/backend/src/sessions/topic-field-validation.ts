// ---------------------------------------------------------------------------
// Team-side topic field limits (restore-default-topics-current-template 0.1).
//
// The name/prompt/description checks of the add-custom-topic validator
// (routes/topics.ts validateAddCustomTopicBody), extracted so `sessions/` code
// (the restore classifier) can apply the SAME limits without importing from
// `routes/`. Pure: no I/O, no request body.
//
// This is deliberately NOT default-topic-validation.ts's validateTextField,
// which is the stricter #216 administrator rule (code points, plain-text
// format) and would flag rows the team-side Add accepts.
// ---------------------------------------------------------------------------

import { DESCRIPTION_MAX, codePointLength } from "./default-topic-validation.js";

export const TOPIC_NAME_MAX = 100;
export const TOPIC_PROMPT_MAX = 500;
export const TOPIC_DESCRIPTION_MAX = 500;

export const TOPIC_NAME_MESSAGE =
  "name is required, must be non-empty after trimming, and at most 100 characters.";
export const TOPIC_PROMPT_MESSAGE =
  "prompt is required, must be non-empty after trimming, and at most 500 characters.";
export const TOPIC_DESCRIPTION_MESSAGE = "firstSessionDescription must be a string of at most 500 characters.";

/** Name: a string, non-empty after trim, trimmed length at most 100. */
export function isValidTopicName(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  return trimmed.length > 0 && trimmed.length <= TOPIC_NAME_MAX;
}

/** Prompt: a string, non-empty after trim, trimmed length at most 500. */
export function isValidTopicPrompt(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  return trimmed.length > 0 && trimmed.length <= TOPIC_PROMPT_MAX;
}

/** Description: null/undefined (no description) or a string of at most 500 (plain length). */
export function isValidTopicDescription(raw: unknown): boolean {
  if (raw === undefined || raw === null) return true;
  return typeof raw === "string" && raw.length <= TOPIC_DESCRIPTION_MAX;
}

/**
 * Template-row description: null/undefined valid, else at most DESCRIPTION_MAX
 * (800, the #216 admin limit) in code points. The template is the source of
 * record for restored text, so its own ceiling applies, not the team Add 500.
 */
export function isValidTemplateDescription(raw: unknown): boolean {
  if (raw === undefined || raw === null) return true;
  return typeof raw === "string" && codePointLength(raw) <= DESCRIPTION_MAX;
}

export type TopicFieldName = "name" | "prompt" | "firstSessionDescription";

/** First failing field among name, prompt, description (the Add order), or null. */
export function firstInvalidTopicField(fields: {
  name: unknown;
  prompt: unknown;
  firstSessionDescription: unknown;
}): TopicFieldName | null {
  if (!isValidTopicName(fields.name)) return "name";
  if (!isValidTopicPrompt(fields.prompt)) return "prompt";
  if (!isValidTopicDescription(fields.firstSessionDescription)) return "firstSessionDescription";
  return null;
}

/** Like firstInvalidTopicField but for a TEMPLATE row: description uses the template-side limit (800). */
export function firstInvalidTemplateField(fields: {
  name: unknown;
  prompt: unknown;
  firstSessionDescription: unknown;
}): TopicFieldName | null {
  if (!isValidTopicName(fields.name)) return "name";
  if (!isValidTopicPrompt(fields.prompt)) return "prompt";
  if (!isValidTemplateDescription(fields.firstSessionDescription)) return "firstSessionDescription";
  return null;
}
