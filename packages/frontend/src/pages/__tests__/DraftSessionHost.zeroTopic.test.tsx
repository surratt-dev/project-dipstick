import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import { DraftSessionHost } from "../DraftSessionHost.js";
import type { FacilitatorSessionStateResponse } from "@dipstick/shared";
import { FakeWebSocket } from "../../realtime/__tests__/fake-websocket.js";

// ---------------------------------------------------------------------------
// DraftSessionHost — zero-topic facilitator experience (#319): page copy,
// admin message and Copy control, heading label, and recovery on return.
// ---------------------------------------------------------------------------

const TEAM_ID = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const COPY =
  "This team has no active topics yet, so the room can't open. Your session is saved. Ask an application administrator to assign the team's default topics. The Copy message for an administrator button gives you a message to send.";
const ADMIN_MESSAGE = () =>
  `This team has no active topics, so a session can't open. Please assign the default topics: ${window.location.origin}/team/${TEAM_ID}/topics`;

function state(over: Partial<Omit<FacilitatorSessionStateResponse, "activeTopicCount">> & { activeTopicCount?: number | undefined } = {}): FacilitatorSessionStateResponse {
  return {
    sessionId: "sess-1",
    teamId: TEAM_ID,
    currentSessionState: "draft",
    bannerState: null,
    joinToken: "tok12345",
    activeTopicCount: 0,
    ...over,
  } as FacilitatorSessionStateResponse;
}

type Step = { ok?: boolean; status?: number; body?: unknown } | { reject: true };

function mockFetch(...steps: Step[]) {
  const fn = vi.fn();
  for (const step of steps) {
    if ("reject" in step) fn.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    else
      fn.mockResolvedValueOnce({
        ok: step.ok ?? true,
        status: step.status ?? 200,
        json: () => Promise.resolve(step.body),
      } as unknown as Response);
  }
  fn.mockResolvedValue({ ok: true, status: 200, json: () => Promise.resolve({ participants: [] }) } as unknown as Response);
  global.fetch = fn;
  return fn;
}

function stateCalls(fn: ReturnType<typeof vi.fn>) {
  return fn.mock.calls.filter((c) => String(c[0]).endsWith("/facilitator-state"));
}

function renderHost(teamId = TEAM_ID, routerState?: unknown) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: `/team/${teamId}/session/sess-1`, state: routerState }]}>
      <Routes>
        <Route path="/team/:teamId/session/:sessionId" element={<DraftSessionHost />} />
      </Routes>
    </MemoryRouter>,
  );
}

function setClipboard(writeText: ((t: string) => Promise<void>) | undefined) {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: writeText ? { writeText } : undefined });
}

let now = 1_000_000;
function returnToTab() {
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}
function focusWindow() {
  act(() => {
    window.dispatchEvent(new Event("focus"));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("WebSocket", FakeWebSocket);
  now = 1_000_000;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  setClipboard(undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("heading label", () => {
  it.each([
    ["undefined", undefined, "This team"],
    ["blank", "", "This team"],
    ["whitespace", "   ", "This team"],
    ["script markup as literal text", "<script>alert(1)</script>", "<script>alert(1)</script>"],
    ["bidi and control characters", "A\u202EB\u0007C\u2066D", "ABCD"],
    ["100 characters whole", "x".repeat(100), "x".repeat(100)],
    ["101 characters truncated", "x".repeat(101), "x".repeat(100)],
  ])("draft view: %s", async (_n, hint, expected) => {
    mockFetch({ body: state({ activeTopicCount: 3 }) });
    renderHost(TEAM_ID, hint === undefined ? undefined : { teamName: hint });
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent(expected);
    expect(document.querySelector("script")).toBeNull();
  });

  it("live view uses the same label and never a team id", async () => {
    mockFetch({ body: state({ currentSessionState: "lobby" }) });
    renderHost(TEAM_ID, { teamName: `${"y".repeat(101)}` });
    expect(await screen.findByTestId("live-readiness-view")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("y".repeat(100));
  });

  it("falls back to 'This team', never Team <uuid>", async () => {
    mockFetch({ body: state({ currentSessionState: "lobby" }) });
    renderHost();
    await screen.findByTestId("live-readiness-view");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("This team");
  });
});

describe("zero-topic copy", () => {
  it("shows the exact copy, no Check again, and a disabled Open the room", async () => {
    mockFetch({ body: state() });
    renderHost();
    const block = await screen.findByTestId("zero-topic-block");
    expect(screen.getByTestId("open-the-room-no-topics").textContent).toContain(COPY);
    expect(screen.getByTestId("open-the-room")).toBeDisabled();
    expect(screen.queryByText(/check again/i)).toBeNull();
    for (const term of ["NO_ACTIVE_TOPICS", "snapshot", "assign-defaults", "409", "topic lock", "first_session"]) {
      expect(block.textContent).not.toContain(term);
    }
  });

  it("an absent count shows no zero-topic block and does not disable Open the room", async () => {
    mockFetch({ body: state({ activeTopicCount: undefined }) });
    renderHost();
    await screen.findByTestId("open-the-room");
    expect(screen.queryByTestId("zero-topic-block")).toBeNull();
    expect(screen.getByTestId("open-the-room")).not.toBeDisabled();
  });

  it("scaffold: with a count of 3 the block is absent and the live region is mounted empty", async () => {
    mockFetch({ body: state({ activeTopicCount: 3 }) });
    renderHost();
    await screen.findByTestId("open-the-room");
    expect(screen.queryByTestId("zero-topic-block")).toBeNull();
    expect(screen.getByTestId("open-the-room-live-region")).toBeEmptyDOMElement();
    expect(screen.getByTestId("open-the-room-live-region")).toHaveAttribute("aria-live", "polite");
    expect(screen.queryByText("Ready to open the room")).toBeNull();
  });

  it("the status element is mounted empty with role=status", async () => {
    mockFetch({ body: state() });
    renderHost();
    expect(await screen.findByTestId("admin-message-status")).toBeEmptyDOMElement();
    expect(screen.getByRole("status")).toBe(screen.getByTestId("admin-message-status"));
  });
});

describe("admin message and Copy control", () => {
  it("shows the message as text; clicking copies exactly it; status replaced per click", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard(writeText);
    mockFetch({ body: state() });
    renderHost();
    expect((await screen.findByTestId("admin-message")).textContent).toBe(ADMIN_MESSAGE());
    expect(writeText).not.toHaveBeenCalled();
    expect(screen.getByTestId("admin-message-status")).toBeEmptyDOMElement();

    await userEvent.click(screen.getByRole("button", { name: "Copy message for an administrator" }));
    expect(writeText).toHaveBeenCalledWith(ADMIN_MESSAGE());
    await waitFor(() => expect(screen.getByTestId("admin-message-status")).toHaveTextContent("Message copied"));
  });

  it("is operable by keyboard (Tab then Enter and Space)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard(writeText);
    mockFetch({ body: state() });
    renderHost();
    const button = await screen.findByTestId("admin-message-copy-button");
    // Tab past the join-link copy button and Topic Management link.
    for (let i = 0; i < 5 && document.activeElement !== button; i += 1) await userEvent.tab();
    expect(button).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard(" ");
    expect(writeText).toHaveBeenCalledTimes(2);
  });

  it("a rejected clipboard write keeps the message visible and says so", async () => {
    setClipboard(() => Promise.reject(new Error("denied")));
    mockFetch({ body: state() });
    renderHost();
    await userEvent.click(await screen.findByTestId("admin-message-copy-button"));
    await waitFor(() =>
      expect(screen.getByTestId("admin-message-status")).toHaveTextContent("Couldn't copy. Select the message above."),
    );
    expect(screen.getByTestId("admin-message-status")).not.toHaveTextContent("Message copied");
    expect(screen.getByTestId("admin-message")).toBeInTheDocument();
  });

  it("an unavailable clipboard API shows the same fallback status", async () => {
    mockFetch({ body: state() });
    renderHost();
    await userEvent.click(await screen.findByTestId("admin-message-copy-button"));
    await waitFor(() =>
      expect(screen.getByTestId("admin-message-status")).toHaveTextContent("Couldn't copy. Select the message above."),
    );
  });

  it("the status clears after 8 s", async () => {
    setClipboard(vi.fn().mockResolvedValue(undefined));
    mockFetch({ body: state() });
    renderHost();
    const button = await screen.findByTestId("admin-message-copy-button");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(button);
      await waitFor(() => expect(screen.getByTestId("admin-message-status")).toHaveTextContent("Message copied"));
      act(() => {
        vi.advanceTimersByTime(8100);
      });
      expect(screen.getByTestId("admin-message-status")).toBeEmptyDOMElement();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a hostile route param hides the message and control", async () => {
    mockFetch({ body: state() });
    renderHost("abc..x");
    await screen.findByTestId("zero-topic-block");
    expect(screen.queryByTestId("admin-message")).toBeNull();
    expect(screen.queryByTestId("admin-message-copy-button")).toBeNull();
  });

  it("works after a reload (no router state)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard(writeText);
    mockFetch({ body: state() });
    renderHost(TEAM_ID, undefined);
    await userEvent.click(await screen.findByTestId("admin-message-copy-button"));
    expect(writeText).toHaveBeenCalledWith(ADMIN_MESSAGE());
  });
});

describe("recovery on return", () => {
  it("a 0 to 1 refetch hides the block, enables Open the room, announces, makes one request, and moves focus", async () => {
    const fetchMock = mockFetch({ body: state() }, { body: state({ activeTopicCount: 1 }) });
    renderHost();
    const copyButton = await screen.findByTestId("admin-message-copy-button");
    copyButton.focus();
    expect(copyButton).toHaveFocus();

    returnToTab();
    focusWindow(); // same instant: coalesced
    await waitFor(() => expect(screen.queryByTestId("zero-topic-block")).toBeNull());
    expect(stateCalls(fetchMock)).toHaveLength(2);
    expect(screen.getByTestId("open-the-room")).not.toBeDisabled();
    expect(screen.getByTestId("open-the-room-live-region")).toHaveTextContent("Ready to open the room");
    expect(screen.getByTestId("open-the-room")).toHaveFocus();
  });

  it("does not move focus when focus was elsewhere", async () => {
    mockFetch({ body: state() }, { body: state({ activeTopicCount: 2 }) });
    renderHost();
    await screen.findByTestId("zero-topic-block");
    (document.activeElement as HTMLElement | null)?.blur();
    returnToTab();
    await waitFor(() => expect(screen.queryByTestId("zero-topic-block")).toBeNull());
    expect(screen.getByTestId("open-the-room")).not.toHaveFocus();
  });

  it("visibilitychange to hidden makes no request", async () => {
    const fetchMock = mockFetch({ body: state() });
    renderHost();
    await screen.findByTestId("zero-topic-block");
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(stateCalls(fetchMock)).toHaveLength(1);
  });

  it("no request without events, and none when the count is 3", async () => {
    const fetchMock = mockFetch({ body: state({ activeTopicCount: 3 }) });
    renderHost();
    await screen.findByTestId("open-the-room");
    returnToTab();
    focusWindow();
    expect(stateCalls(fetchMock)).toHaveLength(1);
  });

  it("throttle: none within 1000 ms, one after", async () => {
    const fetchMock = mockFetch({ body: state() }, { body: state() }, { body: state() });
    renderHost();
    await screen.findByTestId("zero-topic-block");
    returnToTab();
    await waitFor(() => expect(stateCalls(fetchMock)).toHaveLength(2));
    now += 500;
    returnToTab();
    expect(stateCalls(fetchMock)).toHaveLength(2);
    now += 600;
    returnToTab();
    await waitFor(() => expect(stateCalls(fetchMock)).toHaveLength(3));
  });

  it("a return event during an in-flight request makes none", async () => {
    let resolve!: (v: Response) => void;
    const fetchMock = mockFetch({ body: state() });
    renderHost();
    await screen.findByTestId("zero-topic-block");
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (resolve = r)));
    returnToTab();
    now += 5000;
    returnToTab();
    expect(stateCalls(fetchMock)).toHaveLength(2);
    await act(async () => {
      resolve({ ok: true, status: 200, json: () => Promise.resolve(state()) } as unknown as Response);
    });
  });

  it.each([
    ["network error", { reject: true } as Step],
    ["5xx", { ok: false, status: 503, body: {} } as Step],
    ["zero", { body: state() } as Step],
    ["absent count", { body: state({ activeTopicCount: undefined }) } as Step],
  ])("%s is silent", async (_n, step) => {
    const fetchMock = mockFetch({ body: state() }, step);
    renderHost();
    await screen.findByTestId("zero-topic-block");
    const before = document.body.innerHTML;
    returnToTab();
    await waitFor(() => expect(stateCalls(fetchMock)).toHaveLength(2));
    await act(async () => {});
    expect(document.body.innerHTML).toBe(before);
  });

  it.each([403, 404])("%i shows the load-error view", async (status) => {
    mockFetch({ body: state() }, { ok: false, status, body: { error: { message: "Gone for you" } } });
    renderHost();
    await screen.findByTestId("zero-topic-block");
    returnToTab();
    expect(await screen.findByTestId("draft-session-host-error")).toHaveTextContent("Gone for you");
  });

  it("a not-draft result swaps in the live view", async () => {
    mockFetch({ body: state() }, { body: state({ currentSessionState: "lobby", activeTopicCount: undefined }) });
    renderHost();
    await screen.findByTestId("zero-topic-block");
    returnToTab();
    expect(await screen.findByTestId("live-readiness-view")).toBeInTheDocument();
  });

  it("expired takes the reauth path with no extra line", async () => {
    mockFetch({ body: state() }, { ok: false, status: 401, body: { error: { category: "session_expired", message: "expired" } } });
    renderHost();
    await screen.findByTestId("zero-topic-block");
    returnToTab();
    await waitFor(() => expect(screen.queryByTestId("zero-topic-block")).toBeNull());
    expect(screen.queryByTestId("draft-session-host-error")).toBeNull();
  });

  it("listeners are removed on unmount and on recovery", async () => {
    const fetchMock = mockFetch({ body: state() }, { body: state({ activeTopicCount: 1 }) });
    const { unmount } = renderHost();
    await screen.findByTestId("zero-topic-block");
    returnToTab();
    await waitFor(() => expect(screen.queryByTestId("zero-topic-block")).toBeNull());
    now += 5000;
    returnToTab();
    focusWindow();
    expect(stateCalls(fetchMock)).toHaveLength(2);
    unmount();
    now += 5000;
    returnToTab();
    expect(stateCalls(fetchMock)).toHaveLength(2);
  });

  it("no 'Ready to open the room' on initial load with count 3 (live region empty)", async () => {
    mockFetch({ body: state({ activeTopicCount: 3 }) });
    renderHost();
    await screen.findByTestId("open-the-room");
    expect(screen.getByTestId("open-the-room-live-region")).toBeEmptyDOMElement();
  });

  it("recover, then a 409 whose refetch is 0 shows the block again with an empty live region", async () => {
    mockFetch(
      { body: state() },
      { body: state({ activeTopicCount: 1 }) }, // return refetch
      { body: state({ activeTopicCount: 1 }) }, // confirm refetch
      { ok: false, status: 409, body: { error: { code: "NO_ACTIVE_TOPICS", message: "none" } } },
      { body: state() }, // 409 refetch
    );
    renderHost();
    await screen.findByTestId("zero-topic-block");
    returnToTab();
    await waitFor(() => expect(screen.getByTestId("open-the-room")).not.toBeDisabled());
    await userEvent.click(screen.getByTestId("open-the-room"));
    await userEvent.click(await screen.findByTestId("open-the-room-confirm-yes"));
    expect(await screen.findByTestId("zero-topic-block")).toBeInTheDocument();
    expect(screen.getByTestId("open-the-room-live-region")).toBeEmptyDOMElement();
    expect(screen.queryByTestId("advance-error")).toBeNull();
    expect(screen.getByTestId("open-the-room")).toBeDisabled();
  });

  it("a second recovery (recover, 409 re-zero, recover) moves focus and announces again", async () => {
    const fetchMock = mockFetch(
      { body: state() },
      { body: state({ activeTopicCount: 1 }) }, // first return refetch
      { body: state({ activeTopicCount: 1 }) }, // confirm refetch
      { ok: false, status: 409, body: { error: { code: "NO_ACTIVE_TOPICS", message: "none" } } },
      { body: state() }, // 409 refetch: zero again
      { body: state({ activeTopicCount: 2 }) }, // second return refetch
    );
    renderHost();
    await screen.findByTestId("zero-topic-block");
    returnToTab();
    await waitFor(() => expect(screen.getByTestId("open-the-room")).not.toBeDisabled());
    await userEvent.click(screen.getByTestId("open-the-room"));
    await userEvent.click(await screen.findByTestId("open-the-room-confirm-yes"));
    const copyButton = await screen.findByTestId("admin-message-copy-button");
    expect(screen.getByTestId("open-the-room-live-region")).toBeEmptyDOMElement();
    copyButton.focus();
    expect(copyButton).toHaveFocus();

    now += 5000;
    returnToTab();
    await waitFor(() => expect(screen.queryByTestId("zero-topic-block")).toBeNull());
    expect(stateCalls(fetchMock)).toHaveLength(5);
    expect(screen.getByTestId("open-the-room-live-region")).toHaveTextContent("Ready to open the room");
    expect(screen.getByTestId("open-the-room")).toHaveFocus();
  });

  it("listeners are removed on reauth and no request follows", async () => {
    const fetchMock = mockFetch(
      { body: state() },
      { ok: false, status: 401, body: { error: { category: "session_expired", message: "expired" } } },
    );
    renderHost();
    await screen.findByTestId("zero-topic-block");
    returnToTab();
    await waitFor(() => expect(screen.queryByTestId("zero-topic-block")).toBeNull());
    const before = fetchMock.mock.calls.length;
    expect(stateCalls(fetchMock)).toHaveLength(2);
    now += 5000;
    returnToTab();
    focusWindow();
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchMock.mock.calls.length).toBe(before);
  });

  it("409 plus a failed refetch shows the inline error", async () => {
    mockFetch(
      { body: state() },
      { body: state({ activeTopicCount: 1 }) },
      { body: state({ activeTopicCount: 1 }) },
      { ok: false, status: 409, body: { error: { code: "NO_ACTIVE_TOPICS", message: "Server says none" } } },
      { reject: true },
    );
    renderHost();
    await screen.findByTestId("zero-topic-block");
    returnToTab();
    await waitFor(() => expect(screen.getByTestId("open-the-room")).not.toBeDisabled());
    await userEvent.click(screen.getByTestId("open-the-room"));
    await userEvent.click(await screen.findByTestId("open-the-room-confirm-yes"));
    expect(await screen.findByTestId("advance-error")).toHaveTextContent("Server says none");
  });
});
