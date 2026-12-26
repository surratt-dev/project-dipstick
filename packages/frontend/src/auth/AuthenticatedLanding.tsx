import { Navigate } from "react-router-dom";
import { resolveLanding } from "@dipstick/shared";
import { useAuth } from "./AuthContext.js";
import { AuthLoadingPage } from "../pages/AuthLoadingPage.js";

/**
 * Where `/` sends an authenticated user. The precedence is NOT decided here: it is
 * `resolveLanding` in @dipstick/shared (see its doc comment), the one definition shared with
 * the OIDC callback and NoTeamPage. This component only supplies the session's inputs and renders
 * the loading page while the session resolves, so an administrator is redirected before any
 * participant markup exists (admin-landing-team-directory #202, design D1/D2).
 */
export function AuthenticatedLanding() {
  const { session, loading } = useAuth();

  if (loading) {
    return <AuthLoadingPage />;
  }

  if (!session) return null;

  return (
    <Navigate
      to={resolveLanding({
        firstTeamId: session.teamMemberships[0]?.teamId ?? null,
        canAdministerTeams: session.canAdministerTeams,
        canFacilitateSessions: session.canFacilitateSessions,
      })}
      replace
    />
  );
}
