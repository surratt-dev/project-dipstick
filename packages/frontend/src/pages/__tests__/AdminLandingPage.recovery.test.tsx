import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import type { AdminTeamsResponse, AuthSession } from "@dipstick/shared";
import { makeSession } from "../../test-utils/makeSession.js";

// ---------------------------------------------------------------------------
// admin-landing-team-directory (#202) task 3.5: the 403 recovery, the only loop risk. A router-level
// integration test with the REAL AdminRoute, AdminLandingPage and AuthenticatedLanding and a
// stateful stand-in for AuthContext whose refreshSession really replaces the context session (as
// the real provider does), so a bounce back to /admin would be caught.
// ---------------------------------------------------------------------------

const TEAM_NAME = "Secretive Team Name";
let current: AuthSession | null;
const refreshSession = vi.fn<() => Promise<AuthSession | null>>();

vi.mock("../../auth/AuthContext.js", () => ({
  useAuth: () => ({ session: current, loading: false, refreshSession }),
}));
vi.mock("../../components/SignOutButton.js", () => ({ SignOutButton: () => <button>Sign out</button> }));

import { AdminRoute } from "../../auth/AdminRoute.js";
import { AuthenticatedLanding } from "../../auth/AuthenticatedLanding.js";
import { AdminLandingPage } from "../AdminLandingPage.js";

const ERROR_TEXT = "Teams could not be loaded. Try again.";
const reply = (status: number, body: unknown = {}) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;
const TEAMS: AdminTeamsResponse = {
  teams: [{ teamId: "00000000-0000-4000-8000-000000000001", name: TEAM_NAME, memberCount: 1, engineeringManagerCount: 1, deactivated: false }],
};

const admin = () => makeSession({ canAdministerTeams: true });
let fetchMock: ReturnType<typeof vi.fn>;
let locations: string[];
let seenText: string[];
let observer: MutationObserver;

function LocationLog() {
  const loc = useLocation();
  locations.push(loc.pathname);
  return null;
}

function mount() {
  return render(
    <MemoryRouter initialEntries={["/admin"]}>
      <LocationLog />
      <Routes>
        <Route path="/" element={<AuthenticatedLanding />} />
        <Route path="/admin" element={<AdminRoute><AdminLandingPage /></AdminRoute>} />
        <Route path="/no-team" element={<p>NO TEAM PAGE</p>} />
        <Route path="/sessions/new" element={<p>SESSION CREATION PAGE</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

/** A refreshSession that behaves like AuthProvider's: it replaces the context session, then returns it. */
function refreshesTo(next: AuthSession | null) {
  refreshSession.mockImplementation(async () => {
    if (next) current = next;
    return next;
  });
}

beforeEach(() => {
  current = admin();
  locations = [];
  seenText = [];
  refreshSession.mockReset();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  observer = new MutationObserver(() => seenText.push(document.body.textContent ?? ""));
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
});
afterEach(() => {
  observer.disconnect();
  vi.unstubAllGlobals();
});

const sawTeamName = () => seenText.some((t) => t.includes(TEAM_NAME));

describe("the demotion loop (#202 3.5)", () => {
  it("a facilitator demoted from admin: 403, one refetch, flag false -> /sessions/new, never back to /admin", async () => {
    fetchMock.mockResolvedValue(reply(403, { error: { code: "ADMIN_AREA_ONLY", message: "SECRET 403 BODY" } }));
    refreshesTo(makeSession({ canFacilitateSessions: true, canAdministerTeams: false }));
    mount();

    await screen.findByText("SESSION CREATION PAGE");
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(locations.at(-1)).toBe("/sessions/new");
    // /admin appears exactly once (the entry) and is never re-entered after the redirect.
    expect(locations.filter((p) => p === "/admin")).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sawTeamName()).toBe(false);
    expect(document.body.textContent).not.toContain("SECRET 403 BODY");
  });

  it("an engineer demoted from admin ends at /no-team, with one refetch and no second redirect", async () => {
    fetchMock.mockResolvedValue(reply(403));
    refreshesTo(makeSession({ canAdministerTeams: false }));
    mount();

    await screen.findByText("NO TEAM PAGE");
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(locations.at(-1)).toBe("/no-team");
    expect(locations.filter((p) => p === "/admin")).toHaveLength(1);
    expect(sawTeamName()).toBe(false);
  });

  it("a demoted user who still has a membership lands on that team", async () => {
    fetchMock.mockResolvedValue(reply(403));
    refreshesTo(makeSession({ canAdministerTeams: false, teamMemberships: [{ teamId: "t-9", teamName: "Nine", role: "participant" }] }));
    mount();

    await waitFor(() => expect(locations.at(-1)).toBe("/team/t-9"));
    expect(refreshSession).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the refetch fails (null)", null],
    ["the refetch still says administrator", makeSession({ canAdministerTeams: true })],
  ])("when %s, the page shows the error text and does not redirect", async (_label, next) => {
    fetchMock.mockResolvedValue(reply(403));
    refreshesTo(next);
    mount();

    await screen.findByText(ERROR_TEXT);
    expect(locations.at(-1)).toBe("/admin");
    expect(locations).toEqual(["/admin"]);
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(sawTeamName()).toBe(false);
  });

  it("Try again after a 403 re-issues only the list request: no second refetch of the session", async () => {
    fetchMock.mockResolvedValueOnce(reply(403)).mockResolvedValueOnce(reply(403)).mockResolvedValue(reply(200, TEAMS));
    refreshesTo(null);
    mount();
    await screen.findByText(ERROR_TEXT);

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await screen.findByText(ERROR_TEXT);
    expect(refreshSession).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(TEAM_NAME)).toBeInTheDocument();
    expect(refreshSession).toHaveBeenCalledTimes(1);
  });

  it("a 401 hands over to the existing sign-in redirect (refreshSession) and renders no team name", async () => {
    fetchMock.mockResolvedValue(reply(401, { error: { category: "session_expired" } }));
    refreshesTo(null); // the real provider hard-redirects to sign-in inside this call
    mount();

    await waitFor(() => expect(refreshSession).toHaveBeenCalledTimes(1));
    await act(async () => undefined);
    expect(sawTeamName()).toBe(false);
    expect(locations).toEqual(["/admin"]);
  });

  it("a plain 500 never triggers a session refetch or a redirect", async () => {
    fetchMock.mockResolvedValue(reply(500));
    mount();
    await screen.findByText(ERROR_TEXT);
    expect(refreshSession).not.toHaveBeenCalled();
    expect(locations).toEqual(["/admin"]);
  });
});
