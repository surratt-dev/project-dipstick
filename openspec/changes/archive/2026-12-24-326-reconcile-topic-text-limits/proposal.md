## Why

The default topic set is how a team Devon has never met learns to run the Health Check without him. The first-session description is the on-ramp text that carries that knowledge. Today a template (default) topic may hold a first-session description of up to 800 Unicode code points, but a team may add one of only 500 UTF-16 units. So the baseline can hold text the team-side rules would reject. Restore and copy-on-create write the template text unchanged, which means they can write text that Add would refuse. The code has the same numbers in three places (backend constants, backend message strings, frontend constants) plus spec and contract prose, and the two sides count in different units. This is drift that will recur.

"Default topic set visible and easy to restore" is a property Devon cares about. A restore that errors, clips the wording, or silently falls back to the team's own copy (`anomalous`) defeats it. The team must always get the baseline's real wording back.

Size and urgency: this is a small, preventive change (a bounded item, not a sprint). Whether any real team already holds or tries to add a description over 500 is **unknown**; the drift is latent, not a reported incident. It is not a growth lever; it protects the on-ramp text that is already written.

Product decision (Devon, product owner): raise the team limit rather than clip any baseline text. A limit may rise; a baseline description must not be clipped.

## What Changes

- **Team first-session description limit rises 500 to 800.** Team name stays 100, prompt stays 500. Template limits stay 60 / 400 / 800. Raising the limit only widens what is accepted, so no stored value can start failing.
- **The contract becomes an invariant:** for each of name, prompt and first-session description, the template maximum SHALL be <= the team maximum, in the same unit. Template stays stricter than team for name and prompt on purpose; there is not one number per field.
- **One unit: Unicode code points after trim**, for team name, prompt and description. Team Add moves from UTF-16 `.length`. **This is required, not a convenience.** Template limits count code points. Restore validates the template row's name and prompt with the team rules (code points, team limits; see design D5), and team Add counts UTF-16 units. A template prompt of 400 emoji (800 units) or a name of 60 emoji (120 units) is therefore legal as a template but fails the team name/prompt rule, so restore misclassifies it `anomalous` and the invariant "template max <= team max" is false in any shared unit unless both sides count the same way. Choosing code points (the template's unit) means no template value changes. The cost is small: one validator count and the Add form counters. The Add form `maxLength` rule (design D4) is the only frontend consequence. Side effect, stated openly: Add becomes slightly **looser** for emoji (the "498/500 but rejected" surprise goes away). The topic annotation stays UTF-16 and is out of scope.
- **Team Add stores trimmed text.** `name`, `prompt` and `firstSessionDescription` are stored trimmed (a description empty after trim is stored as `null`). Length is checked on the trimmed value, after a cheap `2 x limit` pre-check. Legacy rows are untouched. Add also gets a route `bodyLimit` of 32 KiB (design D4); the admin routes' 16 KiB limit is verified against a maximal JSON-escaped template body (design D7).
- **Shared constants.** A new `packages/shared/src/types/topic-limits.ts` exports `TEAM_TOPIC_LIMITS`, `TEMPLATE_TOPIC_LIMITS` and `codePointLength` (moved from backend; the backend module re-exports it). Backend validators, the admin `limits` payload and the Add form consume them. Error message strings derive from the constants (no literal numbers).
- **Restore writes trimmed `name` and `prompt`** and compares `changedFields` on trimmed values, so a padded template value neither lands untrimmed nor reports a spurious change. This is an explicit acceptance criterion of issue #326 and the code is small (two `.trim()` calls and the comparison), so it stays. It **reverses** the documented main-spec rule that `changedFields` uses exact equality with no trim: the delta MODIFIES both main requirements that say so ("Restoring a default topic sets it to the current template wording" and "A restore reports which fields changed, by name only"). The prose example "Pawns" to "pawns " flips for whitespace-only differences; no main scenario asserts it. No defensive team-limit check is added (with the invariant it could never fire).
- **Add form:** the description counter shows the 800 limit; counters count code points; `maxLength` no longer clips text the server accepts (design D4). **Visible change for every user:** the Name field now accepts typing up to 200 characters (it stopped at 100) and shows a counter and an inline error above 100.
- Docs: REST API Contract, `docs/deployment.md`, and the spec prose listed below.

Non-goals (explicit):
- No database migration, no data change, no DB CHECK constraint. A CHECK is a separate follow-up, gated on a production count.
- No env var or admin setting for any limit. Limits stay constants in code.
- The admin plain-text format guard (no HTML, URLs, control characters) does not apply to team Add and is not unified here.
- No team-side edit of custom topics exists, and none is added. (Add is the only team path that enforces the team limits.)
- `anomalous` restore handling keeps its #310 meaning (the row breaks the *template* rules). Surfacing it to the facilitator is a separate backlog item.
- No in-session or lobby screen renders the description yet; none is built here.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `add-custom-topic`: description limit 500 to 800; all three team limits counted in code points after trim; all three stored trimmed; a request body limit; messages derive from the shared constants.
- `admin-default-topic-maintenance`: states the `template max <= team max` invariant and the shared-constants source.
- `restore-at-current-default-wording` (MODIFIED, two requirements): restore writes trimmed name and prompt; `changedFields` compares trimmed values; an 800-code-point template description restores exactly and is not `anomalous`; `anomalous` gets an observable definition (`wordingSource: team_copy` plus a field-names-only warning) and validates name/prompt with the team limits in code points.
- `default-topic-provisioning`: copy-on-create and assign-defaults accept any legal template text (800-code-point description).
- `topic-management-screen`: Add form description counter and error copy at 800; counters count code points; `maxLength` rule.

## Impact

- **Code:** new `packages/shared/src/types/topic-limits.ts` (+ export from `index.ts`); `packages/backend/src/sessions/topic-field-validation.ts`, `default-topic-validation.ts`, `restore-wording.ts`; `packages/backend/src/routes/topics.ts` (Add validation, restore write, message strings); `packages/frontend/src/pages/addCustomTopic.ts`, `AddCustomTopicForm.tsx`.
- **API:** no new fields or routes. `POST /teams/:teamId/topics` accepts a `firstSessionDescription` of up to 800 code points (was 500 UTF-16 units). Admin `limits` payload values are unchanged but now come from the shared constant.
- **Docs:** `requirements/design/REST API Contract.md` (TOPIC add, ~741/770; DEFTOPIC limits and `limits`, ~1171/1186), `docs/deployment.md` (anomalous-row text at ~489; grep for "500", "800" and "description"), and the five spec files above, and the threat model (topic-text-input entry: `application_admin` and facilitators can write up to 800 code points of unguarded text into a team; task 5.5). Structural tests are re-run, not changed (task 2.8).
- **Verified display safety:** no surface truncates below 800. Checked: the Topic Management page component (`packages/frontend/src/pages/`, wraps freely), the `GET /topics` handler and the begin-voting payload builder in `packages/backend/src/routes/` (pass the column through), and audit writers (field names only, no text). No read path validates a stored team description against the team limit, so a rolled-back build cannot break a read. Add had no custom body limit (Fastify default 1 MiB); it now has 32 KiB, and storing the trimmed description bounds stored size. Body-size arithmetic: raw 800 emoji is about 3.2 KB of UTF-8, but a client may send JSON `\u` escapes at 12 bytes per astral code point, so the worst legal Add body (1400 code points) is about 16.8 KB and the worst legal template body (1260) about 15.1 KB, close to the admin 16 KiB limit (verified by test, raised to 32 KiB if needed). Forward requirement for whichever issue builds the in-session description display: it must render 800 code points as plain text only (no `dangerouslySetInnerHTML`, no markdown or link auto-detection), with no clamp or inner scroll box. Deferred Unicode handling (lone surrogates, NUL, no normalization, bidi/zero-width) is recorded in design D8 as accepted, pre-existing non-goals.
- **Rollout:** no data change required. No migration, no backfill, no feature flag. Existing team and template rows all remain valid. Teams that never use a description over 500 and never use emoji see no difference. Emoji users see a **looser** Add (code points, not UTF-16 units) for all three fields, and every user sees Name typing stop at 200 (2x) instead of 100 with an error shown above 100; state both in the PR note, plus: rebuild `packages/shared` before running backend tests locally. Rollback is reverting the code; nothing stored depends on 800 except any descriptions teams add afterward.
- **Follow-ups (backlog only; none is code work of this change; filing the four issues is a PR close-out step, task 5.7):** DB CHECK constraints (code points via `char_length`, migration 24 pattern, production count first); backlog: team-side edit of custom topics; backlog: surface `anomalous` restore fallback to the facilitator; requirement for the future in-session description display.

## Review dispositions

Carried from exploration (revision 2): option (b); code points; shared constants; trimmed restore write; no defensive restore check; no DB CHECK or migration; AC-1 to AC-12 (table below). Declined for this change: surfacing `anomalous` on restore, a "12 topics restored" outcome report, an overage count in the error message (the message states the limit; the counter shows position), changing the 80% counter threshold, and a projector usability run as a gate.

### Acceptance criteria and where each is asserted

| AC | Condition | Asserted in |
|---|---|---|
| AC-1 | template max <= team max, per field | admin delta "Invariant holds", "The invariant test can fail"; task 1.2 |
| AC-2 | description 800 accepted, 801 rejected | add-custom-topic "Description limit boundary is 800" |
| AC-3 | name 100/101, prompt 500/501 | add-custom-topic "Name/Prompt limit boundary" |
| AC-4 | 800-code-point template description restores exactly, not anomalous | restore delta "An 800-code-point description restores exactly" |
| AC-5, AC-12 | restore writes trimmed name/prompt; changedFields compares trimmed | restore delta (both MODIFIED requirements), "A padded template name or prompt restores trimmed", "A trimmed-only difference is no change" |
| AC-6 | limits counted in code points; stored trimmed | add-custom-topic "Limits are counted in code points", "Add stores trimmed text"; screen "Emoji are counted as one code point each" |
| AC-7 | copy-on-create and assign-defaults accept 800 | provisioning delta, two scenarios |
| AC-8, AC-10, AC-11 | counter, `maxLength` 2x, inline error | screen deltas |
| AC-9 | messages derive from constants | add-custom-topic "Every 422 message contains its limit"; admin delta (no literal numbers) |

### Review dispositions (propose reviews, BA and Executive)

Accepted: MODIFY (not ADD) the restore requirements and call out the flipped "Pawns" example; replace "visible characters" with precise code-point wording (ZWJ, flags, NFD); state that length is evaluated on the trimmed value and the stored description is the submitted value; define `anomalous` observably and assert `wordingSource: current_default` in the 800-description and 400-emoji scenarios; remove stray periods in helper text; reference constants instead of repeating numbers in the admin delta (one place lists the template numbers); embed the AC table; AC-9 message scenario; `maxLength` 2x as SHALL with the oversize-paste exception; Name 101 / Prompt 501 client scenarios; split the provisioning scenario; cite files for display safety; emoji-looser rollout note; the test location and a grep-style acceptance condition; the "invariant test can fail" scenario; state the 1 MiB number; name grep terms for docs.

Accepted with a limit (Executive): the code-point unit change is justified as required, not a convenience (see What Changes) and kept minimal; the trimmed restore write is kept because it is an acceptance criterion of #326 and is small; follow-ups stay out of tasks (section 6 was removed from tasks); the change is sized as small and preventive.

Reversed after design review (Engineer E1, Security S1): **Add stores the trimmed description** (consistent with name and prompt), whitespace-only becomes `null`. The earlier "left as submitted" decision is withdrawn because it made stored size unbounded (up to the body limit). Legacy rows are not re-trimmed.

Accepted from design review: E2 (classifier uses team limits in code points; seed rows checked), E3 (shared `codePointLength`), E4 (2x pre-check, no array spread), E5-E9 (build order, `validateAddForm`, derived `SERVER_FIELD_MESSAGES`, existing tests to update, classifier-only restore change plus preview test, PR note), S2 (admin body-limit test, corrected size claim), S4 (deferred Unicode recorded), S5/S6 (403-before-422 and no-text-in-log/audit regression tests; grep scoped to topic validators). Not taken: a separate hard raw-length cap (replaced by trim-on-write plus `bodyLimit`); changing the admin plain-text guard or adding control-character checks to Add (out of scope, D8).

Rejected or not taken:
- A spec-vs-constants automated test (issue #326 solution 2): declined. Spec limits are prose, so a docs-grep test is brittle and can pass vacuously. The shared-constants invariant test (task 1.2), the scoped grep gate (2.8) and the post-sync spec check (5.4) are the substitute. Recorded in the PR note (5.6).
- A team-edit test (issue #326): moot, no team edit route or UI exists (verified, task 4.1); the Add boundary tests answer it.
- Splitting the unit change out to ship 500 to 800 alone (Executive 3a): not viable, because with UTF-16 on Add the invariant fails for emoji name/prompt and restore keeps misclassifying them. It is one validator count plus counters, not a separate sprint.
- Folding the shared-constants text into main L84 via MODIFIED (BA 1d): the ADDED requirement now cross-refers to that requirement and does not restate the numbers, which removes the drift without editing an unrelated requirement.
- Description trimmed on restore (BA): the description is written and compared as stored, deliberately, since template descriptions are already stored trimmed by the admin path.
- Sanitising or rejecting unpaired surrogates: out of scope; the spec states they count as 1.
- Adding a requirements-side use-case grep as a new task: folded into task 5.1 as a grep only.

### Review dispositions (tasks reviews, Architect and BA)

Accepted: merge shared constants and helpers into one task and add an explicit shared-rebuild gate (1.3); move the `default-topic-validation.ts` re-export to the backend task (2.3); merge the message derivation into the validator task and split limits/unit (2.1) from store-trimmed/null (2.2); pair tests with their implementation tasks, with the existing-assertions note at the start of Section 2; add the spec-sync step before the docs checks (5.1); BA G1 (focus on over-limit submit), G2 (server 422 mapping), G3 (Add never logs the failing value), nits N1-N5 (provisioning is characterization-only, single and bulk, all three seeded strings, warning has no topic text, 79/80% counter cases, threat model in the Docs list); PR note contents and a close-out task for the four backlog issues.

Declined: a spec-vs-constants automated test (see above). Not taken: renumbering to the Architect's 1.4 scheme or splitting 2.1 into three lettered tasks; the final numbering is simpler and every task keeps its own tests.
