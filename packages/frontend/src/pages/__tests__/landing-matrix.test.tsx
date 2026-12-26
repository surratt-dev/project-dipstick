import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render } from "@testing-library/react";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { AuthSession } from "@dipstick/shared";
import { makeSession } from "../../test-utils/makeSession.js";

// ---------------------------------------------------------------------------
// admin-landing-team-directory (#202) tasks 3.2 and 3.3: the S-L routing matrix at the frontend
// entry points (`/`, `/no-team`, `/admin`) against the REAL App (real AuthenticatedLanding,
// AdminRoute, NoTeamPage, ProtectedRoute, BrowserRouter). Only AuthContext and the heavy leaf
// pages are stubbed. Hop = one history.replaceState that carries a URL (every Navigate here is
// `replace`; BrowserRouter's own start-up replaceState carries none).
//
// Rows 7 to 13 (non-admin) are the SAME numbers the 0.1b characterization recorded on the
// unmodified code; that file still passes untouched and is the hard gate.
// ---------------------------------------------------------------------------

const mockUseAuth = vi.fn<() => { session: AuthSession | null; loading: boolean; refreshSession: () => Promise<unknown> }>();

vi.mock("../../auth/AuthContext.js", () => ({
  useAuth: () => mockUseAuth(),
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("../../components/SignOutButton.js", () => ({ SignOutButton: () => <button>Sign out</button> }));
vi.mock("../AdminLandingPage.js", () => ({ AdminLandingPage: () => <p>ADMIN PAGE STUB</p> }));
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

const PARTICIPANT_COPY = /ask your facilitator|join link|not yet a member/i;

type Role = "application_admin" | "engineering_manager" | "facilitator" | "senior_engineer" | "engineer";
/** What the server tells the client for each role (the client never sees the role itself). */
const FLAGS: Record<Role, { canAdministerTeams: boolean; canFacilitateSessions: boolean }> = {
  application_admin: { canAdministerTeams: true, canFacilitateSessions: false },
  engineering_manager: { canAdministerTeams: false, canFacilitateSessions: false },
  facilitator: { canAdministerTeams: false, canFacilitateSessions: true },
  senior_engineer: { canAdministerTeams: false, canFacilitateSessions: false },
  engineer: { canAdministerTeams: false, canFacilitateSessions: false },
};

const sessionFor = (role: Role, memberships: number): AuthSession =>
  makeSession({
    ...FLAGS[role],
    teamMemberships: Array.from({ length: memberships }, (_, i) => ({
      teamId: `team-${i + 1}`,
      teamName: `Team ${i + 1}`,
      role: "participant" as const,
    })),
  });

interface Expect {
  at: string;
  dest: string;
  hops: number;
}
// [row label, role, active memberships, `/`, `/no-team`, `/admin`]
type Row = [string, Role, number, Expect, Expect, Expect];
const at = (entry: string, dest: string, hops: number): Expect => ({ at: entry, dest, hops });

const ROWS: Row[] = [
  ["1 admin, 0 memberships", "application_admin", 0, at("/", "/admin", 1), at("/no-team", "/admin", 1), at("/admin", "/admin", 0)],
  ["4 admin, 1 membership", "application_admin", 1, at("/", "/team/team-1", 1), at("/no-team", "/team/team-1", 1), at("/admin", "/admin", 0)],
  ["5 admin, 2+ memberships (one of them)", "application_admin", 2, at("/", "/team/team-1", 1), at("/no-team", "/team/team-1", 1), at("/admin", "/admin", 0)],
  ["7 facilitator, 0 memberships", "facilitator", 0, at("/", "/sessions/new", 1), at("/no-team", "/sessions/new", 1), at("/admin", "/sessions/new", 2)],
  ["8 facilitator, 1+ memberships", "facilitator", 2, at("/", "/team/team-1", 1), at("/no-team", "/team/team-1", 1), at("/admin", "/team/team-1", 2)],
  ["9 senior_engineer, 0 memberships", "senior_engineer", 0, at("/", "/no-team", 1), at("/no-team", "/no-team", 0), at("/admin", "/no-team", 2)],
  ["9 engineer (default role), 0 memberships", "engineer", 0, at("/", "/no-team", 1), at("/no-team", "/no-team", 0), at("/admin", "/no-team", 2)],
  ["10 engineering_manager, 0 memberships", "engineering_manager", 0, at("/", "/no-team", 1), at("/no-team", "/no-team", 0), at("/admin", "/no-team", 2)],
  ["11 engineering_manager, 1+ memberships", "engineering_manager", 1, at("/", "/team/team-1", 1), at("/no-team", "/team/team-1", 1), at("/admin", "/team/team-1", 2)],
  ["11 senior_engineer, 1+ memberships", "senior_engineer", 1, at("/", "/team/team-1", 1), at("/no-team", "/team/team-1", 1), at("/admin", "/team/team-1", 2)],
  ["11 engineer, 1+ memberships", "engineer", 3, at("/", "/team/team-1", 1), at("/no-team", "/team/team-1", 1), at("/admin", "/team/team-1", 2)],
  // Row 12: every membership removed. The server reports only active memberships, so the client
  // sees the zero-membership session of the same role.
  ["12 admin, only removed memberships", "application_admin", 0, at("/", "/admin", 1), at("/no-team", "/admin", 1), at("/admin", "/admin", 0)],
  ["12 facilitator, only removed memberships", "facilitator", 0, at("/", "/sessions/new", 1), at("/no-team", "/sessions/new", 1), at("/admin", "/sessions/new", 2)],
  ["12 engineer, only removed memberships", "engineer", 0, at("/", "/no-team", 1), at("/no-team", "/no-team", 0), at("/admin", "/no-team", 2)],
];

describe("the landing matrix at `/`, `/no-team` and `/admin` (#202 3.2, 3.3)", () => {
  let replaceSpy: ReturnType<typeof vi.spyOn>;
  let observer: MutationObserver | undefined;
  let everSeenText: string[];

  beforeEach(() => {
    mockUseAuth.mockReset();
    everSeenText = [];
  });
  afterEach(() => {
    observer?.disconnect();
    replaceSpy?.mockRestore();
    window.history.replaceState({}, "", "/");
  });

  const hopsSeen = () => replaceSpy.mock.calls.filter((c) => c[2] !== undefined && c[2] !== null).length;

  /** Renders the real App at `path` and records the body text after EVERY DOM mutation (no-flash). */
  function enter(path: string, session: AuthSession | null, loading = false) {
    window.history.replaceState({}, "", path);
    mockUseAuth.mockReturnValue({ session, loading, refreshSession: async () => null });
    replaceSpy = vi.spyOn(window.history, "replaceState");
    observer = new MutationObserver(() => everSeenText.push(document.body.textContent ?? ""));
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    const result = render(<App />);
    everSeenText.push(document.body.textContent ?? "");
    return result;
  }

  describe.each([0, 1, 2] as const)("entry point %#", (col) => {
    it.each(ROWS)("row %s", (_label, role, memberships, ...cols) => {
      const expected = cols[col]!;
      enter(expected.at, sessionFor(role, memberships));
      expect(window.location.pathname, `${expected.at} for ${role}`).toBe(expected.dest);
      expect(hopsSeen(), `hops from ${expected.at}`).toBe(expected.hops);
    });
  });

  it("a non-admin on /admin ends where `/` would take them, in hops(`/`) + 1", () => {
    for (const [, role, memberships, atRoot, , atAdmin] of ROWS) {
      if (role === "application_admin") continue;
      expect(atAdmin.dest, `${role} dest`).toBe(atRoot.dest);
      expect(atAdmin.hops, `${role} hops`).toBe(atRoot.hops + 1);
      void memberships;
    }
  });

  it("an administrator with no membership never has the participant copy in the DOM at any commit, at `/` or `/no-team`", () => {
    for (const path of ["/", "/no-team"]) {
      everSeenText = [];
      enter(path, sessionFor("application_admin", 0));
      expect(window.location.pathname).toBe("/admin");
      expect(everSeenText.some((t) => PARTICIPANT_COPY.test(t))).toBe(false);
      document.body.innerHTML = "";
      observer?.disconnect();
      replaceSpy.mockRestore();
    }
  });

  it("an administrator is held on a loading state while the session loads, then redirected, with no participant copy", () => {
    enter("/no-team", null, true);
    expect(everSeenText.some((t) => PARTICIPANT_COPY.test(t))).toBe(false);
    expect(window.location.pathname).toBe("/no-team");
    expect(hopsSeen()).toBe(0);
  });

  it("a non-admin on /admin never has the admin page in the DOM at any commit, including while loading", () => {
    enter("/admin", sessionFor("facilitator", 0), true);
    expect(everSeenText.some((t) => /ADMIN PAGE STUB/.test(t))).toBe(false);
    observer?.disconnect();
    replaceSpy.mockRestore();
    document.body.innerHTML = "";

    everSeenText = [];
    enter("/admin", sessionFor("engineer", 0));
    expect(everSeenText.some((t) => /ADMIN PAGE STUB/.test(t))).toBe(false);
  });

  it("an administrator who reaches /admin sees the page", () => {
    const { getByText } = enter("/admin", sessionFor("application_admin", 0));
    expect(getByText("ADMIN PAGE STUB")).toBeInTheDocument();
  });

  it("combined admin and facilitator claims (known limitation) behave as an administrator: /admin, canFacilitateSessions false", () => {
    // users.global_role resolves to application_admin, so the server reports the admin flag only.
    expect(FLAGS.application_admin.canFacilitateSessions).toBe(false);
    enter("/", sessionFor("application_admin", 0));
    expect(window.location.pathname).toBe("/admin");
  });
});

describe("one definition of the precedence (#202 3.3 source scan)", () => {
  // vitest runs with cwd = packages/frontend; the scan needs the packages/ directory.
  const SRC = join(process.cwd(), "..") + "/";
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      if (name === "node_modules" || name === "dist" || name === "coverage") return [];
      const p = join(dir, name);
      return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(name) ? [p] : [];
    });
  const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");

  it("the marker LANDING-PRECEDENCE: appears exactly once across shared, backend and frontend sources", () => {
    const hits = ["shared/src", "backend/src", "frontend/src"]
      .flatMap((root) => walk(join(SRC, root)))
      .filter((f) => !/__tests__|\.test\./.test(f))
      .filter((f) => readFileSync(f, "utf8").includes("LANDING-PRECEDENCE:"));
    expect(hits.map((f) => f.slice(SRC.length))).toEqual(["shared/src/types/auth.ts"]);
    expect(readFileSync(join(SRC, "shared/src/types/auth.ts"), "utf8").split("LANDING-PRECEDENCE:")).toHaveLength(2);
  });

  it.each([
    "frontend/src/auth/AuthenticatedLanding.tsx",
    "frontend/src/pages/NoTeamPage.tsx",
    "backend/src/routes/auth.ts",
  ])("%s imports and calls resolveLanding and carries no second copy of the order", (rel) => {
    const text = read(rel);
    expect(text).toMatch(/import \{[^}]*\bresolveLanding\b[^}]*\} from "@dipstick\/shared"/);
    expect(text).toMatch(/resolveLanding\(/);
    expect(text).not.toMatch(/to="\/sessions\/new"|redirectUrl = "\/no-team"|to="\/no-team"/);
  });
});
