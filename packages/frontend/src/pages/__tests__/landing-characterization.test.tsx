import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import type { AuthSession } from "@dipstick/shared";

// ---------------------------------------------------------------------------
// admin-landing-team-directory (#202) task 0.1b: CHARACTERIZATION of the
// non-admin rows (7 to 13) of the S-L routing matrix at `/` and `/no-team`,
// run against the REAL App (real AuthenticatedLanding, real NoTeamPage, real
// ProtectedRoute and BrowserRouter), written and green on the UNMODIFIED code
// and committed before the refactor. Hard gate: these pass unchanged after
// `resolveLanding` is introduced.
//
// A hop is one <Navigate> render, observed as one history.replaceState (every
// Navigate in these paths is `replace`). Only AuthContext and the heavy leaf
// pages are stubbed.
//
// O4 (verified): App.tsx has no catch-all route, so `/admin` today matches
// nothing and renders nothing. "Unknown route" behaviour is therefore NOT a
// baseline for `/admin` and is not asserted here (3.2 has its own assertions).
// ---------------------------------------------------------------------------

const mockUseAuth = vi.fn<() => { session: AuthSession | null; loading: boolean; refreshSession: () => Promise<unknown> }>();

vi.mock("../../auth/AuthContext.js", () => ({
  useAuth: () => mockUseAuth(),
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("../../components/SignOutButton.js", () => ({ SignOutButton: () => <button>Sign out</button> }));
vi.mock("../TeamPage.js", () => ({ TeamPage: () => <p>Team page stub</p> }));
vi.mock("../SessionCreationPage.js", () => ({ SessionCreationPage: () => <p>Session creation stub</p> }));
vi.mock("../DraftSessionHost.js", () => ({ DraftSessionHost: () => null }));
vi.mock("../TopicManagementPage.js", () => ({ TopicManagementRoute: () => null }));
vi.mock("../SessionLobbyPage.js", () => ({ SessionLobbyPage: () => null }));
vi.mock("../SessionConnectionHost.js", () => ({ SessionConnectionHost: () => null }));
vi.mock("../FacilitatorConnectionHost.js", () => ({ FacilitatorConnectionHost: () => null }));
vi.mock("../EmTeamDashboardPage.js", () => ({ EmTeamDashboardPage: () => null }));
vi.mock("../EmSessionHistoryPage.js", () => ({ EmSessionHistoryPage: () => null }));
vi.mock("../EmTrendDataPage.js", () => ({ EmTrendDataPage: () => null }));
vi.mock("../EmActionItemsPage.js", () => ({ EmActionItemsPage: () => null }));

import { App } from "../../App.js";

function session(opts: { memberships: number; canFacilitateSessions: boolean }): AuthSession {
  return {
    user: { id: "u1", displayName: "Pat", email: "pat@example.com" },
    teamMemberships: Array.from({ length: opts.memberships }, (_, i) => ({
      teamId: `team-${i + 1}`,
      teamName: `Team ${i + 1}`,
      role: "participant" as const,
    })),
    sessionCreatedAt: "",
    expiresAt: "",
    canFacilitateSessions: opts.canFacilitateSessions,
    canAdministerTeams: false,
  };
}

const NO_TEAM_COPY = /ask your facilitator|join link|not yet a member/i;

// [label, session, destination from `/`, hops from `/`, destination from `/no-team`, hops from `/no-team`]
const ROWS: Array<[string, AuthSession, string, number, string, number]> = [
  ["row 7: facilitator, 0 memberships", session({ memberships: 0, canFacilitateSessions: true }), "/sessions/new", 1, "/sessions/new", 1],
  ["row 8: facilitator, 1+ memberships", session({ memberships: 2, canFacilitateSessions: true }), "/team/team-1", 1, "/team/team-1", 1],
  ["row 9 and 10 and 12: no flag, 0 active memberships (engineer, senior_engineer, engineering_manager)", session({ memberships: 0, canFacilitateSessions: false }), "/no-team", 1, "/no-team", 0],
  ["row 11: no flag, 1+ memberships", session({ memberships: 1, canFacilitateSessions: false }), "/team/team-1", 1, "/team/team-1", 1],
];

describe("landing characterization, non-admin rows 7 to 13 (#202 0.1b)", () => {
  let replaceSpy: ReturnType<typeof vi.spyOn>;
  let pushSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mockUseAuth.mockReset();
  });
  afterEach(() => {
    replaceSpy?.mockRestore();
    pushSpy?.mockRestore();
    window.history.replaceState({}, "", "/");
  });

  // BrowserRouter itself calls replaceState once at start-up with no URL (it stamps history.state);
  // a hop is a replaceState that carries a URL.
  const hopsSeen = () => replaceSpy.mock.calls.filter((c) => c[2] !== undefined && c[2] !== null).length;

  function enter(path: string, s: AuthSession | null, loading = false) {
    window.history.replaceState({}, "", path);
    mockUseAuth.mockReturnValue({ session: s, loading, refreshSession: async () => null });
    replaceSpy = vi.spyOn(window.history, "replaceState");
    pushSpy = vi.spyOn(window.history, "pushState");
    return render(<App />);
  }

  it.each(ROWS)("%s: `/` ends at the baseline destination in the baseline hop count", (_l, s, dest, hops) => {
    enter("/", s);
    expect(window.location.pathname).toBe(dest);
    expect(hopsSeen()).toBe(hops);
    expect(pushSpy).not.toHaveBeenCalled();
  });

  it.each(ROWS)("%s: `/no-team` ends at the baseline destination in the baseline hop count", (_l, s, _d, _h, dest, hops) => {
    enter("/no-team", s);
    expect(window.location.pathname).toBe(dest);
    expect(hopsSeen()).toBe(hops);
    expect(pushSpy).not.toHaveBeenCalled();
  });

  it("rows 9, 10, 12: the participant copy is shown at /no-team for a no-flag, zero-membership user", () => {
    enter("/", session({ memberships: 0, canFacilitateSessions: false }));
    expect(screen.getAllByText(NO_TEAM_COPY).length).toBeGreaterThan(0);
  });

  it("rows 7, 8, 11: the participant copy is never in the DOM for a facilitator or a member", () => {
    enter("/", session({ memberships: 0, canFacilitateSessions: true }));
    expect(screen.queryAllByText(NO_TEAM_COPY)).toHaveLength(0);
  });

  it("while loading, `/` renders ProtectedRoute loading text and navigates nowhere", () => {
    enter("/", null, true);
    expect(screen.getByText("Loading...")).toBeInTheDocument();
    expect(hopsSeen()).toBe(0);
  });
});
