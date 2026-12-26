import type { AuthSession } from "@dipstick/shared";

/**
 * admin-landing-team-directory (#202) task 1.2: the one way new frontend tests build an
 * AuthSession, so a field added to the type is added here once instead of in every literal.
 * Defaults describe a zero-membership user with neither capability flag.
 */
export function makeSession(overrides: Partial<AuthSession> = {}): AuthSession {
  return {
    user: { id: "u1", displayName: "Pat", email: "pat@example.com" },
    teamMemberships: [],
    sessionCreatedAt: "",
    expiresAt: "",
    canFacilitateSessions: false,
    canAdministerTeams: false,
    ...overrides,
  };
}
