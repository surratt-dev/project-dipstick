import type { RestoreChangedField, RestoreWordingSource } from "@dipstick/shared";
import { DEFAULT_TOPICS_TEAM_ID } from "./default-topics.js";
import { firstInvalidTopicField } from "./topic-field-validation.js";

// ---------------------------------------------------------------------------
// Restore at the current default wording
// (restore-default-topics-current-template #310, design.md D2, D8, D10, D18).
//
// Three pieces, shared by single restore (TOPIC-005), bulk restore and the
// TOPIC-002 `appliedName` read so the plan, the signal and the preview cannot
// drift (the classifier's template-side limits live in topic-field-validation.ts):
//   1. classifyRestoreRows   pure: no I/O, no lock precondition.
//   2. readTemplateRows      ONE plain SELECT of the sentinel's active rows.
//   3. resolveRestoreWording composes 1 and 2.
//
// This module executes NO write: the restore UPDATE is a separate,
// parameterised statement in the route (D8c). Read-only, constant sentinel
// scope, explicit columns, never the annotation. It takes no lock (D8): the
// single statement is one READ COMMITTED snapshot, so a whole version of each
// template row is seen; callers inside the team lock and callers outside any
// lock (TOPIC-002) both use it.
// ---------------------------------------------------------------------------

/** A team row the restore (or the TOPIC-002 preview) is about to act on. */
export interface RestoreCandidateRow {
  id: string;
  name: string;
  prompt: string;
  first_session_description: string | null;
  is_default: boolean;
  template_topic_id: string | null;
}

/** The template columns restore reads. Never the annotation or provenance. */
export interface TemplateWordingRow {
  id: string;
  name: string;
  prompt: string;
  first_session_description: string | null;
}

/**
 * How a row's wording was resolved.
 *  current_default  linked to an ACTIVE, valid template row: its values apply.
 *  retired_or_missing linked, but the template row is archived, absent, or not
 *                   in the template team (including another real team's id).
 *  anomalous        linked to an active template row that fails the template-side
 *                   limits (the team Add rules, code points): unusable, restores the team copy.
 *  unlinked         is_default with no template_topic_id: team copy, no name match.
 *  custom           not a default: the template is never consulted.
 */
export type RestoreWordingClass = "current_default" | "retired_or_missing" | "anomalous" | "unlinked" | "custom";

export interface ClassifiedRestoreRow {
  id: string;
  wordingClass: RestoreWordingClass;
  appliedName: string;
  appliedPrompt: string;
  /** NULL is preserved (never coerced to empty). */
  appliedDescription: string | null;
  changedFields: RestoreChangedField[];
  /** Absent for a custom topic. */
  wordingSource?: RestoreWordingSource;
  /** Only for `anomalous`: the template topic id and a reason code, never text. */
  anomaly?: { templateTopicId: string; reason: string };
}

function teamCopy(row: RestoreCandidateRow, wordingClass: RestoreWordingClass): ClassifiedRestoreRow {
  const out: ClassifiedRestoreRow = {
    id: row.id,
    wordingClass,
    appliedName: row.name,
    appliedPrompt: row.prompt,
    appliedDescription: row.first_session_description,
    changedFields: [],
  };
  if (wordingClass !== "custom") out.wordingSource = "team_copy";
  return out;
}

/** Exact string equality; NULL and the empty string are both "no description". */
function descriptionsDiffer(a: string | null, b: string | null): boolean {
  return (a ?? "") !== (b ?? "");
}

/** Pure classifier (1.1a). `templates` are the rows already fetched. */
export function classifyRestoreRows(
  rows: readonly RestoreCandidateRow[],
  templates: readonly TemplateWordingRow[],
): ClassifiedRestoreRow[] {
  const byId = new Map(templates.map((t) => [t.id, t]));
  return rows.map((row) => {
    if (!row.is_default) return teamCopy(row, "custom");
    if (row.template_topic_id === null) return teamCopy(row, "unlinked");

    const tpl = byId.get(row.template_topic_id);
    if (!tpl) return teamCopy(row, "retired_or_missing");

    const invalid = firstInvalidTopicField({
      name: tpl.name,
      prompt: tpl.prompt,
      firstSessionDescription: tpl.first_session_description,
    });
    if (invalid !== null) {
      return {
        ...teamCopy(row, "anomalous"),
        anomaly: { templateTopicId: tpl.id, reason: `invalid_${invalid}` },
      };
    }

    const changedFields: RestoreChangedField[] = [];
    // Name and prompt are written trimmed (#326 D5), so compare the trimmed template value.
    const appliedName = tpl.name.trim();
    const appliedPrompt = tpl.prompt.trim();
    if (appliedName !== row.name) changedFields.push("name");
    if (appliedPrompt !== row.prompt) changedFields.push("prompt");
    if (descriptionsDiffer(tpl.first_session_description, row.first_session_description)) {
      changedFields.push("firstSessionDescription");
    }
    return {
      id: row.id,
      wordingClass: "current_default",
      appliedName,
      appliedPrompt,
      appliedDescription: tpl.first_session_description,
      changedFields,
      wordingSource: "current_default",
    };
  });
}

/** The classified entry for a row id; throws if the one-entry-per-input invariant ever breaks. */
export function getClassifiedOrThrow(byId: ReadonlyMap<string, ClassifiedRestoreRow>, id: string): ClassifiedRestoreRow {
  const found = byId.get(id);
  if (!found) throw new Error(`restore wording missing for topic ${id}`);
  return found;
}

/** Throws: for a `?? ` fallback where one classified entry per input row is guaranteed. */
export function failMissingWording(id: string): never {
  throw new Error(`restore wording missing for topic ${id}`);
}

/** Anything with a pg-style `query` (a PoolClient inside the team lock, or the pool). */
export interface Queryable {
  query<R = unknown>(text: string, values?: unknown[]): Promise<{ rows: R[] }>;
}

/**
 * Template read (1.1b). ONE plain SELECT (no FOR SHARE, no sentinel advisory
 * lock), `$2` bound to the DEFAULT_TOPICS_TEAM_ID constant and never to
 * request, team-row or linked-row data. Errors propagate: fail closed, never
 * treated as "retired" (a silent stale-wording restore is the defect #310
 * fixes). No query when there is nothing to look up.
 */
export async function readTemplateRows(db: Queryable, templateTopicIds: readonly string[]): Promise<TemplateWordingRow[]> {
  if (templateTopicIds.length === 0) return [];
  const result = await db.query<TemplateWordingRow>(
    `SELECT id, name, prompt, first_session_description FROM topics WHERE id = ANY($1) AND team_id = $2 AND status = 'active'`,
    [[...templateTopicIds], DEFAULT_TOPICS_TEAM_ID],
  );
  return result.rows;
}

/**
 * Restore wrapper (1.1c). Reads the template rows for the linked default rows
 * (one statement), classifies every row, and reports each anomalous template
 * row once through `warn` (template topic id and reason code only, never
 * text). Executes no topics write.
 */
export async function resolveRestoreWording(
  db: Queryable,
  rows: readonly RestoreCandidateRow[],
  warn?: (anomaly: { templateTopicId: string; reason: string }) => void,
): Promise<ClassifiedRestoreRow[]> {
  const linkedIds = [
    ...new Set(rows.filter((r) => r.is_default && r.template_topic_id !== null).map((r) => r.template_topic_id as string)),
  ];
  const templates = await readTemplateRows(db, linkedIds);
  const classified = classifyRestoreRows(rows, templates);
  if (warn) {
    const warned = new Set<string>();
    for (const c of classified) {
      if (c.anomaly && !warned.has(c.anomaly.templateTopicId)) {
        warned.add(c.anomaly.templateTopicId);
        warn(c.anomaly);
      }
    }
  }
  return classified;
}
