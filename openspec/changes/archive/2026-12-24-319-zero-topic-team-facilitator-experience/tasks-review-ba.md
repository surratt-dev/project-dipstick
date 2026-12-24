# Tasks Review (BA, Marcus Delgado): #319 zero-topic facilitator experience

**Verdict: APPROVE WITH MINOR CHANGES.** Every proposal capability and every spec requirement maps to a task. I found no lost requirement. I found a few spec scenarios with no named test, and a few ordering and documentation items.

## Coverage: proposal to tasks

| Proposal item | Task | Status |
|---|---|---|
| Return refetch, throttle, 403/404 surfaced, silent otherwise | 1.2 | Covered |
| Recovery: block hides, button enables, live region, focus move | 1.3 | Covered |
| Admin message, Copy control, UUID gate, status line | 1.4 | Covered |
| Heading never shows a UUID (draft and live) | 1.1 | Covered |
| Final page copy and forbidden terms | 1.1, 1.5, 3.2 | Covered |
| Guardrails: disabled on 0, 409 behavior, no second draft | 1.4, 1.5 | Covered |
| Spec sentence supersede, BRD notes (FR-8.6, FR-1.7, OQ-1), UC-08 | 2.1, 2.2 | Covered |
| Retitle #319, follow-up issue with Security's four questions | 2.3 | Covered |
| Old-copy test constants and e2e grep | 1.6 | Covered |
| Known limitation: `<origin>` behind a proxy | none | **Gap (G6)** |

## Coverage: spec scenarios to tests (1.5)

Every scenario has a test in 1.5 except the ones below.

**Gaps (test or task not named):**

- **G1. Happy-path recovery.** "Return to the tab after an admin assigns defaults" has no explicit test. 1.5 names only focus movement, the initial-load negative and the 409 re-zero. Add: a 0-to-1 refetch makes the block disappear, enables Open the room and sets the live region to "Ready to open the room", with exactly one request. This is the headline scenario.
- **G2. "Absent count is not zero" at render time.** 1.5 covers "absent count silent" for the refetch only. The spec scenario is about initial render: with the count absent there is no zero-topic copy and Open the room is not disabled for that reason. Add it.
- **G3. "Copy shown on an explicit zero".** No test pins the exact page copy string, the visible message text, the Copy control and the disabled button together. The forbidden-terms check and the locked/unlocked identity check do not pin the string. Add an exact-string assertion, since the proposal says tests pin it.
- **G4. "409 bodies unchanged".** The frontend cannot assert a server body. The scenario needs an owner: either cite the existing backend test that covers the identifier-free 409 body, or add a one-line backend regression check. Otherwise the spec scenario has no verification.
- **G5. Smaller items.**
  - No test that `visibilitychange` to `hidden` does not refetch (1.2 states it, 1.5 omits it).
  - No test that nothing is copied automatically.
  - No test that the status element is mounted empty and replaced on each click.
  - No explicit test that the heading cap is 100 characters. "Long" is listed, but name the boundary: 100 passes, 101 is truncated.

**Docs gap:**

- **G6.** The `<origin>` proxy limitation is stated in the proposal Impact but is not recorded in any task. Add it to 2.2 (UC-08 note) or 2.4 (threat model note).

## Ordering and process

- **O1. Sign-off gate comes last.** 3.2 (Devon signs off on the copy) is at the end, but 1.1 and 1.5 pin that string in code and tests. Move the sign-off ahead of 1.1, or mark 1.1 and 1.5's copy constants as provisional. Otherwise a rewording forces rework in tests and 1.6.
- **O2. 1.6 touches the same test files as 1.5.** Do 1.6 first, so the old-copy failures do not mask the new tests.
- **O3. Check `docs/deployment.md` "Zero-topic teams".** The proposal cites it. Add a one-line check to 2.2 that it needs no wording change.

## Translation risks (no action needed, noted for the record)

- The spec says the silent refetch "SHALL NOT change any rendered element". 1.2 and 1.3 satisfy this only if the `recovered` flag and the throttle refs cause no re-render. Refs do not, and the flag is written only on recovery. Keep that in mind during review.
- The spec says the "Ready to open the room" text is "blank" after a 409 re-zero. 1.3 ties it to `recovered` and count >= 1, so this holds. The 1.5 test should assert an empty live region, not a missing one.

## Requested changes

1. Add tests G1, G2 and G3 to 1.5.
2. Give G4 an owner (cite the existing backend test, or add a regression check).
3. Add G5 and G6.
4. Fix O1 (sign-off before 1.1, or mark the copy provisional).
