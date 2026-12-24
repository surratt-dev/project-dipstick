import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, waitFor, fireEvent, within } from "@testing-library/react";
import { restoreRenamedNameActiveMessage } from "@dipstick/shared";
import {
  activeTopic,
  archivedTopic,
  installFetch,
  makeTopics,
  mockFetchResponse,
  nameActiveConflict,
  renderPage,
} from "./topicManagementTestUtils.js";
import {
  RESTORE_CURRENT_WORDING_LINE,
  RESTORE_TEAM_COPY_LINE,
  restoreWordingLine,
} from "../bulkRestoreCopy.js";
import { restoreRenamedConflictMessage } from "../addCustomTopic.js";

// ---------------------------------------------------------------------------
// restore-default-topics-current-template (#310) tasks 5.1-5.4: the screen
// feeds the planner each archived default's appliedName, owns the renamed 409
// text, and shows the provisional wording line beside a restored topic.
// ---------------------------------------------------------------------------

vi.mock("../../auth/AuthContext.js", () => ({
  useAuth: vi.fn().mockReturnValue({
    session: {
      user: { id: "facilitator-1", displayName: "Marcus", email: "marcus@test.com" },
      teamMemberships: [],
      sessionCreatedAt: "",
      expiresAt: "",
    },
    loading: false,
    refreshSession: vi.fn(),
  }),
}));

const TRIGGER = "bulk-restore-defaults-trigger";
const restoredBody = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  topicId: id,
  name,
  status: "active",
  displayOrder: 2,
  restoredAt: "2026-10-01T00:00:00.000Z",
  changedFields: [],
  ...over,
});

beforeEach(() => vi.clearAllMocks());

describe("the copy constants (provisional, one artifact for sign-off)", () => {
  it("match the screen spec text exactly", () => {
    expect(RESTORE_CURRENT_WORDING_LINE).toBe("Restored with the current default wording.");
    expect(RESTORE_TEAM_COPY_LINE).toBe("Restored your team's copy; it is not part of the current default set.");
  });

  it("restoreWordingLine: wording line, team-copy line, or nothing", () => {
    expect(restoreWordingLine({ changedFields: ["prompt"], wordingSource: "current_default" })).toBe(RESTORE_CURRENT_WORDING_LINE);
    expect(restoreWordingLine({ changedFields: [], wordingSource: "team_copy" })).toBe(RESTORE_TEAM_COPY_LINE);
    expect(restoreWordingLine({ changedFields: [], wordingSource: "current_default" })).toBeNull();
    expect(restoreWordingLine({ changedFields: [] })).toBeNull();
  });
});

describe("5.2 the renamed 409 text", () => {
  it("embeds the shared contract sentence (parity), naming the clicked and applied names", () => {
    const text = restoreRenamedConflictMessage("Pawns", "Delivery");
    expect(text).toBe(`Not restored. ${restoreRenamedNameActiveMessage("Delivery", "Pawns")}`);
    expect(text).toContain('"Delivery" (restoring "Pawns") is already in use by an active topic.');
  });

  it("is shown at the row when the applied name differs from the clicked name; the unchanged text otherwise", async () => {
    installFetch({
      gets: [
        mockFetchResponse(
          makeTopics({
            active: [activeTopic("a1", "delivery", { displayOrder: 1, isDefault: false })],
            archived: [archivedTopic("old", "Pawns", { appliedName: "Delivery" })],
          }),
        ),
      ],
      restores: [nameActiveConflict("delivery", "a1")],
    });
    await renderPage();
    fireEvent.click(screen.getByTestId("toggle-archived-topics"));
    fireEvent.click(await screen.findByTestId("restore-topic-old"));
    // The confirm dialog names the APPLIED name.
    expect(screen.getByTestId("restore-topic-dialog-heading")).toHaveTextContent("Restore “Delivery”");
    fireEvent.click(screen.getByTestId("confirm-restore-old"));
    expect(await screen.findByTestId("restore-error-old")).toHaveTextContent(restoreRenamedConflictMessage("Pawns", "Delivery"));
  });
});

describe("5.1 bulk preview uses applied names", () => {
  it("previews a renamed default whose template name collides as skipped, with no false 'list changed' line", async () => {
    const before = makeTopics({
      active: [activeTopic("a1", "Delivery", { displayOrder: 1, isDefault: false })],
      archived: [
        archivedTopic("d-1", "Pawns", { appliedName: "Delivery", displayOrder: 1 }),
        archivedTopic("d-2", "Pipeline", { displayOrder: 2 }),
      ],
    });
    installFetch({
      gets: [mockFetchResponse(before), mockFetchResponse(before)],
      bulkRestores: [
        mockFetchResponse({
          restored: [{ topicId: "d-2", name: "Pipeline", displayOrder: 2, changedFields: [], wordingSource: "team_copy" }],
          skipped: [{ topicId: "d-1", name: "Delivery", reason: "NAME_ACTIVE" }],
        }),
      ],
    });
    await renderPage();
    fireEvent.click(screen.getByTestId(TRIGGER));
    expect(screen.getByTestId("bulk-restore-count")).toHaveTextContent("1 topic will be added");
    expect(screen.getByTestId("bulk-restore-skipped")).toHaveTextContent("Delivery: an active topic with this name already exists");
    fireEvent.click(screen.getByTestId("bulk-restore-confirm"));
    await waitFor(() => expect(screen.getByTestId("bulk-restore-result-line")).toHaveTextContent("Restored 1 topic."));
    expect(screen.getByTestId("bulk-restore-result-line").textContent).not.toContain("list changed");
  });

  it("the control is hidden when the only archived default would collide on its applied name", async () => {
    installFetch({
      gets: [
        mockFetchResponse(
          makeTopics({
            active: [activeTopic("a1", "delivery ", { displayOrder: 1, isDefault: false })],
            archived: [archivedTopic("d-1", "Pawns", { appliedName: "Delivery" })],
          }),
        ),
      ],
    });
    await renderPage();
    expect(screen.queryByTestId(TRIGGER)).not.toBeInTheDocument();
  });
});

describe("5.3 single-restore wording line", () => {
  const archivedList = (over = {}) =>
    makeTopics({
      active: [activeTopic("a1", "Other", { displayOrder: 1, isDefault: false })],
      archived: [archivedTopic("old", "Pawns", { appliedName: "Delivery", ...over })],
    });
  const afterList = () =>
    makeTopics({
      active: [
        activeTopic("a1", "Other", { displayOrder: 1, isDefault: false }),
        activeTopic("old", "Delivery", { displayOrder: 2 }),
      ],
      archived: [],
    });

  async function restoreOld() {
    await renderPage();
    fireEvent.click(screen.getByTestId("toggle-archived-topics"));
    fireEvent.click(await screen.findByTestId("restore-topic-old"));
    fireEvent.click(screen.getByTestId("confirm-restore-old"));
  }

  it("shows the wording line (role=status) beside the restored topic, and it survives the restore's own refetch", async () => {
    installFetch({
      gets: [mockFetchResponse(archivedList()), mockFetchResponse(afterList())],
      restores: [mockFetchResponse(restoredBody("old", "Delivery", { changedFields: ["name"], wordingSource: "current_default" }))],
    });
    await restoreOld();
    const line = await screen.findByTestId("restore-wording-line-old");
    expect(line).toHaveTextContent("Restored with the current default wording.");
    expect(line).toHaveAttribute("role", "status");
    expect(within(screen.getByTestId("topic-row-old")).getByTestId("restore-wording-line-old")).toBe(line);
    expect(screen.getByTestId("topic-row-old")).toHaveTextContent("Delivery");
  });

  it("shows the team-copy line for a team_copy restore", async () => {
    installFetch({
      gets: [mockFetchResponse(archivedList()), mockFetchResponse(afterList())],
      restores: [mockFetchResponse(restoredBody("old", "Pawns", { changedFields: [], wordingSource: "team_copy" }))],
    });
    await restoreOld();
    expect(await screen.findByTestId("restore-wording-line-old")).toHaveTextContent(
      "Restored your team's copy; it is not part of the current default set.",
    );
  });

  it("shows nothing when changedFields is empty and the source is current_default (or absent)", async () => {
    installFetch({
      gets: [mockFetchResponse(archivedList()), mockFetchResponse(afterList())],
      restores: [mockFetchResponse(restoredBody("old", "Delivery", { changedFields: [], wordingSource: "current_default" }))],
    });
    await restoreOld();
    await waitFor(() => expect(screen.getByTestId("topic-row-old")).toBeInTheDocument());
    expect(screen.queryByTestId("restore-wording-line-old")).not.toBeInTheDocument();
  });

  it("clears on the next write action (a move), not before", async () => {
    installFetch({
      gets: [mockFetchResponse(archivedList()), mockFetchResponse(afterList())],
      restores: [mockFetchResponse(restoredBody("old", "Delivery", { changedFields: ["prompt"], wordingSource: "current_default" }))],
    });
    await restoreOld();
    await screen.findByTestId("restore-wording-line-old");
    fireEvent.click(screen.getByTestId("move-up-old"));
    expect(screen.queryByTestId("restore-wording-line-old")).not.toBeInTheDocument();
  });
});

describe("5.4 bulk lines", () => {
  it("a line per applicable row, keyed by topic id, naming the applied name; no aggregate banner", async () => {
    const custom = activeTopic("custom-1", "Custom A", { displayOrder: 1, isDefault: false });
    const before = makeTopics({
      active: [custom],
      archived: [
        archivedTopic("d-1", "Pawns", { appliedName: "Delivery", displayOrder: 1 }),
        archivedTopic("d-2", "Retired", { displayOrder: 2 }),
        archivedTopic("d-3", "Same", { displayOrder: 3 }),
      ],
    });
    const after = makeTopics({
      active: [
        custom,
        activeTopic("d-1", "Delivery", { displayOrder: 2 }),
        activeTopic("d-2", "Retired", { displayOrder: 3 }),
        activeTopic("d-3", "Same", { displayOrder: 4 }),
      ],
      archived: [],
    });
    installFetch({
      gets: [mockFetchResponse(before), mockFetchResponse(after)],
      bulkRestores: [
        mockFetchResponse({
          restored: [
            { topicId: "d-1", name: "Delivery", displayOrder: 1, changedFields: ["name", "prompt"], wordingSource: "current_default" },
            { topicId: "d-2", name: "Retired", displayOrder: 2, changedFields: [], wordingSource: "team_copy" },
            { topicId: "d-3", name: "Same", displayOrder: 3, changedFields: [], wordingSource: "current_default" },
          ],
          skipped: [],
        }),
      ],
    });
    await renderPage();
    fireEvent.click(screen.getByTestId(TRIGGER));
    fireEvent.click(screen.getByTestId("bulk-restore-confirm"));

    const l1 = await screen.findByTestId("restore-wording-line-d-1");
    expect(l1).toHaveTextContent("Delivery: Restored with the current default wording.");
    expect(within(screen.getByTestId("topic-row-d-1")).getByTestId("restore-wording-line-d-1")).toBe(l1);
    expect(screen.getByTestId("restore-wording-line-d-2")).toHaveTextContent(
      "Retired: Restored your team's copy; it is not part of the current default set.",
    );
    expect(screen.queryByTestId("restore-wording-line-d-3")).not.toBeInTheDocument();
    expect(document.querySelectorAll('[data-testid^="restore-wording-line-"]')).toHaveLength(2);
    // No modal, no persistent marker: the result line stays the existing one.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId("bulk-restore-result-line")).toHaveTextContent("Restored 3 topics.");
  });
});
