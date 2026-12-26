# BA review (Marcus Delgado) — exploration notes, #202 Admin landing / team directory

Verdict: the notes are strong on risks and ground truth, and weak on testable statements. Roughly half the "recommended" items read as intent, not requirements. Open questions 1, 7 and parts of 3, 6 and 8 can be settled from the repo (below). The rest need a product decision, which I propose.

## A. Open questions resolved from the repo

**Q1. RANK and combined roles: resolved.**
- `packages/backend/src/auth/role-map.ts` RANK is `application_admin: 4 > engineering_manager: 3 > facilitator: 2 > senior_engineer: 1`. The comment calls it a "binding user decision on #243".
- A user holding both claims gets `global_role = application_admin`.
- `/auth/session` computes `canFacilitateSessions` as `user.global_role === "facilitator"` (`routes/auth.ts` ~L828). So an admin always has `canFacilitateSessions = false`.
- The combined admin and facilitator entry cannot occur. Record it as "not applicable, no change".
- The precedence list's admin-vs-facilitator order is therefore unobservable. Keep the order in the spec anyway, so it stays correct if the flag logic changes.
- Add a test that pins this: an IdP user with both claims gets `canAdministerTeams = true` and `canFacilitateSessions = false`. A later change to RANK or the flag then fails loudly.

**Q7. Where teams come from: resolved.**
- Teams are created only inside the facilitator's first-session flow. `routes/facilitator-sessions.ts` ~L686 runs `INSERT INTO teams (name, created_by_user_id)` in the same transaction as the draft session. There is no admin team-create path.
- The empty-state copy must not tell an admin to create a team. Suggested copy: "No teams yet. Teams appear here once a facilitator starts their first session."
- Do not mention facilitation in a way that implies the admin can do it.

**Q3. Deactivated teams: partly resolved.**
- Handling is inconsistent today. `topics.ts` ~L194 and `content.ts` ~L865 deliberately do not filter `deactivated_at` and treat a deactivated team as existing. `facilitator-sessions.ts` ~L2664 filters it out of the "eligible teams" list.
- I found no code path that sets `deactivated_at`. Confirm with the engineer whether any exists. If none, the column is effectively always NULL today.
- Recommendation: include deactivated teams, flagged with `deactivated: boolean`. Rationale: the directory exists to fix memberships, and `/team/:id` still works for them. This adds a field to the fixed key set (see C1).
- Decision needed from Devon and the PO. If the answer is "omit", the spec must say so, and the test must seed a deactivated team and assert absence.

**Q8. 401/403 ordering and denial audit: resolved by precedent.**
- `routes/admin-default-topics.ts` header (L40-50): authMiddleware 401 first, then live role read, then 403 `DEFAULT_MAINTENANCE_ADMIN_ONLY` with `recordMaintenanceDenial` (fail-open, bounded) and `applyTimingFloor` on every return.
- Do not reuse the `DEFAULT_MAINTENANCE_ADMIN_ONLY` code. It is named for default-topic maintenance. The proposal must say whether to introduce a new admin-only error code or reuse a generic one. The denial audit's `operation` value also needs naming.
- The notes' "does not reveal that teams exist" is a gap. The admin-only 403 for a non-admin is the same whether or not teams exist, so this is satisfied by construction. The only real disclosure risk is a different status for `/admin/teams` than for an unknown `/admin/*` path. Make that a testable statement (D3).

**Q6. TeamPage for a non-member admin: not resolvable by reading alone.**
- `TeamPage.tsx` ~L104 shows the facilitator block only when `canFacilitateSessions === true`, which is never true for an admin. That part is safe.
- The "Topics" link is unchecked. It needs a named verification task, with an expected result in D5.

## B. Vague or hand-wavy statements

1. "Prefer a minimal set" of fields, `memberCount, hasEngineeringManager (or EM count)`. This is undecided. Pick one. See C1.
2. "Non-admin gets 403 with an envelope that does not reveal that teams exist." There is no testable definition. See D3.
3. "Check what the rest of the app does with deactivated teams before choosing." I did this check; see A/Q3.
4. "Probably unnecessary" for the timing floor and "cheap consistency." Make this a decision: apply it, matching the sibling route. Otherwise implementers will skip it.
5. "Read events elsewhere appear to be unaudited. Confirm." Assign this to the engineer as a spec-time check. I recommend: successful list reads are not audited, and denials are audited fail-open.
6. "Tests need the matrix", "one documented precedence list." These are not requirements. Define the matrix concretely (D1).
7. "Quiet link to /admin" on `TeamPage`. "Quiet" cannot be tested. Say: a link with visible text, rendered only when `canAdministerTeams` is true, not rendered otherwise.
8. "Check how teams are actually created." Now answered (A/Q7).
9. "Default topics" entry or placeholder. The notes leave this open between a link, a placeholder and omission. A placeholder that links to nothing is a broken affordance. Recommendation: omit it. There is no frontend, so a link would be dead. File a follow-up issue and reference it in the proposal's non-goals.
10. "No participant copy." Define it: no text instructing the user to join a team, ask for a join link, or start a session.
11. "Dev seed (unless it's cheap)." An optional item invites scope drift. Put it in or out. I recommend out, as a follow-up. The empty state is covered by an automated test with a fixture that has zero teams.
12. "Hold the line" and "Devon says no" are rationale, not requirement text. Translate each into a MUST NOT (C2).
13. The notes call the endpoint the gate and the page "UX convenience". Say so as a requirement: the `/admin` client route renders no team data until the endpoint returns 200, and renders no content on 401 or 403.

## C. Suggested requirement rewrites

**C1. Endpoint response contract**
> `GET /api/v1/admin/teams` SHALL return 200 with `{ "teams": [...] }`, sorted by `name` ascending (case-insensitive, `id` as tiebreaker). Each element SHALL have exactly these keys: `teamId`, `name`, `memberCount`, `engineeringManagerCount`, `createdAt`, `deactivated`.
> - `memberCount` counts memberships with `removed_at IS NULL`.
> - `engineeringManagerCount` is a count, not just a boolean. It lets the UI flag zero or several without a second call.
> - The sentinel `DEFAULT_TOPICS_TEAM_ID` row SHALL NOT appear.

- Confirm with the engineer which membership role identifies an EM association, because `team_memberships` semantics for EM are not in the notes.
- Does `memberCount` include the EM and the facilitator? State it.
- The response is unpaginated (see B and C4).

**C2. Negative requirements (one test each)**
> The response MUST NOT contain any key beyond those in C1. A test asserts the exact key set with `toEqual`, not `toMatchObject`.
> The response MUST NOT include session-derived, vote, trend or action-item data, per-user identity, or facilitator identity.
> The landing page MUST NOT render or link to any session, trend, vote or action-item route, `/team/:id/em/*`, or any join-link control.

**C3. Single routing precedence (zero or more memberships)**
> For an authenticated user, the post-login and `/` destination SHALL be, in order: (1) a valid join or `returnTo` redirect; (2) `/team/:firstTeamId` if there is at least one active membership; (3) `/admin` if `canAdministerTeams`; (4) `/sessions/new` if `canFacilitateSessions`; (5) `/no-team`.
> The server callback, `AuthenticatedLanding` and `NoTeamPage` SHALL implement this. The precedence list SHALL be documented once, in a comment cited by all three.
> The server callback does not evaluate step 4. The client does (existing carve-out).

- Say what "first team" means (existing behaviour, `auth.ts` ~L575-598). I did not change it.
- The notes never say whether an admin who hits `/no-team` directly is redirected. It is in the test list only. Make it a stated requirement.

**C4. Acceptance conditions (Given/When/Then)**
1. Given an admin with zero memberships, when they sign in with no join or `returnTo` target, then the browser ends at `/admin`.
2. Given an admin with one membership, when they sign in, then they land on `/team/:thatTeam`, and `TeamPage` shows an `/admin` link.
3. Given an admin, when they visit `/` or `/no-team` directly, then they end at `/admin`, with no flash of `/no-team` participant copy. Specify the mechanism: redirect before render.
4. Given an engineer, senior engineer, EM or facilitator, when they request `/admin/teams`, then they get 403 with the standard envelope and a denial audit row. When anonymous, 401.
5. Given a non-admin who navigates to `/admin` in the browser, then no admin copy and no team names render. They are redirected as if `/admin` were not theirs (state where: `/no-team`, or their team).
6. Given an `/admin/teams` response of `[]`, then the landing page shows the empty-state copy from A/Q7, a heading, and sign out. No participant copy.
7. Given teams exist, when the admin clicks a name, they reach `/team/:id` and see the existing membership, role and EM controls. No new per-team UI.
8. Given the template team exists, then it is absent from the response and from the page.
9. Given a user holding both admin and facilitator claims, then `canAdministerTeams` is true, `canFacilitateSessions` is false, and the destination is `/admin`.
10. `/auth/session` MUST NOT contain `globalRole` or any raw role value, before and after the change (regression assertion).
11. Given the role is demoted at the IdP and the user signs in again, `/admin/teams` returns 403 on the next call (live role read, not the session blob).

**C5. Failure and edge states the notes omit (Marcus's "but what happens when")**
- `/admin/teams` returns 500 or times out: the page shows a generic retry message. It does not fall back to participant copy or to `/no-team`.
- The page is loading: show a neutral loading state with no team-less participant text.
- The session expires mid-visit: existing 401 handling.
- A team name is very long or contains markup: render as text, with wrapping. (Names come from facilitators, an untrusted-ish input.)
- Large team count: unpaginated is a stated limit. Record a soft ceiling in the proposal (for example "designed for hundreds"). Otherwise "defer pagination" is an unbounded commitment.
- `canAdministerTeams` stale in the client: the page's endpoint call is the source of truth on 403 (see B13).
- Admin who is also a member of a deactivated team: does the step-2 membership rule send them to a deactivated team? Needs a one-line decision. Existing behaviour is probably "yes"; state it as unchanged.

## D. Gaps and clarifications needed

1. **Flag name and definition.** `canAdministerTeams` is only "for example". Fix the name. State that it is computed server-side from `users.global_role === "application_admin"` on each `/auth/session` call, never from the Redis session blob, matching the line 825 precedent. The name is also broader than what the admin can do: they administer membership and roles, not the team's sessions. Consider `canAdminister` or `canAccessAdminArea` if "teams" over-promises.
2. **Admin who is a member (Q5).** Accept the notes' recommendation (team landing plus `/admin` link). Rewrite the "counterpoint" as an explicit non-goal: "Landing for admins with memberships is unchanged. It may be revisited separately."
3. **Out-of-scope items need a home.** Default-topics UI, admin session participation (#243), dev seed, and pagination or search should each be a named follow-up issue in the proposal, so "deferred" is traceable.
4. **UC-01 L351 citation.** Quote the exact sentence in the spec so reviewers don't depend on the notes. Also confirm whether "team metadata" there covers a member count (borderline, per the notes). Needs Devon's explicit sign-off, since the notes call it borderline.
5. **Capability name collision.** New spec `admin-landing` also defines an endpoint. Decide whether the endpoint spec belongs in `admin-landing` or a separate `admin-team-directory` spec. A landing spec that owns an API contract invites drift. My suggestion is two capabilities, or one with clearly separate requirement sections.
6. **Sign-out.** Say it reuses the existing sign-out mechanism.
7. **"Outside any shared nav layout"** is stated as a design choice. Make it an acceptance condition: the `/admin` route renders without the shared navigation component.
8. **Role values never exposed.** The `/auth/session` change alters a public contract. List it in the proposal's API changes and update any session schema or doc tests.

## E. Missing traceability

- Link each requirement to a source: the issue #202 acceptance criteria, UC-01 L351, D4, and #243. The notes cite them informally. I could not see issue #202's acceptance criteria text in the notes. The proposal must quote them, so I can check that every criterion is covered. The notes mention "the acceptance criteria say facilitators still go to `/sessions/new`", which I take as an existing criterion. Confirm.
- Devon's "would rather the feature not exist than exist with loose scoping" is a strong stakeholder statement. Reflect it as a proposal acceptance gate: the exact-key-set test (C2) is a release blocker, not a nice-to-have.

## F. Verdict by section

| Section | Ready for proposal? |
|---|---|
| Routing precedence | Yes, after C3 and the Q1 note |
| Endpoint contract | After C1 and the deactivated and EM decisions |
| Landing content | After B9, B10 and the empty-state copy |
| Risks | Convert to MUST NOT statements (C2) |
| Dev seed | Cut from scope (B11) |
| Open questions | Q1, Q7, Q8 resolved. Q3, Q5, Q6 and Q2 need a decision or a task, as above. Q4 recommended: omit, follow-up |
