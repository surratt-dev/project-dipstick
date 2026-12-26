# Security design review: admin-landing-team-directory (#202)

Reviewer: Tomás Ferreira, Senior Application Security Analyst
Scope: design.md, proposal.md, specs/ (admin-team-directory, admin-landing, project-structure, first-access skimmed only for security relevance). I spot-checked `admin-default-topics.ts` (check order, `isApplicationAdmin`, CSRF header convention) and `routes/auth.ts` (`validateReturnTo`). I did not audit the full backend.

**Verdict: approve with conditions.** No blocking design flaw. The core decisions are sound: live role read, server-side gate, fixed key set, field-by-field serializer. I have three conditions (C1-C3) that should be fixed before implementation. The rest are recommendations, or deferred or implicit decisions the design should state.

---

## 1. Decision-by-decision

### 1.1 Amended "no existence disclosure" (uniform 403 `ADMIN_AREA_ONLY`) — ACCEPT
- The reasoning holds. An anonymous caller already gets the global-hook `401` for any non-public URL, so the route is indistinguishable there. For an authenticated non-admin, `403` vs the default `404` reveals that the route exists. The same prefix already does this through `/admin/default-topics`, so the added exposure is zero. The valuable secret is team data, not route names. R1 is correctly rejected. A global not-found handler would be a wider, riskier change than the thing it protects.
- Residual risk is low. An authenticated insider can fingerprint `/api/v1/admin/*` routes that exist. That is information they could get from the shipped frontend bundle or the OpenAPI docs anyway.
- **Gap (C1).** The spec says the `403` body is byte-identical except `correlationId`. Make sure that also holds for headers. The timing floor covers latency. Also state whether the `403` for a **deleted or unknown user whose session is still valid** is the same as for a non-admin. The live role read returns null, `isApplicationAdmin(null)` is false, so `403` is correct. Add a scenario so a missing `users` row is not a `500`, which would distinguish it.
- **Gap (R-2).** The spec pins unauthenticated parity (`401` equals unknown-path `401`) but not the **`500` path**. `500` must also be data-independent. Do not echo SQL or driver errors, and use the generic envelope.
- Update issue #202 and the UC-01 text as the proposal says. That is a traceability control, not busywork.

### 1.2 Live role read — ACCEPT, with a note on the session flag
- Reading `users.global_role` per call, never from Redis, is correct. It means demotion takes effect on the next request, with no revocation window on the admin API. This is the right call.
- **Implicit decision (R-3).** The *session itself* (Redis blob, WebSocket connections) is not re-evaluated by this change. A demoted admin keeps a valid session but loses admin API access immediately, which is fine. A **deactivated or removed user** is out of scope here. Confirm that `authMiddleware` rejects disabled users. If it does not, an offboarded admin who still has a session keeps the directory until session expiry. This is a pre-existing question, not caused by this change, but the directory raises the value of the answer. Record "verified" or "tracked as issue N" in the design.
- **Extra DB round-trip.** One additional read on `/auth/session` for `canAdministerTeams`. If `canFacilitateSessions` already reads `global_role`, reuse that single read. Two reads of the same column in one request can disagree if the role changes between them (a TOCTOU that would yield `canFacilitateSessions` and `canAdministerTeams` both true). Compute both from one row. The tests should assert mutual exclusion for any single response.

### 1.3 `canAdministerTeams` session flag — ACCEPT
- Server-computed boolean, no `globalRole` exposure, client uses it only for routing and link display, endpoint is the gate. This is the pattern I want.
- The flag still discloses "this user is an administrator" to that user, which is fine. It reveals nothing to others.
- **Recommendation (R-4).** Put the "client flag is UX, not access control" statement next to the type in `packages/shared`, not only in the spec. A future developer will see the flag and be tempted to gate data on it.
- **Stale flag handling (D6, 403 -> refetch once -> no loop).** Good. The no-loop guard matters. Confirm the "refetch once" is per page mount, not per click on "Try again", so a user cannot be bounced indefinitely.

### 1.4 Denial-audit extension — ACCEPT, with conditions
- Extending `recordMaintenanceDenial` in place with optional `family`, `operation`, `reason` (defaults preserve behaviour) is the right size.
- **C2 (parameter injection risk).** The new parameters come from call sites only and are never request-derived. State that in the code comment and have the metadata builder take only the route **template** string, never `request.url`. The spec already requires "method plus route template"; add a test that a request with a query string (`?x=<script>` or a long value) does not appear in the stored row. That is log injection and audit-bloat protection.
- **Bounded per actor.** The limiter keeps the audit table from being flooded by one account, and the first 10 per window are recorded. That means an attacker with *many* compromised low-privilege accounts, or one account rotating, can still write 10 rows per actor per window. This is existing behaviour for the default-topics family. I accept it, but the design should say the limiter is per actor and that `admin.teams_list_denied` shares the same exposure.
- **Suppression event name.** Reusing `topic.denial_audit_suppressed` for a non-topic family is a naming smell that could mislead an incident responder. The family field disambiguates it. Accept, but add a line to the audit docs so a SIEM rule keyed on `topic.*` knows it now also covers `/api/v1/admin/teams`.
- **Successful reads unaudited (D5).** This is the decision I push back on hardest, and I accept it only with a condition. The rationale ("the admin can already read this per team") is true for membership data but not for **enumeration**. The directory is the first endpoint that gives one call a list of *every team and its name*. A compromised admin credential is the realistic threat for an internal admin surface, and this is the reconnaissance step. Today nobody can say after the fact that an admin account listed all teams.
  - **C3.** Either (a) audit successful reads with a bounded, metadata-only row (`admin.teams_listed`, `team_id` null, team count only, no ids or names), or (b) record explicitly in the design that the decision is accepted risk, with the threat named (credential compromise enumerating teams), the compensating control (access log / request log retains `GET /api/v1/admin/teams` with user id and correlation id, so verify that it does), and a revisit trigger. Option (a) is cheap, since the fail-open writer exists, and I prefer it. Option (b) is acceptable only if the request log is verified to retain the actor. The reader-inventory test is not affected either way, because it concerns readers, not writers.
  - Note that the existing `admin.topic_config_accessed` audits reads of administrative data. "The codebase does not audit ordinary reads of administrative data" is therefore not quite accurate. State the distinction (topic config vs. team metadata) rather than the blanket rule.

### 1.5 XSS handling of team names — ACCEPT, one gap
- Names are facilitator-supplied (any facilitator can inject arbitrary strings into a page an *admin* views). That makes this a classic low-to-high privilege stored-content path, so the care is justified.
- React text rendering with no `dangerouslySetInnerHTML` is the right control. The hostile-name scenario and the href allow-list `^/team/[0-9a-f-]{36}$` are good.
- **Gap (R-5).** The href test allows `[0-9a-f-]{36}` but the client builds the URL from `teamId`. Add `encodeURIComponent` or a client-side UUID check before building the link, so a corrupted or malicious `teamId` from a future backend bug cannot produce `/team/../..` or a path with `?`/`#`. Cheap defence in depth.
- **Gap (R-6).** Names can contain bidi override characters (U+202E) or zero-width and confusable characters that make two teams look identical or reorder text. `createdAt` helps with same-name teams, but a spoofed name such as a team that renders as another team is a social-engineering vector against an admin who is about to change roles or EM associations. Recommendation: strip or escape bidi control characters at render, or enforce on write. Check whether the name validation on team creation already restricts this. If not, track it as a follow-up.
- **Gap (R-7).** `document.title` is set to a fixed string, good. Make sure no team name is placed in `document.title`, `aria-label` built with string concatenation into HTML, or an error message, and that the 403/500 text never interpolates a name.
- **CSP.** helmet is registered (`app.ts`). Confirm the CSP for the SPA denies inline script. It is the backstop if the React guarantee is ever bypassed. Not a new requirement of this change, but I will verify it in the pre-production review.

### 1.6 Topics screen reachable by URL for non-member admins — ACCEPT AS DOCUMENTED, with a condition
- The design correctly refuses to claim hiding the link is access control. That honesty is the right call, and the audit rows on TOPIC-002 and the write routes give a trail.
- **Is the exposure appropriate?** Topic configuration is administrative data, not session-derived. I accept it. Note, though, that it is **asymmetric**: admins can read `/topics/all` and write TOPIC-003..006, but are denied the active read TOPIC-001. This design does not touch it. Verify, do not assume, that nothing in the new `/admin` or `TeamPage` code path calls TOPIC-001 for an admin, because that generates denial audit noise (and denial rows for legitimate admins look like attack signal). This is a good place for the "no link leads to topic content" test to also assert that no request to `/topics` is made when an admin views `/team/:id` as a non-member.
- **Implicit decision to make explicit (R-8).** A non-member admin can edit *any team's* topics via TOPIC-003..006 by URL or curl, with no UI. That is a write capability over every team's content, wider than the list's read exposure, and it is existing. The directory makes **discovering team ids** trivial (it removes the only practical barrier: knowing the UUID). Before this change, topic-write by admin was gated in practice by id discovery. After it, the gate is purely the role check. Record in the threat model that the directory raises the practical impact of an admin-credential compromise, and that this is accepted because topic writes are audited in-transaction. A follow-up could consider whether admins need cross-team topic *writes* at all (least privilege). That is outside this change but worth filing alongside FU-1.

---

## 2. Other findings

### F1. Member-management endpoints and `/team/:id` for non-member admins (verify, do not assume)
The design says an admin "already has membership, role and EM controls" via `GET /teams/:teamId`, `.../members`, `PATCH .../role`, `POST .../managers`. The change makes these *reachable and discoverable* for zero-membership admins. Verify at the route level, with tests, that each of these four endpoints admits a non-member application admin and **only** admin or EM per its documented rules, and that none returns session-derived content (votes, trend, action items) in the same payload. Task 4.2 characterizes `/team/:id` for an admin. Extend it to assert the response *bodies* of those four calls contain no session content. This directly serves the UC-01 requirement being implemented ("cannot access session content"). The requirement is currently tested only at the directory and the link level.

### F2. Mutating admin actions have no CSRF/`X-Requested-With` mention
The new endpoint is a `GET`, so no CSRF concern for it. But the new landing makes the existing PATCH/POST member and role endpoints far more used by admins. `admin-default-topics.ts` established the `X-Requested-With: dipstick` convention. Confirm the team role/EM mutations also have a CSRF control (SameSite=Strict alone is site-scoped). If they do not, it is a pre-existing gap rather than a defect in this change, but file it. Role changes by an admin are the highest-value CSRF target in the app.

### F3. Rate limiting on the directory
There is no rate limit on `GET /api/v1/admin/teams`. It is an unpaginated full-table aggregate (`LEFT JOIN` + `GROUP BY`). For a non-admin the role read short-circuits cheaply (good). For an admin it is one query per call, so risk is limited to a compromised admin or buggy client polling. I suggest the Try again button be disabled while a request is in flight, and that the endpoint share a generic per-user API rate limit if one exists. Low severity. State the decision either way.

### F4. `returnTo` and join for admins (D9)
Not adding `/admin` to the allow-list is right. I confirmed `validateReturnTo` is the sole validator (`routes/auth.ts` L180). The scenario "Admin returnTo that the server will refuse" is fine. One check: precedence step 1 means a `returnTo` still wins for an admin. This is not an open-redirect risk as long as the validator is unchanged, and the matrix row 3 should include a rejected-`returnTo` case (e.g. `//evil.example`, `/\evil`) for an admin, asserting fall-through to `/admin` and not to the raw value. Add the row.

### F5. Single-statement `deactivated_at` and template team
Excluding the sentinel by id constant is correct, and the id-only comparison avoids name-based confusion. A real team named like the template is listed, which is tested. One item: the template team's **existence is hidden from the list but its id is a public constant** and `/team/<TEMPLATE_ID>` presumably works for admins. That is the existing topics maintenance path, so it is acceptable. Confirm `GET /teams/:templateId/members` does not return anything odd for the sentinel.

### F6. Data classification of the directory
Team names plus member counts plus EM counts are internal-confidential, not public. The design never states a classification or log policy. Add one line: the response body must not be logged (request logging should be metadata-only), and the response should carry `Cache-Control: no-store` so a shared browser or proxy cache on a workstation does not retain the list after sign out. Same for `/auth/session`. Verify the existing API default sets this. If not, set it on this route.

### F7. Information in the denial row
Metadata is `endpoint`, `http_status`, `reason`, `correlation_id`; `team_id` null; the actor presumably lives in the standard `user_id` column. Good. The metadata does not hold the raw URL, so no query-string leakage. Condition C2 covers the test.

### F8. Timing floor
Applied on every handler return, so non-admin `403` and admin `200` are not distinguishable by latency over a coarse bucket. For a 500-team result the `200` path may legitimately exceed the floor, which is not a disclosure concern because the caller already knows their own role (they got a `200`). Note this in the design so nobody "fixes" it.

### F9. Dependency/secret items
No new dependencies, no new secrets, no migration. Nothing to review here.

---

## 3. Deferred or implicit security decisions (list for the record)

| # | Decision | State | Ask |
|---|---|---|---|
| 1 | Successful directory reads unaudited | Explicit but weakly justified | C3: audit or document accepted risk plus verified request log |
| 2 | Disabled/offboarded user with live session retains admin API | Implicit, not mentioned | R-3: verify and record |
| 3 | Admin can write any team's topics by id; directory removes id discovery barrier | Implicit | R-8: record in threat model |
| 4 | CSRF control for team role/EM mutations | Not mentioned | F2: verify |
| 5 | Bidi/confusable characters in team names | Not mentioned | R-6: strip or track |
| 6 | Caching headers (`no-store`) on directory and session | Not mentioned | F6 |
| 7 | Rate limit on the directory | Not mentioned | F3 |
| 8 | Per-actor-bounded denial audit can be diluted by many accounts | Inherited | State it |
| 9 | Single DB read for both session capability flags | Implicit | Section 1.2 |
| 10 | `500` body data-independence | Not specified | Section 1.1 (R-2) |
| 11 | Threat model not updated in this change | Not mentioned | Add a short threat-model delta (below) |

## 4. Threat-model delta (request: add to design.md)

New asset: the cross-team list of team names and membership/EM counts.
New entry point: `GET /api/v1/admin/teams`; new landing route `/admin`.
Threats and status:
- Compromised admin credential enumerates all teams: mitigated by live role read and server gate; detection gap if successful reads are unaudited (C3).
- Non-admin probes the endpoint: mitigated, with a uniform `403`, an audited denial (bounded), and the timing floor.
- Stored XSS through a facilitator-controlled team name viewed by an admin (privilege escalation path): mitigated by React escaping, the href allow-list, and the CSP (to verify).
- Confusable or bidi team names misleading an admin into the wrong role change: not mitigated (R-6).
- Demoted or offboarded admin retains access: demotion mitigated (live read); offboarding unverified (R-3).
- Cross-team comparison drift (the Champion's concern): mitigated by the exact-key test, type-level test and change-control rule. This is the best-designed control in the package.

## 5. Conditions summary

- **C1.** Add scenarios: valid session whose `users` row is missing -> `403` (not `500`); `500` body is generic and data-independent; `403` response headers do not vary with data.
- **C2.** Denial-audit metadata is built from the route template only. Add a test with a hostile query string showing it never reaches the row. State that `family`, `operation` and `reason` are never request-derived.
- **C3.** Resolve the unaudited successful read: audit it (bounded, no ids or names) or document it as accepted risk with a verified compensating request log.

Recommended, non-blocking: R-2 through R-8, F1 to F8 as listed. F1 (response-body assertions for the four member-management endpoints) and F2 (CSRF on role mutations) are the two I will test directly in the pre-production review regardless.

I will re-review the implementation against this list, including the threat model delta, before this ships.
