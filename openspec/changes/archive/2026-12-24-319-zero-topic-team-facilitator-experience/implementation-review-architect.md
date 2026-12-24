# Implementation review: Solution Architect (Ingrid Sollenberger)

**Verdict: APPROVE. No blocking issues.** Four non-blocking notes.

## Design conformance
- Frontend-only; the diff touches only `DraftSessionHost.tsx` and tests. No backend, API or shared-package change. Boundaries are respected.
- D2: the return effect sits above the early returns and derives the zero state from `loadState` and `reauthRequired`. It listens on `document` `visibilitychange` (visible only) and `window` `focus`, and cleanup runs when the gate flips. Throttling uses refs only (`inFlightRef`, `lastStartRef`, 1000 ms) with no timer. Confirm, 422 and 409 paths call `refetchFacilitatorState()` with no options, so they bypass the throttle and keep today's `failed` handling. `surfaceGone` is passed only by the return handler.
- D3 is preserved. `noActiveTopics` is still derived from the count, with no second source of truth.
- D4: one `buildAdminMessage` feeds both the visible text and the clipboard write. UUID-shape gating, a second `useCopyToClipboard` instance, and a `role="status"` element mounted empty all match.
- D5: `buildTeamLabel` strips control and bidi characters, trims, truncates by code point, and falls back to "This team". It is rendered as a React text child.
- D6: the copy is a constant and no lock state is passed in.
- D7: `recovered` is written only by the return handler, and the live region reads "Ready to open the room" only while `recovered && count >= 1`. Focus is captured synchronously before the refetch and applied in a post-commit effect.

## `holdOnAbsentCount` deviation: justified
- The spec says a refetch that returns no count "SHALL leave the zero-topic block as it was". Without the hold, `refetchFacilitatorState` would call `setLoadState` with an absent count. That makes `noActiveTopics` false and clears the block, which contradicts the "Still zero is silent" scenario and design D2 ("absence does not clear the block").
- It is the minimal fix. It is scoped to draft results with `activeTopicCount === undefined`, and only the return handler passes it. Other callers are unchanged.
- Note 1 (non-blocking): the design did not list this option, so add one line to design.md D2 recording it.
- Note 2 (non-blocking): the `RefetchFn` overload plus the `as RefetchFn` cast is a little heavy. A single signature returning `RefetchResult | { kind: "gone" }` would be simpler, but the cast keeps the existing callers' types narrow. Acceptable.

## Test quality
`DraftSessionHost.zeroTopic.test.tsx` maps well to the spec scenarios. It covers:
- exact copy, absent count, and the scaffold with a count of 3;
- exact clipboard string, per-click status replacement, rejected and unavailable clipboard, and the 8 s clear;
- keyboard operation, a hostile route id, and no router state;
- the label cases (script markup, bidi, 100 and 101 characters, fallback, and the live view);
- recovery with one request, focus moved, and focus not moved when it was elsewhere;
- hidden `visibilitychange`, no request without events or at count 3, throttle, and in-flight;
- silent 0 / absent / 5xx, 403/404 load-error, not-draft swap, and expired reauth;
- listener removal on unmount and on recovery;
- no announcement on initial load, and the 409-then-0 and 409-then-failed paths.

- Note 3 (non-blocking gap): the "Listener teardown" scenario names reauth, but the test covers only unmount and recovery. Add a case where the refetch returns expired, then fire a return event and assert no new request.
- Note 4 (non-blocking): I did not check whether the forbidden-terms and locked/unlocked-identical-copy assertions are explicit tests. They are not in the test-name list, so the implementer should confirm them against task 1.2.
- I did not run the suite. This is a static review.
