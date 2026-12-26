import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "./AuthContext.js";
import { AuthLoadingPage } from "../pages/AuthLoadingPage.js";

/**
 * The ONE place the admin-versus-not decision for `/admin` is made (admin-landing-team-directory
 * #202, design D6). While the session loads it renders the loading page (never the admin page or a
 * team name); a non-administrator is sent to `/` with one replace, where the shared landing
 * precedence takes them to their own destination (so their hop count is hops(`/`) + 1); an
 * administrator sees the children.
 *
 * `canAdministerTeams` is a UX hint, NOT access control: the data fetch inside the page is the
 * real gate (GET /api/v1/admin/teams reads the role live on every call).
 */
export function AdminRoute({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();

  if (loading) return <AuthLoadingPage />;
  if (!session) return null; // AuthContext redirects to sign-in
  if (!session.canAdministerTeams) return <Navigate to="/" replace />;
  return <>{children}</>;
}
