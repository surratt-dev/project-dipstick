VERDICT: SIGN-OFF

# Champion sign-off: admin-landing-team-directory (#202)

Devon Calloway, Internal Champion. I read the proposal (Acknowledgements), the follow-ups, the sync drift check and the implementation security review. I also read `routes/admin-teams.ts` and the header and imports of `AdminLandingPage.tsx`, and I skimmed the diff stat. I did not re-run the tests.

## Did the change preserve the ritual's intent?

Yes. It is an administrative routing and metadata change. It does not touch session mechanics.

- **No-manager rule: unaffected.** Nothing in the diff lets anyone join a session as a participant. The directory exposes `engineeringManagerCount`, which is a count of active EM memberships. It is not a list of names, and it is not a way for an EM to take part. The count comes from the membership role, not from `users.global_role`. The change adds no participation path for administrators. Admin session participation (#243) is explicitly out of scope.
- **Simultaneous reveal: unaffected.** No session, vote or reveal code is touched. The directory and the admin page link to no session route.
- **Facilitator-from-another-team: unaffected.** The `/sessions/new` flow is unchanged. `resolveLanding` puts `/admin` ahead of `/sessions/new`, so an admin never lands on the facilitator page. That is consistent with the existing role ranking, where `application_admin` wins and `canFacilitateSessions` is false. The overlap case (FU-2, admins who also hold the facilitator claim) is correctly deferred and assigned to me and the BA. It is a role-model question and should not be settled inside this change.
- **No performance-tool drift: respected.** The directory is the first place a cross-team comparison could start, and the design treats it that way. It has no session counts, no last-session date, no trend or vote data, no per-user identity and no creation date. The key set is fixed and locked in CI. I would still rather the feature did not exist than exist loosely scoped. In this form I accept it.

## The four items

1. **Key contract reduced from six to five (no `createdAt`): CONFIRM.** Team names are unique, so `createdAt` had no consumer. Removing it makes the surface smaller, and any further change to the key set needs a new proposal. I accept that.
2. **Successful directory reads audited (`admin.teams_listed`, metadata `team_count` only): CONFIRM.** This is consistent with the other audited admin reads. The row is fail-closed, so if the audit insert fails the caller gets a generic 500 and no team data. Recording no ids and no names in the audit metadata is the right restraint. I read the handler and it matches.
3. **Amended AC3 (uniform `403 ADMIN_AREA_ONLY` instead of mimicking 404): CONFIRM.** My intent was that a non-admin learns nothing about which teams exist, their names, their counts or their content. That intent is met. The 403 body never varies with the data, and a missing users row gets the same 403. Anonymous callers get the same 401 as for any unknown `/api/v1/admin/*` path. It matches the existing default-topics family, and hiding the route's existence adds nothing. The coordinator still needs to update the text of issue #202 AC3 and change the UC-01 reference L351 to L353. The follow-ups file records the proposed wording. That edit is not done yet, and I am recording my acceptance of it here.
4. **No session content reachable via the directory: CONFIRM.** The handler is one SQL statement with named columns over `teams` and `team_memberships` only, and it is built field by field with no spread. The template team is excluded. The admin page links no session, trend, vote or action-item route. A non-member admin sees no Facilitate block, no Topics link and no session-derived member list. The test plan includes an exact-key-set test and a hostile-name rendering test.

## Non-blocking notes

- **Admin writes are broader than the directory.** FU-7 (cross-team topic writes by any admin) and FU-9 (no CSRF control on team role and EM mutations) are real. The directory makes both easier to reach, because an admin can now discover every team id. Please file both, and do not let them sit.
- **Optional hardening.** Add `&& !session.canAdministerTeams` to the `TeamPage` Facilitate block. Today it relies on the two flags never overlapping. If FU-2 ever changes the role model, that assumption breaks without anyone noticing.
- **Team size is visible across teams.** `memberCount` and `engineeringManagerCount` give team sizes to an admin. I accept this as administrative data under UC-01, but it should not grow into per-team activity or engagement figures.
- **No CSP in the app.** Stored-XSS protection for team names currently rests on React text rendering, UUID-gated hrefs and display-side stripping. That is adequate here and should be tracked as FU-6 and in the threat model.
