import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { resolveLanding } from "@dipstick/shared";
import type { AdminTeamSummary, AdminTeamsResponse } from "@dipstick/shared";
import { useAuth } from "../auth/AuthContext.js";
import { SignOutButton } from "../components/SignOutButton.js";

// ---------------------------------------------------------------------------
// The administrator's landing page: a team directory (admin-landing-team-directory #202, design D6).
//
// What it refuses to be matters more than what it shows. It lists teams (name, member count, an
// engineering-manager indicator, a Deactivated marker) and links each to the existing /team/:id,
// where the membership, role and EM controls already live. It renders or links NO session, trend,
// vote or action-item route, no /team/:id/em/*, no join-link control and no default topics, shows no
// date, and uses neutral wording (never "dashboard", "overview" or "reports"). Rendered only through
// AdminRoute; GET /api/v1/admin/teams is the real gate (live role read), AdminRoute is a UX hint.
// ---------------------------------------------------------------------------

const HEADING = "Team directory";
const PURPOSE = "Manage team memberships, roles and engineering manager associations.";
const LOADING_TEXT = "Loading teams…";
const ERROR_TEXT = "Teams could not be loaded. Try again.";
/** True only because there is no administrator team-create path (proposal non-goal); they change together. */
const EMPTY_TEXT = "No teams yet. Teams appear here once a facilitator starts their first session.";
const REQUEST_TIMEOUT_MS = 10_000;

/** Lower-case canonical UUID: the only teamId the page will turn into a link. */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Unicode bidi controls (U+061C, U+200E/F, U+202A-E, U+2066-9) and zero-width characters (U+200B-D, U+2060, U+FEFF), removed for display only. */
const BIDI_CONTROLS = /[\u061C\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g;

export function stripBidiControls(name: string): string {
  return name.replace(BIDI_CONTROLS, "");
}

function engineeringManagerLabel(count: number): string {
  if (count === 0) return "No EM linked";
  if (count === 1) return "1 EM";
  return `${count} EMs`;
}

type View =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "ready"; teams: AdminTeamSummary[] };

function parseTeams(body: unknown): AdminTeamSummary[] | null {
  const teams = (body as Partial<AdminTeamsResponse> | null)?.teams;
  if (!Array.isArray(teams)) return null;
  const out: AdminTeamSummary[] = [];
  for (const t of teams as unknown[]) {
    const e = t as Partial<AdminTeamSummary> | null;
    if (
      !e ||
      typeof e.teamId !== "string" ||
      typeof e.name !== "string" ||
      typeof e.memberCount !== "number" ||
      typeof e.engineeringManagerCount !== "number" ||
      typeof e.deactivated !== "boolean"
    ) {
      return null;
    }
    // Rebuilt field by field: nothing else the server might send is carried into the page.
    out.push({
      teamId: e.teamId,
      name: e.name,
      memberCount: e.memberCount,
      engineeringManagerCount: e.engineeringManagerCount,
      deactivated: e.deactivated,
    });
  }
  return out;
}

export function AdminLandingPage() {
  const { refreshSession } = useAuth();
  const navigate = useNavigate();
  const [view, setView] = useState<View>({ kind: "loading" });
  const [busy, setBusy] = useState(true);
  // The 403 recovery runs at most once per mount (a ref, not per click of "Try again").
  const recoveredFrom403 = useRef(false);
  const controllerRef = useRef<AbortController | null>(null);
  const unmounted = useRef(false);
  // AuthProvider's refreshSession (and useNavigate) change identity when the location changes. Held
  // in refs so `load` stays stable and a re-render can never re-issue the list request on its own
  // (the same reason SessionCreationPage holds refreshSession in a ref).
  const refreshRef = useRef(refreshSession);
  const navigateRef = useRef(navigate);
  useEffect(() => {
    refreshRef.current = refreshSession;
    navigateRef.current = navigate;
  }, [refreshSession, navigate]);

  useEffect(() => {
    const previous = document.title;
    document.title = HEADING; // never contains a team name
    return () => {
      document.title = previous;
    };
  }, []);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    setBusy(true);
    const stale = () => unmounted.current || controllerRef.current !== controller;
    try {
      const res = await fetch("/api/v1/admin/teams", { credentials: "include", signal: controller.signal });
      if (stale()) return;

      if (res.status === 401) {
        // The existing sign-in redirect lives in AuthContext (it re-checks /auth/session and redirects
        // on 401). No team data was received, so none is rendered.
        await refreshRef.current();
        if (!stale()) setView({ kind: "error" });
        return;
      }

      if (res.status === 403) {
        // A stale flag (for example, demoted mid-session). The 403 body is never rendered.
        if (!recoveredFrom403.current) {
          recoveredFrom403.current = true;
          const fresh = await refreshRef.current();
          if (stale()) return;
          // Decide from the RETURNED session, not the stale one in this closure. Still an
          // administrator, or no answer: show the error and never redirect again (no loop).
          if (fresh && !fresh.canAdministerTeams) {
            navigateRef.current(
              resolveLanding({
                firstTeamId: fresh.teamMemberships[0]?.teamId ?? null,
                canAdministerTeams: fresh.canAdministerTeams,
                canFacilitateSessions: fresh.canFacilitateSessions,
              }),
              { replace: true },
            );
            return;
          }
        }
        setView({ kind: "error" });
        return;
      }

      if (!res.ok) {
        setView({ kind: "error" });
        return;
      }

      const teams = parseTeams(await res.json());
      if (stale()) return;
      setView(teams ? { kind: "ready", teams } : { kind: "error" });
    } catch {
      // Network error, or the 10 s timer (or an unmount) aborted the request.
      if (!stale()) setView({ kind: "error" });
    } finally {
      clearTimeout(timer);
      if (!stale()) setBusy(false);
    }
  }, []);

  useEffect(() => {
    unmounted.current = false;
    void load();
    return () => {
      unmounted.current = true;
      controllerRef.current?.abort();
    };
  }, [load]);

  return (
    <div style={{ fontFamily: "system-ui, sans-serif", padding: "2rem", maxWidth: "720px", margin: "0 auto" }}>
      <h1>{HEADING}</h1>
      <p>{PURPOSE}</p>

      {view.kind === "loading" && <p>{LOADING_TEXT}</p>}

      {view.kind === "error" && (
        <div role="alert">
          <p>{ERROR_TEXT}</p>
          <button type="button" disabled={busy} onClick={() => void load()}>
            Try again
          </button>
        </div>
      )}

      {view.kind === "ready" && view.teams.length === 0 && <p>{EMPTY_TEXT}</p>}

      {view.kind === "ready" && view.teams.length > 0 && (
        <ul style={{ listStyle: "none", padding: 0 }}>
          {view.teams.map((team, index) => {
            const name = stripBidiControls(team.name);
            return (
              <li
                key={`${team.teamId}-${index}`}
                style={{ display: "flex", gap: "1rem", alignItems: "baseline", padding: "0.5rem 0", borderBottom: "1px solid #ddd" }}
              >
                <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                  {UUID_PATTERN.test(team.teamId) ? (
                    <Link to={`/team/${encodeURIComponent(team.teamId)}`}>{name}</Link>
                  ) : (
                    name
                  )}
                </span>
                <span>
                  {team.memberCount} {team.memberCount === 1 ? "member" : "members"}
                </span>
                <span>{engineeringManagerLabel(team.engineeringManagerCount)}</span>
                {team.deactivated && <span>Deactivated</span>}
              </li>
            );
          })}
        </ul>
      )}

      <div style={{ marginTop: "2rem" }}>
        <SignOutButton />
      </div>
    </div>
  );
}
