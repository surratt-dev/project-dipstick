import type { MembershipRole } from "./user.js";

export interface AuthSession {
  user: {
    id: string;
    displayName: string;
    email: string;
  };
  teamMemberships: Array<{
    teamId: string;
    teamName: string;
    role: MembershipRole;
  }>;
  sessionCreatedAt: string;
  expiresAt: string;
  /**
   * Server-computed capability flag, evaluated fresh from users.global_role
   * on every /auth/session call (never cached in the Redis session blob).
   *
   * session-creation-existing-team design.md Decision D4: this follows the
   * role-assignment capability's canAssignRoles precedent -- the client
   * reacts to a server-computed authorization result, it does not derive
   * one from a raw role value. `globalRole` itself MUST NOT be added to
   * AuthSession.user; this flag is additive to AuthSession, not nested
   * under `user`, to keep that same identity-data/authorization-signal
   * distinction.
   */
  canFacilitateSessions: boolean;
  /**
   * UX routing hint only. Not access control. Never gate data on this flag;
   * the server endpoint is the gate.
   *
   * admin-landing-team-directory (#202) design D3: computed live on every
   * /auth/session call from the same `users.global_role` row that yields
   * `canFacilitateSessions` (never the Redis blob), true only for an
   * application administrator. `globalRole` itself, or any raw role value,
   * MUST NOT be added to AuthSession (same rule as `canFacilitateSessions`).
   */
  canAdministerTeams: boolean;
}

/**
 * One row of the administrator's team directory (`GET /api/v1/admin/teams`).
 *
 * EXACTLY these five keys. This is a locked contract: the directory must never
 * become a cross-team comparison surface (no session counts, last-session date,
 * vote, trend or action-item data, no per-user or facilitator identity, no
 * creation timestamp). A type-level test in `packages/shared` and an exact-key
 * `toEqual` in the backend fail the build on any added or removed key. Changing
 * the set needs a new OpenSpec proposal approved by the Internal Champion and
 * the Executive Stakeholder.
 */
export interface AdminTeamSummary {
  teamId: string;
  name: string;
  /** Active memberships (`removed_at IS NULL`) of either membership role. */
  memberCount: number;
  /** Active memberships with role `engineering_manager`. */
  engineeringManagerCount: number;
  /** Derived from `teams.deactivated_at`; the timestamp is never returned. */
  deactivated: boolean;
}

export interface AdminTeamsResponse {
  teams: AdminTeamSummary[];
}

/**
 * LANDING-PRECEDENCE: the one written definition of where an authenticated
 * user lands. Steps 2 to 5 of the order below are implemented here, once, and
 * called by the OIDC callback, `AuthenticatedLanding` and `NoTeamPage`. No
 * caller re-implements the order.
 *
 *   1. A valid join or `returnTo` redirect (NOT part of this function: it is
 *      the callback's join/`returnTo` handling, which runs before the call;
 *      the client has no step 1 at landing time).
 *   2. `/team/:firstTeamId` if the user has at least one active membership.
 *   3. `/admin` if `canAdministerTeams`.
 *   4. `/sessions/new` if `canFacilitateSessions`.
 *   5. `/no-team`.
 *
 * Steps 3 and 4 cannot both be true today (role precedence: admin outranks
 * facilitator), but both stay so the function remains correct if flag logic
 * changes. The OIDC callback passes `canFacilitateSessions: false` on purpose:
 * the server does not evaluate step 4 (the facilitator carve-out stays
 * client-side), so a zero-membership facilitator still lands on `/no-team`
 * there, exactly as before this function existed.
 */
export function resolveLanding(input: {
  firstTeamId: string | null;
  canAdministerTeams: boolean;
  canFacilitateSessions: boolean;
}): string {
  if (input.firstTeamId !== null) return `/team/${input.firstTeamId}`;
  if (input.canAdministerTeams) return "/admin";
  if (input.canFacilitateSessions) return "/sessions/new";
  return "/no-team";
}

// Persona login (local-dev-only sign-in shortcut). Shared so the frontend's
// unseeded-caveat rendering keys off the same `seeded` field the backend
// computes, rather than a frontend-maintained list of account ids (design.md D5).
export interface DevLoginOption {
  accountId: string;
  roleLabel: string;
  seeded: boolean;
}

export interface DevLoginOptionsResponse {
  options: DevLoginOption[];
}

export interface JoinLink {
  id: string;
  teamId: string;
  token: string;
  expiresAt: string;
  createdAt: string;
}

/**
 * The backend's registered join-redemption route path for a given token.
 * join-link-redemption-wiring: this is the ONE place the "/api/join/:token"
 * path is written -- both `DraftSessionHost.tsx` (which renders it into the
 * link a facilitator copies) and this change's end-to-end verification test
 * (which follows that exact path against a running backend) import this
 * function rather than each independently hard-coding the path string. Two
 * independently-typed copies of this path is exactly how the original bug
 * (a frontend link built against an unregistered "/join/:token" path)
 * shipped undetected.
 */
export function buildJoinLinkPath(token: string): string {
  return `/api/join/${token}`;
}

export type AuthErrorCategory =
  | "provider_unavailable"
  | "authentication_failed"
  | "session_expired"
  | "invalid_request"
  // internal_error: auth-events-audit-log-coverage, design.md Decision D7.
  // Distinguishes a failure in this application's own database
  // infrastructure (an AuditWriteError -- a failed audit_log INSERT inside
  // the transactional group's transaction, or a failed db.connect() before
  // it) from an actual sign-in/IdP problem. Treated as retryable, the same
  // as provider_unavailable.
  | "internal_error";

export interface AuthError {
  error: {
    category: AuthErrorCategory;
    message: string;
    correlationId: string;
  };
}
