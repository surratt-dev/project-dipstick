import { SignOutButton } from "../components/SignOutButton.js";

/**
 * The administrator's landing page (admin-landing-team-directory #202). Shell only at this point:
 * the heading, the purpose line and sign out. The team list arrives with task 3.4. Rendered only
 * through AdminRoute, the single admin-vs-not decision.
 */
export function AdminLandingPage() {
  return (
    <div style={{ fontFamily: "system-ui, sans-serif", padding: "2rem", maxWidth: "720px", margin: "0 auto" }}>
      <h1>Team directory</h1>
      <p>Manage team memberships, roles and engineering manager associations.</p>
      <div style={{ marginTop: "2rem" }}>
        <SignOutButton />
      </div>
    </div>
  );
}
