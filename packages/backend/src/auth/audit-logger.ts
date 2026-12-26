import type { FastifyBaseLogger } from "fastify";

export type AuditEventName =
  | "auth.authorization_initiated"
  | "auth.callback_received"
  // auth.success: auth-events-audit-log-coverage, design.md Decision D2 (the
  // fail-open group). Also produces a durable audit_log row via
  // writeFailOpenAuditRow (fail-open-audit-write.ts) -- see design.md's
  // "Login and session-creation events are durably recorded" requirement.
  | "auth.success"
  | "auth.failure"
  // auth.first_access_created: auth-events-audit-log-coverage, design.md
  // Decision D2 (the transactional group). Also produces a durable audit_log
  // row, written in the same transaction as resolveOrCreateAccount's UPSERT,
  // via withAuditTransaction (audit-write-transaction.ts).
  | "auth.first_access_created"
  // auth.session_created: auth-events-audit-log-coverage, design.md Decision
  // D2 (the fail-open group, same as auth.success). Also produces a durable
  // audit_log row via writeFailOpenAuditRow.
  | "auth.session_created"
  | "auth.session_invalidated"
  | "auth.token_refresh_success"
  | "auth.token_refresh_failure"
  // auth.idp_logout_failed: oidc-error-log-sanitization, design.md Decision D4
  // addendum. Fired by the /auth/logout handler when getEndSessionUrl() throws
  // after the local session has already been destroyed. Distinct from
  // auth.session_invalidated (already emitted earlier in the same handler,
  // before this call) — this event exists specifically to make a dangling
  // IdP-side SSO session (the user's local session ended, but the IdP was
  // never notified) queryable rather than only discoverable by grepping error
  // logs for shape.
  //
  // auth-events-audit-log-coverage, design.md Decision D2 (the fail-open
  // group): also produces a durable audit_log row via writeFailOpenAuditRow
  // (fail-open-audit-write.ts).
  | "auth.idp_logout_failed"
  // auth.audit_write_failed: http-auth-audit-log-coverage, design.md Decision
  // D5. Fired by session-invalidation-audit.ts's writeSessionInvalidatedAuditRow
  // whenever the durable `audit_log` row it attempts for an
  // auth.session_invalidated emission fails -- either the actor-global-role
  // SELECT or the INSERT itself, an explicit DB error or a timeout past
  // AUDIT_WRITE_TIMEOUT_MS. Deliberately log-only, with no `audit_log` DB row
  // of its own: if the DB is the thing that's unreachable, writing a DB row
  // about that is not a real fallback (see docs/deployment.md's "Logging"
  // section, which lists this as a 19th log-only, no-DB-backing event).
  // Never blocks or fails the triggering request -- the 401/logout response
  // proceeds regardless. No `correlationId`: none of this event's four call
  // sites (three in middleware.ts's onRequest hook, one in auth.ts's
  // /auth/logout) mints or has access to one today. metadata: { userId,
  // authSessionId, reason, failureMode: "error" | "timeout", sourceIp }.
  //
  // auth-events-audit-log-coverage extends this same event to three more
  // fail-open-group emissions (auth.success, auth.session_created,
  // auth.idp_logout_failed), via writeFailOpenAuditRow
  // (fail-open-audit-write.ts) instead of session-invalidation-audit.ts's
  // writeSessionInvalidatedAuditRow.
  | "auth.audit_write_failed"
  // join.link_created: auth-events-audit-log-coverage, design.md Decision D2
  // (the transactional group). Also produces a durable audit_log row,
  // written in the same transaction as the join_links INSERT, via
  // withAuditTransaction (audit-write-transaction.ts).
  | "join.link_created"
  // join.link_redeemed: auth-events-audit-log-coverage, design.md Decision
  // D2/D5 (the transactional group, both call sites -- join-links.ts's
  // direct path and auth.ts's executeJoinFlow through-auth path). Also
  // produces a durable audit_log row, written in the same transaction as the
  // team_memberships INSERT, via withAuditTransaction.
  | "join.link_redeemed"
  // join.link_rejected: log only. Fired by both redemption paths
  // (join-links.ts's GET /api/join/:token and auth.ts's executeJoinFlow).
  // fields: { sourceIp, linkId (null when not found), userId (callback path
  // only), reason: "not_found" | "revoked" | "expired" | "template" }.
  // "template" (template-team-not-usable #214): the link resolves to the
  // __default_topics__ template team and is answered as an unknown token.
  | "join.link_rejected"
  // team.role_changed is the structured-log counterpart to the role_change_audit
  // DB row (now audit_log). Both are written: the DB row is in-transaction and is
  // the authoritative audit record; this log event is the operational alert path
  // and carries the same fields so operators can correlate them.
  | "team.role_changed"
  // team.manager_established is the structured-log counterpart to the audit_log
  // DB row written by TEAM-006 (POST /api/v1/teams/:teamId/managers).
  // The DB row is the authoritative audit record (written in the same transaction
  // as the team_memberships row); this event is the operational alert path.
  | "team.manager_established"
  // team.manager_association_rate_approaching / rate_limit_exceeded: TEAM-006
  // rate limiting (task 3.10 / GitHub issue #13), per the Q6 decision
  // (openspec/changes/archive/2026-07-07-establish-manager-team-relationship/
  // q6-rate-limit-decision.md), jointly signed off by the BA and the Senior
  // Application Security Analyst.
  //
  // team.manager_association_rate_approaching: non-blocking early-warning
  // signal fired the first time a per-actor sliding-window count reaches 80%
  // of its threshold (16/20 burst, 80/100 daily). The request still succeeds
  // normally — no audit_log DB row is written for this event, only the
  // structured log entry. metadata: { actorUserId, window: "burst" |
  // "daily", observedCount, threshold }.
  //
  // team.manager_association_rate_limit_exceeded: fired on every 429 breach
  // (burst, daily, or global limit). Deliberately a DIFFERENT string from the
  // audit_log DB row's operation column value
  // ('team.manager_association_rate_limited', written synchronously before
  // the 429 response) — the Q6 decision calls this out explicitly as "a
  // distinct structured event... separate from routine per-request audit
  // entries," tagged security-relevant so it is ready for Finding 2.3's
  // eventual monitoring/alerting work without a second pass through this
  // endpoint. metadata: { actorUserId, actorGlobalRole, actorIp, teamId,
  // limitType: "burst" | "daily" | "global", observedCount, threshold }.
  | "team.manager_association_rate_approaching"
  | "team.manager_association_rate_limit_exceeded"
  // team.manager_association_rate_limit_check_failed: architect + security
  // implementation review of task 3.10 (implementation-review-architect.md
  // Finding 1, implementation-review-security.md Finding 6). Fired when the
  // rate limiter's own Redis calls fail (outage, network partition, timeout)
  // — distinct from rate_limit_exceeded, which means the limiter ran
  // successfully and found too many requests. TEAM-006 fails closed (denies
  // the request with a 503) when this happens, by design: this is a security
  // control, and an unreachable backing store must not silently disable it.
  // This event exists so an operator (or Finding 2.3's future monitoring)
  // can distinguish "the control itself is down, denying admin traffic as a
  // precaution" from an unrelated 500 on this route. metadata: {
  // actorUserId, error }.
  | "team.manager_association_rate_limit_check_failed"
  // auth.role_claim_mapped is emitted when a returning user's global_role changes
  // due to an updated IdP role claim (Decision 2, establish-manager-team-relationship).
  // Not emitted for new users (auth.first_access_created covers those).
  //
  // auth-events-audit-log-coverage, design.md Decision D2/D4 (the
  // transactional group): also produces a durable audit_log row, written in
  // the same transaction as resolveOrCreateAccount's UPSERT, via
  // withAuditTransaction -- including a previousRole metadata field
  // (Decision D4).
  | "auth.role_claim_mapped"
  // em.* events are the structured-log counterparts to audit_log DB rows written
  // by Phase 3 EM read-only access endpoints (SESSION-007/008, TREND-001/002,
  // ACTION-004/005). The DB row is the authoritative record; these are the
  // operational alert path for EM data access monitoring.
  | "em.session_history_accessed"
  | "em.session_detail_accessed"
  | "em.trend_data_accessed"
  | "em.topic_trend_accessed"
  | "em.action_items_accessed"
  | "em.action_item_accessed"
  // admin.* events are audit records for Application Admin reads of
  // administrative data (membership lists, role assignments, EM associations).
  // Decision 2 (Option B, enforce-access-control-on-team-content):
  // Admin reads of administrative data must be logged. Admin attempts to access
  // session content are denied and logged by content endpoint handlers (Group 5).
  | "admin.membership_list_accessed"
  | "admin.team_detail_accessed"
  // admin.teams_listed: admin-landing-team-directory (#202) design D5. DURABLE
  // and FAIL-CLOSED: one row per 200 of GET /api/v1/admin/teams (the first
  // call that enumerates every team), written before the response, a failed
  // insert is a generic 500 with no data. team_id NULL; metadata EXACTLY
  // { team_count } (no ids, no names).
  | "admin.teams_listed"
  // admin.teams_list_denied: #202 design D4. DURABLE and FAIL-OPEN, one row
  // per 403 ADMIN_AREA_ONLY from GET /api/v1/admin/teams, bounded per actor by
  // the shared denial-audit limiter (shared with the default-topics family:
  // a SIEM rule keyed on topic.denial_audit_suppressed now also sees
  // family "/api/v1/admin/teams"). team_id NULL; metadata { endpoint (method
  // plus route TEMPLATE), http_status, reason, correlation_id }.
  | "admin.teams_list_denied"
  | "admin.session_content_denied"
  // admin.topic_config_accessed: 232-topic-002-admin-read-audit-no-manager
  // (#232), design.md D5, as amended by 208-member-admin-topic-writes
  // (#208). Fired by TOPIC-002 (GET /api/v1/teams/:teamId/topics/all,
  // content.ts) on EVERY 200 it sends to an application_admin -- every team,
  // the template team included, annotated or not, whatever the admin's
  // membership on the team, one row per request (never deduplicated).
  //
  // Durable audit_log row PLUS this event, not log-only: TOPIC-002 is not a
  // hot path (screen mount and the refetch after a write, by a small
  // population), the spec requires the audit_log row, and the durable row is
  // the only after-the-fact evidence that an administrator who manages the
  // team read its definitions (#208). The insert is a
  // plain awaited INSERT (teams.ts style, not a transaction) written after
  // the data reads and before the timing floor and the send; if it throws
  // the request is 500 with no data.
  //
  // Row columns: actor_user_id, actor_global_role = 'application_admin',
  // actor_ip, operation, team_id (the requested id; may name no team),
  // metadata, actor_roles (users.roles read once per request, written as
  // $n::text[]). TOPIC-002's admin rows (this operation, and the retired
  // admin.topic_config_denied, #232, no longer emitted since #208) were the
  // first writers of actor_roles after the two sign-in rows
  // (auth.first_access_created, auth.role_claim_mapped); migration 22's
  // column comment is deliberately not edited (applied migration).
  //
  // metadata (exactly): { endpoint: "GET /api/v1/teams/:teamId/topics/all",
  // http_status: 200, membership_role, actor_idp_roles_include_em,
  // active_count, archived_count, annotated_count }. No team_found key (#265):
  // a request for a team id that names no team is 404 before this arm runs and
  // writes no row, so the key would always be true. Rows written before #265
  // may carry team_found (true or false); readers treat it as optional.
  // membership_role is the caller's live active membership role on the team,
  // recorded raw as read: null (no active membership), or whatever value
  // team_memberships.role holds ("participant" or "engineering_manager"
  // today, and any future enum value as-is). The set is open: it is audit
  // data only, not an admission input, so nothing checks it against a list
  // (#208 design.md D2).
  // event payload (exactly): { actorUserId, actorGlobalRole, actorIp, teamId,
  // endpoint, httpStatus, membershipRole, actorRoles, actorIdpRolesIncludeEm,
  // activeCount, archivedCount, annotatedCount }.
  //
  // NEVER annotation text, topic names or topic ids, in the metadata or the
  // event payload -- counts only.
  //
  // Visibility guard: these rows are never exposed to team members or EMs.
  // Any audit_log read that serves a non-admin caller must filter operation
  // by equality on one named operation.
  //
  // Backfill limit: a user who has not signed in since #245 still has the
  // migration-21 backfilled users.roles = {application_admin}, so the row
  // records actor_roles = {application_admin} and actor_idp_roles_include_em:
  // false. That records what the system knew; false does not prove the
  // caller holds no manager role in the IdP. The role set is audit data
  // only, never an admission input.
  | "admin.topic_config_accessed"
  // admin.audit_write_failed: 232-topic-002-admin-read-audit-no-manager
  // (#232), design.md D5b. Log-only by design, no audit_log row: writing a
  // database row about the database failing to take a row is not a
  // fallback. Fired on TOPIC-002's administrator arm when the role-set read
  // (SELECT roles::text[] FROM users) or the admin.topic_config_accessed
  // insert throws, just before the error is rethrown and the request fails
  // 500.
  //
  // payload (exactly): { actorUserId, teamId, endpoint, operation, stage,
  // errorCode }. On TOPIC-002, operation can only be
  // "admin.topic_config_accessed" (the row that was due; #208 removed the
  // denial row) and stage is "role_set_read" | "audit_insert". errorCode
  // is the pg SQLSTATE (err.code) or null -- NEVER err.message or err.detail,
  // which can echo row values. A membership-read failure does not emit it
  // (no row was due yet).
  //
  // Distinct from auth.audit_write_failed: that event belongs to the
  // fail-open auth trail with a different payload contract; this one fires
  // on a fail-closed path whose request already fails. The name is
  // admin.*-generic (operation and endpoint in the payload) so the teams.ts
  // admin reads could adopt it later; that retrofit is not part of #232.
  | "admin.audit_write_failed"
  // team.access_grant_mismatch: restrict-team-005-em-promotion, design.md
  // Decision E. Fired by evaluateTeamAccess (team-content-access-helper.ts)
  // whenever a team_memberships row has role = 'engineering_manager' but the
  // user's global_role does NOT also equal 'engineering_manager' — the
  // dual-control check's mismatched-state branch. The function degrades to
  // role: 'participant' rather than a hard 403; this event is the only
  // detection signal for that degrade. No synchronous audit_log DB row is
  // written for this event — evaluateTeamAccess runs on essentially every
  // content request (Decision 6, no caching), so a user parked in this
  // anomalous state would otherwise generate a DB write per page view. Same
  // log-only-given-call-volume reasoning as
  // team.manager_association_rate_approaching above. metadata: { userId,
  // teamId, globalRole, membershipRole }.
  | "team.access_grant_mismatch"
  // topic.config_read_denied_role: topic-001-authz-contract-reconcile (#187),
  // design.md Decision 6. Fired by TOPIC-001 (GET /api/v1/teams/:teamId/topics,
  // content.ts) whenever isTopicConfigReadAdmitted denies a member or
  // facilitator grant (an engineering manager by membership role or global
  // role, or a member whose live membership read is no longer 'participant'),
  // immediately before the timing floor and the 403. Log-only, no audit_log
  // DB row: this is a read on an endpoint that can be polled, so it follows
  // team.access_grant_mismatch's log-only-given-call-volume reasoning above.
  // metadata: { userId, teamId, grantPath, globalRole, membershipRole,
  // reason: "membership_em" | "global_em" | "not_admitted" }. NEVER topic
  // names, topic ids, annotation text, or the lock flag.
  | "topic.config_read_denied_role"
  // topic.config_read_unknown_team: #265. Fired by TOPIC-002 (GET
  // /api/v1/teams/:teamId/topics/all, content.ts) when an AUTHORIZED caller (a
  // standing facilitator or an application_admin) requests a well-formed team
  // id that names no team, immediately before the timing floor and the 404.
  // Log-only, no audit_log DB row: the 404 is deliberately unaudited (it
  // records access to nothing, and an authorized caller can loop random ids),
  // but a probing signal must not be silent. Unauthorized callers never reach
  // it (they get the 403 first), so it reveals nothing to them. metadata:
  // { userId, teamId, globalRole }. NEVER topic names, ids or annotation text.
  | "topic.config_read_unknown_team"
  // team.role_change_denied: restrict-team-005-em-promotion, design.md
  // Decision F. Fired by TEAM-005 (PATCH .../members/:userId/role) when an
  // otherwise-authorized actor (passed checkAssignRolesAuthorization)
  // attempts a participant -> engineering_manager transition, which is now
  // unconditionally blocked for every actor (Decision B) — establishing a
  // new EM relationship is exclusively TEAM-006's function. Unlike
  // team.access_grant_mismatch above, this DOES get a synchronous audit_log
  // DB row (denyAdminContentAccess precedent, content.ts): a blocked
  // promotion attempt is a security-relevant event at a low, human-scale
  // volume (an admin action, not a per-page-view read), and a fix that
  // closes the gap but leaves attempts against it invisible to audit
  // repeats the exact blind spot that made the original bug severe.
  // metadata: { from_role: 'participant', to_role: 'engineering_manager',
  // http_status }.
  | "team.role_change_denied"
  // session.* events are the structured-log counterparts to audit_log DB
  // rows written for WebSocket-triggered actions (SEC-13/SEC-14,
  // websocket-delivery-time-authorization design.md Decision D7). The DB
  // row (INSERT INTO audit_log) is the authoritative record, written in the
  // same transaction as the action's own state-transition write; these are
  // the operational alert path.
  //
  // session.reveal_triggered: wired to a real state-transition commit by
  // session-lifecycle-transitions (GitHub issue #26 resolved) — written in
  // the same transaction as the reveal endpoint's voting -> revealed write
  // (facilitator-sessions.ts's reveal handler).
  | "session.reveal_triggered"
  // session.state_changed: covers the lobby-advance, session-close,
  // SESSION-004/005 session-phase-entry, and SESSION-012 wrap-up-entry
  // transitions — every sessions.status change already commits a real
  // state transition. The topic-to-topic advance case (sessions.status
  // does NOT change) uses session.topic_advanced instead.
  //
  // Room open (draft -> lobby via /advance), session-topics-snapshot-at-
  // creation (#175) design.md Decision 3b: metadata is { session_id,
  // prior_status, new_status, topic_count, topic_ids }, where topic_ids are
  // the snapshotted topics.id values in snapshot display_order and
  // topic_count is their number. Content boundary (normative in the
  // session-creation spec): NEVER topic_name, topic_prompt, or
  // topic_annotation -- the annotation is team free text. Sink split: the
  // audit_log row carries topic_count and topic_ids; the emitAuditEvent log
  // line carries topicCount ONLY (no id list, no topic text). No row is
  // written on 409 NO_ACTIVE_TOPICS: it would roll back with the transaction.
  | "session.state_changed"
  // session.vote_submitted: NOT blocked by issue #26 — the vote lock-in
  // handler's INSERT INTO votes already commits today. metadata excludes
  // vote_value and vote_type per SEC-16/SEC-22.
  | "session.vote_submitted"
  // session.topic_advanced: session-lifecycle-transitions (SESSION-012),
  // the topic-to-topic advance branch, where sessions.status does NOT
  // itself change (the wrap-up-entry branch reuses session.state_changed,
  // consistent with every other sessions.status transition already
  // audited). metadata carries completed_session_topic_id and
  // new_session_topic_id (both session_topics.id values).
  | "session.topic_advanced"
  // session.access_revoked_live: websocket-connection-reauthorization
  // (SEC-25/SEC-27), design.md Decision D2. Written by the periodic
  // per-connection re-authorization sweep (connection-reauthorization.ts)
  // immediately before closing a connection whose authorization has
  // lapsed. metadata: { scope: "session" | "team", scopeId }. Never
  // facilitator-visible — disclosing this would violate
  // STALE_SIGNAL_CLOSE_CODE's non-disclosure guarantee.
  | "session.access_revoked_live"
  // session.token_refresh_failed_live: websocket-connection-reauthorization
  // (SEC-26), design.md Decision D3b. Written by the WS-side silent-refresh
  // monitor (connection-token-refresh.ts) when refreshSessionTokens returns
  // "revoked"/"transient_failure", or a Decision D3a conditional write is
  // rejected. metadata: { scope, scopeId, failureType }. Never token
  // values, per SEC-16/SEC-22. Never facilitator-visible.
  | "session.token_refresh_failed_live"
  // session.connection_recovered: websocket-connection-reauthorization
  // (SEC-26), design.md Decision D9. Written at WS registration time when a
  // live Decision D4 grace-period correlation marker
  // (dipstick:reauth-grace:{userId}) is found and consumed for the
  // connecting user. metadata: { scope, scopeId } — no cause, no token
  // detail. This is the ONLY one of these three new operations that is
  // facilitator-visible (via content.ts's new read query) — see that
  // query's explicit non-wildcard filter requirement.
  | "session.connection_recovered"
  // session.reveal_latency_observed: FR-4.6.1 (websocket-specification
  // Decision D2). Not a security audit record — a client-reported
  // observed_latency metric (received_at - serverTimestamp) for one
  // vote_revealed delivery. Emitted via this same emitAuditEvent pipe,
  // deliberately, per Security review (Tomás Ferreira): this metric is
  // session-tagged and therefore SHALL route to a monitoring destination
  // access-controlled at least as tightly as this file's other
  // session-tagged operational logs (e.g. session.access_revoked_live) —
  // reusing this exact structured-log surface is how that bar is met by
  // construction rather than by a separate, less-controlled destination.
  // metadata: { sessionId, serverTimestamp, observedLatencyMs }. No vote
  // value or vote type — this event carries timing data only.
  | "session.reveal_latency_observed"
  // session.facilitator_connected / session.facilitator_disconnected:
  // GitHub issue #94. Distinct from participant_joined/participant_left
  // (FR-2.5's client-facing WebSocket events, which never fire for the
  // facilitator's own connection) — this is an ops/audit trail only,
  // recording when the active facilitator's own session-scoped WebSocket
  // connection registers/deregisters. Never facilitator-visible (no read
  // endpoint surfaces it), unlike session.connection_recovered. metadata:
  // { scope: "session", scopeId, teamId }.
  | "session.facilitator_connected"
  | "session.facilitator_disconnected"
  // action_item.status_changed: actionitem-updated-live-broadcast (issues
  // #64 + #65 + #95, combined), design.md Decision D13. `action_item_history`
  // (packages/backend/migrations/2_create_tables.sql:152-161) is a correctly
  // designed business record — read back by ordinary users through
  // content.ts/em-views.ts — but is not this codebase's security audit
  // trail (no actor_global_role, no actor_ip). This event's audit_log row is
  // written in the same transaction as the action_items.status update and
  // the action_item_history insert (packages/backend/src/routes/
  // action-items.ts), matching recordRevealTriggeredAudit's shape. metadata:
  // { action_item_id, previous_status, new_status, authorization_path:
  // "owner" | "facilitator", session_id? }.
  | "action_item.status_changed"
  // session.draft_denied_membership_conflict: session-creation-existing-team,
  // design.md Decision D1. Fired by POST /api/v1/teams/:teamId/sessions/draft
  // when the caller (already confirmed global_role = 'facilitator') has an
  // active team_memberships row for the target team -- the
  // facilitator-from-another-team constraint. Written synchronously as a
  // plain INSERT INTO audit_log (no transaction needed, since there is no
  // paired state change) immediately before the 403 response. Unlike
  // team.role_change_denied, there is no audit event for the earlier "not a
  // facilitator at all" rejection -- see design.md D1's "Declined" note for
  // why that baseline case follows checkAssignRolesAuthorization's unaudited
  // convention instead. metadata: none beyond the standard actor/team
  // fields; team_id column carries the target team.
  | "session.draft_denied_membership_conflict"
  // session.draft_created: session-creation-existing-team, design.md
  // Decision D1/D3. Written in the same transaction as INSERT INTO sessions
  // for a successful draft creation -- team.manager_established is the
  // direct precedent (an access-grant-establishing event audited in the same
  // transaction as the row it authorizes). metadata: { session_id }.
  | "session.draft_created"
  // team.creation_denied_role: inline-team-creation, design.md D3 (security
  // review F1). Fired by POST /api/v1/teams when the caller's
  // users.global_role is not 'facilitator' -- the endpoint's first check,
  // ahead of any name-dependent check (D8). Written synchronously as a plain
  // INSERT INTO audit_log immediately before the 403 response, matching
  // session.draft_denied_membership_conflict's established convention: a
  // security-relevant rejection gets its own audit row. No team/session id
  // exists yet at this point. metadata: none beyond the standard
  // actor/actor_global_role/actor_ip fields.
  | "team.creation_denied_role"
  // session.advance_denied_role: session-topics-snapshot-at-creation (#175)
  // design.md Decision 3a. Fired by POST /api/v1/teams/:teamId/sessions/
  // :sessionId/advance when the caller is the session's facilitator_id but
  // their LIVE users.global_role is no longer 'facilitator' (including a
  // missing user row, recorded as actor_global_role 'unknown'). Opening the
  // room fixes the team's voting list and grants untimed Path 3 access, so a
  // revoked facilitator's attempt is a security-relevant rejection. Written
  // as a plain INSERT INTO audit_log immediately before the 403, following
  // team.creation_denied_role. Columns: actor, actor global role, IP,
  // team_id. metadata: { session_id }.
  | "session.advance_denied_role"
  // team.created_with_session: inline-team-creation, design.md D3. Written
  // in the same transaction as the new team's INSERT INTO teams and its
  // first session's INSERT INTO sessions -- team.manager_established and
  // session.draft_created are the direct precedent (an access/existence
  // -establishing event audited in the same transaction as the rows it
  // covers). metadata: { team_id, session_id, topic_count, topic_ids }.
  //
  // topic_count / topic_ids: session-topics-snapshot-at-creation (#175)
  // design.md Decision 3b. This creation is the session's room open, so the
  // same transaction writes its session_topics snapshot; topic_ids are the
  // snapshotted topics.id values in snapshot display_order. Same content
  // boundary and sink split as session.state_changed's room-open row: never
  // topic name, prompt, or annotation; topic_ids in the audit_log row only,
  // topicCount (only) in the emitAuditEvent line. Not written on the
  // empty-template 500 (the error log line with correlationId covers it).
  | "team.created_with_session"
  // session.participant_registered / session.participant_registration_rejected:
  // participant-readiness-view, design.md Decision D2 (security review
  // Finding 3). Written at the session_participants registration point
  // (POST /api/v1/sessions/:sessionId/participants, relaxed per D2 to also
  // accept lobby/pre_session, not only active) -- closing the
  // session-lobby-routing-gap D7 gap this change absorbs as in-scope work.
  // Mirrors session.draft_created / session.draft_denied_membership_conflict's
  // established pair (a successful access-establishing write and its
  // rejected counterpart both get an audit row). metadata: { session_id }.
  // The rejected variant additionally covers the corrected condition set
  // (D2's correction) -- not just EM-exclusion, but the membership_exists /
  // membership_removed_at checks evaluateSessionSubscriberAccess Path 1
  // already applies.
  | "session.participant_registered"
  | "session.participant_registration_rejected"
  // action_item.owner_reassigned: reassign-action-item-owner (VOTE-004,
  // GitHub issue #108), design.md Decision D10. This endpoint's `audit_log`
  // row is written in the same transaction as the action_items.owner_id
  // update (or, on the same-owner no-op path per Decision D6's amendment,
  // the updated_at-only bump) and, for a real reassignment, the
  // action_item_history insert — matching action_item.status_changed's
  // dual-write shape. Unlike that event, this one also fires on the no-op
  // path (metadata.no_op: true), since a same-owner reassignment still
  // resets action_items.updated_at — the pre-session review screen's
  // staleness signal — on demand and repeatably, and that effect must be
  // reconstructable from the audit trail even though nothing changed in
  // action_item_history. metadata: { action_item_id, previous_owner_id,
  // new_owner_id, session_id, no_op? }.
  | "action_item.owner_reassigned"
  // topic.write_denied_locked / topic.custom_added:
  // topic-customization-lock-and-add-custom-topic (#49/#50), design.md
  // Decision 8 and its security-review (Finding 3) amendment.
  //
  // topic.write_denied_locked: fired by any topic-write endpoint's lock-gate
  // check (Task 3.3) when the customization lock is active. Written
  // synchronously, before the 409 response is sent, matching
  // team.role_change_denied's precedent (a blocked attempt on a privileged
  // boundary is itself a security-relevant fact). A single operation name is
  // shared across every topic-write endpoint this lock ever gates
  // (TOPIC-003 today, TOPIC-004-007 later) -- endpoints are distinguished
  // only by this event's metadata (endpoint identifier, attempted
  // operation), never by a per-endpoint operation variant. metadata: {
  // endpoint, attempted_operation }.
  //
  // topic.custom_added: fired by POST /api/v1/teams/:teamId/topics
  // (TOPIC-003) on every successful write, in the same database transaction
  // as the topic INSERT -- session.draft_created and
  // team.created_with_session are the direct precedent (an
  // access/existence-establishing event audited in the same transaction as
  // the rows it authorizes). Closes the non-repudiation gap Decision 3's
  // standing, org-wide facilitator model would otherwise leave on the
  // success path. metadata: { topic_id }.
  | "topic.write_denied_locked"
  | "topic.custom_added"
  // topic.write_denied_template: reject-template-team-topic-writes (#188),
  // design.md D3. Fired by any team-scoped topic-write endpoint
  // (TOPIC-003..007) when the target is the __default_topics__ template team,
  // which is answered 404 TEAM_NOT_FOUND. A separate operation from
  // topic.write_denied_locked so incident review can tell a template write
  // attempt from lock friction. The audit_log row's metadata is { endpoint,
  // attempted_operation }; the structured-log event additionally carries the
  // response's correlationId and auditRowWritten (false when the insert
  // failed and this event is the only record).
  | "topic.write_denied_template"
  // team.template_access_denied: template-team-not-usable (#214), design.md
  // D2/D2a. Fired by writeTemplateAccessDenial (teams/template-team-guard.ts)
  // for every request the template guard refuses on a session, membership or
  // join-link route (draft, the session sub-routes, members, TEAM-005,
  // TEAM-006, join-link creation and both redemption paths). The audit_log
  // row's metadata is { endpoint, surface: "session" | "membership" |
  // "join_link" } only, never a token or a body. No row for a logged-out
  // caller (the event is the record), and at most one row per actor and
  // endpoint per minute (audit_row_suppressed: true on the event otherwise).
  // The event also carries correlationId (when the route has one) and
  // auditRowWritten.
  | "team.template_access_denied"
  // topic.archived: remove-topic, design.md Decision 7. Fired by
  // DELETE /api/v1/teams/:teamId/topics/:topicId (TOPIC-004) on every
  // successful archive, in the same database transaction as the topics
  // UPDATE (status/archived_at/archived_by) — topic.custom_added is the
  // direct precedent (an access/existence-establishing event audited in the
  // same transaction as the rows it authorizes). metadata: { topic_id,
  // openActionItemCount } — the count is always the freshest value the
  // server derived for that request (0 for an immediate archive, the
  // re-derived count for a confirm=true archive), never a client-supplied
  // value (design.md Decision 5's engineer-review correction, Finding 2).
  | "topic.archived"
  // topic.restored: re-add-removed-topic, design.md Decision 6. Fired by
  // POST /api/v1/teams/:teamId/topics/:topicId/restore (TOPIC-005) on every
  // successful restore, in the same database transaction as the topics
  // UPDATE (status/display_order/restored_at/restored_by) -- topic.archived
  // is the direct precedent (an access/existence-establishing event audited
  // in the same transaction as the rows it authorizes). metadata: {
  // topic_id }.
  | "topic.restored"
  // topic.defaults_restored: bulk-restore-default-topics, design.md D16/D21.
  // Fired by POST /api/v1/teams/:teamId/topics/restore-defaults after COMMIT,
  // paired with ONE audit_log row written in the same transaction as the
  // status flip (a restore never commits without it). metadata carries ids
  // and positions only -- never topic names or any text:
  // { restored: [{topic_id, display_order}], skipped: [{topic_id, reason}]
  // (capped at 100), restored_count, skipped_count }. Provenance: single
  // restore writes one topic.restored row per topic, bulk writes one
  // topic.defaults_restored, so incident queries for "who restored topic X"
  // MUST union topic.restored and topic.defaults_restored (the per-row
  // topics.restored_by/restored_at columns are authoritative in both paths).
  // Retention is the existing audit_log policy (docs/deployment.md).
  | "topic.defaults_restored"
  // topic.reordered: reorder-topics, design.md Decision 6. Fired by
  // PUT /api/v1/teams/:teamId/topics/order (TOPIC-006) on every save that
  // changes the order (no-op saves are silent), in the same database
  // transaction as the two-phase renumber. The audit_log row's metadata is
  // { previous_order: uuid[], new_order: uuid[] } (lowercase IDs, no names);
  // the structured-log event carries topicCount only, not the ID arrays.
  | "topic.reordered"
  // topic.annotation_updated: topic-annotation, design.md Decision 7. Fired by
  // PUT /api/v1/teams/:teamId/topics/:topicId/annotation (TOPIC-007) on every
  // save that changes the stored team definition (no-op saves are silent), in
  // the same database transaction as the topics UPDATE. metadata: { topic_id,
  // action: "set" | "cleared", length } -- NEVER the annotation text, in
  // either the audit_log row or the structured-log event, so neither log can
  // become the version history the use case rules out.
  | "topic.annotation_updated"
  // topic.write_rate_limited / topic.write_rate_limit_exceeded /
  // topic.write_rate_limit_check_failed: harden-topic-write-endpoints (#184)
  // design.md Decisions 6-7. The topic-write limiter shared by TOPIC-003..007
  // (routes/topic-write-rate-limit.ts).
  //
  // topic.write_rate_limited: the audit_log OPERATION for a breach. Written
  // once per breach episode (first 429 that finds a window at its limit with
  // no open episode), synchronously before the 429, through the fail-open
  // audit path (AUDIT_WRITE_TIMEOUT_MS; auth.audit_write_failed on failure).
  // metadata: { limit: "burst" | "daily", windows, observedCount, endpoint,
  // team_verified: false }. `limit` and `observedCount` describe the REPORTED
  // window (the longer wait), which is not necessarily the window whose
  // episode this row opens -- that is `windows` (architect implementation
  // review N3, security N1). team_id is the lowercase path value, never
  // checked against teams. No migration: audit_log.operation is unconstrained
  // TEXT and team_id has no FK (migrations/8_audit_log.sql).
  //
  // topic.write_rate_limit_exceeded: structured event on EVERY 429, including
  // the ones whose audit row is suppressed within an episode; carries
  // suppressedCount. Log only.
  //
  // topic.write_rate_limit_check_failed: the limiter's Redis call errored or
  // exceeded 500 ms, so the write failed closed with 503. Log only; no DB
  // write of any kind for that request.
  | "topic.write_rate_limited"
  | "topic.write_rate_limit_exceeded"
  | "topic.write_rate_limit_check_failed"
  // topic.config_list_denied: 264-topic-002-audit-non-admin-denials (#264),
  // design.md D1/D2/D4. DURABLE: written by TOPIC-002 (GET
  // /api/v1/teams/:teamId/topics/all, content.ts) on EVERY non-admin denial
  // (one audit_log row plus this event, never deduplicated), for both
  // reasons: metadata.reason is "NOT_A_FACILITATOR" (the probing signal) or
  // "FACILITATOR_IS_TEAM_MEMBER". The latter is INFORMATIONAL: a member
  // facilitator opening their own team's Topic Management hits it on every
  // page load, so its volume is not a signal and nobody should alert on it.
  // The log-only sibling is topic.config_read_denied_role (TOPIC-001).
  //
  // Row: operation, actor_user_id, actor_global_role (the decision's role,
  // "unknown" when the caller has no users row), actor_ip (request.ip),
  // team_id (the requested id as validated; NOT a verified team, no teams
  // lookup is made), metadata { endpoint, http_status: 403, reason }, and
  // actor_roles. actor_roles is NULL when it was not captured or is
  // unavailable (no users row); it is read inside the insert statement.
  // NEVER team names, topic names or ids, or annotation text.
  //
  // Event payload (exactly nine keys): { actorUserId, actorGlobalRole,
  // actorIp, teamId, endpoint, httpStatus, reason, actorRoles, rowWritten }.
  // It is emitted on every denial; when the insert failed rowWritten is
  // false and actorRoles is null, so the log copy survives exactly when the
  // database copy is lost. The enforcing pin is the exact-equality test in
  // content.test.ts.
  //
  // No application endpoint or screen reads these rows: access is database
  // and log-sink operators only. Retention follows the existing audit_log
  // policy. Fail-open on the response: a failed insert never changes the 403
  // (see topic.audit_write_failed).
  | "topic.config_list_denied"
  // topic.audit_write_failed: #264, design.md D3/D5. LOG-ONLY, no audit_log
  // row (a row about the database failing to take a row is not a fallback),
  // emitted at ERROR level, and no alert consumes it today (#131). Fired by
  // TOPIC-002 when the topic.config_list_denied insert throws or times out;
  // the 403 is unaffected and the event is swallowed. Operators grep for it.
  //
  // Payload (exactly eight keys): { actorUserId, teamId, endpoint,
  // operation, stage, reason, failureMode, errorCode }. stage is always
  // "audit_insert"; failureMode is "error" | "timeout"; errorCode is the pg
  // SQLSTATE or null -- NEVER err.message or err.detail, which can echo row
  // values. Distinct from admin.audit_write_failed (admin arm, fail-closed)
  // and auth.audit_write_failed (auth trail).
  | "topic.audit_write_failed"
  // topic.defaults_assigned / topic.defaults_assign_denied /
  // topic.defaults_assign_failed / topic.denial_audit_suppressed:
  // zero-topic-team-recovery (#200), design.md D4/D5/D9. All four belong to
  // POST /api/v1/teams/:teamId/topics/assign-defaults (routes/topics.ts),
  // the one application_admin carve-out from the customization lock, which
  // gives a team with zero ACTIVE topics the canonical default set.
  // audit_log.operation is unconstrained TEXT and team_id has no foreign key
  // (migration 8), so no migration backs these names. Retention for all of
  // them is the audit-log retention policy (docs/deployment.md, "Zero-topic
  // teams").
  //
  // topic.defaults_assigned: DURABLE and fail-closed. One audit_log row in
  // the SAME transaction as the topic inserts (a failed insert rolls the
  // assignment back), metadata { topic_count, correlation_id } only (never
  // topic text, topic ids or the template id), actor_global_role
  // 'application_admin'. This event is emitted AFTER COMMIT and is a
  // convenience notification: the audit_log row is the system of record.
  // Fields: { actorUserId, actorGlobalRole, actorIp, teamId, topicCount,
  // correlationId }.
  //
  // topic.defaults_assign_denied: DURABLE and fail-open (auth/
  // fail-open-topic-audit.ts), one row per 403 NOT_AN_ADMIN, metadata
  // { endpoint, http_status: 403, reason: "NOT_AN_ADMIN", correlation_id },
  // team_id as supplied by the caller (not a verified team). Bounded per
  // actor (see topic.denial_audit_suppressed): beyond the bound the 403 is
  // unchanged and no row is written. The event fields mirror the row plus
  // { actorRoles, rowWritten }.
  //
  // topic.defaults_assign_failed: DURABLE and fail-open, written AFTER the
  // rollback when the template has no active topics (500
  // DEFAULT_TOPICS_UNAVAILABLE), metadata { endpoint, http_status: 500,
  // reason, correlation_id }; no template id. The correlation id joins it to
  // the error-level log line, which does name the template id.
  //
  // topic.denial_audit_suppressed: LOG-ONLY, no audit_log row. A non-admin
  // exceeded the per-actor denial-audit bound (10 rows per minute) or the
  // bound's limiter store errored; the response stays 403 and no row is
  // written. Emitted once per window (first suppressed denial), carrying
  // { actorUserId, endpoint, count } or { actorUserId, endpoint, reason:
  // "limiter_error" }.
  //
  // The default-topic maintenance family (#216, auth/default-maintenance-
  // denial-audit.ts) also emits this event, LOG-ONLY and never as an audit_log
  // operation, with { actorUserId, family: "/api/v1/admin/default-topics",
  // reason: "limit", suppressedCount } (logged at suppressed counts 1, 2, 4, 8,
  // ...) or { actorUserId, family, reason: "limiter_error" } (once per actor
  // per window).
  | "topic.defaults_assigned"
  | "topic.defaults_assign_denied"
  | "topic.defaults_assign_failed"
  | "topic.denial_audit_suppressed"
  // topic.default_added / _edited / _archived / _restored / _reordered:
  // admin-default-topic-maintenance (#216), design.md E5. The five audit_log
  // OPERATIONS written by sessions/default-topic-maintenance.ts, one row per
  // effective (non-no-op) template write, in the SAME transaction as the
  // write (a failed insert rolls the write back), team_id = the
  // __default_topics__ sentinel, metadata { topicId, operation,
  // changedFields, before, after } (reorder omits topicId). These five names
  // are the one exported constant MAINTENANCE_AUDIT_OPERATIONS; every query
  // selects them with `operation = ANY($n)`, never LIKE (the existing
  // topic.defaults_assigned* names would match a `topic.default_%` pattern).
  //
  // SCOPED TEXT EXCEPTION: the repository convention is that audit rows
  // carry no topic names or prompt text. These five operations (and only
  // these) hold the full before/after name, prompt and first-session
  // description of the template default they changed, because template text
  // is global, non-personal, and the rows are the only history of it. No
  // other operation's metadata may gain topic text. The same events are also
  // emitted to the application log after commit, but the LOG carries
  // identifiers and changedFields only, never before/after or any text.
  | "topic.default_added"
  | "topic.default_edited"
  | "topic.default_archived"
  | "topic.default_restored"
  | "topic.default_reordered"
  // topic.default_maintenance_denied: #216, design.md E2. DURABLE and
  // fail-open, one row per 403 DEFAULT_MAINTENANCE_ADMIN_ONLY on any of the
  // seven /api/v1/admin/default-topics routes, bounded per actor through the
  // shared denial-audit limiter. team_id NULL, metadata { endpoint (method
  // plus route TEMPLATE, never the raw URL), http_status, reason,
  // correlation_id }. Deliberately NOT one of the five maintenance
  // operations above (it is not a template change).
  | "topic.default_maintenance_denied";

export function emitAuditEvent(
  logger: FastifyBaseLogger,
  event: AuditEventName,
  fields: Record<string, unknown>,
  level: "info" | "error" = "info",
): void {
  // Audit events must be written regardless of the application log level.
  //
  // Risk evaluated (Task 8): if the application log level is raised to 'warn'
  // or 'error' in production, a child logger that inherits the parent's level
  // would silently suppress 'info' audit events — causing the entire audit
  // trail to go dark without any indication that events were dropped.
  //
  // Fix: explicitly set the child logger's level to 'info' before emitting.
  // In pino, each logger instance owns its own level independently of its
  // parent; overriding it on the child ensures audit events are always emitted
  // regardless of the application-wide log level configured at startup.
  //
  // This override protects against application-level log-level changes only.
  // It does NOT protect against a pino transport configured with its own
  // level filter (e.g., a shipper that drops below 'warn') — transport-level
  // filtering happens downstream of this logger and is invisible here. See
  // "Logging" in docs/deployment.md for the events at risk and what to check
  // before adopting a filtering transport.
  const auditLogger = logger.child({ audit: true });
  auditLogger.level = "info";
  // #264: a log-only failure signal that nothing consumes (#131) is emitted at
  // "error"; every other event stays at "info".
  auditLogger[level]({
    event,
    timestamp: new Date().toISOString(),
    ...fields,
  });
}
