# PR notes and proposed GitHub writes (#319) - NOT executed, for user approval

## Proposed new title for issue #319
Facilitator can recover the draft page and hand an admin a link without a reload or screenshot

(Command, not run: `gh issue edit 319 --title "Facilitator can recover the draft page and hand an admin a link without a reload or screenshot"`)

## Proposed follow-up issue
**Title:** Show team name on the draft page and in the admin message (needs Security sign-off D5 and the BA's backend scenarios, item 16)

**Body:**
Follow-up to #319, which shipped a frontend-only recovery and a link-only admin message. The heading falls back to "This team" and the message carries no team name. This issue adds a `teamName` field to `facilitator-state` so the draft page and the copied message can name the team. It needs Security sign-off (D5) before work starts. Questions that must be answered:

1. Who may see the name: any facilitator of the session, or team members only?
2. The 409 `NO_ACTIVE_TOPICS` body stays identifier-free (no team id or name).
3. Output encoding and sanitising when the name enters the admin message: control and bidi characters, length, and newlines that could forge a line.
4. Which server-side check guards the field (the facilitator row check, not the UI).

Reopen priority only if real use shows administrators cannot tell which team a link is for.

## PR description note (task 0.4)
409 bodies unchanged: this change has no backend diff (`git diff --stat main -- packages/backend` is empty). The identifier-free 409 body is pinned by `packages/backend/src/routes/__tests__/facilitator-sessions.test.ts` (~line 1557, `toEqual` on `{category, code, message, correlationId}`). The "409 bodies unchanged" scenario has no frontend test.

## Other
- Related issues: #334 (backend `teamName` follow-up), #335 (unrelated flaky integration test seen in CI), #336 (validation script), #337 (link-origin check).
- No e2e suite exists in this repo (no e2e folder or script); manual checks 3.1 and 3.2 remain.

## OPEN ITEMS AT ARCHIVE (archived with these tasks deferred, by design; none of 3.1 or 3.2 was performed)
- [x] 0.3 Retitle #319 and open the follow-up issue for backend `teamName`. Done after the run with user approval: #319 retitled and rewritten; follow-up filed as #334.
- [x] 3.1 Manual accessibility check: keyboard operation and the two persistent live regions (recovery announcement and copy status). Needs a human, because jsdom cannot test announcements. Deferred, not performed: moved to #336 (full test script).
- [x] 3.2 Manual or e2e check in a deployed-like environment that `window.location.origin` produces the right link in the copied message. Needs a deployed environment. Deferred, not performed: moved to #337.
