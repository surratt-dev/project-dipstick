# Security Review: reconcile-topic-text-limits (#326)

Reviewer: Tomás Ferreira, Security Analyst
Scope: design.md and proposal.md, checked against `routes/topics.ts`, `sessions/topic-field-validation.ts`, `sessions/restore-wording.ts`, the `routes/__tests__/*structural*` guards, and the add-custom-topic delta spec.

## Verdict

Approve with two required changes (S1, S2) and four items to make explicit (S3 to S6). No authentication or authorization boundary changes. The change is a widening of input validation on an authenticated, role-checked, rate-limited endpoint, and it is mostly safe. One part of the loosening is not bounded, and the design describes it as bounded.

## Findings

### S1 (Required): the description is length-checked after trim but stored untrimmed, so the stored size is unbounded

The add-custom-topic delta says length is evaluated on the trimmed value and the stored value is the submitted one. It adds that "800 code points followed by trailing spaces is accepted."

- Today `isValidTopicDescription` checks raw `.length <= 500`, so storage per description is bounded.
- After this change there is no bound except the Fastify default body limit (1 MiB). `POST /teams/:teamId/topics` has no `bodyLimit`. The admin routes set 16 KiB, but Add does not.
- Name and prompt are stored trimmed, so only the description is affected.
- An authenticated facilitator, or an admin acting for any team, can store about 1 MiB of whitespace in a row. It is then copied or served by `GET /topics`, begin-voting payloads and any future display.
- The Risks section and the proposal Impact section say "800 emoji is about 3.2 KB per field". That is true only for compliant input. It is not the worst case, which is the thing a validator must bound.

Fix, either of:
1. Store the trimmed description (preferred). This is one `.trim()`, consistent with name and prompt, and it makes the restore comparison "as stored" cleaner. The proposal rejected this option on "unchanged behaviour" grounds. The old behaviour was bounded and the new one is not, so that reason no longer holds.
2. Keep storing as submitted, but also reject a raw `.length` above a hard ceiling (for example `2 * limit + slack`). Add a boundary test for it.

Also set an explicit small `bodyLimit` on the Add route (for example 16 KiB, matching the admin routes). The route-level default is the only thing bounding this endpoint today.

### S2 (Required): the body-size arithmetic in the design is wrong for JSON-escaped input

- A client can send astral characters as `\ud83d\ude00` escapes, which is 12 bytes per emoji. It does not have to send raw UTF-8 at 4 bytes.
- Worst legal template text, all astral: 60 + 400 + 800 = 1260 code points, about 15.1 KB of escaped JSON. That is very close to the admin `BODY_LIMIT` of 16 KiB (`admin-default-topics.ts:54`), before the other fields and the envelope.
- Nothing changes for admin in this PR, because the template limits are unchanged. But an admin saving a maximal emoji template description may get an unexpected 413. Combine this with the "restore can never write text Add rejects" goal, and verify this path.

Action: add a test that sends a maximal all-astral, escaped-form template body to the admin write routes and confirm it is accepted. Raise the admin `BODY_LIMIT` to 32 KiB if it is not. Correct the "3.2 KB" statement in design.md and proposal Impact to say "up to about 16 KB escaped".

### S3 (Make explicit): code-point counting is a cost, not a control

- Counting code points on the trimmed value is linear in input size. Make sure `codePointLength` does not allocate (`[...s].length` or `Array.from`) on a 1 MiB string. With S1/S2 in place the bound is small and this does not matter. Without them it does.
- Cheap hardening: check the trimmed `.length` against `2 * limit` first. It is a precondition for the real count and short-circuits oversize input without iterating.
- The 422 path runs after the 403, rate-limit, 404 and 409 gates, so unauthenticated and non-member callers never reach the validator. That is good, and the design should say it is a deliberate property.

### S4 (Make explicit): unicode handling is deferred, and the design should say why that is acceptable

The proposal's review notes decline sanitising unpaired surrogates, and the spec states they count as 1. Record these specifics:

- Lone surrogates: `JSON.parse` accepts `"\ud800"`. node-pg encodes it to U+FFFD (EF BF BD) on the wire, so the stored text differs from the submitted text but the count stays 1. The limit is not defeated. The stored value no longer round-trips byte for byte. Acceptable; say so.
- NUL (`\u0000`): Postgres rejects it, so Add currently returns a 500 or a generic error rather than a 422. This is pre-existing and not made worse, but the design should record it as a known gap. Add has no control-character guard, because the admin plain-text guard is admin-only.
- No NFC/NFD normalization: a decomposed accent counts as more than one code point (the spec says so). It is a UX quirk, not a security issue. One consequence: the #299 active-name duplicate rule and the restore comparison are not normalization-aware, so visually identical names can coexist. Pre-existing; list it as an accepted residual.
- Bidi override and zero-width characters can be stored in team text, since only admin text is guarded. Pre-existing. Combined with the longer 800-character description, the forward requirement for the future in-session display should add: render as plain text only (no `dangerouslySetInnerHTML`, no markdown or link auto-detection). The current requirement only says "no clamp or inner scroll box."

### S5: trimmed restore and 403-before-422 do not move any authorization boundary

- The design does not touch the 403/429/404/409/422 ordering. In `routes/topics.ts` the order is verified: non-canonical id 404, then 403, then rate limit, then team 404, then lock 409, then 422 (the 422 comes last at about line 1070). Raising the limit to 800 does not reorder anything.
- A non-facilitator sending an 801-code-point description still gets 403, and never consumes rate budget. The spec already asserts this. Keep that scenario as a regression test, because a refactor that moves validation earlier would turn the 422 into an oracle for non-members.
- The restore trimming happens after authorization and the lock gate. It only changes the written values and the `changedFields` computation. It adds no new caller-controlled input (the template is admin-controlled).
- A consequence worth stating: `changedFields` can now be empty for a restore that rewrote a padded value. That is correct, because the stored value is identical after trimming. It is not an audit gap.

### S6: audit and log content

- `topic.custom_added` carries actor, role, ip, team and topic ids only. No change needed, and none of the new 800-character text enters it.
- The restore audit row records `changedFields` by name only, and the `anomalous` warning carries `templateTopicId` and a reason code only. Keep it that way. The design states "field-names-only", but no test is named for it. Add one: a restore of a row with a distinctive description string must produce no log or audit payload that contains that string.
- 422 messages now interpolate limits. That is a numeric constant, not user input. Confirm the message builder never echoes the submitted value.
- Do not log the failing value on 422. The existing code does not, and the implementation should not add it.

## Structural and lock-gate tests

- `topic-wording-writers-structural.test.ts` (the A1 guard): it allowlists by `file#enclosing function`. Restore's `UPDATE topics SET name/prompt/first_session_description` stays inside the two restore route functions, so nothing changes as long as the trimming is done in `restore-wording.ts` (pure) and the SQL stays in the route. If the implementation moves the UPDATE into a new helper, the allowlist key breaks and the test goes red. That is by design; update the allowlist with a justification rather than loosening the regex.
- `audit-log-reader-structural.test.ts`: no new audit readers are introduced, so no inventory change. Confirm in the task list that none is added.
- `topic-write-template-guard-structural.test.ts`, `topic-write-rate-limit-structural.test.ts`, `team-template-guard-structural.test.ts`: the Add route stays under the same gates. If validation is extracted or reordered, re-run these.
- Any test that greps for literal `500` or `800` in validators or messages (the AC-9 "no literal numbers" criterion) can collide with the annotation limit (500, UTF-16), which is deliberately unchanged. Scope the check to the topic validators so the annotation constant is not a false positive.
- Add a fixture test for the invariant that fails (the "can fail" scenario in the admin delta) so it cannot go vacuous.

## Threat model impact

- Threat model entry for T-(topic text input): update the note that `application_admin` and facilitators can write up to 800 code points of unguarded text into a team. No new actor, no new trust boundary, no new endpoint.
- The 2x `maxLength` on the form is a UX measure only. Do not describe it as a control. The server is authoritative.
- Deferred items I accept because they are already filed or explicitly out of scope: DB CHECK constraints, team-side edit, plain-text guard unification, surfacing `anomalous`.

## Required before approval

1. S1: bound or trim the stored description, and set a route `bodyLimit` on Add.
2. S2: correct the body-size claim and verify the admin 16 KiB limit with a maximal escaped payload.
3. Add tests: oversized-trailing-whitespace description, 801-code-point as non-member gets 403, and a restore payload that leaks no text into log or audit output.
