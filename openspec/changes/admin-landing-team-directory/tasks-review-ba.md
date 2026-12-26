# Tasks review — Business Analyst (Marcus Delgado)

Scope: does `tasks.md` cover every proposal capability and the five #202 acceptance criteria, and does anything get lost between requirement and task? I read `proposal.md`, `tasks.md`, issue #202, and the requirement/scenario headings in all four spec deltas. I did not read the other reviewers' files.

**Verdict: approve with 2 should-fix items and 4 minor items.** Coverage is strong. Every spec requirement maps to a task. The gaps are at the edges: the amended wording of AC3, and proof that the admin's links actually work.

## Acceptance criteria traceability

| #202 criterion | Tasks | Verdict |
|---|---|---|
| 1. Zero-membership admin never sees `/no-team` copy, after sign-in or by direct navigation | 2.2 (callback rows 1-6), 3.2 (matrix at `/`, `/no-team`, `/admin`; no-flash regex test) | Covered. The no-flash test is a good fit for "never sees". |
| 2. Admin lands on a page that lists teams and links the existing admin functions | 3.3, 3.4 (rows, `href` allow-list), 2.5/2.6 (endpoint) | Listing is covered. Link usefulness is only partly proven (S1). |
| 3. Endpoint returns team metadata only, denied to non-admins with no existence disclosure, enforced server-side | 2.5, 2.6, 3.4 (no team name at any commit for a non-admin) | Tests are thorough. The amended wording is not carried into the issue or PR (S2). |
| 4. Zero-membership engineers/EMs still get `/no-team`; facilitators still `/sessions/new` | 0.1 (characterization, hard gate), 3.2 | Covered, and strengthened by the hop-count gate. Characterizing before refactoring is the right order. |
| 5. Tests cover redirect per role and membership combination, and endpoint authorization | 2.2, 3.2 (`test.each`, 13 rows, 4 entry points, five roles), 2.6 | Covered. |

## Proposal capability traceability

- `admin-team-directory` (endpoint, five keys, 401/403, audits, `no-store`, template exclusion, ordering): 2.3-2.6.
- `admin-landing`:
  - `resolveLanding` and its single definition: 1.1, 2.2, 3.2, 4.3.
  - `canAdministerTeams` flag: 1.1, 2.1.
  - `/admin` page and `AdminRoute`: 3.3, 3.4.
  - `TeamPage` link: 3.5.
  - Failure destinations (401, 403 with one refresh, 500, timeout): 3.3, 3.4.
- Modified `first-access` and `project-structure` deltas: 5.3 syncs them. Their scenarios are exercised by 2.1, 3.2 and the matrix.
- `refreshSession` return-type change: 0.4, 3.1.
- Known limitation (admin plus facilitator): the pin test is in 3.2, the measurement is in 5.2 (FU-2), the PR note is in 5.5.
- Constraints (no performance-tool drift, no session links, no raw role, no facilitation switch): 1.1 (type-level key test), 2.6 (`toEqual`), 3.4 (forbidden-text and link scans), 4.1, 4.3.

## Should fix

**S1. Nothing proves that the admin's links reach a working administrative function.**
- AC2 says the page "links to the existing administrative functions". The proposal's delivery mechanism is a link to `/team/:id`, which renders `MemberManagement` by URL param.
- Task 3.4 tests the `href` shape. Task 4.2 tests the four member-management endpoints at the API level.
- No task asserts the behaviour in between: a non-member admin who opens `/team/:id` gets `MemberManagement` (membership list, role change, EM add/remove), and the Facilitate block, Topics link and session-derived Members block are absent. 3.5 tests only the absences.
- Add to 3.5, or add a new 3.6, a positive assertion: for a non-member `canAdministerTeams` user, `TeamPage` renders `MemberManagement` and the Admin link.
- Optionally, add one unit-level check that the directory's link target is the same route the member-management UI answers on. The issue asks for "membership, role-assignment and EM-association management". One link per row delivers all three only if `MemberManagement` exposes all three to a non-member admin.

**S2. The amended AC3 wording is recorded in the proposal but only half-propagated to a task.**
- The proposal says issue #202's text should be updated: "no existence disclosure" now means no disclosure of existence, names, counts or content, and the route itself answers `403` (B1). It also says L351 should become L353.
- Task 5.1 carries only the L351 -> L353 correction. 5.5 mentions the B1 decision but not that the issue's acceptance wording is being amended.
- Without an owner and a step, the issue will be closed against text the delivery doesn't literally meet. A literal reader of "denied with no existence disclosure" would flag `403` against an unknown-path `404`.
- Add to 5.1 or 5.5: edit the AC3 checkbox text on #202 (or comment on it) to the amended wording before close. Name the owner (the coordinator, as for 5.2). Record in the PR that the Champion has accepted the amendment.

## Minor

**M1. No reproduction-level check against the original defect.**
- The issue's repro is the `admin-001` persona with zero memberships landing on `/no-team`. 5.4 is a manual smoke for the facilitator path only.
- Add a non-gating smoke: sign in as `admin-001` locally and confirm you land on `/admin`. With no dev seed (FU-3), the empty-state sentence is what will show. Say so in the task, so nobody reads an empty directory as a failure.

**M2. The acknowledgement gate is prose, not a checkable task.**
- The header text says Champion and Executive must acknowledge the five-key contract and the audited read before Section 2. There is no checkbox, and nothing in 5.5 asks for evidence of the acknowledgement.
- Add a task 0.0 (or a gate line): "Acknowledgement recorded (link or comment) from Devon Calloway and the Executive Stakeholder". This is the only approval step in the plan and it is the one most likely to be skipped.

**M3. The empty-directory case has two meanings.**
- The empty-state sentence is tested (3.4), but 2.6 and 3.4 do not distinguish "no teams exist" from "only the template exists". 2.6 does cover template-only, which is good.
- Make sure the frontend test uses the real response shape `{ "teams": [] }`, not a mocked absence, so the page copy and the API contract are tied together.

**M4. Matrix row numbering is spread over several tasks.**
- 0.1 owns rows 7-13, 2.2 owns rows 1-6, 12 and 13, and 3.2 owns all 13. Rows 12 and 13 appear in both 0.1 and 2.2.
- This is probably intentional (the same rows, before and after the refactor). Add a one-line note in 0.1 or 2.2 that this overlap is the before/after comparison, so an implementer doesn't dedupe it.

## Observations (no action required)

- The task list adds scope the proposal explicitly justified: 4.5 (CSRF check), 4.2 (F1 member-endpoint check), 0.3 (basis for B1). All trace back to review findings. None of it is gold-plating.
- Nothing in the tasks builds a rejected item (R1-R11) or a follow-up (FU-1 to FU-9). 5.2 correctly limits itself to filing issues.
- The ritual's intent is protected: tasks 3.4 and 4.1 contain the checks that keep the directory from becoming a comparison surface. That matters more than the feature itself. I'd keep those two tasks as release gates and not allow them to be descoped under schedule pressure.
