import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import type { AuthSession } from "@dipstick/shared";
import { makeSession } from "../../test-utils/makeSession.js";

// ---------------------------------------------------------------------------
// admin-landing-team-directory (#202) task 3.7: TeamPage for administrators (design D7). The
// membership, role and EM controls (MemberManagement, which fetches the real team data) are
// stubbed with a marker; this file asserts what TeamPage itself decides.
// ---------------------------------------------------------------------------

vi.mock("../../auth/AuthContext.js", () => ({ useAuth: vi.fn() }));
vi.mock("../../components/SignOutButton.js", () => ({ SignOutButton: () => <button>Sign out</button> }));
vi.mock("../../components/MemberManagement.js", () => ({
  MemberManagement: ({ teamId }: { teamId: string }) => <div data-testid="member-management" data-team={teamId} />,
}));

import { useAuth } from "../../auth/AuthContext.js";
import { TeamPage } from "../TeamPage.js";

const fetchSpy = vi.fn();
beforeEach(() => {
  fetchSpy.mockReset();
  vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => vi.unstubAllGlobals());

function renderAs(session: AuthSession, teamId: string) {
  vi.mocked(useAuth).mockReturnValue({ loading: false, session, refreshSession: vi.fn(async () => null) });
  return render(
    <MemoryRouter initialEntries={[`/team/${teamId}`]}>
      <Routes>
        <Route path="/team/:teamId" element={<TeamPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

const member = (teamId: string, teamName: string, role: "participant" | "engineering_manager" = "participant") => ({
  teamId,
  teamName,
  role,
});

const ROLES = [
  ["application_admin", { canAdministerTeams: true }],
  ["engineering_manager", {}],
  ["facilitator", { canFacilitateSessions: true }],
  ["senior_engineer", {}],
  ["engineer", {}],
] as const;

describe("the Admin link", () => {
  it.each(ROLES)("as a member, %s sees the Admin link only if application_admin", (role, flags) => {
    renderAs(makeSession({ ...flags, teamMemberships: [member("t1", "Alpha")] }), "t1");
    const link = screen.queryByTestId("nav-admin");
    if (role === "application_admin") {
      expect(link).toHaveAttribute("href", "/admin");
      expect(link).toHaveTextContent(/^Admin$/);
    } else {
      expect(link).toBeNull();
    }
  });

  it("is rendered by TeamPage only: not in any other view", async () => {
    // Session, reveal and facilitator-control views are other components; none may name the admin link.
    const { readFileSync, readdirSync } = await import("node:fs");
    const { join } = await import("node:path");
    const dir = join(process.cwd(), "src/pages");
    const offenders = readdirSync(dir)
      .filter((f) => /\.tsx$/.test(f) && f !== "TeamPage.tsx" && f !== "AdminLandingPage.tsx")
      .filter((f) => /nav-admin|to="\/admin"/.test(readFileSync(join(dir, f), "utf8")));
    expect(offenders).toEqual([]);
  });
});

describe("a non-member administrator", () => {
  const nonMemberAdmin = () => makeSession({ canAdministerTeams: true, teamMemberships: [] });

  it("sees the Admin link and MemberManagement (positive), with no Facilitate block, Topics link or session Members list", () => {
    renderAs(nonMemberAdmin(), "t-other");

    expect(screen.getByTestId("nav-admin")).toHaveAttribute("href", "/admin");
    expect(screen.getByTestId("member-management")).toHaveAttribute("data-team", "t-other");
    expect(screen.queryByTestId("team-facilitator-block")).toBeNull();
    expect(screen.queryByTestId("nav-facilitate-session")).toBeNull();
    expect(screen.queryByTestId("nav-topic-management")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Members" })).toBeNull();
  });

  it("issues no request to /topics (TOPIC-001 would write a denial row for a legitimate admin)", () => {
    renderAs(nonMemberAdmin(), "t-other");
    expect(fetchSpy.mock.calls.map((c) => String(c[0])).filter((u) => /topics/.test(u))).toEqual([]);
  });
});

describe("a member administrator", () => {
  it("on their own team keeps the Topics link and the Members list, and sees the Admin link", () => {
    renderAs(makeSession({ canAdministerTeams: true, teamMemberships: [member("t1", "Alpha")] }), "t1");

    expect(screen.getByTestId("nav-topic-management")).toHaveAttribute("href", "/team/t1/topics");
    expect(screen.getByRole("heading", { name: "Members" })).toBeInTheDocument();
    expect(screen.getByTestId("nav-admin")).toBeInTheDocument();
  });

  it("on another team B (member of A) sees no Topics link and no session-derived Members list, but the Admin link", () => {
    renderAs(makeSession({ canAdministerTeams: true, teamMemberships: [member("tA", "Team A")] }), "tB");

    expect(screen.queryByTestId("nav-topic-management")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Members" })).toBeNull();
    expect(screen.queryByText(/Team A/)).toBeNull();
    expect(screen.getByTestId("nav-admin")).toBeInTheDocument();
    expect(screen.getByTestId("member-management")).toHaveAttribute("data-team", "tB");
  });
});

describe("every non-admin is unchanged", () => {
  it.each(ROLES.filter(([r]) => r !== "application_admin"))("%s keeps the Topics link and the Members list", (_role, flags) => {
    renderAs(makeSession({ ...flags, teamMemberships: [member("t1", "Alpha")] }), "t1");

    expect(screen.getByTestId("nav-topic-management")).toHaveAttribute("href", "/team/t1/topics");
    expect(screen.getByRole("heading", { name: "Members" })).toBeInTheDocument();
    expect(screen.queryByTestId("nav-admin")).toBeNull();
  });
});
