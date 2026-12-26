# Tasks review: Solution Architect (Ingrid Sollenberger)

Scope: ordering against architectural dependencies, and tasks to split or reorder. I read `tasks.md`, `design.md` and `proposal.md`. I did not read the code or other reviewers' files, so claims about current code are marked "verify".

## Verdict

The skeleton is sound. The order is characterization, then shared, then backend and frontend in parallel, then cross-cutting checks, then docs. Gate 1.2 is correctly placed, because the backend imports `@dipstick/shared` from `dist` and the frontend uses an alias. Single-sourcing the precedence in `resolveLanding` is the right boundary decision.

I found 4 ordering defects, 3 tasks that should be split, and 4 smaller items. Defects 1 to 4 should be fixed before implementation starts.

## Ordering defects (fix)

**O1. The acknowledgement gate sits too late (before Section 2).**
Task 1.1 hard-codes the five-key `AdminTeamSummary` and a type-level test that locks it. That is the contract the Champion and Executive have not yet acknowledged. Section 3 also builds the page against it and runs in parallel with Section 2. Move the gate to before 1.1. Sections 0 and 4.5 can start earlier because they depend on no contract.

**O2. 3.2 depends on 3.3, which comes after it.**
3.2 wires `resolveLanding` so admins redirect to `/admin`, and it tests the full matrix, including the `/admin` entry point. `AdminRoute` and the page do not exist until 3.3. Between those two tasks, an admin is redirected to a route that does not exist. The `/admin` matrix column cannot pass either.
- Reorder to 3.1 (`refreshSession`), then `AdminRoute` and the page shell, then the 3.2 landing wiring and the full matrix.
- Or split 3.2. First do the `resolveLanding` wiring with non-admin and admin-destination assertions. Then move the `/admin` column of the matrix into the `AdminRoute` task.
- The same hazard exists at the commit level for 2.2. The callback redirects to `/admin` before any frontend route exists. This is acceptable inside one PR because the migration plan says "ship together". The task list should state that 2.2 and the 3.x route are not separately deployable. A reviewer bisecting commits would otherwise hit a broken state.

**O3. Fixture churn (1.3) comes after the gate (1.2) but before nothing it protects.**
Making `canAdministerTeams` required in 1.1 breaks every `AuthSession` literal in the backend and frontend as soon as shared is rebuilt. Order it 1.1, then 1.3 (the helper and fixture sweep), then the 1.2 gate. The `makeSession` helper may need to exist before the 1.1 tests. Otherwise the repo is red on type checks between commits. Alternatively, land 1.1 and 1.3 as one commit.

**O4. The 0.1 hard gate may not be literally "unchanged" for the `/admin` row.**
0.1 characterizes `/admin` as an unknown route today. After the change, `/admin` is a real route, and `AdminRoute` sends non-admins to `/` (hops = `hops(/)` + 1). That equals the current result only if the existing catch-all also navigates to `/`. I cannot tell from the documents.
- Verify during 0.1. If the catch-all differs, remove the `/admin` row from the "passes unchanged" set and give it its own new assertion.
- Do not loosen the gate silently. Rows 7 to 13 at the callback, `/` and `/no-team` are the real regression gate.

## Tasks to split

**S1. Task 2.5 is a whole route in one bullet.** It has about 12 behaviours and cannot be reviewed or bisected. Split it into:
- 2.5a Pre-check only: confirm no source-scan test forbids `DEFAULT_TOPICS_TEAM_ID` in a new route file. This is a precondition, not an implementation step, so do it first. Today it is the last clause of the largest task.
- 2.5b Route skeleton: registration, the 401 from middleware, the live role read, the 403 with denial audit, `no-store` and the timing floor.
- 2.5c List query and serializer (one statement, the five keys, ordering, template exclusion, counts).
- 2.5d Fail-closed success audit and the generic 500.

**S2. Tests are separated from the tasks they test (2.5 vs 2.6, 3.3 vs 3.4).**
The header says "Tests ship with the task they test". 2.6 and 3.4 contradict that, and they are the largest test lists. Interleave each test group with its sub-task from S1 and S3. Otherwise a developer can commit 2.5 green and untested. Keep 2.6 and 3.4 only as a final completeness checklist, if at all.

**S3. Task 3.3 mixes three concerns.** Split it into:
- 3.3a `AdminRoute` guard. This is the single admin decision point and is what the no-flash test targets.
- 3.3b Page rendering. Strings, link construction, the bidi strip, and the loading, empty and error states.
- 3.3c The 403 recovery path: `refreshSession` once per mount, then re-route. This is the only logic with a loop risk. It depends on 3.1 and `resolveLanding`, and deserves its own test gate (the demotion-loop integration test) before the rest is considered done.

**Optional S4. Split 1.1.** The types and the `resolveLanding` function with its table test are independent. The function is on the critical path for 2.2, 3.2 and 3.3c. The types are on the critical path for 2.1 and 2.5c. Splitting lets the two backend branches start sooner. This is not required.

## Smaller items

- **4.5 (CSRF check, CSP confirmation) is investigative and has no dependencies.** Run it in Section 0 so that FU-9 is known before the PR is assembled. Keep the PR-description step in 5.5.
- **4.1 (grep that the directory imports no session, trend or vote routes) is a manual check.** Make it a source-scan test in the 3.3b task. That is consistent with the `LANDING-PRECEDENCE:` scan and lasts beyond this PR. It is a boundary rule, so it should be enforced rather than checked once.
- **Backend and frontend share no contract test.** Section 3 mocks the endpoint and Section 2 never loads the frontend. Both use `AdminTeamsResponse` from shared, which gives compile-time agreement. Add one small test in either package that parses a real handler response against the shared type's key set. At minimum, 3.3b fixtures should be typed with `AdminTeamsResponse` and must not use literal objects.
- **The follow-up issues (5.2) are filed "after approval", but 5.5 needs the numbers and the work is done by the coordinator.**
  - Make 5.2 happen at the acknowledgement gate. FU numbers are then known throughout, and the code comments and docs can cite them.
  - FU-9 is conditional on 4.5. If 4.5 moves to Section 0, that condition resolves early.
- **5.3 (spec sync) before merge.** Syncing deltas into `openspec/specs/` on the feature branch is fine. State that it must happen after the final key set is acknowledged. Otherwise the main spec carries a contract the Champion may still change.
- **2.1 bundles two independent changes.** The flag computation and `Cache-Control: no-store` on `/auth/session` are both in 2.1. The second changes the caching behaviour of an existing endpoint for every user. Give it its own bullet and test so a revert is clean.

## Suggested order

0 (0.1 split into a backend callback part and a frontend render part; 0.2, 0.3, 0.4; add 4.5) → **acknowledgement gate and FU filing** → 1.1 → 1.3 → 1.2 (gate) → [Backend: 2.1, 2.2, 2.3 → 2.4 → 2.5a to 2.5d, each with its tests] ∥ [Frontend: 3.1 → 3.3a → 3.3b → 3.2 → 3.3c → 3.5, each with its tests] → 4.1 to 4.4 → 5.

## What is right (keep)

- Characterization committed alone, before any production change.
- Shared before consumers, with an explicit rebuild gate.
- 2.3 before 2.4 before 2.5 (the audit name union, then the seam, then the route).
- 3.1 before the 403 logic.
- Backend and frontend parallelism, since the frontend resolves shared by alias and mocks the endpoint.
- Docs and follow-ups kept out of the build path.
- The "stop and tell the Executive" tripwire in 2.4.

## Open items for the Executive

1. Where the acknowledgement gate goes (O1) is a process decision.
2. The O4 verification may change what "hard gate" means for one row.
