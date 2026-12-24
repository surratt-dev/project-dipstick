# Sync drift review: Solution Architect (Ingrid Sollenberger)

Scope: synced main specs (restore-at-current-default-wording, restore-topic, bulk-restore-default-topics, default-topic-provisioning, topic-management-screen), docs (REST API Contract, BRD, High-Level Architecture, use case 08, docs/deployment.md) against code under packages/. Read-only review; no files modified.

Overall: the five named specs, the REST contract, HLA (d)/(h)/(j) and the code agree on the core behaviour (applied name, changedFields/wordingSource, audit shape, fail-closed read, 800-point template description, lock, ordering, TOPIC-002 `appliedName`, `defaultTopicsNotActive` template name). Drift remains in adjacent main specs and docs that were not touched by the sync, plus two in-scope wording or number mismatches.

## Drifts

### D1. docs/deployment.md "Anomalous template row": description limit says 500, code and spec say 800 code points
- File/line: `docs/deployment.md` line 489 ("a description over 500").
- Code: `packages/backend/src/sessions/topic-field-validation.ts` `isValidTemplateDescription` (DESCRIPTION_MAX = 800 code points, `default-topic-validation.ts:36`); spec `restore-at-current-default-wording` "Retired, missing and unlinked" requirement (800; the team Add 500 does not apply to the template).
- Effect: an operator would believe an 501-800 character template description triggers `restore.template_row_anomalous`; it does not. The runbook is the operator's only guide to the warning.
- Verdict: **fix needed** (change to "over 800 code points").

### D2. `admin-default-topic-maintenance` main spec still pins the old scope statement and rename notice, and says template edits never reach existing teams
- File/lines: `openspec/specs/admin-default-topic-maintenance/spec.md` line 233 (scope text "Existing teams keep their current topics."), lines 352-356 (requirement title "existing teams keep their own copy" and the pinned `RENAME_NOTICE` text), line 247 ("Zero-topic recovery (assign-defaults) is the only existing path that reads the current template for an existing team").
- Code: `packages/backend/src/sessions/default-topic-maintenance.ts` `SCOPE_STATEMENT` / `RENAME_NOTICE` now carry the new restore-propagation text; `restore-wording.ts` reads the template for existing teams (a second path). The restore-at-current-default-wording spec ("Administrator-facing #216 statements") and the REST contract (line ~1190, ~1204) already carry the new text.
- Effect: two main specs now assert contradictory exact strings; whoever next syncs or tests against admin-default-topic-maintenance will pin the old text. Line 247's "only existing path" is false (restore now reads the sentinel; the "no maintenance operation reads or writes a real team's rows" half remains true).
- Verdict: **fix needed** (this spec was not in the sync set; add a delta/sync for it).

### D3. `default-topic-provisioning` spec line 555 forbids using the link to propagate template edits
- File/line: `openspec/specs/default-topic-provisioning/spec.md` 555 ("The link means identity ... it SHALL NOT be used to propagate template edits to any team, session or snapshot (BRD 6.4)"; also "a database uniqueness guarantee is deferred to #310").
- Code/docs: restore now copies the template's name, prompt and description into the linked row (`routes/topics.ts` restore UPDATE, `restore-wording.ts`); HLA (h) explicitly records that this reopen trigger was hit by #310 and is assessed in (j).
- Effect: the same spec file now contradicts the capability that changed it (the requirement at 604 was updated, 555 was not). No uniqueness guarantee was added by #310, so that clause is also stale (the duplicates are handled by ordering).
- Verdict: **fix needed** (restate: the link may be read to resolve restore wording; it SHALL NOT propagate edits to active rows, sessions or snapshots; drop or reword the "deferred to #310" clause).

### D4. Use case 08 line 196 still quotes the old scope statement
- File/line: `requirements/use cases/08 - Topic Management - Use Cases.md` line 196 ("... together with the statement 'Applies to teams created from now on. Existing teams keep their current topics.'").
- Code: `SCOPE_STATEMENT` is now "Applies to teams created from now on. Existing teams keep their active topics as they are; an existing team that restores this topic from its archive gets this wording." Line 233 of the same file was updated; line 232 ("Existing teams keep their copy") is acceptable because it is about copy-on-create.
- Verdict: **fix needed** (line 196 only).

### D5. 409 message when the applied name equals the clicked name for a linked default: spec text and code disagree
- Files: `openspec/specs/restore-topic/spec.md` line 113 and `restore-at-current-default-wording` ("Active-name uniqueness" requirement) say the message is the `"<template name>" (restoring "<clicked name>") ...` form, with the unchanged legacy text only "for a non-linked or custom topic". Code `routes/topics.ts` (sendTopicNameActive call, ~line 1750) and REST contract ("when they are equal (a custom or unlinked topic, or an unrenamed default) the message is the unchanged text") use the legacy text whenever applied name equals clicked name, including an unrenamed linked default.
- Effect: for a linked, unrenamed default colliding with an active topic, spec says new-form message, code and contract send the legacy message. The screen shows client-owned text either way and no API consumer branches on message text, so risk is low, but the three artefacts should agree.
- Verdict: **fix needed** (low). Cheapest fix: amend the two specs to say "when the applied name differs from the clicked name ... otherwise the unchanged text", matching code and the REST contract.

### D6. BRD line 329 (#216 traceability note) still lists #310 as an open follow-up and says existing teams "keep the copy they were given"
- File/line: `requirements/BRD.md` 329 ("canonical wording on restore (#310, which depends on #311)" listed among not-yet-done follow-ups; "A change applies to teams created from now on only; existing teams keep the copy they were given").
- Context: lines 345-351 were updated and FR-8.6a is added, so the file is internally inconsistent in tense only; the substance (active topics unchanged) is still true.
- Verdict: **fix needed** (cosmetic; one clause: "shipped, see FR-8.6a" and "until they restore it from the archive").

## Checked, no drift

- `restore-at-current-default-wording` requirements 1-6 vs `sessions/restore-wording.ts`, `routes/topics.ts` (single and bulk), `routes/content.ts`: classes, exact string comparison with NULL = empty description, `wordingSource` absent for custom, fail-closed template read (errors propagate; timing floor added on the single error path), one plain SELECT bound to `DEFAULT_TOPICS_TEAM_ID` with explicit columns, `updated_at` only when a field changed, audit field names only. Verdict: none.
- `bulk-restore-default-topics`: planner fed applied names, skipped name is the applied name, restore order display_order then id, response/audit shape. Verdict: none.
- `default-topic-provisioning` line 606 vs `content.ts` `defaultTopicsNotActive` (template name for linked and unlinked, suppression on template name, no new field). Verdict: none.
- `topic-management-screen` new requirement vs `TopicManagementPage.tsx` and `bulkRestoreCopy.ts`: strings, `role="status"`, set after refetch, cleared via `clearScreenMessage`, bulk line keyed by id with applied name, preview and confirm dialog use `appliedName`. Verdict: none.
- REST API Contract (TOPIC-002 `appliedName`, TOPIC-005 `changedFields`/`wordingSource`, bulk entry shape, audit, scope/notice text, accepted consequences) vs `packages/shared/src/types/topic.ts`. Verdict: none.
- HLA (d), (h), (j) vs code (read-only constant-sentinel scope, no lock, lock applies to admin). Verdict: none.
- docs/deployment.md other paragraphs (fail closed, audit content, reason codes `invalid_name|invalid_prompt|invalid_firstSessionDescription`, warn log name and fields, deploy ordering) vs code. Verdict: none apart from D1.
- BRD FR-8.6a and acceptance table vs specs. Verdict: none.

## Summary

| # | Item | Verdict |
|---|------|---------|
| D1 | deployment.md description limit 500 vs 800 | fix needed |
| D2 | admin-default-topic-maintenance stale scope/notice/"only path" | fix needed |
| D3 | default-topic-provisioning 555 "SHALL NOT propagate" / "deferred to #310" | fix needed |
| D4 | Use case 08 line 196 old scope statement | fix needed |
| D5 | 409 message form for unrenamed linked default | fix needed (low) |
| D6 | BRD 329 stale tense | fix needed (cosmetic) |
