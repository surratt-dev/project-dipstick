import { describe, it, expect } from "vitest";
import { TEAM_TOPIC_LIMITS, TEMPLATE_TOPIC_LIMITS, codePointLength, exceedsLimit } from "../index.js";
import type { TopicTextLimits } from "../index.js";

const FIELDS = ["name", "prompt", "description"] as const;

function invariantHolds(template: TopicTextLimits, team: TopicTextLimits): boolean {
  return FIELDS.every((f) => template[f] <= team[f]);
}

describe("topic limit constants", () => {
  it("pins the values", () => {
    expect(TEAM_TOPIC_LIMITS).toEqual({ name: 100, prompt: 500, description: 800 });
    expect(TEMPLATE_TOPIC_LIMITS).toEqual({ name: 60, prompt: 400, description: 800 });
  });

  it("AC-1: template max <= team max for every field", () => {
    for (const f of FIELDS) expect(TEMPLATE_TOPIC_LIMITS[f]).toBeLessThanOrEqual(TEAM_TOPIC_LIMITS[f]);
    expect(invariantHolds(TEMPLATE_TOPIC_LIMITS, TEAM_TOPIC_LIMITS)).toBe(true);
  });

  it("the invariant check fails when a template max is raised past its team max (not vacuous)", () => {
    const raised = { ...TEMPLATE_TOPIC_LIMITS, description: TEAM_TOPIC_LIMITS.description + 1 };
    expect(invariantHolds(raised, TEAM_TOPIC_LIMITS)).toBe(false);
  });
});

describe("codePointLength", () => {
  it("counts an astral character as 1", () => expect(codePointLength("😀")).toBe(1));
  it("counts a ZWJ sequence as its code points", () => expect(codePointLength("👨‍👩‍👧")).toBe(5));
  it("counts each lone surrogate as 1", () => {
    expect(codePointLength("\uD800")).toBe(1);
    expect(codePointLength("\uDC00")).toBe(1);
    expect(codePointLength("\uD800a\uDC00")).toBe(3);
  });
});

describe("exceedsLimit", () => {
  it("trims before counting", () => {
    expect(exceedsLimit("a".repeat(5) + "   ", 5)).toBe(false);
    expect(exceedsLimit("   " + "a".repeat(6), 5)).toBe(true);
  });
  it("accepts a 2x-unit all-astral value at the limit", () => {
    expect(exceedsLimit("😀".repeat(5), 5)).toBe(false);
    expect(exceedsLimit("😀".repeat(6), 5)).toBe(true);
  });
  it("rejects a trimmed value of 2x+1 units without counting", () => {
    const v = "a".repeat(11);
    // 11 > 2*5: rejected by the length pre-check; codePointLength must not be needed.
    expect(exceedsLimit(v, 5)).toBe(true);
  });
  it("a lone surrogate counts 1 toward the limit", () => {
    expect(exceedsLimit("\uD800".repeat(5), 5)).toBe(false);
    expect(exceedsLimit("\uD800".repeat(6), 5)).toBe(true);
  });
});
