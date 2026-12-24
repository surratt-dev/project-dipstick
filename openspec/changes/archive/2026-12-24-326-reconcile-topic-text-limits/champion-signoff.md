# Champion sign-off: #326 reconcile topic text limits (Devon Calloway)

**Status: CLEAN SIGN-OFF**, with two housekeeping notes that do not block it.

## Ritual constraints
- **No-manager rule:** Unaffected. The change touches only topic text limits, Add validation, restore wording and docs. It adds no manager-facing view, no aggregation and no new identity or role data.
- **Simultaneous reveal:** Unaffected. No voting, reveal or session-state code is in the diff. The only session-adjacent file is `restore-wording.ts`, which handles topic wording and not vote flow.
- **Facilitator from another team:** Unaffected. No facilitator assignment or permission logic changed. The admin routes gained only a shared `limits` payload.

## Baseline first-session wording
- **Unclipped:** The team description limit rose from 500 to 800 and the template limit stayed at 800. `TEMPLATE_TOPIC_LIMITS` is at or below `TEAM_TOPIC_LIMITS` for every field. A shared test asserts this. No baseline text was shortened and no stored value can start failing.
- **Restorable:** Restore now validates the template row against the team rules, counted in code points. Any legal template row is therefore not misclassified `anomalous`, so the team gets the real baseline wording. Restore writes trimmed name and prompt. A whitespace-only difference no longer shows up as a changed topic. That helps trust in the restore report.
- **The Add form no longer clips what the server accepts.** `maxLength` is set at 2x the limit and the counter counts code points.

## Notes (non-blocking)
1. **Task 5.7 is still open.** The four follow-up issues still need filing: DB CHECK constraints, team-side edit of custom topics, surfacing an `anomalous` fallback to the facilitator, and the in-session description display requirement (plain text, no clamp). Please file them before merge. The in-session display is the one that protects the on-ramp text.
2. **The facilitator review asked for a render check at 800 characters.** The design says the only current surface wraps freely, and a search of the frontend found no clamp or truncation. I accept that. The check should be repeated when the in-session description display is built.
