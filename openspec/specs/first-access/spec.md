# first-access

## Purpose

Defines requirements for automatic account creation on first authentication, OIDC subject/issuer-based identity matching, the no-team landing page experience, and missing claims rejection.

## Requirements

### Requirement: Automatic account creation on first authentication
The application SHALL automatically create a new user account when a valid identity assertion is received and no existing account matches the IdP's subject claim (`sub`) and issuer (`iss`). The new account SHALL have no team memberships and no assigned roles. Account creation SHALL NOT require manual provisioning or administrator action. The implementation uses a single upsert (`INSERT ... ON CONFLICT DO UPDATE ... RETURNING`) keyed on the compound unique constraint `(oidc_subject, oidc_issuer)`. Whether the account is newly created (`isNewUser`) is derived from that same upsert's `RETURNING` clause via `(xmax = 0) AS is_new_user` — a PostgreSQL-internal idiom that is true only for a row this statement inserted and false for a row it updated via `DO UPDATE`. No separate SELECT is performed to determine `isNewUser`; the flag is race-free because it is computed within the single statement that performs the write.

#### Scenario: First-time user authenticated
- **WHEN** a valid ID token is received with `sub` and `iss` claims that do not match any existing user's `oidc_subject` and `oidc_issuer`
- **THEN** a new user record is created with `oidc_subject` set to the `sub` claim, `oidc_issuer` set to the `iss` claim, `display_name` from the `name` claim (falling back to `email`, then `sub`), `email` from the `email` claim (falling back to `{sub}@unknown`), and no team memberships

#### Scenario: Returning user authenticated
- **WHEN** a valid ID token is received with `sub` and `iss` claims that match an existing user's `oidc_subject` and `oidc_issuer`
- **THEN** no new account is created; the existing account is used; `display_name` and `email` are updated from the token claims

#### Scenario: Account creation failure
- **WHEN** a system error prevents account creation during First Access
- **THEN** no session is established, the user receives a generic error message, and the error is logged with sufficient detail for operator diagnosis

---

### Requirement: Subject claim as identity matching attribute
The application SHALL match identity assertions to existing accounts using the compound key of the IdP's subject claim (`sub`) and issuer (`iss`), stored as `oidc_subject` and `oidc_issuer` in the `users` table. Email address is stored and updated on each authentication but SHALL NOT be used for identity matching — it must not appear in any WHERE clause, JOIN condition, or ON CONFLICT clause used for account resolution. The compound `(oidc_subject, oidc_issuer)` key is the only match path. If the compound key matches an existing account, that account SHALL be used regardless of changes to other attributes (email, display name).

#### Scenario: Email change does not create new account
- **WHEN** a returning user authenticates with the same `sub`/`iss` but a different email address
- **THEN** the existing account is used and the email is updated to reflect the new value

#### Scenario: Subject claim is the unique identifier
- **WHEN** two identity assertions arrive with the same email but different `sub` claims
- **THEN** two separate accounts are created, one for each `sub` claim

---

### Requirement: Concurrent First Access handling
The application SHALL handle concurrent First Access account creations without serialization. The upsert pattern (`ON CONFLICT DO UPDATE`) ensures that duplicate `sub`/`iss` arrivals result in one account record with an update, not an error. Concurrency is handled at the database level: when two callbacks arrive simultaneously for the same new user, exactly one INSERT succeeds and the other performs an update; both return the correct user record. The `isNewUser` flag is derived per-call from that call's own upsert `RETURNING` result (`(xmax = 0) AS is_new_user`), not from a prior SELECT. Because the flag is computed within the same statement that performs the write, at most one of the two racing callbacks can observe `isNewUser = true` for a given identity — the SELECT-before-upsert race that previously allowed both callbacks to observe `isNewUser = true` cannot occur.

#### Scenario: Batch first-time authentication
- **WHEN** 10 users authenticate for the first time within 30 seconds
- **THEN** all 10 accounts are created independently without visible delays for individual users

#### Scenario: Duplicate subject claim race condition
- **WHEN** two concurrent callbacks arrive for the same user (same `sub`/`iss`)
- **THEN** one insert succeeds and the other performs an upsert update; both callbacks result in a valid session for the same user account; exactly one of the two callbacks observes `isNewUser = true` and the other observes `isNewUser = false`, each derived from its own upsert's `RETURNING` result

---

### Requirement: No-team landing page
A user with no active team memberships, `canFacilitateSessions = false` and `canAdministerTeams = false` SHALL be presented with a dedicated landing page at `/no-team`. The routing decision — whether to direct a user to `/no-team`, to a team view, to the administrator team directory (`/admin`), or to the session-creation entry point — is made server-side in the authentication callback (for the team-view vs. no-team branch) and by the frontend's `AuthenticatedLanding` routing (for the `canFacilitateSessions` carve-out below), against live team membership and `canFacilitateSessions` data. The client SHALL NOT determine the team-view-vs-no-team routing via a separate API call after receiving an initial redirect to `/`.

**Administrator carve-out (admin-landing-team-directory):** A user with no active team memberships and `canAdministerTeams = true` SHALL NOT be routed to `/no-team` and SHALL NOT see its participant copy, after sign-in or on direct navigation. The OIDC callback routes this user to `/admin`; `AuthenticatedLanding` and `NoTeamPage` redirect this user to `/admin` before rendering any participant markup. The order of all landing decisions is the single list documented by the `admin-landing` capability (`LANDING-PRECEDENCE`); an administrator with at least one active membership still lands on the team view.

**Facilitator carve-out:** A user with no active team memberships but `canFacilitateSessions = true` (see `project-structure`'s `AuthSession.canFacilitateSessions`) SHALL NOT be routed to `/no-team`. This user is routed instead to the session-creation entry point defined by the `session-creation` capability. The zero-team-membership state is a normal, expected condition for a facilitator — not an error state, and not one that should surface participant-facing "ask your facilitator for a join link" copy to the person who *is* the facilitator.

The no-team condition is evaluated at every sign-in, not only on first access. A previously active user from whom all team memberships have been removed will be routed to `/no-team` on their next sign-in (or to the session-creation entry point, if that user's `canFacilitateSessions` is `true`), with the same content as a first-time user in the corresponding branch.

The no-team page SHALL present the following elements and nothing else:

1. The authenticated user's display name
2. A statement that the user is not yet a member of any team
3. An instruction to request a join link from a facilitator
4. A brief reassurance that no further setup is required from the user
5. A sign-out affordance

Element 4 exists to reduce first-time user anxiety — it is a passive statement, not an action or an affordance. It does not expose any feature surface and does not conflict with the "single action" constraint (sign-out remains the only interactive element).

The page SHALL NOT be rendered inside any layout wrapper that contributes navigation elements (no application navigation bar, no sidebar, no header navigation links, no feature menus — not even empty, collapsed, or disabled versions of them). The sign-out affordance is the only interactive element. This constraint is enforced at the routing layer, not only at the component level, and is locked by a regression test at `src/pages/__tests__/App.test.tsx`. A user navigating directly to `/no-team` after having joined a team SHALL be redirected to their team view (bookmark guard).

#### Scenario: New user sees no-team page
- **WHEN** a user with no team memberships, `canFacilitateSessions = false` and `canAdministerTeams = false` completes authentication
- **THEN** the server-side redirect in the authentication callback routes to `/no-team`, not to `/`; the page renders the user's display name, a statement of no team membership, an instruction to request a join link, a reassurance that no further setup is required, and a sign-out affordance

#### Scenario: No feature chrome on no-team page
- **WHEN** the no-team landing page is displayed
- **THEN** no application navigation menu, no empty session list, no empty trend dashboard, and no feature-specific UI elements are rendered; the page DOM contains no element contributed by a shared layout component; `document.querySelector("nav")` returns null and no element with role `navigation` is present

#### Scenario: User with team bypasses no-team page
- **WHEN** a user with one or more team memberships completes authentication
- **THEN** the server-side redirect in the authentication callback routes to `/team/:teamId`, not to `/no-team`

#### Scenario: Facilitator with zero team memberships bypasses no-team page
- **WHEN** a user with zero team memberships and `canFacilitateSessions = true` completes authentication and lands on the authenticated application shell
- **THEN** `AuthenticatedLanding` routes the user to the session-creation entry point, not to `/no-team`
- **AND** the participant-facing "ask your facilitator for a join link" copy is not shown to this user

#### Scenario: Facilitator who loses their only team membership is not misrouted
- **WHEN** a user with `canFacilitateSessions = true` and one team membership has that membership removed, and subsequently signs in again
- **THEN** the user is routed to the session-creation entry point, not to `/no-team`

#### Scenario: Returning user with all memberships removed sees no-team page
- **WHEN** a user whose team memberships have been removed since their last session completes authentication
- **THEN** the server-side routing queries live membership data and directs the user to `/no-team`

#### Scenario: User with team navigates directly to no-team page
- **WHEN** a user with active team memberships navigates directly to `/no-team` (e.g., via bookmark)
- **THEN** the bookmark guard in `NoTeamPage` reads the current session's `teamMemberships` and redirects to `/team/:teamId`

#### Scenario: Zero-membership administrator bypasses no-team page
- **WHEN** a user with zero active team memberships and `canAdministerTeams = true` completes authentication, or opens `/` or `/no-team`
- **THEN** the user ends at `/admin`, and the participant-facing "ask your facilitator for a join link" copy is never rendered

---

### Requirement: Missing claims rejection
If the OIDC identity assertion is missing the `sub` claim, contains an empty `sub` value, is missing the `iss` claim, or contains an empty `iss` value, the application SHALL reject the authentication attempt. This validation occurs before `resolveOrCreateAccount` is called. On rejection: no account record is created, no session is established, the user receives a generic sign-in error, and a structured failure log entry is emitted naming the missing or empty claim (e.g., `missingClaim: "sub"`) without including the values of any claims or any other identity attributes from the token. The implementation uses a typed `MissingClaimError` class that carries the claim name (never the claim value), enabling structured audit logging that identifies the failure without risk of PII exposure.

#### Scenario: Null claims object
- **WHEN** the ID token claims object is null
- **THEN** a `MissingClaimError("id_token")` is thrown; authentication is rejected; no account is created; no session is established; the user is redirected to the error page with a generic message; the `auth.failure` audit event includes `missingClaim: "id_token"` and no claim values

#### Scenario: Missing or empty sub claim
- **WHEN** the ID token claims object is non-null and `claims.sub` is absent or is an empty string
- **THEN** a `MissingClaimError("sub")` is thrown; authentication is rejected; no account is created; no session is established; the user is redirected to the error page with a generic message; the `auth.failure` audit event includes `missingClaim: "sub"` and no claim values

#### Scenario: Missing iss claim
- **WHEN** `claims.iss` is absent or is an empty string
- **THEN** a `MissingClaimError("iss")` is thrown; authentication is rejected; no account is created; no session is established; the user is redirected to the error page with a generic message; the `auth.failure` audit event includes `missingClaim: "iss"` and no claim values

---

### Requirement: Application provides a mechanism for assigning `global_role = 'engineering_manager'`

The application SHALL provide a documented, tested, and access-controlled mechanism by which a user's `global_role` is set to `engineering_manager`. This mechanism is a hard prerequisite for TEAM-006: without it, `POST /api/v1/teams/:teamId/managers` will always return `409 Conflict` because the precondition cannot be met.

**Resolved: Option A (IdP role claim mapping) selected per Decision 2 in design.md.** Options B and C are rejected. All five token validation requirements below apply to the implementation in `resolveOrCreateAccount`.

**Option A — IdP role claims in First Access (SELECTED):**

During the OIDC authentication flow, the application SHALL read a designated role claim from the signed ID token and map it to `users.global_role` through the deployment's role map, as defined by the `oidc-role-mapping` capability. The claim name is configured via the `OIDC_ROLE_CLAIM` environment variable (default: `role`). The claim may carry a single string or an array of strings. If the claim's values resolve to `engineering_manager`, the application SHALL set `users.global_role = 'engineering_manager'` for the user account — on account creation and updated on every subsequent sign-in.

**Five mandatory token validation requirements (all must be met before Phase 1 ships):**

1. **Claim name configuration:** The claim name that carries the role assignment is read from the `OIDC_ROLE_CLAIM` environment variable at startup. It is not hardcoded. The default value is `role`. Operators may configure a custom claim name (e.g., `https://myorg.example.com/role`, `groups`) to match their IdP's claim schema.

2. **Signed ID token only:** The role claim is read exclusively from the signed ID token returned in the OIDC code exchange (`tokens.claims()`). Claims from the userinfo endpoint are not signed and MUST NOT be used for role assignment. The implementation reads from `IdTokenClaims` — the object produced by `tokens.claims()` — never from a separate userinfo call.

3. **Absent claim behavior:** When the role claim is absent from the token (the claim key is not present, or the value is undefined/null, an empty string, an array with no non-empty string elements, or a non-string non-array value), the user receives the default role: `engineer`. A missing claim is not an error — it is the normal case for non-EM users. The application MUST NOT reject authentication when the role claim is absent, and MUST NOT log a warning for it, except the single `claim_overage` warning defined in `oidc-role-mapping` ("Role claim warnings at sign-in") when the token signals the claim was omitted for overage.

4. **Mapping, precedence and default:** The claim is normalized to a list of string values, and each value is looked up by exact, case-sensitive match against the keys of the deployment's role map (`OIDC_ROLE_MAP`, or the built-in identity default outside production). The only roles the map can produce are `application_admin`, `engineering_manager`, `facilitator` and `senior_engineer`. Values with no mapping are ignored. If several values map, the highest role wins in the fixed order `application_admin` > `engineering_manager` > `facilitator` > `senior_engineer` > `engineer`. If nothing maps, the user receives the default role (`engineer`), which is fixed and not configurable. Every mapped role is also stored in `users.roles`, once each and highest first, so a role outranked for `global_role` is not lost; when nothing maps, `users.roles` is `{engineer}`. A claim with at least one value but no mapped value produces exactly one structured-log warning per sign-in attempt that names the claim, carries the sign-in's `correlationId`, and contains no claim value (never an audit record — claim values may be attacker-controlled). A claim value of `'root'`, `'admin'`, or any other string the map does not contain is treated as absent.

5. **Re-evaluation on each interactive sign-in:** The role mapping is re-evaluated at every interactive sign-in (the OIDC callback), whether first or returning. It is NOT re-evaluated at token refresh: refresh replaces the access and refresh tokens only and does not call `resolveOrCreateAccount`. The `resolveOrCreateAccount` upsert sets `global_role` from the claim on every call. If an IdP administrator removes a user's EM role, the application reflects that change at the user's next interactive sign-in, which the 90-minute absolute session lifetime forces at the latest (see `oidc-role-mapping`, "Role map changes take effect at next sign-in"). The `global_role` value in the database is not a permanently fixed value; it tracks the IdP claim, as translated by the role map, at each interactive sign-in. `users.global_role` holds exactly one value, the highest-precedence member of `users.roles`; `users.roles` holds every mapped role, or `{engineer}` when nothing maps (see `oidc-role-mapping`). Both columns are written by the same upsert at each interactive sign-in. In this step no authorization check reads `users.roles`.

**Constraints:**
- The mechanism is audited: every non-`engineer` role assignment via the claim mapping, and every role change including a change back to `engineer`, produces an audit log entry (`auth.first_access_created` for new accounts; `auth.role_claim_mapped` for returning users with a non-default role or whose role or role set changed, including a change back to `engineer`)
- The mechanism is access-controlled: only the identity provider can cause a user to have `global_role = 'engineering_manager'` — the claim must come from a signed ID token, not from any application-layer input
- Teams MUST NOT be promised EM history access until the end-to-end path is verified by a passing CI test (the resolver tests in `account-resolver.test.ts` and the OIDC-callback route tests in `routes/__tests__/auth.test.ts`)

**Acceptance criterion:** Starting from a state where a user has never signed into the application, it is possible to reach a state where that user has `global_role = 'engineering_manager'` through a fully documented, access-controlled path — the user's IdP account has the role claim set, the user signs in, and the `users.global_role` column is `'engineering_manager'`.

#### Scenario: User arrives with engineering_manager global role set correctly

- **WHEN** a mechanism is in place for setting `global_role = 'engineering_manager'`
- **AND** the mechanism is applied to a user
- **THEN** that user's `users.global_role` value is `engineering_manager`
- **AND** an audit log entry records the assignment

#### Scenario: TEAM-006 precondition is satisfied after global role mechanism is applied

- **WHEN** a user's `global_role` has been set to `engineering_manager` via the chosen mechanism
- **AND** an authorized actor calls `POST /api/v1/teams/:teamId/managers` with that user's ID
- **THEN** TEAM-006 does not return `409 Conflict` due to the precondition failure
- **AND** the `team_memberships` row is created or updated successfully

#### Scenario: User without engineering_manager global role cannot satisfy TEAM-006 precondition

- **WHEN** no mechanism has been applied to a user (they have `global_role = 'engineer'` from First Access)
- **AND** an authorized actor calls `POST /api/v1/teams/:teamId/managers` with that user's ID
- **THEN** TEAM-006 returns `409 Conflict` with the global_role precondition error code
- **AND** no `team_memberships` row is created

#### Scenario: Teams are not onboarded with EM history access until the mechanism is verified end-to-end

- **WHEN** the global_role mechanism has not been implemented and tested end-to-end
- **THEN** no team is told that their Engineering Manager will have access to session history through the application
- **AND** EM history access is not presented as an available feature in team onboarding materials

#### Scenario: User with EM role claim receives engineering_manager global_role

- **WHEN** a valid ID token is received with the configured role claim set to `'engineering_manager'`
- **THEN** `users.global_role` is set to `'engineering_manager'` for the account (created or updated)
- **AND** TEAM-006's `global_role` precondition is satisfied for this user

#### Scenario: User without role claim receives default engineer global_role

- **WHEN** a valid ID token is received without the configured role claim (claim absent)
- **THEN** `users.global_role` remains `'engineer'` (the default)
- **AND** authentication succeeds normally

#### Scenario: Unmapped claim value is ignored and logged by claim name only

- **WHEN** a valid ID token is received with the configured role claim set to a value the role map does not contain (e.g., `'superuser'`)
- **THEN** the claim value is ignored; the user receives `global_role = 'engineer'`
- **AND** one structured warning is logged that names the configured claim and contains no claim value
- **AND** the unmapped value does not appear in any log line or audit record

#### Scenario: Group-style array claim is mapped through the deployment's role map

- **WHEN** `OIDC_ROLE_CLAIM=groups`, `OIDC_ROLE_MAP` maps `Eng-Managers` to `engineering_manager`, and a valid ID token carries `groups: ["All-Staff", "Eng-Managers"]`
- **THEN** `users.global_role` is set to `'engineering_manager'` and `users.roles` to `{engineering_manager}`
- **AND** TEAM-006's `global_role` precondition is satisfied for this user

#### Scenario: Facilitator role arrives through the role claim

- **WHEN** the deployment's role map maps a claim value to `facilitator` and a valid ID token carries that value
- **THEN** `users.global_role` is set to `'facilitator'` on every sign-in while the value is present
- **AND** the value is not reset to `engineer` at the user's next sign-in

#### Scenario: EM role removed at IdP is reflected at next sign-in

- **WHEN** a user previously had `global_role = 'engineering_manager'` (claim was present on prior sign-in)
- **AND** the IdP administrator removes the role claim from the user's account
- **AND** the user signs in again
- **THEN** `users.global_role` is updated to `'engineer'` and `users.roles` to `{engineer}` at sign-in
- **AND** `auth.role_claim_mapped` records the change with `previousRole = 'engineering_manager'` and `globalRole = 'engineer'`, and with `previousRoles` and `roles` showing the same change
- **AND** the user's TEAM-006-established `team_memberships` rows are not automatically removed (those require an explicit TEAM-006 removal operation)

#### Scenario: Manager who is also an admin is recorded as a manager in the role set

- **WHEN** a valid ID token's role claim maps to both `application_admin` and `engineering_manager`
- **THEN** `users.global_role` is `'application_admin'`, unchanged from today
- **AND** `users.roles` is `{application_admin, engineering_manager}`, so the account's manager status is durably recorded
- **AND** TEAM-006's precondition outcome for this user is unchanged, because no check reads `users.roles` in this step

---

## Security Properties

**Session fixation prevention:** On successful authentication, session fixation is prevented by calling `session.regenerate()` alone. The previous destroy-then-regenerate pattern is not used: `session.destroy()` called with an always-resolve callback swallows Redis errors silently, leaving the old session live in the store while a new one is also created. `regenerate()` alone atomically invalidates the old session ID and creates a fresh one with no error-swallowing risk.

**Audit event shape — first_access_created:** The `auth.first_access_created` event includes `userId`, `oidcSubject`, `oidcIssuer`, `sourceIp` (from `request.ip`), and `correlationId`. It does not include `displayName`, `email`, `name`, or any other PII. This event is emitted only when `user.isNewUser` is true. The event shape is consistent with all other security-relevant audit events in the system.

**Audit log level independence:** The `auditLogger` child logger has its level pinned to `"info"` independently of the application-wide log level. This ensures audit events are not silently suppressed if the application log level is raised to `warn` or `error` in production.

---

## Known Limitations

**isNewUser SELECT-before-upsert race — closed (fix-isnewuser-atomic-upsert):** The `isNewUser` flag in `resolveOrCreateAccount` is now derived from `(xmax = 0) AS is_new_user` on the upsert's own `RETURNING` clause, computed within the same statement that performs the write. The previously documented SELECT-before-upsert race, under which two concurrent callbacks for the same new user could both observe `isNewUser = true`, is structurally impossible under this mechanism.

---

## Open Issues

The following GitHub issues were opened as known follow-on items at the close of this change and remain active:

- **#4** — [Audit] auth.success and auth.session_created events missing sourceIp and correlationId
- **#5** — [Audit] executeJoinFlow hardcodes "callback" as sourceIp in join rejection audit events
- **#6** — [Test] No assertion that session.destroy is not called after session fixation fix

---

## Resolved

- **#2** — closed (oidc-error-log-sanitization) — [Security] Audit OIDC library error messages for potential token content leakage in logs
- **#3** — closed (audit-logger-transport-filtering) — [Security] Audit logger level fix does not cover transport-level log filtering
- **#7** — closed (fix-missing-claim-error-precision) — [Clarity] MissingClaimError("sub") is misleading when the entire claims object is null
