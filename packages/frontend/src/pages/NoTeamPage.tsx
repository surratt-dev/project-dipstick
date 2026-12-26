import { Navigate } from "react-router-dom";
import { resolveLanding } from "@dipstick/shared";
import { useAuth } from "../auth/AuthContext.js";
import { SignOutButton } from "../components/SignOutButton.js";
import { AuthLoadingPage } from "./AuthLoadingPage.js";

export function NoTeamPage() {
  const { session, loading } = useAuth();

  // Match the loading guard pattern used in AuthenticatedLanding: show a
  // loading state while the session is resolving, then apply the redirect.
  // Without this guard, session would be null and the membership check below
  // would throw.
  if (loading) {
    return <AuthLoadingPage />;
  }

  // The landing precedence is resolveLanding's (packages/shared, see its doc comment), the same
  // function the OIDC callback and AuthenticatedLanding call; this page does not re-implement it.
  // Anything other than "/no-team" means this user does not belong here (a bookmark after joining a
  // team, a zero-membership facilitator, or an administrator), so redirect BEFORE any participant
  // markup is produced: an administrator must never see "ask your facilitator for a join link".
  // Reads live session state, re-fetched on each mount via AuthContext.
  if (session) {
    const destination = resolveLanding({
      firstTeamId: session.teamMemberships[0]?.teamId ?? null,
      canAdministerTeams: session.canAdministerTeams,
      canFacilitateSessions: session.canFacilitateSessions,
    });
    if (destination !== "/no-team") {
      return <Navigate to={destination} replace />;
    }
  }

  return (
    <div style={{ fontFamily: "system-ui, sans-serif", padding: "2rem", maxWidth: "480px", margin: "0 auto" }}>
      <h1>Welcome, {session?.user.displayName}</h1>
      <p>You are signed in but not yet a member of any team.</p>
      <p>
        To get started, ask your facilitator for a join link. Once you follow
        the link, you will be added to the team automatically.
      </p>
      <p style={{ color: "#666", fontSize: "0.9rem" }}>
        No further setup is required on your end.
      </p>
      <div style={{ marginTop: "2rem" }}>
        <SignOutButton />
      </div>
    </div>
  );
}
