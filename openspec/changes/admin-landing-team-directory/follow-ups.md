# Follow-ups and owner steps for `admin-landing-team-directory` (#202)

Drafted by the implementing engineer. **Nothing here has been filed or edited on GitHub.** The coordinator or the user owns every item in this file (tasks 0.0, 5.2, 5.4, 5.6).

## 0.5 findings (verified in code, task 0.5)

- **CSRF on team role and EM mutations: no control exists.** `X-Requested-With: dipstick` is enforced only in `packages/backend/src/routes/admin-default-topics.ts` (`MUTATION_CONTROL_HEADER`). `routes/teams.ts` (`PATCH /api/v1/teams/:teamId/members/:userId/role`, `POST /api/v1/teams/:teamId/managers`) has no such check. **FU-9 is therefore needed** (draft below). Not fixed in this change (R11).
- **CSP is not enforced.** `packages/backend/src/app.ts` registers helmet with `contentSecurityPolicy: false` ("Deferred to a separate change"). The premise "helmet CSP forbids inline script" is false. The stored-XSS mitigations for team names in this change are therefore React text rendering, the UUID-gated `href`, and the hostile-name tests only. Security's pre-production review should treat CSP as absent. Suggest recording it in the PR and in the threat-model row for stored XSS.

## Follow-up issue drafts (FU-1 to FU-9)

Titles and bodies are ready to paste. Suggested label: `follow-up`, reference `#202`.

**FU-1 — Default topics admin UI.** The seven `/api/v1/admin/default-topics` routes have no frontend caller. The `/admin` directory deliberately links nothing to default topics so there is no dead link. Build the UI (and then link it from `/admin`).

**FU-2 — Admins who also hold the facilitator claim cannot facilitate.** `role-map.ts` RANK makes `application_admin` win, so `canFacilitateSessions` is false for a user with both claims (binding decision on #243). Owner: Internal Champion with the BA. Measure with the existing warning "OIDC role claim mapped to several roles; lower-precedence roles were discarded" (`resolvedRole: application_admin`, `discardedRoles` containing `facilitator`; `auth/account-resolver.ts`) and `users.roles @> '{application_admin,facilitator}'`. Decide: separate accounts, or a role-model change in its own change.

**FU-3 — Dev seed with teams.** There is no dev seed, so `/admin` shows its empty state locally. Add seeded teams (including a zero-EM and a multi-EM team) to the local dev data.

**FU-4 — Pagination and search for the team directory.** `GET /api/v1/admin/teams` is unpaginated (sizing note: hundreds of teams). Add when the list gets tedious.

**FU-5 — Deterministic "first team" for the landing.** The callback reads `LIMIT 1` with no `ORDER BY` and the client uses `teamMemberships[0]`. Define an order (and make both agree). Changes non-admin behaviour, so it is its own change (R5).

**FU-6 — Write-side validation of team names.** Reject or normalize bidi control characters and detect confusable (homoglyph) names at team creation. This change only strips bidi controls at display.

**FU-7 — Least privilege for admin cross-team topic writes.** TOPIC-003..006 admit any application admin by team id; the directory removes the id-discovery barrier (threat-model row R-8). Decide whether admins need cross-team topic writes at all.

**FU-8 — Rename `recordMaintenanceDenial` and its file to a neutral name.** It now serves two route families (`/api/v1/admin/default-topics`, `/api/v1/admin/teams`). Keep the log event name `topic.denial_audit_suppressed` or plan the log-consumer migration.

**FU-9 — CSRF control on team role and EM mutations (needed: task 0.5 found none).** `PATCH /api/v1/teams/:teamId/members/:userId/role` and `POST /api/v1/teams/:teamId/managers` have no `X-Requested-With: dipstick` (or equivalent) check, unlike the default-topics mutations. The directory raises their discoverability (an admin can now find every team id). Add the control and update the frontend `MemberManagement` calls.

## Proposed edit to issue #202 (task 5.4, owner: coordinator)

Replace AC3 with:

> 3. The endpoint returns team metadata only (no session, vote, trend, action-item or per-user data). A non-admin or anonymous caller learns nothing about which teams exist, their names, counts or content: the route answers a non-admin `403 ADMIN_AREA_ONLY` with a body that never varies with the data (the route's own existence is not hidden, as for `/api/v1/admin/default-topics`; decision B1), and an anonymous caller gets the same `401` as for any unknown `/api/v1/admin/*` path. Enforced server-side by a live role read on every call.

and change the UC-01 acceptance reference `L351` to `L353`. Record in the PR that the Champion accepted the amendment (Devon Calloway, per proposal "Acknowledgements").

## Owner steps not performed (per override)

- 0.0: file FU-1..FU-9 and record the issue numbers in `proposal.md` "Acknowledgements".
- 5.2: sync delta specs to `openspec/specs/` (after 0.0 and final key set).
- 5.4: edit issue #202 (wording above).
- 5.6: Devon Calloway archive sign-off.
