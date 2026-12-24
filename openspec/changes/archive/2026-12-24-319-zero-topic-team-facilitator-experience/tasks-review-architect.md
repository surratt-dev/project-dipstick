# Tasks Review: Solution Architect (Ingrid Sollenberger)

Change: 319 zero-topic team facilitator experience. Focus: dependency ordering and task granularity.
Verdict: **Approve with required reordering (3 blockers, 4 recommendations).** The design is sound. Frontend-only, one state authority (the count from `loadState`), and no new server surface. The task list is ordered by topic, not by build dependency.

## Blockers

**B1. Devon sign-off (3.2) is last, but 1.1, 1.5 and 1.6 pin the copy string.**
The design says "tests pin it" and that any later change needs re-sign-off. Sign-off at the end means a rejection reworks the constant, the tests in 1.5 and the edits in 1.6. Move it to a gate before 1.1, and treat it as a precondition for 1.5 and 1.6. Proceed with a draft constant only if it is marked provisional. The admin-message string in `buildAdminMessage` (1.4) is also pinned by tests and by use case 08 wording, so put it in the same sign-off.

**B2. 1.6 (update existing tests for the new copy) must directly follow 1.1.**
The moment 1.1 lands, `DraftSessionHost.roomOpen.test.tsx` (hard-coded constant, line 21) and `DraftSessionHost.test.tsx` fail. 1.6 sits after the whole new-test task, so the suite is red through 1.2 to 1.5. The 409 test edit in 1.6 (about lines 289-340) also depends on D3 (block reappears after a 0 refetch). That behavior already exists, so it is safe to do early. Move it to 1.1b. The e2e grep for `Team team-` and the old copy belongs there too, because the heading change in 1.1 is what breaks e2e.

**B3. 1.5 is one giant task that tests everything and is placed after all of the code.**
It is about 35 assertions covering four separate features. Nothing is verified until the end, and 1.3's focus test depends on 1.4's Copy button (`userEvent.tab()` to the Copy button). Split it and attach each part to the code it covers (see the proposed order). This also removes the forward reference noted in B4.

## Dependency findings

**B4. 1.3 depends on 1.4 and on the block container, neither of which exists in the task order.**
1.3 captures `blockRef.contains(document.activeElement)` and hides "the block". The `blockRef`, the block's contents and the Copy button (the focus-in-block case) are not created until 1.4 or an undefined earlier step. Also, the persistent `aria-live` region and the status `role="status"` are both "mounted in draft state". Their mount points should come from one structural step. Add an explicit sub-step: **create the zero-topic block wrapper (`blockRef`), the live region and the status element, all empty, in the right DOM positions.** Do this before 1.2, 1.3 and 1.4. Then each of those tasks only fills behavior in.

**1.2 is overloaded and should be split in three.** It currently bundles:
- (a) a `surfaceGone` option on the shared `refetchFacilitatorState`. It touches an existing function used by the confirm, 422 and 409 paths. This is the only change to shared code, so it carries regression risk. It needs its own task, with tests proving the other callers are unchanged.
- (b) the throttle wrapper (`inFlightRef`, `lastStartRef`).
- (c) the effect with listeners and teardown, plus result handling.

(a) and (b) are prerequisites for (c). Build them first.

**1.3 depends on 1.2(c).** The `recovered` flag is "written only by the return handler". Order is correct (1.3 after 1.2), but state this dependency explicitly. Keep the flag write inside the handler from 1.2, to avoid a second writer.

**1.4 is independent of 1.2 and 1.3** except for the 409 clause ("keep `noActiveTopics` derived from the count"). That clause is a constraint, not work. It is already today's behavior, so it needs a regression test rather than a build step. 1.4 can be done in parallel with 1.2, and its tests move to it. Do not make it wait behind 1.3.

**1.1 combines two unrelated changes.** The copy constant and the `teamLabel` sanitising are separate concerns. The heading affects the live view, and the copy affects only the draft view. Splitting them lets the copy change be gated on Devon (B1) while the heading proceeds.

## Docs and spec

- **2.1 "At sync"** is correct. It runs after implementation and must come after verification. The ADDED requirements need a delta spec under `openspec/changes/319.../specs/`. No task creates or checks it, and I could not confirm it exists. Add a check that the delta spec exists and matches the final strings *before* implementation, since it is the contract the tests pin. If it was already written, say so.
- **2.2** (use case 08 step 1, "a session can't open") depends on the message wording locked in B1. Sequence it after sign-off.
- **2.3** (retitle #319, open the follow-up issue) has no code dependency. Do it first. The retitle is needed for traceable commits, and the follow-up must exist before the "deferred" claims in the proposal are true.
- **2.4** (threat model note) has no dependency. It can run in parallel. It is an accepted-risk record, so it should land before the PR merges.

## Verification

- **3.1 manual accessibility** is correctly last among the code tasks, because it needs the final DOM. Add the e2e / manual check that `window.location.origin` produces the right message in the deployed environment (the proxy limitation).
- Add a final **full-suite and e2e run** as an explicit task. Right now only the grep in 1.6 mentions e2e.

## Proposed order

0. **Gate:** Devon signs off copy and message string. Do 2.3 (retitle, follow-up issue) and confirm the delta spec exists.
1. Heading label sanitising (`teamLabel`), with tests (the draft and live views).
2. Copy constant, then 1.6 (update the old tests and grep e2e). The suite is green again.
3. Zero-topic block scaffold: `blockRef`, the empty `aria-live` region, the empty `role="status"`.
4. `surfaceGone` option on `refetchFacilitatorState`, with regression tests for the confirm, 422 and 409 callers.
5. Throttle wrapper, with tests.
6. Return-refetch effect and result handling, with tests (events, teardown, 403/404, expired, silent cases, not-draft swap).
7. Recovery: `recovered` flag, live region text and focus move, with tests. (This needs the Copy button from 8 for the focus test, so run it after 8, or stub the focus target with "Open the room" first.)
8. `buildAdminMessage`, the Copy control and status, with tests (the UUID-shape guard, clipboard rejection and unavailable, the 409-plus-0 case).
9. Forbidden-terms and lock-agnostic test; keyboard-operation test.
10. 2.2, 2.4, 3.1 (manual), then 2.1 at sync.

Steps 4 to 6 and step 8 are independent and can be done in either order or in parallel. Step 7 must follow step 6.

## Architectural notes (non-blocking)

- Single source of truth is preserved. The count in `loadState` drives the block, Open the room, and the 409 path. `recovered` only gates an announcement. Keep it that way, and do not let it feed any enable/disable decision.
- The client throttle is correctly recorded as not a rate-limit control (2.4). There is still no demonstrated server-side per-user limit on `facilitator-state`. I accept the risk for a rare path, but I want it recorded in the threat model, not only in the design.
- `surfaceGone` is an options flag on a shared function. If a second caller ever needs it, convert it to an explicit result type rather than adding flags.
