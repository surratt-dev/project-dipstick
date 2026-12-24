# BA review of exploration notes: #326 Reconcile topic text limits
Reviewer: Marcus Delgado, Senior Business Analyst

## Verdict
The notes are strong on facts and thin on testable requirement language. The core idea is sound. It is specific enough to propose once the rewrites below are made and the product-owner items are answered. Section 3's recommendation is not yet a requirement, and Section 4 mixes requirements with implementation choices.

**Source check.** The BRD sets no character limit for topic name, prompt or description. FR-8.6a and OR-5.2 only say the description exists and that restore carries the template's current wording. The limits (100/500/500 and 60/400/800) are design decisions in `add-custom-topic`, `admin-default-topic-maintenance` and the REST contract. So the rule is the BA's to set as a requirement, with the product owner confirming only where the behaviour changes for users.

## 1. Decision: description-limit rule

**Decision: (b). Team `firstSessionDescription` goes from 500 to 800. Name stays 100/60 and prompt stays 500/400.**

Rationale, traced to requirements:
- FR-8.6a is a [HARD] requirement that restore copies the template's current description with no override. A rule under which restore can write text that Add rejects contradicts the spirit of that requirement, and it makes Add and restore disagree about what is valid. That rules out (c).
- OR-5.2 says the description is the on-ramp text for first-session mode. (a) risks forcing admins to shorten it, and nothing in the requirements justifies clipping it.
- (b) only widens what is accepted. No existing row can become invalid, and no data check is needed before shipping.
- The 500/800 gap is not an intended asymmetry. Nothing in `requirements/` or the specs records a reason for it. Name and prompt are intentionally tighter on the template side. The description is the only field where the template is looser, and that is the defect.

(a) stays a fallback only if the product owner objects to 800 on the team side. It is gated on a production count showing zero template descriptions over 500.

**Required statement of the rule (rewrite of Section 3's last paragraph):**
> For each of name, prompt and first-session description, the maximum length accepted for a template topic SHALL be less than or equal to the maximum accepted when a team adds a topic. Both limits SHALL be counted in the same unit. Any text a template topic can legally hold SHALL be accepted by team Add, by copy-on-create and assign-defaults, and by restore.

## 2. Vague or unverifiable areas, with rewrites

| # | Where | Problem | Suggested rewrite / acceptance condition |
|---|---|---|---|
| 1 | §3 "State the rule in specs as the relationship" | The invariant is stated but not as a testable scenario. | **AC-1:** Given the shared limits, for each field `template max <= team max`. **AC-2:** Add with a description of exactly 800 code points returns 201. 801 returns 422 with `error.field = firstSessionDescription`. **AC-3:** Add with name 100 / 101 and prompt 500 / 501 behaves as it does today. |
| 2 | §4 Restore "should" write trimmed values | The scenario is described, but the observable outcome isn't. | **AC-4:** Restoring a linked default whose template description is 800 code points succeeds. `appliedDescription` equals the template value exactly, and no `anomalous` warning is raised. **AC-5:** A template row with padded name or prompt (direct DB insert) restores with the trimmed value. `changedFields` does not list a field whose trimmed value equals the team's current value. |
| 3 | §4 "defensive second check -> anomalous" | It is unclear whether this is new behaviour. Today `anomalous` means invalid per the *template* rules. | State it as: restore SHALL classify a template row `anomalous` only when it breaks the *template* rules. A row that satisfies the template rules SHALL never be `anomalous` because of the team limits. Drop the "defensive team-limit check" unless it can fire. With the invariant it cannot, so it is dead code and untestable. **Recommend removing it.** |
| 4 | §4 Units "code points everywhere" | The notes say "flag for product decision", but the unit is a requirement. The REST contract line 1044 deliberately counts the annotation in UTF-16 units, so the codebase has two conventions. | The rule is **template and team topic fields count Unicode code points after trim**. The annotation stays UTF-16 and is out of scope; say so explicitly. **AC-6:** A 500-code-point name or prompt of emoji is accepted on Add where it would be rejected today at UTF-16. A description of 800 emoji is accepted. The frontend `maxLength` is a convenience cap only, and the server decides. |
| 5 | §4 DB CHECK | "Optional / defer" is not a requirement. | State it as **out of scope for #326**. Open a follow-up issue gated on the production count. Don't carry it into the proposal as a task. |
| 6 | §4 spec-text-agrees test | "Feasible but brittle, prefer constants" is a design opinion. | Requirement: a single source of truth for the numbers (shared module), with a test that the REST `limits` payload equals the shared constant and the invariant AC-1 holds. Spec prose is checked by the checklist in the proposal tasks, not by a test. |
| 7 | §4 test list | The old issue items must not leak into the proposal. | Replace "edit of a team topic" with AC-2 and a copy-on-create/assign-defaults scenario: an 800-character template description copies to a new team without error (**AC-7**). Record in the proposal that there is no team edit path. |
| 8 | Frontend counter | "400 / 500 -> 640 / 800" appears only in the risks. | **AC-8:** The Add form's description counter shows the 800 limit. The warning threshold stays at 80% of the limit. Name and prompt counters are unchanged. Counter and `maxLength` come from the shared constants. |
| 9 | §2 "Nothing here is a configurable constraint" | Confirmed, and already a spec rule. | Keep as a stated non-goal: limits stay constants in code. No env or admin setting. |
| 10 | Extra finding 3 (format guard) | Correctly out of scope but easy to miss. | Put it in the proposal as an explicit **non-goal**: the admin plain-text rules do not apply to team Add. |
| 11 | Error messages with literal "100"/"500" | The notes say they should derive from constants, with no acceptance condition. | **AC-9:** The 422 message for each team field contains the current limit from the shared constant. No literal numbers remain in validator message strings. |

## 3. Open questions: resolved vs. product owner

Resolved by the BA from `requirements/` and `openspec/specs`:

| Q | Resolution |
|---|---|
| 1 | Resolved by choosing (b). The production count is **not a gate** for #326. It is only needed if the product owner rejects (b). |
| 2 | Not needed under (b). Existing team rows over 500 can only be copies of template text, and 800 now covers them. Skip. |
| 3 | **Code points everywhere for topic name, prompt and description** (see AC-6). It matches the admin rule, Postgres `char_length` and the emoji case. Flag it to the product owner as FYI, not as a blocker. It only makes Add more permissive and breaks no stored value. |
| 5 | No team edit exists. The `topic-management-screen` spec says the form creates only. Record the requirement now: any future edit SHALL use the shared team limits and SHALL tolerate an unchanged legacy value. State it as a note in the spec, not as a deliverable. |
| 6 | Out of scope. #310 and the HLA record the `anomalous` decision (fall back to the team copy with an operator warning). Don't reopen it. |
| 7 | Not needed under (b). The admin screen still shows 60/400/800. |
| 8 | Follow-up, not in this change (see row 5 above). |
| 9 | Engineering lookup, not a requirement question. Update `docs/deployment.md` wherever the numbers appear. The proposal task list should include a search for "500" and "800" across docs. |

Genuinely needs the product owner (Devon Calloway):

1. **Confirm (b) for the description.** The BA's recommendation stands, but it changes what facilitators can enter, so the owner should confirm. If they refuse, we fall to (a) and need the production count first.
2. **Confirm the unit change for team Add** (UTF-16 to code points). It is a small user-visible loosening. I treat it as FYI-level, but the owner owns user-visible behaviour.
3. **Session UI length tolerance at 800 (Q4).** This is an engineering check, not a PO question, but it **blocks sign-off**. Someone needs to confirm that the first-session description display, lobby and facilitator-sessions payload do not assume 500. Assign it to the Developer in the proposal tasks, with an acceptance condition: an 800-code-point description renders in first-session mode without truncation or layout break.
4. Whether to **retain the template stricter than team on name and prompt** (60/100 and 400/500). I'm treating it as accepted, because it is the current intentional design. Confirm only if the owner wants a single number per field.

## 4. Gaps the notes did not cover
- **Audit and history copies.** Topic add and restore write audit rows with field names, and history keeps copies. Confirm that an 800-character description has no size cap there. The notes mention it only as a risk.
- **Existing-data statement.** The proposal should say no migration or data change is required under (b).
- **Zero-impact case.** Nothing changes for teams that never use a description over 500. Say so in the proposal as a rollout note.
- **Terminology.** Use "first-session description" consistently, and "template" vs. "team" topic. The notes alternate between "description" and `first_session_description`.

## 5. Ready for proposal?
Yes, once these are done:
1. Adopt the rule statement and AC-1 to AC-9 above.
2. Drop the defensive team-limit check on restore (row 3).
3. Mark the DB CHECK as a follow-up (row 5).
4. Get the product owner on items 1 and 2, and the Developer on item 3.
