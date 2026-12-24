# Sync drift review (Solution Architect), change reconcile-topic-text-limits (#326)

Verdict: **no material drift.** Code, synced main specs, REST contract, deployment guide and HLA agree on every number, unit and message. Four trivial wording fixes made (below). No code touched.

## Numbers and units, checked against code
| Item | Code | Docs/specs |
|---|---|---|
| Team limits 100/500/800 | `TEAM_TOPIC_LIMITS` (topic-limits.ts) | add-custom-topic, topic-management-screen, REST (Add body), HLA (k), deployment.md: all match |
| Template limits 60/400/800 | `TEMPLATE_TOPIC_LIMITS`; `NAME_MAX/PROMPT_MAX/DESCRIPTION_MAX` derive from it | admin-default-topic-maintenance (lines 86, 372), REST `limits` block: match |
| Unit: code points after trim | `exceedsLimit` trims then counts; short-circuit at 2x limit UTF-16 | specs say the same, incl. the "reject before counting at >2x" rule (1600 for description) |
| Add body 32 KiB | `ADD_TOPIC_BODY_LIMIT = 32 * 1024` on the route | add-custom-topic, REST, HLA: match |
| Admin body 16 KiB | `BODY_LIMIT = 16 * 1024` unchanged; maximal template body ~15.1 KB | admin spec (line 44, 372) and REST line 1164: match |
| Form maxLength 200/1000/1600 | `LIMIT * INPUT_MAX_LENGTH_FACTOR (2)` | topic-management-screen requirement and scenario: match |
| Counter at 80% (640/800), error styling only above limit | `shouldShowCounter` is `>= 0.8 * limit`; `Counter` errors on `length > limit` | match |
| Messages | server: "...at most 100/500 characters", "...at most 800 characters" (each contains its limit); client: "Enter a topic name of up to 100 characters.", "Enter a prompt of up to 500 characters.", "Keep the description to 800 characters or fewer." | topic-management-screen copy and scenarios match exactly; both built from the constant |
| Add stores trimmed; blank description becomes null | `validateAddCustomTopicBody` | add-custom-topic, REST: match |
| Restore writes trimmed name/prompt; `changedFields` compares trimmed | `restore-wording.ts` | restore spec and REST `changedFields`: match |
| Anomalous = fails TEAM rules in code points after trim (100/500/800) | `firstInvalidTopicField` (template-only variant removed) | restore spec, deployment.md anomalous-row paragraph: match |
| No stray literal 100/500/800 | grep of the six named code files: none (only the annotation/audit-cap 100/500 elsewhere in topics.ts, unrelated) | satisfies the admin spec's "no numeric literal" search |

The 500 UTF-16 annotation limit (REST line 1046, topic-annotation spec) is a separate rule and correctly untouched.

## Delta vs directly edited main text (archive safety)
I diffed each delta requirement against its main counterpart, whitespace-normalised.
- add-custom-topic (MODIFIED 422 requirement): identical except scenario order (main moved "Duplicate prompts" earlier). Benign.
- topic-management-screen (add form, submit validation): identical except scenario order. Benign.
- admin-default-topic-maintenance and default-topic-provisioning (ADDED): identical.
- restore-at-current-default-wording (wording requirement): identical. The changedFields requirement had a real divergence: the delta kept the sentence "This reverses the previous 'no trim' rule", which main had dropped. **Fixed in the delta** (aligned to main) so archive cannot reintroduce it. The delta's anomalous description clause also lacked "after trim"; fixed in both.
- No delta contradicts main on any number, unit or copy.

**Traceability gap, not a correctness risk:** main was also edited directly in requirements that have no delta, so archive neither overwrites nor records them: add-custom-topic line 18 (the authorisation/body requirement), restore-at-current-default-wording line 124 (the template-unusable fallback, the TEAM-limit anomalous rule), and several heading/blank-line shifts. Archive will leave those as edited, which is the right outcome. If the team wants the delta to be the complete record, add MODIFIED entries for those two; I did not.

## Trivial fixes made (wording only)
1. `openspec/specs/add-custom-topic/spec.md` line 18: "≤100 characters / ≤500 characters" became "code points after trim", matching the 422 requirement and code.
2. `openspec/specs/restore-at-current-default-wording/spec.md` (and its delta): anomalous description clause now says "800 code points after trim" (the code trims before counting).
3. `requirements/design/REST API Contract.md` line 735: "413 before any other check" became "before the handler runs (body parsing precedes its checks)", since earlier hooks (auth/rate-limit onRequest) are not asserted to follow the 413.
4. Delta sentence removal described above.

## Residual observations (no action needed)
- The restore description is applied as stored (untrimmed), while Add stores it trimmed. The spec says this explicitly; a template description padded with spaces is only possible by direct SQL. Accepted.
- `topic-field-validation.ts` still exports no `TOPIC_*_MAX` constants; the specs no longer reference them. Consistent.
