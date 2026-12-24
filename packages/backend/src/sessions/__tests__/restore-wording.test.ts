import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DEFAULT_TOPICS_TEAM_ID } from "../default-topics.js";
import {
  classifyRestoreRows,
  readTemplateRows,
  resolveRestoreWording,
  type RestoreCandidateRow,
  type TemplateWordingRow,
} from "../restore-wording.js";
import {
  firstInvalidTopicField,
  isValidTopicDescription,
  isValidTopicName,
  isValidTopicPrompt,
} from "../topic-field-validation.js";

const T1 = "00000000-0000-4000-8000-0000000000a1";

function team(over: Partial<RestoreCandidateRow> = {}): RestoreCandidateRow {
  return {
    id: "10000000-0000-4000-8000-000000000001",
    name: "Pawns",
    prompt: "How are the pawns?",
    first_session_description: "desc",
    is_default: true,
    template_topic_id: T1,
    ...over,
  };
}
function tpl(over: Partial<TemplateWordingRow> = {}): TemplateWordingRow {
  return { id: T1, name: "Pawns", prompt: "How are the pawns?", first_session_description: "desc", ...over };
}
const one = (row: RestoreCandidateRow, templates: TemplateWordingRow[]) => classifyRestoreRows([row], templates)[0]!;

describe("topic-field-validation (shared with the Add validator)", () => {
  it("applies the Add limits: name 1-100 trimmed, prompt 1-500 trimmed, description <=800, all in code points after trim", () => {
    expect(isValidTopicName("  x ")).toBe(true);
    expect(isValidTopicName("   ")).toBe(false);
    expect(isValidTopicName("x".repeat(100))).toBe(true);
    expect(isValidTopicName("x".repeat(101))).toBe(false);
    expect(isValidTopicName(null)).toBe(false);
    expect(isValidTopicPrompt("p".repeat(500))).toBe(true);
    expect(isValidTopicPrompt("p".repeat(501))).toBe(false);
    expect(isValidTopicDescription(null)).toBe(true);
    expect(isValidTopicDescription("")).toBe(true);
    expect(isValidTopicDescription("d".repeat(800))).toBe(true);
    expect(isValidTopicDescription("d".repeat(801))).toBe(false);
    expect(firstInvalidTopicField({ name: "a", prompt: "", firstSessionDescription: "d".repeat(801) })).toBe("prompt");
    expect(firstInvalidTopicField({ name: "a", prompt: "b", firstSessionDescription: null })).toBeNull();
  });
});

describe("classifyRestoreRows (pure)", () => {
  it("current default: applies the template values", () => {
    const c = one(team(), [tpl({ name: "Delivery", prompt: "P2", first_session_description: "D2" })]);
    expect(c).toMatchObject({
      wordingClass: "current_default",
      appliedName: "Delivery",
      appliedPrompt: "P2",
      appliedDescription: "D2",
      wordingSource: "current_default",
      changedFields: ["name", "prompt", "firstSessionDescription"],
    });
  });

  it("reports each changed field alone, and [] when equal", () => {
    expect(one(team(), [tpl({ name: "X" })]).changedFields).toEqual(["name"]);
    expect(one(team(), [tpl({ prompt: "X" })]).changedFields).toEqual(["prompt"]);
    expect(one(team(), [tpl({ first_session_description: "X" })]).changedFields).toEqual(["firstSessionDescription"]);
    const same = one(team(), [tpl()]);
    expect(same.changedFields).toEqual([]);
    expect(same.wordingSource).toBe("current_default");
  });

  it("a case-only change counts (case-sensitive); trailing whitespace does not (trimmed comparison, #326)", () => {
    expect(one(team({ name: "Pawns" }), [tpl({ name: "pawns" })]).changedFields).toEqual(["name"]);
    expect(one(team({ name: "Pawns" }), [tpl({ name: "Pawns " })]).changedFields).toEqual([]);
  });

  it("#326: padded template name/prompt apply trimmed; trimmed-equal fields are not changed", () => {
    const c = one(team({ name: "Pawns", prompt: "P" }), [tpl({ name: "  Pawns  ", prompt: " P\n" })]);
    expect(c).toMatchObject({ wordingClass: "current_default", appliedName: "Pawns", appliedPrompt: "P", changedFields: [] });
    const d = one(team({ name: "Old", prompt: "P" }), [tpl({ name: "  New  ", prompt: "P" })]);
    expect(d.appliedName).toBe("New");
    expect(d.changedFields).toEqual(["name"]);
  });

  it("#326: an 800-code-point template description restores exactly and is not anomalous", () => {
    const desc = "\u{1F600}".repeat(800);
    const c = one(team(), [tpl({ first_session_description: desc })]);
    expect(c).toMatchObject({ wordingClass: "current_default", wordingSource: "current_default", appliedDescription: desc });
    expect(c.anomaly).toBeUndefined();
  });

  it("#326: a 400-emoji template prompt and 60-emoji name are not anomalous (team limits, code points)", () => {
    const c = one(team(), [tpl({ name: "\u{1F600}".repeat(60), prompt: "\u{1F600}".repeat(400) })]);
    expect(c.wordingClass).toBe("current_default");
  });

  it("#326: a blank-name template row is anomalous: team copy, reason names the field only", () => {
    const c = one(team(), [tpl({ name: "   ", prompt: "SECRET-PROMPT-TEXT" })]);
    expect(c).toMatchObject({ wordingClass: "anomalous", wordingSource: "team_copy" });
    expect(c.anomaly).toEqual({ templateTopicId: T1, reason: "invalid_name" });
    expect(JSON.stringify(c.anomaly)).not.toContain("SECRET");
  });

  it("NULL and empty description are equal; NULL is preserved, not coerced", () => {
    const a = one(team({ first_session_description: null }), [tpl({ first_session_description: "" })]);
    expect(a.changedFields).toEqual([]);
    const b = one(team({ first_session_description: "" }), [tpl({ first_session_description: null })]);
    expect(b.changedFields).toEqual([]);
    expect(b.appliedDescription).toBeNull();
    const c = one(team({ first_session_description: "old" }), [tpl({ first_session_description: null })]);
    expect(c.changedFields).toEqual(["firstSessionDescription"]);
    expect(c.appliedDescription).toBeNull();
  });

  it("retired (not in the active read) and missing both restore the team copy", () => {
    for (const templates of [[], [tpl({ id: "00000000-0000-4000-8000-0000000000ff" })]]) {
      const c = one(team({ name: "Mine", prompt: "mp" }), templates);
      expect(c).toMatchObject({
        wordingClass: "retired_or_missing",
        appliedName: "Mine",
        appliedPrompt: "mp",
        changedFields: [],
        wordingSource: "team_copy",
      });
    }
  });

  it("a link to another real team's topic: the sentinel-scoped read returns nothing, so no foreign text is copied", () => {
    const c = one(team({ template_topic_id: "99999999-0000-4000-8000-000000000001", name: "Mine" }), []);
    expect(c.wordingSource).toBe("team_copy");
    expect(c.appliedName).toBe("Mine");
  });

  it("unlinked default: team copy, no name matching even when a template has the same name", () => {
    const c = one(team({ template_topic_id: null }), [tpl({ name: "Pawns", prompt: "other" })]);
    expect(c).toMatchObject({ wordingClass: "unlinked", wordingSource: "team_copy", changedFields: [], appliedPrompt: "How are the pawns?" });
  });

  it("anomalous template row: team copy with a text-free warning payload", () => {
    const cases: Array<[Partial<TemplateWordingRow>, string]> = [
      [{ name: "   " }, "invalid_name"],
      [{ name: "x".repeat(101) }, "invalid_name"],
      [{ prompt: " " }, "invalid_prompt"],
      [{ prompt: "p".repeat(501) }, "invalid_prompt"],
      [{ first_session_description: "d".repeat(801) }, "invalid_firstSessionDescription"],
    ];
    for (const [over, reason] of cases) {
      const c = one(team({ name: "Mine" }), [tpl(over)]);
      expect(c.wordingClass).toBe("anomalous");
      expect(c.wordingSource).toBe("team_copy");
      expect(c.appliedName).toBe("Mine");
      expect(c.changedFields).toEqual([]);
      expect(c.anomaly).toEqual({ templateTopicId: T1, reason });
      expect(JSON.stringify(c.anomaly)).not.toContain("xxxx");
    }
  });

  it("template description limit is the template-side 800 (code points), not the team Add 500", () => {
    for (const n of [500, 501, 800]) {
      const c = one(team(), [tpl({ first_session_description: "d".repeat(n) })]);
      expect(c.wordingClass).toBe("current_default");
      expect(c.changedFields).toEqual(["firstSessionDescription"]);
      expect(c.appliedDescription).toBe("d".repeat(n));
      expect(c.anomaly).toBeUndefined();
    }
    const over = one(team(), [tpl({ first_session_description: "d".repeat(801) })]);
    expect(over.wordingClass).toBe("anomalous");
    expect(over.anomaly).toEqual({ templateTopicId: T1, reason: "invalid_firstSessionDescription" });
    // code points, not UTF-16 units: 800 astral characters are valid
    expect(one(team(), [tpl({ first_session_description: "\u{1F600}".repeat(800) })]).wordingClass).toBe("current_default");
    expect(one(team(), [tpl({ first_session_description: "\u{1F600}".repeat(801) })]).wordingClass).toBe("anomalous");
    // null is valid
    expect(one(team(), [tpl({ first_session_description: null })]).wordingClass).toBe("current_default");
  });

  it("description boundaries: null/undefined valid, 800 code points valid, 801 not, non-string not", () => {
    expect(isValidTopicDescription(null)).toBe(true);
    expect(isValidTopicDescription(undefined)).toBe(true);
    expect(isValidTopicDescription("d".repeat(800))).toBe(true);
    expect(isValidTopicDescription("d".repeat(801))).toBe(false);
    expect(isValidTopicDescription(5)).toBe(false);
    expect(isValidTopicDescription("😀".repeat(800))).toBe(true);
    expect(isValidTopicDescription("😀".repeat(801))).toBe(false);
  });

  it("custom: no signal source, wordingSource absent, changedFields []", () => {
    const c = one(team({ is_default: false, template_topic_id: null }), [tpl({ name: "Other" })]);
    expect(c.wordingClass).toBe("custom");
    expect(c.wordingSource).toBeUndefined();
    expect("wordingSource" in c).toBe(false);
    expect(c.changedFields).toEqual([]);
    expect(c.appliedName).toBe("Pawns");
  });
});

describe("readTemplateRows", () => {
  it("issues ONE plain explicit-column SELECT bound to the sentinel constant, and nothing for no ids", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [tpl()] });
    expect(await readTemplateRows({ query }, [])).toEqual([]);
    expect(query).not.toHaveBeenCalled();

    const rows = await readTemplateRows({ query }, [T1]);
    expect(rows).toEqual([tpl()]);
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toBe(
      "SELECT id, name, prompt, first_session_description FROM topics WHERE id = ANY($1) AND team_id = $2 AND status = 'active'",
    );
    expect(sql).not.toMatch(/FOR SHARE|FOR UPDATE|advisory|\*|annotation/i);
    expect(params).toEqual([[T1], DEFAULT_TOPICS_TEAM_ID]);
  });

  it("propagates a read error (fail closed)", async () => {
    const query = vi.fn().mockRejectedValue(new Error("boom"));
    await expect(readTemplateRows({ query }, [T1])).rejects.toThrow("boom");
  });
});

describe("resolveRestoreWording", () => {
  it("reads once for all linked rows (distinct ids), classifies, and warns once per anomalous template", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [tpl({ name: " " })] });
    const warn = vi.fn();
    const rows = [team({ id: "a" }), team({ id: "b" }), team({ id: "c", is_default: false, template_topic_id: null })];
    const out = await resolveRestoreWording({ query }, rows, warn);
    expect(query).toHaveBeenCalledTimes(1);
    expect((query.mock.calls[0] as [string, unknown[]])[1][0]).toEqual([T1]);
    expect(out.map((o) => o.wordingClass)).toEqual(["anomalous", "anomalous", "custom"]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith({ templateTopicId: T1, reason: "invalid_name" });
  });

  it("issues no write statement and no template query for custom or unlinked rows only", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    await resolveRestoreWording({ query }, [team({ is_default: false, template_topic_id: null }), team({ template_topic_id: null })]);
    expect(query).not.toHaveBeenCalled();

    const q2 = vi.fn().mockResolvedValue({ rows: [tpl()] });
    await resolveRestoreWording({ query: q2 }, [team()]);
    for (const call of q2.mock.calls) expect(String(call[0])).not.toMatch(/^\s*(UPDATE|INSERT|DELETE)/i);
  });

  it("propagates a template read error", async () => {
    const query = vi.fn().mockRejectedValue(new Error("down"));
    await expect(resolveRestoreWording({ query }, [team()])).rejects.toThrow("down");
  });
});

describe("#326 seed rows are never anomalous (task 2.5)", () => {
  // Parse migration 11's INSERT: each row is (team, name, prompt, vote, order, bool, description).
  const sqlPath = fileURLToPath(new URL("../../../migrations/11_default_topics_correction.sql", import.meta.url));
  const sql = readFileSync(sqlPath, "utf8");
  const insert = sql.slice(sql.indexOf("INSERT INTO topics"), sql.indexOf("-- Down Migration"));
  const rows: { name: string; prompt: string; description: string }[] = [];
  for (const m of insert.matchAll(new RegExp(`\\(\\s*'${DEFAULT_TOPICS_TEAM_ID}',\\s*'((?:[^']|'')*)',\\s*'((?:[^']|'')*)',\\s*'[a-z_]+',\\s*\\d+,\\s*true,\\s*'((?:[^']|'')*)'\\s*\\)`, "g"))) {
    rows.push({ name: m[1]!.replace(/''/g, "'"), prompt: m[2]!.replace(/''/g, "'"), description: m[3]!.replace(/''/g, "'") });
  }

  it("parses all twelve live seed rows and their maxima are 36 / 61 / 262", () => {
    expect(rows).toHaveLength(12);
    expect(Math.max(...rows.map((r) => [...r.name].length))).toBe(36);
    expect(Math.max(...rows.map((r) => [...r.prompt].length))).toBe(61);
    expect(Math.max(...rows.map((r) => [...r.description].length))).toBe(262);
  });

  it("classifyRestoreRows never reports a seed row as anomalous", () => {
    rows.forEach((r, i) => {
      const id = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
      const t = tpl({ id, name: r.name, prompt: r.prompt, first_session_description: r.description });
      const c = one(team({ template_topic_id: id, name: "Renamed", prompt: "Other" }), [t]);
      expect(c.wordingClass, r.name).not.toBe("anomalous");
      expect(c.anomaly, r.name).toBeUndefined();
      expect(c.wordingSource, r.name).toBe("current_default");
    });
  });
});
