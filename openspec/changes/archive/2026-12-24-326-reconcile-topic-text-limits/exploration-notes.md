# Exploration notes: #326 Reconcile topic text limits (Devon Calloway, Internal Champion)

Explore-only. No code changed. Revision 2: incorporates the BA and Facilitator reviews.

## 0. Status at a glance

**No blocker found.** I checked every surface that carries `first_session_description` (section 6). Nothing clamps, truncates or fixed-heights it below 800, so option (b) needs no design decision. One thing to know: today only the Topic Management page renders the description. No in-session or lobby screen shows it yet, so Priya's projector/room concern has nothing to verify now. It becomes a requirement for whoever builds that screen (section 6).

**Decisions (Devon, as product owner):**
1. **Option (b) confirmed.** Team first-session description goes 500 to 800. Name stays 100 (team) / 60 (template). Prompt stays 500 / 400. I would rather a limit rise than a baseline description get clipped.
2. **Unit change confirmed.** Team Add moves from UTF-16 units to Unicode code points, after trim. It only loosens Add for astral characters (emoji), breaks no stored value, and removes the "498/500 but rejected" surprise. The annotation stays UTF-16 and is out of scope.
3. **Template stays stricter than team for name and prompt.** This is the intended design. I do not want one number per field. The contract is the invariant: *template max <= team max, per field, same unit*.
4. Limits stay constants in code. No env var and no admin setting.

**Follow-up (not in #326):** DB CHECK constraints. **Yes, file a follow-up issue.** Gate it on a production count (queries in section 5). Do not carry it into the #326 proposal as a task.

## 1. Verified facts (code, not the issue)

| Claim in issue | Verified? | Evidence |
|---|---|---|
| Team limits 100/500/500 | Yes, and they DO have code constants (issue said none found) | `sessions/topic-field-validation.ts`: `TOPIC_NAME_MAX=100`, `TOPIC_PROMPT_MAX=500`, `TOPIC_DESCRIPTION_MAX=500`; frontend duplicates them in `pages/addCustomTopic.ts` (`NAME/PROMPT/DESCRIPTION_MAX_LENGTH`), used as `maxLength` in `AddCustomTopicForm.tsx`. Three copies of the team numbers (backend consts, backend message strings with literal "100"/"500", frontend consts) plus the spec/contract prose. |
| Template limits 60/400/800 | Yes | `sessions/default-topic-validation.ts` `NAME_MAX/PROMPT_MAX/DESCRIPTION_MAX`; `limits` object (`nameMax`, `promptMax`, `descriptionMax`) already sent to the admin screen. |
| No DB CHECK | Yes | columns are plain `text`; migration 24 only added `template_topic_id`. |
| "Edit" of a team topic rejects an over-length description | **Moot: there is no team edit.** | `routes/topics.ts` registers only POST add, POST assign-defaults, DELETE archive, POST restore, POST restore-defaults, PUT order, PUT annotation. No PATCH of name/prompt/description. `topic-management-screen` spec: the form "creates new topics only; SHALL NOT edit an existing topic". So issue's "Add/edit would reject" and test #3 ("edit of a team topic holding an over-limit description") have nothing to test. Only Add (POST) enforces the team limits. |
| Restore can write a description Add would reject | Yes | `classifyRestoreRows` validates the template row with `firstInvalidTemplateField` (name/prompt at team limits, description at 800 code points) then writes `tpl.first_session_description` unchanged (`restore-wording.ts`; UPDATE at `routes/topics.ts` ~1776; bulk ~2008). The code comment says this is deliberate ("template is source of record"). Team creation/assign-defaults copies the same way. |
| Restore writes untrimmed name/prompt | Yes in code | `appliedName: tpl.name`, `appliedPrompt: tpl.prompt` (validation trims, write does not); `changedFields` uses untrimmed `!==`. |
| Can template rows actually be untrimmed? | **Not via any app path; only via direct DB / seed** | Admin add/edit goes through `validateTextField`, which returns the trimmed value and the maintenance writer stores it. Migrations 4 and 11 seed values: I scanned every quoted literal in 11 (the one still-effective seed): none has leading/trailing whitespace. So the nit is latent, not live. |
| Can any existing template row exceed 500? | **No in seeds.** Longest seeded description is 262 chars (migration 11, the 12 defaults; migration 4's were deleted by 11). Name/prompt all within 60/400 by spec ("all twelve defaults satisfy these limits"). But rows added via admin maintenance after deploy can be 501-800; **seeds cannot answer this for production. A live count query is required.** |

### Extra findings the issue missed

1. **Unit mismatch.** Template limits count Unicode code points (`codePointLength`); team name/prompt/description count UTF-16 units (`.length`), and frontend `maxLength` is UTF-16. A template description of 500 code points containing astral characters (emoji) can be >500 UTF-16 units and still fail Add. Same class of drift as the 500/800 gap; any shared module must pick one unit explicitly.
2. **Restore's own validator uses the team Add rules for name/prompt** (`isValidTopicName/Prompt`, trimmed, UTF-16) but the admin rules for description. So restore is already a hybrid. Because template name/prompt max (60/400) < team max (100/500) in code points, the UTF-16 inflation can only matter for astral chars at the margin; a 400-code-point prompt of emoji = 800 UTF-16 units > 500 -> classified `anomalous` (restores team copy silently, warns). Edge case, but real.
3. Team-only fields are unrelated to the plain-text format guard: admin rules reject HTML/URL/control chars; team Add does not. Not in scope, but the "one rule" framing should not imply the format guard unifies.
4. The annotation limit (500, `MAX_ANNOTATION_LENGTH`) is the only shared constant; a team "definition" and a description both being 500 is a pleasant coincidence option (a) preserves.

## 2. Devon's view: what is at stake

The ritual constraints (no-manager, simultaneous reveal, other-team facilitator) are not touched by text length. What *is* in play:

- **"Default topic set visible and easy to restore"** (Devon's explicit property). Restore must be trustworthy: a restore that either errors, silently truncates, or silently falls back to the team copy (`anomalous`) defeats "easy to restore the baseline". So the rule must make restore always succeed with the template's real wording for any legal template row.
- **Fidelity of the baseline.** The first-session description is the on-ramp text that lets a team Devon has never met run the ritual without him (success criterion 1). Truncating it to fit a smaller limit damages exactly the content that carries his knowledge. He would rather a limit be raised than a description be clipped.
- **Don't make it feel like software.** Longer description text shown in a first session is a mild cost; 800 chars is still short. No UI chrome implications beyond a counter.
- **Not a help-desk path.** One documented limit, defined once, so nobody has to ask.
- Nothing here is a configurable constraint; limits stay constants in code (consistent with the existing spec: "constants in code, not configuration"). He'd oppose any env/setting for them.

What could go wrong:
- Option (a) lowers template max to 500 while some production template row is 501-800: the admin's next edit of it is rejected, `findDefaultRowViolation` (post-write backstop and invariants checker) would flag it, and restore could class it `anomalous` (silently restoring the team copy). Needs a data check + a grandfathering decision.
- Option (b) raises team Add to 800: facilitators can write 800-char descriptions for custom topics; session UI, audit metadata, history, `bodyLimit` and any column consumers (facilitator-sessions, content.ts) must tolerate it. Add `bodyLimit` is not an issue (admin is 16 KiB), but check Add's. Frontend counter/80% threshold copy changes ("400 / 500" -> "640 / 800").
- Option (c) leaves the hybrid and the unit mismatch; "restore cannot write text that Add rejects" acceptance criterion would be satisfied only by documentation.
- A DB CHECK on a row that predates the rule (NOT VALID then VALIDATE fails if any row violates) would block the migration at deploy; must run the count first, and a CHECK in code points requires `char_length` (Postgres counts code points, matching admin rule, not UTF-16).

## 3. Options for the description rule, with recommendation

| | (a) template 800 -> 500 | (b) team 500 -> 800 | (c) keep split |
|---|---|---|---|
| Restore guarantee | Holds (template <= team) | Holds | Fails unless documented/exempted |
| Data risk | Existing template rows 501-800 must be checked/shortened | None for existing data; only widens | None |
| Clips Devon's baseline content | Possibly (rows must be shortened) | No | No |
| Spec/code churn | template spec, contract, deployment.md, admin screen counter | add-custom-topic spec, contract, Add validator, frontend consts/counters | docs only |
| Single rule per table | Yes | Yes | No |

**Recommendation: (b) for the description only (team 500 -> 800), keeping name 100 and prompt 500 on the team side and 60/400 on the template side.**
Rationale: (1) the invariant that matters is *template max <= team max per field*, so restore (and copy-on-create) can never write what Add rejects. Name 60<=100 and prompt 400<=500 already hold; only the description violates it, and raising team to 800 is the one change that restores the invariant without touching any existing row or shortening any wording. (2) It is purely widening: no existing data can fail, no migration risk, no admin-facing break. (3) It protects the baseline text Devon cares about from clipping. (4) Option (a) is only safe after a production count and may force admins to rewrite descriptions; keep it as the fallback if a reviewer wants a smaller cap, but only if the count query shows zero rows >500. Reject (c): it leaves the exact gap the issue describes and "documenting" it has no force.
**Rule (BA wording, adopted):** For each of name, prompt and first-session description, the maximum accepted for a template topic SHALL be <= the maximum accepted when a team adds a topic. Both are counted in the same unit (code points after trim). Any text a template topic can legally hold SHALL be accepted by team Add, by copy-on-create / assign-defaults, and by restore.

Name/prompt: keep the intentional asymmetry (template tighter than team). That is acceptable and the invariant above is the contract.

## 4. Recommended shape of the rest

- **Shared constants:** `packages/shared/src/types/topic-limits.ts` with `TEAM_TOPIC_LIMITS` and `TEMPLATE_TOPIC_LIMITS` (name/prompt/description) plus a documented unit. Backend `topic-field-validation.ts` and `default-topic-validation.ts` re-export/consume; frontend `addCustomTopic.ts` consumes (kills the three-copy problem); error message strings derive from constants. A unit test asserts `template <= team` per field and that REST contract `limits` equals the constant. A spec-text-agrees test is feasible by grepping the two spec files for the numbers, but is brittle; prefer asserting constants and the `limits` payload, and listing spec locations in a checklist.
- **Units:** choose code points for all (matches Postgres `char_length`, admin rule, emoji-safe); change team Add to `codePointLength` and frontend counter likewise (browsers' `maxLength` is UTF-16, so the frontend is a convenience cap, server is authoritative; spec already says server decides). This is a behaviour change for Add (slightly more permissive for astral chars): flag for product decision.
- **Restore:** write `tpl.name.trim()` / `tpl.prompt.trim()` and compare `changedFields` on trimmed values (cheap, harmless since trimmed templates are the norm). Add a test with a padded template name (direct DB insert) proving the trimmed write and no spurious `changedFields`. **No defensive team-limit check** (BA row 3, accepted: with the invariant it cannot fire, so it is dead and untestable). `anomalous` keeps its #310 meaning: the row breaks the *template* rules. Add a test restoring an 800-code-point description succeeds and appears in `appliedDescription` unchanged.
- **Tests that exist as issue item 4 but need rewording:** drop "edit of a team topic": there is no edit. Replace with "Add accepts exactly 800 / rejects 801 description" and "assign-defaults/team-create copy of an 800-char template description succeeds".
- **DB backstop:** optional; if done, follow migration 24 (NOT VALID then VALIDATE, `SET LOCAL lock_timeout`). Cheap CHECK candidate: `char_length(first_session_description) <= 800` (matches the widest legal value across both layers; per-team vs template tightness stays in app code since a CHECK keyed on the sentinel team_id is possible but couples to the constant like migration 24 already does). **Out of scope for #326; file a follow-up issue** gated on the production count. The invariant test plus the shared constants give most of the value.

## 5. Open questions: resolutions

| # | Resolution |
|---|---|
| 1 | Not a gate under (b). The count queries are needed only if (b) is later reversed to (a): `SELECT count(*) FROM topics WHERE team_id='00000000-0000-0000-0000-000000000001' AND char_length(first_session_description) > 500;` plus name > 60, prompt > 400, `name <> btrim(name) OR prompt <> btrim(prompt)`. They also gate the DB CHECK follow-up. |
| 2 | Not needed under (b). Existing team rows can only be copies of template text, which 800 covers. |
| 3 | Decided: code points (decision 2 above). |
| 4 | **Done.** Section 6. No surface clamps. The one rendering surface wraps freely. |
| 5 | No team edit exists. Requirement recorded as a spec note: any future edit SHALL use the shared team limits and SHALL tolerate an unchanged legacy value. Priya's point that archive-and-re-add is friction is valid. I record it as a **product backlog item**, not part of #326. |
| 6 | Out of scope (#310 decision stands). See pushback below. |
| 7 | Not needed under (b). Admin still shows 60/400/800. |
| 8 | Follow-up issue, not #326. |
| 9 | Engineering task: search `docs/deployment.md` and docs for "500" / "800" and update where the team description limit appears. |

### Acceptance criteria (BA AC-1..AC-9, adopted; AC-10..12 added from the Facilitator review)

- **AC-1** For each field, `template max <= team max` from the shared constants (unit test).
- **AC-2** Add with a description of exactly 800 code points returns 201. 801 returns 422 with `error.field = firstSessionDescription`.
- **AC-3** Name 100 / 101 and prompt 500 / 501 behave as today.
- **AC-4** Restoring a linked default whose template description is 800 code points succeeds. `appliedDescription` equals the template value exactly. No `anomalous` warning.
- **AC-5** A template row with a padded name or prompt (direct DB insert) restores with the trimmed value. `changedFields` does not list a field whose trimmed value equals the team's current value.
- **AC-6** Unit is code points after trim for topic name, prompt and description. A 500-code-point emoji prompt, and an 800-emoji description, are accepted on Add. The annotation stays UTF-16 and out of scope. `maxLength` is a convenience only; the server decides.
- **AC-7** An 800-code-point template description copies to a new team (copy-on-create / assign-defaults) without error. Record in the proposal that there is no team edit path.
- **AC-8** The Add form's description counter shows the 800 limit. The 80% warning threshold stays. Name and prompt counters are unchanged. Counter and limits come from the shared constants.
- **AC-9** Each team-field 422 message contains the current limit from the shared constant. No literal numbers remain in validator message strings.
- **AC-10** (Facilitator, adopted in reduced form) The Add form counter counts code points, the same unit as the server. A value over the limit shows a visible inline error and does not submit. Input is never silently cut, so `maxLength` must not clip text the server would accept. How exactly (drop `maxLength` or loosen it) is a design-stage choice. Today the counter and `maxLength` both use UTF-16 `.length`, so this change must move them together.
- **AC-11** (Facilitator, adopted) The over-limit message states the limit. The overage is a nice-to-have, not a requirement (see pushback).
- **AC-12** (Facilitator, adopted) Restore reports a trimmed-only difference as no change (this is AC-5 seen from the facilitator's side).

Non-goals (explicit in the proposal): the admin plain-text format guard (no HTML/URL/control chars) does not apply to team Add; no migration or data change under (b); limits are never configurable; rollout is zero-impact for teams that never use a description over 500. Use "first-session description" and "template" vs "team" topic consistently.

### Pushback, with rationale

- **Facilitator #2 and #3: surface `anomalous` on restore, and report "12 topics restored" outcomes.** Declined for #326. The `anomalous` fallback is the #310 decision (team copy plus operator warning). It cannot fire for a legal template row after this change; it fires only on template corruption. Reopening it here widens scope into restore UX. The restore dialog already lists affected topic names. I'll raise "surface anomalous to the facilitator" as a separate backlog item. The whitespace point is adopted (AC-5 / AC-12).
- **Facilitator #8 and the "render check" as a gating verification.** Adopted as a code check, and I did it (section 6). A visual projector/laptop usability run is not a gate for #326: no in-session screen renders the text yet. Priya's offer to run a usability check is welcome on the Add form once built, but it does not block the proposal.
- **Facilitator #7 overage wording ("37 over the limit").** Nice to have, not a requirement. A message that states the limit is enough, and the counter already shows the position.
- **Facilitator #6 (80% threshold noisy at 800).** Keep the 80% rule. Changing it is a tuning tweak that does not belong in a limit-reconciliation change.
- **BA row 6, spec-text test.** Accepted: shared constants plus a `limits` payload equality test. Spec prose is covered by a checklist in the proposal tasks, not a test.

## 6. Files touched under the recommendation (for the later propose stage)

Specs: `add-custom-topic` (500 -> 800 for description; units), `admin-default-topic-maintenance` (state the template <= team invariant), `restore-at-current-default-wording` (trimmed write), `topic-customization-lock` (Copy note), `topic-management-screen` (Add form counters). Contract: `requirements/design/REST API Contract.md` (~741/770 and ~1171/1186). Code: new `packages/shared/src/types/topic-limits.ts` (+ export in `index.ts`), `topic-field-validation.ts`, `default-topic-validation.ts`, `restore-wording.ts`, `routes/topics.ts` (message strings, Add validation), frontend `addCustomTopic.ts`, `AddCustomTopicForm.tsx`. Docs: `docs/deployment.md`.

### Display and payload check for 800 (done in code)

Searched `packages/frontend/src` and `packages/backend/src` for every reader of `firstSessionDescription` / `first_session_description`, and for `slice`, `substring`, `line-clamp`, `text-overflow`, `ellipsis`, `truncate`, `max-height` and `overflow`.

| Surface | Finding at 800 |
|---|---|
| Topic Management page, `TopicManagementPage.tsx` ~2113-2119 | Plain `<div>` with no clamp, no max-height, no overflow rule. It wraps freely. The only `overflow: hidden` in the file is the visually-hidden screen-reader helper (~315). **No truncation.** |
| `GET /topics` (`content.ts` ~1085) | Passes the column through unchanged. No slice. |
| Begin-voting payload (`facilitator-sessions.ts` ~1612) | `firstSessionDescription` passed through unchanged, only when `is_first_session`. No slice. |
| Frontend consumers of the begin-voting `currentTopic.firstSessionDescription` | **None.** No component outside Topic Management and the Add form reads it. There is no lobby or in-session description display yet. |
| Restore dialog (`RestoreDefaultsDialog.tsx`) | Lists topic names only (wrapped, `maxHeight 12rem` scroll for the list, never truncated). It does not show descriptions. |
| `session_topics` | No description column. Description is read live from `topics`. |
| Audit rows from Add and Restore | Add stores only `{ topic_id }`. Restore stores field names only (`#310 D3`). No text, so 800 changes nothing. Admin template audit (`before`/`after`) already stores up to 800 today, so nothing new. |
| Request size | Team Add has no custom `bodyLimit` (Fastify default, 1 MiB). 800 code points fits easily. Admin routes use their own 16 KiB `BODY_LIMIT`. |
| Add form (`AddCustomTopicForm.tsx`) | Counter and `maxLength` both use UTF-16 `.length`, from three duplicated constants. Must move to code points and shared constants (AC-6, AC-8, AC-10). |

**Result: no surface truncates below 800, so no blocker and no design decision is needed.** Forward requirement, to log on whichever issue builds the in-session description display: it must render 800 code points without clamping or a scrolling inner box. I am not creating that screen in #326.

### Follow-up issues to file
1. DB CHECK constraints on topic text columns (code points via `char_length`; migration 24 pattern; production count first).
2. Product backlog: no team-side edit of custom topics (archive and re-add is friction).
3. Product backlog: surface `anomalous` restore fallback to the facilitator.
4. Requirement for the future in-session description display (no clamp at 800).
