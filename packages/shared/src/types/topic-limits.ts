// ---------------------------------------------------------------------------
// Topic text limits (reconcile-topic-text-limits #326).
//
// One definition of each limit, consumed by the backend validators and the
// frontend Add form. Unit: Unicode code points, counted AFTER trim.
//
// Contract (invariant, asserted in __tests__/topic-limits.test.ts):
//   TEMPLATE_TOPIC_LIMITS[field] <= TEAM_TOPIC_LIMITS[field] for every field,
// so text that passes the template (admin) rules can always be copied or
// restored into a team without failing the team (Add) rules.
// ---------------------------------------------------------------------------

export interface TopicTextLimits {
  readonly name: number;
  readonly prompt: number;
  readonly description: number;
}

/** Team-side (Add custom topic) limits, in code points after trim. */
export const TEAM_TOPIC_LIMITS: TopicTextLimits = { name: 100, prompt: 500, description: 800 };

/** Template-side (administrator default-topic maintenance) limits, in code points after trim. */
export const TEMPLATE_TOPIC_LIMITS: TopicTextLimits = { name: 60, prompt: 400, description: 800 };

/** Length in Unicode code points (never UTF-16 units). Non-allocating. A lone surrogate counts as 1. */
export function codePointLength(s: string): number {
  let n = 0;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  for (const _ of s) n++;
  return n;
}

/**
 * True when the TRIMMED value is longer than `max` code points. A code point is
 * at most 2 UTF-16 units, so a trimmed value over 2 x max units is rejected
 * before any counting (never rejects a legal value).
 */
export function exceedsLimit(value: string, max: number): boolean {
  const trimmed = value.trim();
  if (trimmed.length > 2 * max) return true;
  return codePointLength(trimmed) > max;
}
