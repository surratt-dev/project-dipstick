import { StrictMode } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { AdminTeamsResponse, AuthSession } from "@dipstick/shared";
import { makeSession } from "../../test-utils/makeSession.js";

// ---------------------------------------------------------------------------
// admin-landing-team-directory (#202) task 3.4: the directory page's rendering, its states and what
// it refuses to render. Fixtures are typed AdminTeamsResponse, never literal objects, so a key
// change in the shared contract breaks them at compile time.
// ---------------------------------------------------------------------------

const refreshSession = vi.fn<() => Promise<AuthSession | null>>();
vi.mock("../../auth/AuthContext.js", () => ({
  useAuth: () => ({ session: makeSession({ canAdministerTeams: true }), loading: false, refreshSession }),
}));
vi.mock("../../components/SignOutButton.js", () => ({ SignOutButton: () => <button>Sign out</button> }));

import { AdminLandingPage, stripBidiControls } from "../AdminLandingPage.js";

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const TEAMS: AdminTeamsResponse = {
  teams: [
    { teamId: ID(1), name: "Atlas", memberCount: 4, engineeringManagerCount: 0, deactivated: false },
    { teamId: ID(2), name: "Borealis", memberCount: 1, engineeringManagerCount: 1, deactivated: false },
    { teamId: ID(3), name: "Cirrus", memberCount: 9, engineeringManagerCount: 3, deactivated: false },
    { teamId: ID(4), name: "Dormant", memberCount: 0, engineeringManagerCount: 0, deactivated: true },
  ],
};
const EMPTY: AdminTeamsResponse = { teams: [] };
const EMPTY_SENTENCE = "No teams yet. Teams appear here once a facilitator starts their first session.";
const ERROR_TEXT = "Teams could not be loaded. Try again.";

const FORBIDDEN_TEXT = [/join link/i, /start (a|your) (first )?session/i, /facilitat/i, /ask your/i, /join (a|the|your) team/i];
const FORBIDDEN_WORDS = [/dashboard/i, /overview/i, /reports/i];
const FORBIDDEN_HREF = /session|trend|vote|action|\/em\b|\/em\/|join|topics/i;

const reply = (status: number, body: unknown = {}) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

let fetchMock: ReturnType<typeof vi.fn>;

function mount(strict = false) {
  const tree = (
    <MemoryRouter initialEntries={["/admin"]}>
      <Routes>
        <Route path="/admin" element={<AdminLandingPage />} />
      </Routes>
    </MemoryRouter>
  );
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree);
}

beforeEach(() => {
  refreshSession.mockReset();
  refreshSession.mockResolvedValue(null);
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.title = "";
});

const textOf = () => document.body.textContent ?? "";

describe("rows", () => {
  beforeEach(() => fetchMock.mockResolvedValue(reply(200, TEAMS)));

  it("shows the heading, the purpose line, each team, the EM indicator, the marker and no date", async () => {
    mount();
    await screen.findByText("Atlas");

    expect(screen.getByRole("heading", { name: "Team directory" })).toBeInTheDocument();
    expect(screen.getByText("Manage team memberships, roles and engineering manager associations.")).toBeInTheDocument();
    expect(screen.getByText("Atlas").closest("li")).toHaveTextContent("No EM linked");
    expect(screen.getAllByText("No EM linked")).toHaveLength(2); // Atlas and the deactivated Dormant
    expect(screen.getByText("1 EM")).toBeInTheDocument();
    expect(screen.getByText("3 EMs")).toBeInTheDocument();
    expect(screen.getAllByText("Deactivated")).toHaveLength(1);
    expect(screen.getByText("Dormant").closest("li")).toHaveTextContent("Deactivated");
    expect(screen.getByText("Atlas").closest("li")).toHaveTextContent("4 members");
    expect(screen.getByText("Borealis").closest("li")).toHaveTextContent("1 member");
    expect(textOf()).not.toMatch(/\b(19|20)\d\d\b|\d{1,2}[:/]\d{2}|ago|created|last session/i);
    expect(document.title).toBe("Team directory");
    expect(screen.queryByText(LOADING_RE)).not.toBeInTheDocument();
  });

  it("links each row to /team/<id> and renders every href inside the allow-list", async () => {
    mount();
    await screen.findByText("Atlas");
    const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual([1, 2, 3, 4].map((n) => `/team/${ID(n)}`));
    for (const href of hrefs) {
      expect(href).toMatch(/^\/team\/[0-9a-f-]{36}$/);
      expect(href).not.toMatch(FORBIDDEN_HREF);
    }
    expect(document.querySelectorAll("a[href]:not([href^='/team/'])")).toHaveLength(0);
    expect(screen.queryByRole("link", { name: /topics|session|trend|join/i })).not.toBeInTheDocument();
  });

  it("renders a non-UUID teamId without a link, and no href outside the allow-list", async () => {
    fetchMock.mockResolvedValue(
      reply(200, { teams: [{ teamId: "../../x?y#z", name: "Weird", memberCount: 1, engineeringManagerCount: 1, deactivated: false }] } satisfies AdminTeamsResponse),
    );
    mount();
    await screen.findByText("Weird");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(document.querySelectorAll("[href]")).toHaveLength(0);
  });

  it("matches none of the forbidden text patterns, nor dashboard, overview or reports (text and title)", async () => {
    mount();
    await screen.findByText("Atlas");
    for (const re of FORBIDDEN_TEXT) expect(textOf(), String(re)).not.toMatch(re);
    for (const re of FORBIDDEN_WORDS) {
      expect(textOf(), String(re)).not.toMatch(re);
      expect(document.title, String(re)).not.toMatch(re);
    }
  });

  it("has no navigation landmark and no nav element", async () => {
    mount();
    await screen.findByText("Atlas");
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(document.querySelector("nav")).toBeNull();
    expect(screen.getByText("Sign out")).toBeInTheDocument();
  });

  it("puts no team name in document.title or an aria-label", async () => {
    mount();
    await screen.findByText("Atlas");
    for (const t of TEAMS.teams) expect(document.title).not.toContain(t.name);
    for (const el of document.querySelectorAll("[aria-label]")) {
      for (const t of TEAMS.teams) expect(el.getAttribute("aria-label")).not.toContain(t.name);
    }
  });

  it("makes exactly one request to the directory endpoint, even under StrictMode, and never to /topics", async () => {
    mount(true);
    await screen.findByText("Atlas");
    const live = fetchMock.mock.calls.filter((c) => !(c[1] as RequestInit).signal?.aborted);
    expect(live).toHaveLength(1);
    for (const c of fetchMock.mock.calls) {
      expect(c[0]).toBe("/api/v1/admin/teams");
      expect(String(c[0])).not.toMatch(/topics/);
    }
  });
});

const LOADING_RE = /Loading teams…/;

describe("empty and loading states", () => {
  it("empty: heading, the exact sentence and sign out, with nothing else matching the forbidden patterns", async () => {
    fetchMock.mockResolvedValue(reply(200, EMPTY));
    mount();
    await screen.findByText(EMPTY_SENTENCE);
    expect(screen.getByRole("heading", { name: "Team directory" })).toBeInTheDocument();
    expect(screen.getByText("Sign out")).toBeInTheDocument();
    const withoutSentence = textOf().replace(EMPTY_SENTENCE, "");
    for (const re of FORBIDDEN_TEXT) expect(withoutSentence, String(re)).not.toMatch(re);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("loading: shows Loading teams… and no team data until the endpoint answers 200", async () => {
    let resolve!: (r: Response) => void;
    fetchMock.mockReturnValue(new Promise<Response>((r) => (resolve = r)));
    mount();
    expect(screen.getByText(LOADING_RE)).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    await act(async () => resolve(reply(200, TEAMS)));
    expect(await screen.findByText("Atlas")).toBeInTheDocument();
    expect(screen.queryByText(LOADING_RE)).not.toBeInTheDocument();
  });
});

describe("failure states", () => {
  it.each([
    ["a 500", () => fetchMock.mockResolvedValue(reply(500, { error: { message: "secret SQL text" } }))],
    ["a network error", () => fetchMock.mockRejectedValue(new TypeError("Failed to fetch"))],
    ["a malformed body", () => fetchMock.mockResolvedValue(reply(200, { teams: [{ teamId: 1 }] }))],
  ])("%s shows the error text and a Try again button that re-requests", async (_l, arrange) => {
    arrange();
    mount();
    await screen.findByText(ERROR_TEXT);
    expect(document.body.textContent).not.toMatch(/secret SQL|Atlas/);
    expect(screen.queryByText(/no-team|join link/i)).not.toBeInTheDocument();

    fetchMock.mockResolvedValue(reply(200, TEAMS));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Atlas")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("Try again is disabled while the retry is in flight", async () => {
    fetchMock.mockResolvedValueOnce(reply(500));
    mount();
    await screen.findByText(ERROR_TEXT);

    let resolve!: (r: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (resolve = r)));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Try again" })).toBeDisabled());
    await act(async () => resolve(reply(500)));
    await waitFor(() => expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled());
  });

  it("no answer in 10 seconds aborts the request and shows the error text", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(
      (_u: string, init: RequestInit) =>
        new Promise((_res, rej) => init.signal?.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")))),
    );
    mount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9_900);
    });
    expect(screen.queryByText(ERROR_TEXT)).not.toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(screen.getByText(ERROR_TEXT)).toBeInTheDocument();
  });

  it("aborts the request on unmount", async () => {
    let signal: AbortSignal | undefined;
    fetchMock.mockImplementation((_u: string, init: RequestInit) => {
      signal = init.signal ?? undefined;
      return new Promise(() => undefined);
    });
    const { unmount } = mount();
    expect(signal?.aborted).toBe(false);
    unmount();
    expect(signal?.aborted).toBe(true);
  });
});

describe("hostile names", () => {
  const hostile: AdminTeamsResponse = {
    teams: [
      { teamId: ID(1), name: "N".repeat(500), memberCount: 1, engineeringManagerCount: 1, deactivated: false },
      { teamId: ID(2), name: "<img src=x onerror=alert(1)>", memberCount: 1, engineeringManagerCount: 1, deactivated: false },
      { teamId: ID(3), name: "Evil\u202Egnirts", memberCount: 1, engineeringManagerCount: 1, deactivated: false },
    ],
  };

  it("wraps a 500-character name, shows markup as literal text with no img element, and strips U+202E for display", async () => {
    fetchMock.mockResolvedValue(reply(200, hostile));
    mount();
    await screen.findByText("<img src=x onerror=alert(1)>");

    expect(document.querySelector("img")).toBeNull();
    expect(textOf()).not.toMatch(/[\u202A-\u202E\u2066-\u2069]/);
    expect(screen.getByText("Evilgnirts")).toBeInTheDocument();
    const long = screen.getByText("N".repeat(500));
    const wrapper = long.closest("span") as HTMLElement;
    expect(wrapper.style.overflowWrap).toBe("anywhere");
  });

  it("stripBidiControls removes exactly the bidi controls and leaves the stored name alone", () => {
    expect(stripBidiControls("a\u202Ab\u202Ec\u2066d\u2069e")).toBe("abcde");
    expect(stripBidiControls("plain – ünïcode")).toBe("plain – ünïcode");
    const stored = hostile.teams[2]!.name;
    stripBidiControls(stored);
    expect(stored).toContain("\u202E");
  });
});

describe("source scan: what the page may import", () => {
  it("the directory page imports no topics, session, trend, vote or action-item route or API module", () => {
    const text = readFileSync(join(process.cwd(), "src/pages/AdminLandingPage.tsx"), "utf8");
    const specs = [...text.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]!);
    expect([...new Set(specs)].sort()).toEqual(
      ["../auth/AuthContext.js", "../components/SignOutButton.js", "@dipstick/shared", "react", "react-router-dom"].sort(),
    );
    for (const spec of specs) expect(spec).not.toMatch(/topic|session|trend|vote|action|em-|join/i);
    // The only endpoint the page names is the directory.
    const urls = [...text.matchAll(/"(\/api\/[^"]*)"/g)].map((m) => m[1]);
    expect(urls).toEqual(["/api/v1/admin/teams"]);
  });
});
