# BA review of exploration notes: restore default topics at current template wording (#310)

Reviewer: Marcus Delgado, Business Analyst

## Verdict

The grounding (section 1) is strong, and the (a) overwrite-always recommendation is defensible. But the notes are written as design commentary, not requirements. Several statements are only "recommend" or "settle in design" and would force engineers to come back with "what did you mean?". Below: what is too vague, what needs a decision before the proposal, and concrete acceptance conditions.

## A. Clarifications needed (decisions, not design details)

1. **"No team edit path" is an assumption the whole recommendation rests on (open item 1).** Who confirms it, and by when? If a team-edit feature is on the backlog, (a) destroys team work. Needs an owner and a yes/no before the proposal, not "confirm later". Proposed requirement: "The system SHALL treat a team's default-topic copy as non-editable for name, prompt, vote type and description; this requirement is revisited if any team-side edit capability is introduced."
2. **Who is the actor and what is the user need?** Notes lean on Devon's lens, but no requirement is stated in user terms. Need the stated need: "As a facilitator restoring a default topic, I get the question as the organization currently defines it." Traceability to FR-8.6 should be explicit.
3. **Single vs bulk restore parity.** Notes say both overwrite, but the single restore never read the template and the notes do not say whether a facilitator choosing one archived topic should expect current wording. Confirm: yes, both.
4. **Archived-template fallback is a product decision disguised as an edge case.** Restoring "the team's own copy as is" means a retired default can come back with stale wording and no signal. Is the facilitator told the default was retired? Decide: silent, or surface a flag.
5. **Unlinked default (NULL link).** "Recommend keep 404" is ambiguous: 404 on what call, for which id? Define exactly which request returns 404 and what the user sees. Also state what happens to such rows in bulk restore (restored as-is? skipped? reported?).
6. **Renamed template plus restore: list shows which name?** Notes say "the name it will come back under", but the section 2 failure mode accepts a stale list. Pick one and state the response must report the name actually applied.
7. **Mid-air template edit.** "Acceptable but the response must say what was restored" is the only requirement here; specify fields (see C4).

## B. Vague or hand-wavy phrases to remove or sharpen

| Phrase | Problem |
|---|---|
| "content-free surface of the fact" | Unspecified. What does the user see? |
| "e.g. a `wordingUpdated` boolean ... or `changedFields` names only" | Two options left open; pick one (open item 2). Requirements cannot say "e.g.". |
| "Accepted; note in the contract" (annotation reads oddly) | Who accepts? What is the note? Define annotation handling as a requirement (kept, unchanged), and whether the UI shows the annotation next to the new prompt. |
| "Settle in design" (several rows linked to one default) | Observable behavior is a business rule, not a design detail: which row wins? |
| "bulk appends in prior-order sequence" | Prior order of what, when names change? State the ordering key. |
| "Template lock vs team lock ordering needs a deadlock check" | A non-functional need: state as "no torn read; a restore sees either the entire old or entire new template row". |
| "I did not locate the #188 code" | Unverified claim carried into "Unchanged by design". Mark as unverified assumption or verify first. |
| "Surprise ... no hint" | Define the hint (C4). |
| "revisit with (c) in full or (b)" | Fine as an assumption, but record it as a numbered assumption with a trigger. |

## C. Suggested acceptance conditions (Given/When/Then)

1. **Wording refresh.** Given a team's archived default linked to an active template row whose name, prompt or description differ, When the facilitator restores it (single or bulk), Then the team topic is active with the template's current name, prompt and first-session description, vote type matching the template, and `display_order` placed last.
2. **Annotation preserved.** Given the same topic has a team annotation, When restored, Then annotation text, annotation provenance and `template_topic_id` are unchanged.
3. **History untouched.** Given completed or in-progress sessions that included the topic, When it is restored with new wording, Then those sessions' topic name, prompt and annotation snapshots are unchanged.
4. **Signal.** When a restore changes any of name, prompt or description, Then the response flags each restored topic as changed (field names only, no text) and the UI shows "Restored with the current default wording". When nothing changed, no flag. Audit and log entries for the restore contain field names only, never topic text.
5. **Rename collision, single.** Given the template renamed "Pawns" to "Delivery" and the team has an active topic "Delivery", When restoring the archived "Pawns" row, Then the request fails with 409 `TOPIC_NAME_ACTIVE` and the archived row is unchanged (name, prompt, status).
6. **Rename collision, bulk.** Same setup via restore-defaults: the topic is skipped with reason `NAME_ACTIVE`, evaluated on the template name; the archived row is unchanged and the skip is reported.
7. **Duplicate-linked rows.** Given two archived rows linked to one default, When bulk restore runs, Then exactly one is restored and the other is skipped as `NAME_ACTIVE`; define deterministically which (suggest: earliest prior order, then id, as today).
8. **Retired template.** Given the linked template row is archived, When the team restores its archived copy, Then it returns with the team's own wording, is not offered by the default-restore list, and (decision A4) is/is not flagged.
9. **Unlinked default.** Given an archived default with NULL link, When restored, Then wording is unchanged and no name matching is attempted; state the bulk result explicitly.
10. **Custom topic.** Given an archived non-default topic, When restored, Then behavior is identical to today and the template is not read.
11. **Concurrency.** Given the template is edited during a restore, Then the restored row reflects one complete template version, never a mix of old and new fields.
12. **Guards.** Locked team still refuses restore; template team cannot be restored into; no write ever touches the template; no cross-team effect; authorization, CSRF and rate limits unchanged.
13. **List display.** The default-topics-not-active list shows the name the topic will be restored under (or states otherwise per decision A6).

## D. Suggested rewrite of the core requirement

> **FR-8.6a (restore at canonical wording).** When a team restores an archived default topic that is linked to an active template topic, the system SHALL set the team topic's name, prompt, vote type and first-session description to the template's current values at the moment of restore, SHALL preserve the team's annotation and provenance, SHALL NOT alter any past or in-progress session snapshot, and SHALL tell the restorer which fields changed (names only). Where no active linked template topic exists (retired or unlinked), the system SHALL restore the team's own copy unchanged. All active-name uniqueness checks SHALL use the name the topic will carry after restore.

## E. Gaps not covered by the notes

- **Zero-impact state:** what does the UI show when a restore changes nothing? (Avoid noise; the flag must be absent, not "false changed".)
- **Rename is a stated exception to "topic names immutable".** Record it as an explicit business rule so it is not later read as a bug.
- **Rollback/recovery:** a team that dislikes the new wording has no way back (no old text stored). State that this is accepted and who accepted it (Devon / product owner).
- **Cross-team comparability** is the stated motive; no measurable outcome. Optional: success = a restored default is textually identical to the template for 100% of linked rows.
- **Docs list (section 6) is good**; add a traceability row tying FR-8.6 to the acceptance conditions above, and use case 08 alternate flows for collision, retired and unlinked cases.

## F. Items to resolve before the proposal (ordered)

1. Confirm no team-edit path/plans (owner + date).
2. Pick the signal shape (A/B above) and UI copy.
3. Decide retired-template flagging (A4).
4. Specify unlinked-entry behavior for single and bulk (A5).
5. Decide list-display name on rename (A6).
6. Verify #188 behavior rather than assume it.
