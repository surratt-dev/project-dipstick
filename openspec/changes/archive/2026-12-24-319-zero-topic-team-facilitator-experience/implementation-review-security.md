# Security Review: #319 Zero-topic facilitator experience (implementation)

Reviewer: Tomás Ferreira, Security Analyst
Scope: uncommitted diff of `packages/frontend/src/pages/DraftSessionHost.tsx` and `DraftSessionHost.zeroTopic.test.tsx`, checked against my design review (R1-R4).

**Verdict: APPROVE. No blocking issues. 3 non-blocking follow-ups (N1-N3).**
The change is frontend-only and adds no endpoint, field or privilege. Authorization stays on the server.

## R1: teamId validation (required) — MET
- `UUID_SHAPE` is anchored (`^...$`) and requires the 8-4-4-4-12 hex form. `adminMessage` is `null` for any other `teamId`.
- When it is `null`, both the message `<p>` and the copy button are not rendered. The block's other content stays (the copy and the Topic Management link).
- `buildAdminMessage` is the single source for the visible text and the clipboard write, so the two cannot drift.
- The origin comes from `window.location.origin`, not from user input.
- Test coverage: "a hostile route param hides the message and control" and the exact-string copy test.
- **N1 (recommended, not blocking):** the API URLs in `loadFacilitatorState` and `refetchFacilitatorState` still interpolate `teamId` unencoded. I asked for this in the design review as "while you are in the file". The server answers 404 for a malformed id, so there is no exploit path, only a hygiene gap. Wrap them in `encodeURIComponent` or reuse the UUID check.

## R3: 403/404 on the return refetch (required) — MET
- `surfaceGone` is passed only by the return handler. A 403 or 404 (not session expiry) sets `loadState` to the `error` view and returns `gone`. 401 session expiry still goes through `detectSessionExpiry` and `setReauthRequired`, using a same-origin `pathname + search` returnTo.
- The response body is read once, by `detectSessionExpiry`. It is not read twice.
- Network errors and 5xx stay silent (`failed`), as agreed.
- After `gone`, `zeroTopicDraft` becomes false, so the effect cleanup runs and the listeners are removed. No further requests follow.
- The server message is rendered as a React text child inside `role="alert"`. It is escaped. I found no `dangerouslySetInnerHTML`, `innerHTML` or `document.title` use.
- Tests: `it.each([403, 404])` shows the load-error view, plus the expired case.
- The "ok with the session no longer draft" case swaps in the live view (test present). That is intended behaviour and shows no data beyond what the same endpoint already returned.
- `holdOnAbsentCount` keeps the page unchanged when a draft response carries no count, so an absent count is never read as zero or as recovery. Good.

## R4: heading sanitising (recommended) — MET, with a gap
- `buildTeamLabel`: type-checks the hint, strips C0 and C1 controls (U+0000-001F, U+007F-009F) and the bidi embedding/override/isolate characters (U+202A-202E, U+2066-2069), trims, and caps at 100 code points. It falls back to "This team" and never shows the team id.
- Rendered as a React text child. A test asserts `<script>` appears as literal text and no `script` element exists.
- **N2 (non-blocking):** the strip set omits U+200E/200F (LRM/RLM), U+061C (ALM), zero-width characters U+200B-200D and U+FEFF, and U+2028/2029. They can still make a heading look blank or reorder neighbouring text. This affects only the user's own tab and there is no cross-user impact, so it is cosmetic spoofing. Add them to `isStrippedChar` when convenient. The whitespace-only/blank fallback test would then cover them.
- The copied message excludes the name, as designed. Keep that invariant. If a follow-up adds a server-supplied `teamName` to the message, the sanitising rules must also strip newlines and be applied at that point.

## Clipboard — MET
- Write-only (`copyAdminMessage`), triggered only by a click handler. No auto-copy, no `read`, no `execCommand` fallback or hidden textarea.
- Separate `useCopyToClipboard` instance, so the status text is not shared with the join-link banner.
- Status strings are static ("Message copied", "Couldn't copy. Select the message above."). No error detail is interpolated.
- Content is non-sensitive by construction: a fixed sentence, origin and validated teamId. No session id, join token or team name.
- Tests cover rejected writes, an unavailable API, the 8 s clear and keyboard operation.

## Listener cleanup and request bounds — MET
- The effect depends on `zeroTopicDraft`, which includes `!reauthRequired`. It registers `visibilitychange` and `focus` only in the zero state, and the cleanup removes both with the same handler references. `refetchFacilitatorState` is `useCallback`-stable, so the effect does not re-attach on every render.
- `inFlightRef` plus the 1000 ms `lastStartRef` guard bound requests. The `finally` resets `inFlightRef`. No timer or polling.
- Tests: "listeners are removed on unmount and on recovery", the throttle test, and the in-flight test.
- **N3 (non-blocking):** a refetch that is in flight when the component unmounts can still call `setLoadState` or `setRecovered` after teardown. React 18 ignores this silently, so it is harmless. An `isMounted` ref would make it explicit.
- R2 (no demonstrated server-side rate limit on this GET) is a threat-model note, not a code item. The client throttle is a courtesy and must not be described as abuse protection. I did not verify that the threat model records it. Please confirm the doc change includes the R2 note and the "lock rule unchanged" statement.

## Other checks
- The `<Link to={`/team/${teamId}/topics`}>` is a router link on a same-origin path. It is not an open redirect.
- No new `localStorage`, cookie or URL-parameter use. No dependency added.
- The `aria-live` region is static, empty until recovery. It contains no user data.

## Summary
| Item | Status |
|---|---|
| R1 UUID gate on admin message | Met |
| R3 403/404 surfaced, 5xx/network silent | Met |
| R4 heading sanitising and XSS test | Met (N2 gap) |
| Clipboard posture | Met |
| Listener teardown | Met (N3) |
| Unencoded teamId in API URLs | N1, recommended |

No blocking issues. I approve this for the next stage.
