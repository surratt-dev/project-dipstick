import { describe, it, expect } from "vitest";
import { restoreRenamedNameActiveMessage } from "../index.js";

// #310 D6: the REST API Contract's 409 template, pinned in one place.
describe("restoreRenamedNameActiveMessage", () => {
  it("matches the contract template exactly", () => {
    expect(restoreRenamedNameActiveMessage("Delivery", "Pawns")).toBe(
      '"Delivery" (restoring "Pawns") is already in use by an active topic. Archive that topic first, or leave this one archived.',
    );
  });
});
