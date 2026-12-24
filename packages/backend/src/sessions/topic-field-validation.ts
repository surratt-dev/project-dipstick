// ---------------------------------------------------------------------------
// Team-side topic field limits (restore-default-topics-current-template 0.1).
//
// The name/prompt/description checks of the add-custom-topic validator
// (routes/topics.ts validateAddCustomTopicBody), extracted so `sessions/` code
// (the restore classifier) can apply the SAME limits without importing from
// `routes/`. Pure: no I/O, no request body.
//
// Limits come from @dipstick/shared TEAM_TOPIC_LIMITS (#326): code points
// after trim. This is deliberately NOT default-topic-validation.ts's
// validateTextField, which also applies the admin plain-text format rule.
// ---------------------------------------------------------------------------

import { TEAM_TOPIC_LIMITS, exceedsLimit } from "@dipstick/shared";

export const TOPIC_NAME_MESSAGE = `name is required, must be non-empty after trimming, and at most ${TEAM_TOPIC_LIMITS.name} characters.`;
export const TOPIC_PROMPT_MESSAGE = `prompt is required, must be non-empty after trimming, and at most ${TEAM_TOPIC_LIMITS.prompt} characters.`;
export const TOPIC_DESCRIPTION_MESSAGE = `firstSessionDescription must be a string of at most ${TEAM_TOPIC_LIMITS.description} characters.`;

/** Name: a string, non-empty after trim, at most the team limit in code points. */
export function isValidTopicName(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  return raw.trim().length > 0 && !exceedsLimit(raw, TEAM_TOPIC_LIMITS.name);
}

/** Prompt: a string, non-empty after trim, at most the team limit in code points. */
export function isValidTopicPrompt(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  return raw.trim().length > 0 && !exceedsLimit(raw, TEAM_TOPIC_LIMITS.prompt);
}

/** Description: null/undefined (no description) or a string of at most the team limit in code points after trim. */
export function isValidTopicDescription(raw: unknown): boolean {
  if (raw === undefined || raw === null) return true;
  return typeof raw === "string" && !exceedsLimit(raw, TEAM_TOPIC_LIMITS.description);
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
