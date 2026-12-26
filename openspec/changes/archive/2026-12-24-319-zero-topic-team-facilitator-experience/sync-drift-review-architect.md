# Sync drift review (Architect) — change 319

Compared: session-creation spec (3 new requirements + 2 edited sentences), design.md (D2–D7), BRD FR-8.6 note, use case 08, HLA item (l) vs `DraftSessionHost.tsx`, `DraftSessionHost.zeroTopic.test.tsx`, `DraftSessionHost.roomOpen.test.tsx`.

## Result: no blocking drift. Docs and code agree on all pinned strings and behaviours.

Verified aligned: copy constant and admin message text (ASCII apostrophes, single `buildAdminMessage` source); UUID-shape gate; label sanitising (control/bidi ranges, trim, 100 cap, "This team", both views use `teamLabel`); separate `useCopyToClipboard` instance and status strings (rejected and unavailable both map to "unavailable", 8 s auto-clear); return refetch gating (zero draft, no reauth), 1000 ms and in-flight refs, no timer; `holdOnAbsentCount`; `surfaceGone` for 403/404 only from the return handler; non-draft swap; expired reauth; listener teardown via effect cleanup; persistent `aria-live` and `role="status"`; blank announcement after 409 + 0. Tests cover each spec scenario except as noted below. The edited line-596 sentence in the spec, the use case 08 trigger/step wording and HLA (l) match implementation (frontend-only, `window.location.origin` limitation, lock rule untouched).

## Trivial drift
None found needing edits; no doc edits made in this pass.

## Non-trivial (not fixed; for Engineer/PO)
1. **Focus move on a second recovery (low).** `recovered` is never reset, so after recover → 409 + refetch 0 → recover again, `setRecovered(true)` is a no-op and the focus effect (keyed on `[recovered]`) does not run. The spec's "focus SHALL move to Open the room" is then not met on the second recovery (announcement still works since it derives from count). Fix: reset `recovered` to false when the zero block reappears, or key the focus effect on a counter. No test covers a double recovery.
2. **Untested scenario: reauth teardown (low).** Spec "Listener teardown" lists reauth; code handles it (`!reauthRequired` in `zeroTopicDraft`) but the tests only exercise unmount and recovery.
3. **Untested: absent-count hold on the return refetch (low).** The "Still zero is silent" case `absent count` is parameterised (line ~329), so this is covered; the stored-state-kept assertion is only indirect. No action needed unless the team wants an explicit check that the block persists afterwards.
