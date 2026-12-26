# Proposal Review: admin-landing-team-directory (Business Analyst)

Reviewer: Marcus Delgado, Senior BA
Reviewed: proposal.md, specs/admin-landing/spec.md, specs/admin-team-directory/spec.md. I also read design.md for context, UC-01 (L110, L353-354) and issue #202.

## Verdict

Approve with required changes. The proposal is stronger than most. The SHALL/MUST NOT language is precise, the key set is closed, and the Devon constraints are written as testable scenarios. Traceability to UC-01 L353 and to all five issue acceptance items is good. Three items block, because an engineer cannot implement them as written (B1 to B3). The rest are tightening.

## Blocking

### B1. "No existence disclosure" is circular and probably unsatisfiable as written
This is the largest gap. The directory spec says a non-admin gets 403 and that "the status SHALL equal the status an unknown `/api/v1/admin/*` path gives that caller". design.md D4 admits the engineer has not checked what an unknown path returns, and defers it as an open question. The requirement is therefore "make A equal B" with B unknown.
- If an unknown path returns 404, a 403 on `/admin/teams` discloses the route. This fails issue AC3, which says "denied (with no existence disclosure)".
- The existing default-topics family already answers 403 under `/api/v1/admin/`, so the prefix is already known to exist. The real question is whether an unknown path under it gives 404.
- UC-01 says "Denied access results in a clear error, not a disclosure of existence or content." That wording is looser than the proposal's. A 403 with a clear error may already satisfy the use case.

Fix: the proposer decides before implementation, not the engineer at spec-sync. Pick one of these and state it as a SHALL:
1. The endpoint answers non-admins with the same status and body shape as an unknown `/api/v1/admin/*` path. Name that status, and add a scenario that compares the two responses (status, body shape, error code). The current scenario compares status only.
2. Or document that the `/api/v1/admin/` prefix is already public knowledge through default-topics. State that 403 is the accepted behaviour, and reword "No existence disclosure" to mean no disclosure of team existence or content.

Also state the anonymous case: an anonymous caller gets 401 on this route, and say what an unknown path gives that caller. Today the 401 on this route is itself a route-existence signal.

### B2. Page-level authorization has no testable condition for the "stale flag" and "non-admin visits /admin" cases
The scenario "routed as if `/admin` were not theirs" is vague. "Routed" where? For a facilitator with no membership it is `/sessions/new`. For an engineer with no membership it is `/no-team`. For a member it is `/team/:first`. Fix: replace the scenario with a table of role and membership combinations, each with an explicit destination and hop count. Phrase it as "for each row, navigating to `/admin` produces the same final URL as navigating to `/`."

A second case is missing. An admin demoted mid-session still has a stale client with `canAdministerTeams: true`, and the endpoint returns 403. design.md says "renders nothing on 403". The spec says "nothing on `401` or `403`" but not where the user goes. Without a destination the user is left on a blank page. Define it: on 403 the client refetches `/auth/session` and re-routes via the precedence list. On 401 it goes to sign-in.

### B3. The routing matrix the issue asks for (AC5) is not enumerated
Issue AC5 says "tests cover the redirect for each role and membership combination". The proposal says "routing matrix" but never lists the combinations. Add an explicit matrix to the admin-landing spec. Suggested rows, each with callback destination, `/` destination, direct `/no-team` destination and hop count:

| Role | Memberships | join/returnTo | Expected |
|---|---|---|---|
| admin | 0 | none | `/admin` |
| admin | 0 | valid join | the join target |
| admin | 0 | `returnTo` | `returnTo` (see M2) |
| admin | 1 | none | `/team/:id` |
| admin | 2+ | none | `/team/:first` (what is "first"? see M3) |
| admin + facilitator claims | 0 | none | `/admin` |
| facilitator | 0 | none | `/sessions/new` |
| facilitator | 1+ | none | `/team/:first` |
| engineer, senior engineer | 0 | none | `/no-team` |
| engineering manager | 0 | none | `/no-team` |
| engineering manager | 1+ | none | `/team/:first` |
| any | only removed memberships | none | treated as 0 memberships |

The last row matters. "Active membership" must be defined as `removed_at IS NULL`, as the directory counts do. The landing spec never says so.

## Major (should fix before design sign-off)

### M1. Vague language to replace with measurable conditions
| Where | Vague text | Suggested concrete condition |
|---|---|---|
| landing | "before any participant copy renders" | No `/no-team` text is in the DOM at any point during navigation. Test: capture the DOM on every render, or assert a `Navigate` with no intermediate paint. |
| landing | "the number of redirect hops SHALL be unchanged" | State the baseline per role (for example, facilitator: callback → `/` → `/sessions/new`, N hops) and cite where it was measured. A regression guard needs a number. Record the current numbers in the spec. |
| landing | "cite one documented list" | Name the file and symbol, for example a single exported constant or a comment block in file X. Add an acceptance condition: grep finds exactly one definition, and the three sites reference it. |
| landing | "neutral loading state or a generic retry message" | Give the literal strings (the empty state has one) and say whether the retry control re-requests the endpoint. Specify the timeout threshold. "Times out" has no value. |
| landing | "shows the member count" / "EM indicator" | Define the EM indicator for count 1 versus 2 or more. Does the page show "2 EMs"? design.md says the count lets the UI "flag zero or several", but the spec only defines zero ("No EM linked"). Choose: show the number, or a fixed string. |
| landing | "wrapped, never as markup" | "Very long" has no bound. Give a test length (for example 500 characters, no horizontal overflow at 320px width). Give a markup test string (for example `<img src=x onerror=...>`) and assert it appears literally. |
| landing | "no member-visible trace" | List what is checked: no presence row, no notification, no `audit_log` row visible through any member-facing route. Say whether an admin-viewing audit row is allowed. design.md says "no team-visible audit entry", which is different. Does an admin viewing a team write any audit row at all? |
| directory | "fail-open denial audit... bounded" | Quote the limit (design says `DENIAL_AUDIT_LIMIT` 10 per window) and add a scenario: the 11th denial in a window writes no row and emits the log-only suppressed event. The spec text names the event only as "`topic.denial_audit_suppressed` style event", which is not a name an engineer can assert. |
| directory | "a new admin-only error code" | design.md gives working names (`ADMIN_AREA_ONLY`, `admin_teams_list`). The spec should state them, or a naming rule, so the test asserts a specific string. |
| directory | "the timing floor" | State what the test checks: the response time for admin, non-admin and anonymous is at or above the floor value. Give the floor or cite the constant. |
| both | "designed for hundreds of teams" | Is that a performance acceptance condition? Suggested: with 500 teams the endpoint answers in under N ms in one query. If it is only a sizing note, mark it non-normative. design.md says one query with no N+1. A scenario with a statement-count assertion would make that testable. |

### M2. `returnTo` and join precedence interacts with the admin rule
Step 1 says "a valid join or `returnTo` redirect" always wins. Can an admin follow a join link? The proposal says the admin must not join a team ("the one thing they must not do"), but UC-01 does not prohibit admin team membership (L354 allows "with or without team membership"). Clarify:
- Is the admin join link redeemed normally? If so the proposal's own wording, that `/no-team` copy "points at the one thing they must not do: join a team", contradicts it. Reword the Why section.
- Can an admin's `returnTo` point at `/team/:id/em/*` or a session route? Server-side authorization will deny it, but add a scenario that the admin lands on the denial state for that route, not on `/no-team`.
- What does "valid" mean? Reference the existing validator by name.

### M3. "First team" is undefined
`/team/:firstTeamId` is "existing behaviour, unchanged", but two or more memberships makes the order matter (by join date? by id?). State the existing sort key in the spec, or add a scenario for the multi-membership case. Otherwise the matrix row cannot be asserted.

### M4. Sentinel template team exclusion rests on one predicate
"Template team excluded" is clear. Add that exclusion happens in the query, not after pagination or counts, and that `memberCount` and the other fields are unaffected for real teams. Also add a negative scenario: a real team whose name is `__default_topics__` or similar is not excluded, because only the id is the sentinel. This pins the predicate to the id.

### M5. `memberCount` semantics across roles
`memberCount` counts active memberships "of any role". Does that include the EM? The scenario says three active members, one an EM, gives 3, so yes. State it in the requirement text, and add this clarifying note: facilitators are not a membership role (`membership_role` has only `participant` and `engineering_manager`), so the count never reveals who facilitates. Also state that an admin who is a member counts as a member. Is that acceptable? The count could reveal an admin's presence. I think it is fine, but record it as a decision.

## Minor

- **Heading vs words rule.** "The page SHALL NOT use the words dashboard, overview or reports" is a text lint that is easy to evade. Say the test is a case-insensitive scan of rendered text and the document title for those three words. The page title must be "Team directory", and the proposal mentions the heading only. Add `document.title`.
- **"No text telling the user to join a team... start a session, or facilitate".** Turn it into a list of forbidden strings or a regex set. The empty-state copy itself says "once a facilitator starts their first session", which contains "facilitator" and "starts... session". The no-text rule and the empty state conflict if the test is a word scan. Either carve out the exact empty-state string in the scenario, or reword the empty state.
- **Empty-state copy asserts a product fact.** "Teams appear here once a facilitator starts their first session" is true only because there is no admin team-create path (non-goal). If that changes, the copy is wrong. Link the copy to that non-goal in the spec so they change together.
- **Deactivated marker.** Specify the exact text ("Deactivated") and that a deactivated team's link still works. design.md says it does, and the spec only implies it. Also note that `deactivated` is always false today (design.md verified facts). Tests seed it with SQL. The spec should say so, so nobody treats the flag as live product behaviour.
- **`createdAt` is returned but never shown.** The page row lists name, count, EM indicator and marker. Why is `createdAt` in the key set? State the use (sorting? display?) or drop it from the closed set. Every key in a "metadata only" contract should have a stated consumer. It also needs a format (ISO 8601 UTC string).
- **`teamId` type.** Say UUID string, and that the client builds `/team/:id` only from it.
- **Release-blocker wording.** "Release blocker" appears in the proposal and in one scenario title. Make it testable: the exact-key test lives in a named file and CI fails on any added key. Say who can change the contract (a change to the key set requires a new proposal and Devon's sign-off).
- **TeamPage Admin link.** "never in session, reveal or facilitator-control views" lists views but not routes. Name them (`/team/:id/session/*` and so on), or define the condition as "the Admin link renders only on the `TeamPage` component itself".
- **Existing specs.** The proposal says the engineer checks `oidc-auth` and `first-access` for conflicting wording and "if any" adds a delta. That decision should be made now. I recommend the proposer grep both specs and either list the conflicts or state that there are none. Leaving it open risks a late spec-sync surprise. Similarly, UC-01 L110 ("no-team landing state should be informative") has no admin counterpart. Add a UC-01 note that the admin's informative state is the directory, so the requirement stays traceable.
- **UC-01 line reference.** The proposal says the acceptance item is at L353 and the issue cites L351. L353 is correct in the current file (L351 is the unknown-denied-access item). Fine, but mention that issue #202's text should get the same correction on close.

## Coverage check against issue #202

| Issue AC | Covered by | Status |
|---|---|---|
| 1. Zero-membership admin never sees `/no-team` copy (post sign-in, direct) | landing scenarios "Zero-membership admin", "Admin navigates directly" | Covered. Needs the no-flash condition in M1. |
| 2. Lands on a page listing teams and linking existing admin functions | `/admin` rows link `/team/:id` | Partial. The issue says "links to the existing administrative functions". The directory links only to the team page, where `MemberManagement` lives. State that mapping explicitly: `/team/:id` is the single entry to membership, role and EM association management. Default topics is deliberately omitted. |
| 3. Metadata only, denied without disclosure, server-side | directory spec | Covered, except B1. |
| 4. Engineers and EMs still `/no-team`, facilitators `/sessions/new` | "Participants unchanged", "Facilitator regression guard" | Covered. Note "engineers" in the issue should cover senior engineers as well. The spec does. |
| 5. Tests per role and membership combination, plus endpoint authorization | none enumerated | Gap. See B3. |

Issue open questions, as resolved by the proposal:
- Admin with membership lands on their team: resolved, with an Admin link. Good.
- Combined admin and facilitator entry point: resolved as a known limitation (RANK). Acceptable. The scenario pins it. Make sure the limitation is surfaced to the person who would hit it. The proposal says no message is shown. Consider whether that is the right call. A combined-claim user silently loses facilitation (that is #243, but this change makes it more visible, because they now land on `/admin`). I accept the decision but record an owner and a follow-up issue number.
- Dev seed: deferred to a follow-up. Name the issue number for it and for the default-topics UI, so they do not vanish.

## Concrete conditions I would add (acceptance checklist form)

Directory endpoint:
- [ ] Anonymous → 401. Non-admin (each of 5 roles) → 403, body has no team data. Admin → 200.
- [ ] Role read is live: change `global_role` in the DB between two calls on one session, and the second answer changes with no new sign-in. (The current "demotion at the IdP and sign in again" scenario does not prove a live read, because sign-in rewrites the role anyway. Test the live read directly.)
- [ ] Every response element satisfies `toEqual` on the six keys, with the types given (string, string, integer ≥ 0, integer ≥ 0, ISO string, boolean).
- [ ] Count scenarios: removed members are excluded. An EM with `removed_at` set is excluded from both counts. A team with only removed members has `memberCount` 0.
- [ ] Order: case-insensitive with id tiebreak, and a name with leading whitespace or non-ASCII characters has a stated collation (database or code?). Pin it.
- [ ] Empty database → `{"teams":[]}` with 200. Template-only database → `{"teams":[]}`.
- [ ] 403 writes exactly one row, with `team_id` null and exactly the four metadata keys. The 11th within the window writes none. A forced audit failure still returns 403.
- [ ] Success writes no `audit_log` row and the reader-inventory test is unchanged.

Landing and page:
- [ ] The routing matrix in B3, each row asserted at three entry points (callback, `/`, `/no-team`) with hop counts.
- [ ] `/auth/session` for each of the five roles: the flag is true only for admin, and the body has no `globalRole` or role-valued key (assert against the full key set, not just absence of one name).
- [ ] The `/admin` DOM for a populated list contains no `href` matching session, trend, vote, action-item, `/em/`, join or topics routes (an allow-list test: the only hrefs are `/team/<uuid>`).
- [ ] The page renders no team name before the 200 and none after a 401 or 403.
- [ ] `TeamPage`: Admin link present for admin (member and non-member), absent for the other four roles. Topics link absent for a non-member admin, present for a member admin and for non-admin members (the proposal says "Members still see Topics" without covering a member admin; add that row).

## What I would keep exactly as is
- The closed six-key contract and the explicit negative list. This is the right guard against comparison-surface drift.
- Role flag derived live, with no raw role in the client.
- The single documented precedence list, with the server not evaluating the facilitator step.
- The honest statement that hiding Topics is not an access control.
- The Known limitation section on admin plus facilitator claims.

## Summary of asks for the proposer
1. Resolve B1 (existence disclosure) with a named status.
2. Add the routing matrix (B3) and the destination for 403 and stale-flag cases (B2).
3. Replace the vague phrases in the M1 table with measurable conditions.
4. Clarify the join and `returnTo` interaction for admins (M2), "first team" (M3), and the `createdAt` consumer.
5. Decide now whether `oidc-auth` and `first-access` need deltas, and name the follow-up issues.
