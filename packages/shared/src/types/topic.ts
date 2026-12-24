import type { VoteType } from "./vote.js";

export type TopicStatus = "active" | "archived";

export interface Topic {
  id: string;
  teamId: string;
  name: string;
  prompt: string;
  voteType: VoteType;
  displayOrder: number;
  status: TopicStatus;
  isDefault: boolean;
  firstSessionDescription: string | null;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
  // topic-annotation (design.md Decision 8). Optional so no existing fixture
  // breaks. TOPIC-001 (GET /api/v1/teams/:teamId/topics) deliberately does
  // NOT return these: it has no consumer. EMs are denied there (#187), but
  // the annotation is still not returned until a consumer exists. No response
  // may be typed as Topic[] to carry them without that decision being revisited.
  teamAnnotation?: string | null;
  annotationUpdatedBy?: ArchivedByProvenance | null;
  annotationUpdatedAt?: Date | null;
}

// ---------------------------------------------------------------------------
// TOPIC-003 — POST /api/v1/teams/:teamId/topics (Add Custom Topic).
// topic-add-form-and-empty-state design.md Decision 9: one compile-time
// contract shared by the Topic Management screen's add form and the
// backend validator (whose 422 `error.field` is typed
// `keyof AddCustomTopicRequest`).
// ---------------------------------------------------------------------------
export interface AddCustomTopicRequest {
  name: string;
  prompt: string;
  voteType: VoteType;
  // Optional; null or omitted means "no description". The server does not
  // trim it, so the screen sends the trimmed text or null.
  firstSessionDescription?: string | null;
}

// Deliberately omits firstSessionDescription (and the annotation fields):
// TOPIC-003 does not echo the description, so the screen refetches
// TOPIC-002 after a 201 rather than building a row from this body.
export interface AddCustomTopicResponse {
  topicId: string;
  name: string;
  prompt: string;
  voteType: VoteType;
  displayOrder: number;
  isDefault: false;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// POST /api/v1/teams/:teamId/topics/assign-defaults (zero-topic-team-recovery
// #200, design.md D1/D2). Takes no request body. 201 body: the number of
// topics written, which is also the count in the success line the Topic
// Management screen shows ("{n} default topic(s) assigned."), so the screen
// never hardcodes the template's size. Never carries topic text or the
// template team's id.
// ---------------------------------------------------------------------------
export interface AssignDefaultsResponse {
  topicCount: number;
}

// ---------------------------------------------------------------------------
// Why a team's topics are locked — template-team-not-usable (#214) design.md
// D6. Set beside isCustomizationLocked on TOPIC-001 and TOPIC-002, both from
// the backend's one getTopicLockState (auth/topic-lock-state.ts), so the two
// can never disagree.
//   "first_session"      — a team that has not completed its first session.
//   "canonical_defaults" — the __default_topics__ template team: the
//                          canonical default topics, never editable here.
//   null                 — unlocked.
// The Topic Management screen chooses its copy from this value only.
// ---------------------------------------------------------------------------
export type TopicLockReason = "first_session" | "canonical_defaults" | null;

// ---------------------------------------------------------------------------
// TOPIC-001 — GET /api/v1/teams/:teamId/topics (content.ts). The rows are
// returned as the database names them; no other field is selected (the
// annotation is deliberately absent, see Topic above).
// ---------------------------------------------------------------------------
export interface ActiveTopicRow {
  id: string;
  name: string;
  prompt: string;
  vote_type: VoteType;
  display_order: number;
  status: TopicStatus;
}

export interface GetActiveTopicsResponse {
  teamId: string;
  topics: ActiveTopicRow[];
  isCustomizationLocked: boolean;
  lockReason: TopicLockReason;
}

// ---------------------------------------------------------------------------
// TOPIC-002 — GET /api/v1/teams/:teamId/topics/all (remove-topic, design.md
// Decision 9/6). Used by the Topic Management screen.
// ---------------------------------------------------------------------------
export interface ArchivedByProvenance {
  userId: string;
  displayName: string;
}

export interface GetAllTopicsResponse {
  teamId: string;
  // Not in the originally drafted TOPIC-002 contract — added so the Topic
  // Management screen's remove-confirmation dialog can name the team, per
  // `specs/topic-management-screen/spec.md`'s "The confirmation names both
  // the topic and the team" requirement (design.md Decision 10). No other
  // endpoint reachable by a standing, non-member facilitator returns a
  // team's display name.
  teamName: string;
  isCustomizationLocked: boolean;
  // #214: why isCustomizationLocked is true (null when unlocked). The screen
  // shows the canonical-defaults treatment for "canonical_defaults".
  lockReason: TopicLockReason;
  // topic-annotation design.md Decision 8: true for a standing facilitator,
  // false for an application_admin (TOPIC-007 is facilitator-only, FR-8.7).
  // Presentation only -- TOPIC-007 enforces independently.
  canEditAnnotations: boolean;
  // True for every caller TOPIC-002 admits: a standing facilitator or an
  // application_admin (BRD FR-8.2). Must never be merged with
  // canEditAnnotations, whose admin exclusion (FR-8.7) is permanent.
  // Presentation only -- TOPIC-003 enforces authorization and the lock
  // independently. Does not consider isCustomizationLocked.
  canAddTopics: boolean;
  // zero-topic-team-recovery (#200) design.md D6: true if and only if the
  // caller is an application_admin, the team has zero ACTIVE topics, and the
  // team is not the template team; false in every other case. Computed with
  // the same isApplicationAdmin predicate the assign-defaults endpoint
  // authorizes with. Presentation only -- the endpoint enforces its own
  // authorization and precondition, and nothing reads this back from a
  // client. Required here so the backend cannot forget it; the screen reads
  // `=== true`, so a missing value (an older backend) renders no button. Does
  // not consider isCustomizationLocked: an unlocked zero-topic team still
  // reports true for an admin, and the screen shows its normal Add control
  // there, not the Assign button.
  canAssignDefaults: boolean;
  active: Array<{
    topicId: string;
    name: string;
    prompt: string;
    voteType: VoteType;
    displayOrder: number;
    isDefault: boolean;
    // View Active Topic Configuration's existing acceptance criteria
    // ("prompt, vote type, and description") — not in the originally
    // drafted TOPIC-002 contract; added here so the Topic Management
    // screen's active list can satisfy that AC (remove-topic Task 9.2).
    firstSessionDescription: string | null;
    // topic-annotation: the team's definition ("Our team's definition") and
    // provenance of its last change. Admins receive these read-only.
    teamAnnotation: string | null;
    annotationUpdatedAt: string | null;
    annotationUpdatedBy: ArchivedByProvenance | null;
    createdAt: string;
    updatedAt: string;
  }>;
  archived: Array<{
    topicId: string;
    name: string;
    prompt: string;
    voteType: VoteType;
    isDefault: boolean;
    // restore-default-topics-current-template D18: the name a restore would
    // apply: the template's current name for an is_default row linked to an
    // ACTIVE, valid template topic, otherwise the row's own name. Required so
    // the client needs no `??`. Feed this (not `name`) to planDefaultRestore.
    appliedName: string;
    // bulk-restore-default-topics D19: the row's stored display_order (a
    // best-effort, possibly stale or tied sort key, never a slot to return to).
    displayOrder: number;
    archivedAt: string;
    // Facilitator-visible provenance (design.md Decision 6) — null only for
    // a pre-existing row archived before the archived_by column existed;
    // none exist today.
    archivedBy: ArchivedByProvenance | null;
    // re-add-removed-topic, design.md Decision 4 — null for a topic that
    // has never been restored. A topic archived and restored more than once
    // shows only the most recent restore event, the same stated limitation
    // archivedAt/archivedBy already carry for multiple archive events.
    restoredAt: string | null;
    restoredBy: ArchivedByProvenance | null;
    // topic-annotation: carried on archived entries so the facilitator can
    // see what returns on restore (displayed read-only).
    teamAnnotation: string | null;
    annotationUpdatedAt: string | null;
    annotationUpdatedBy: ArchivedByProvenance | null;
  }>;
  defaultTopicsNotActive: Array<{
    topicId: string;
    name: string;
    isArchived: boolean;
  }>;
}

// ---------------------------------------------------------------------------
// TOPIC-004 — DELETE /api/v1/teams/:teamId/topics/:topicId (remove-topic,
// design.md Decision 1/3/5).
// ---------------------------------------------------------------------------
export interface ArchiveTopicResponse {
  topicId: string;
  status: "archived";
  archivedAt: string;
}

export interface ArchiveTopicConfirmationRequired {
  requiresConfirmation: true;
  reason: "openActionItems";
  openActionItemCount: number;
  openActionItems: Array<{ actionItemId: string; description: string }>;
  message: string;
}

// ---------------------------------------------------------------------------
// TOPIC-005 — POST /api/v1/teams/:teamId/topics/:topicId/restore
// (re-add-removed-topic, design.md Decision 1/3/4).
// ---------------------------------------------------------------------------
// restore-default-topics-current-template (#310) D2: which fields a restore
// changed, and where the applied wording came from. Names only, never text.
export type RestoreChangedField = "name" | "prompt" | "firstSessionDescription";
export type RestoreWordingSource = "current_default" | "team_copy";

export interface RestoreTopicResponse {
  topicId: string;
  name: string;
  status: "active";
  displayOrder: number;
  restoredAt: string;
  // Always present (`[]` when nothing changed), so consumers need no `?? []`.
  changedFields: RestoreChangedField[];
  // Present only when the restored topic is_default; ABSENT for a custom
  // topic. Consumers treat absent as "no line".
  wordingSource?: RestoreWordingSource;
}

// ---------------------------------------------------------------------------
// TOPIC-006 — PUT /api/v1/teams/:teamId/topics/order (reorder-topics,
// design.md Decision 2/7/8).
// ---------------------------------------------------------------------------
export interface ReorderTopicsRequest {
  orderedTopicIds: string[];
}

// Named so the Topic Management screen's 200 handler has a type to map
// against when it patches data.active in response order (design.md
// Decision 8). displayOrder is 1-based and dense (1..N) after a save that
// changes the order; on a no-op save it is the stored value, which may have
// gaps left by archives.
export interface ReorderedTopic {
  topicId: string;
  name: string;
  displayOrder: number;
}

export interface ReorderTopicsResponse {
  topics: ReorderedTopic[];
  // Creation time of the team's lobby/pre_session/active/wrap_up session, if
  // one exists. Always null for an application_admin (design.md Decision 7).
  openSessionCreatedAt: string | null;
}

// ---------------------------------------------------------------------------
// TOPIC-007 — PUT /api/v1/teams/:teamId/topics/:topicId/annotation
// (topic-annotation, design.md Decision 3/6). Facilitator-only (FR-8.7).
// ---------------------------------------------------------------------------
export interface UpdateTopicAnnotationRequest {
  // Required string. An empty value after "\r\n" -> "\n" and trim clears the
  // definition; null is rejected (422), never an alias for clear.
  annotation: string;
}

export interface UpdateTopicAnnotationResponse {
  topicId: string;
  teamAnnotation: string | null;
  annotationUpdatedAt: string | null;
  // Non-null only when both the user id and display name are present.
  annotationUpdatedBy: ArchivedByProvenance | null;
}

// ---------------------------------------------------------------------------
// TOPIC-007 annotation rules shared by client and server (topic-annotation
// design.md Decisions 3 and 10; implementation review S-2). The Topic
// Management screen's dirty / unchanged / clear comparisons and its
// character count must agree exactly with what TOPIC-007 stores, so both
// sides import these rather than each keeping its own copy. The
// character-rejection rules stay server-only (Decision 3).
// ---------------------------------------------------------------------------

// Maximum length of a normalized team definition, in UTF-16 code units
// (String.length -- the same unit as a browser <textarea maxlength>).
export const MAX_ANNOTATION_LENGTH = 500;

// "\r\n" -> "\n", then trim (interior whitespace kept). An empty result
// means "clear".
export function normalizeAnnotation(value: string): string {
  return value.replace(/\r\n/g, "\n").trim();
}

// ---------------------------------------------------------------------------
// POST /api/v1/teams/:teamId/topics/restore-defaults (bulk-restore-default-
// topics, design.md D15/D19). Bulk restore of every restorable archived
// default.
// ---------------------------------------------------------------------------

// Normalized-name rule for the bulk restore duplicate check. A UX and
// duplicate hint, NOT an identity check: never use it for uniqueness or any
// access decision. Deliberately `trim().toLowerCase()` with no locale
// argument and no NFC/NFD normalization (recorded decision).
export function normalizeTopicNameForMatch(name: string): string {
  return name.trim().toLowerCase();
}

// ---------------------------------------------------------------------------
// enforce-active-name-duplicate-rule (#299) D1/D4. One finder shared by the
// Add and single-restore handlers and the Add form's client hint. Bulk
// restore deliberately does NOT call it (planDefaultRestore keeps its own
// seen-set); the parity pairs below guard the two against drifting.
// ---------------------------------------------------------------------------
export interface ActiveTopicForNameCheck {
  id: string;
  name: string;
  displayOrder: number;
}

/**
 * First ACTIVE topic whose normalized name equals the candidate's, ordered by
 * displayOrder ascending then id ascending; null when none. The caller
 * passes active topics only. A duplicate-prevention rule, not a uniqueness
 * guarantee: existing duplicates are not affected.
 */
export function findActiveNameConflict(
  activeTopics: readonly ActiveTopicForNameCheck[],
  candidateName: string,
): { id: string; name: string } | null {
  const key = normalizeTopicNameForMatch(candidateName);
  let best: ActiveTopicForNameCheck | null = null;
  for (const t of activeTopics) {
    if (normalizeTopicNameForMatch(t.name) !== key) continue;
    if (
      best === null ||
      t.displayOrder < best.displayOrder ||
      (t.displayOrder === best.displayOrder && t.id < best.id)
    ) {
      best = t;
    }
  }
  return best === null ? null : { id: best.id, name: best.name };
}

/**
 * restore-default-topics-current-template (#310) D6: the contract message of a
 * single restore's 409 TOPIC_NAME_ACTIVE when the restore would RENAME the
 * topic (applied template name differs from the clicked row's name). One
 * definition for the server (the response message) and the Topic Management
 * screen (its client-owned text embeds this sentence), so they cannot drift.
 * Response-only: never logged or audited.
 */
export function restoreRenamedNameActiveMessage(appliedName: string, clickedName: string): string {
  return `"${appliedName}" (restoring "${clickedName}") is already in use by an active topic. Archive that topic first, or leave this one archived.`;
}

export const TOPIC_NAME_ACTIVE_CODE = "TOPIC_NAME_ACTIVE";
export const TOPIC_CUSTOMIZATION_LOCKED_CODE = "TOPIC_CUSTOMIZATION_LOCKED";

/**
 * 409 error bodies of Add (TOPIC-003) and single restore (TOPIC-005),
 * discriminated on `code`. Callers branch on `code`, never on a bare 409.
 * `conflictingName` is the stored name: a string, possibly empty, never null.
 */
export type TopicNameActiveError = {
  category: "precondition_failed";
  code: typeof TOPIC_NAME_ACTIVE_CODE;
  message: string;
  correlationId: string;
  conflictingTopicId: string;
  conflictingName: string;
};
export type TopicCustomizationLockedError = {
  category: "precondition_failed";
  code: typeof TOPIC_CUSTOMIZATION_LOCKED_CODE;
  message: string;
  correlationId: string;
};
export type TopicConflictError = TopicNameActiveError | TopicCustomizationLockedError;

/**
 * Parity name pairs [existing, candidate, isDuplicate]. ONE fixture consumed
 * by the pure-function, route-level and client legs. "Add" for an empty
 * candidate is 422 before the rule runs; the route leg handles that.
 */
export const TOPIC_NAME_PARITY_PAIRS: ReadonlyArray<{ existing: string; candidate: string; duplicate: boolean }> = [
  { existing: "Safety", candidate: "safety", duplicate: true },
  { existing: "Safety", candidate: " Safety ", duplicate: true },
  { existing: "Safety", candidate: "Safety ", duplicate: true },
  { existing: " Safety ", candidate: "Safety", duplicate: true },
  { existing: "Équipe", candidate: "Equipe", duplicate: false },
  { existing: "\u00e9quipe", candidate: "e\u0301quipe", duplicate: false },
  { existing: "A B", candidate: "A  B", duplicate: false },
  { existing: "", candidate: "", duplicate: true },
];

export const BULK_RESTORE_SKIP_NAME_ACTIVE = "NAME_ACTIVE";

export interface ArchivedDefaultForPlan {
  id: string;
  name: string;
  displayOrder: number;
}

export interface DefaultRestorePlan {
  /** In restore order: the i-th entry receives position base + 1 + i. */
  restore: Array<{ id: string; name: string }>;
  /** In restore order. */
  skipped: Array<{ id: string; name: string; reason: "NAME_ACTIVE" }>;
}

// planDefaultRestore is the ONLY same-name rule the UI or server may use for
// bulk restore availability. `defaultTopicsNotActive` (GET /topics/all) and
// `findDuplicate` (addCustomTopic.ts) MUST NOT be reused for it. Pure and
// deterministic: sort by prior displayOrder ascending then id ascending,
// then walk sequentially; each restored name joins the seen set so a later
// same-named row is skipped.
export function planDefaultRestore(
  archivedDefaults: readonly ArchivedDefaultForPlan[],
  activeNames: readonly string[],
): DefaultRestorePlan {
  const sorted = [...archivedDefaults].sort((a, b) => {
    if (a.displayOrder !== b.displayOrder) return a.displayOrder - b.displayOrder;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  const seen = new Set(activeNames.map(normalizeTopicNameForMatch));
  const plan: DefaultRestorePlan = { restore: [], skipped: [] };
  for (const row of sorted) {
    const key = normalizeTopicNameForMatch(row.name);
    if (seen.has(key)) {
      plan.skipped.push({ id: row.id, name: row.name, reason: BULK_RESTORE_SKIP_NAME_ACTIVE });
    } else {
      seen.add(key);
      plan.restore.push({ id: row.id, name: row.name });
    }
  }
  return plan;
}

// `reason` is open: "NAME_ACTIVE" is the only value today; clients must
// render an unknown reason generically.
export type BulkRestoreSkipReason = "NAME_ACTIVE" | (string & {});

export interface RestoreDefaultsResponse {
  // changedFields is always present; wordingSource only for is_default rows
  // (absent for a custom topic). Skipped entries carry neither.
  restored: Array<{
    topicId: string;
    name: string;
    displayOrder: number;
    changedFields: RestoreChangedField[];
    wordingSource?: RestoreWordingSource;
  }>;
  skipped: Array<{ topicId: string; name: string; reason: BulkRestoreSkipReason }>;
}
