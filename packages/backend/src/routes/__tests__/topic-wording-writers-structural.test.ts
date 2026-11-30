import { describe, it, expect } from "vitest";
import ts from "typescript";
import { productionSources } from "./helpers/backend-sources.js";
import { enclosingFunction, literalText } from "./helpers/template-writer-scanner.js";

// ---------------------------------------------------------------------------
// Assumption A1 guard -- restore-default-topics-current-template (#310) D1/D8
// and tasks 2.4.
//
// Restore OVERWRITES a team copy's name, prompt and first-session description
// with the template's. That is only correct while no team-side edit of those
// fields exists (A1). This test makes A1 structural: it fails when a
// production `UPDATE topics` that SETs name, prompt or first_session_description
// appears in any function other than the two restores and the #216 template
// writer. A new function that edits those fields (a team-side rename or
// reword) is a red build until a reviewer has revisited A1.
//
// Reuses the #216 scanner's literal extraction and enclosing-function labels;
// no new scanner. Pure functions are exported-by-shape below so the negative
// fixtures prove the guard can fail.
// ---------------------------------------------------------------------------

const WORDING_COLUMNS = /(?:^|[\s,])(name|prompt|first_session_description)\s*=(?!=)/i;
const UPDATE_TOPICS = /\bUPDATE\s+(?:ONLY\s+)?(?:(?:"public"|public)\s*\.\s*)?(?:"topics"|topics(?![A-Za-z0-9_]))/i;

/** True when the SQL is an UPDATE of topics whose SET clause assigns a wording column. */
export function setsWordingColumn(sql: string): boolean {
  const m = UPDATE_TOPICS.exec(sql);
  if (!m) return false;
  const afterUpdate = sql.slice(m.index + m[0].length);
  const set = /\bSET\b([\s\S]*)$/i.exec(afterUpdate);
  if (!set) return false;
  const setClause = (set[1] as string).split(/\bWHERE\b/i)[0] as string;
  return WORDING_COLUMNS.test(setClause);
}

export function wordingWriters(file: string, text: string): string[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const out = new Set<string>();
  const visit = (node: ts.Node): void => {
    const lit = literalText(node);
    if (lit !== null && /UPDATE/i.test(lit) && setsWordingColumn(lit)) out.add(`${file}#${enclosingFunction(node)}`);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return [...out];
}

/** file#function -> justification. */
const ALLOWLIST: Record<string, string> = {
  "routes/topics.ts#route POST /api/v1/teams/:teamId/topics/:topicId/restore":
    "TOPIC-005 restore: applies the template's wording to the archived team copy (#310)",
  "routes/topics.ts#route POST /api/v1/teams/:teamId/topics/restore-defaults":
    "bulk restore: applies the template's wording to every restored team copy (#310)",
  "sessions/default-topic-maintenance.ts#opEdit": "the #216 template writer: edits a template default's wording",
};

describe("A1: only restore and the #216 writer may set a topic's name, prompt or description (#310 2.4)", () => {
  const found = productionSources().flatMap((f) => wordingWriters(f.rel, f.text));

  it("the scan is not vacuous: it sees both restores and the template writer", () => {
    for (const key of Object.keys(ALLOWLIST)) expect(found, key).toContain(key);
  });

  it("no other function UPDATEs topics SETting name, prompt or first_session_description", () => {
    const unlisted = found.filter((k) => !(k in ALLOWLIST));
    expect(
      unlisted,
      "a new wording writer breaks assumption A1 (restore overwrites team copies); revisit it before allowlisting",
    ).toEqual([]);
  });

  it("the allowlist has no stale entry", () => {
    expect(Object.keys(ALLOWLIST).filter((k) => !found.includes(k))).toEqual([]);
  });

  it("the section 1 helper module (restore-wording.ts) is not flagged (D8c): it writes nothing", () => {
    expect(found.filter((k) => k.startsWith("sessions/restore-wording.ts"))).toEqual([]);
  });
});

describe("the guard can fail", () => {
  const w = (sql: string) => wordingWriters("x.ts", `export async function teamRename(c) { await c.query(${sql}, []); }`);

  it.each([
    ["name", "`UPDATE topics SET name = $1 WHERE id = $2`"],
    ["prompt", "`UPDATE topics SET prompt = $1, updated_at = now() WHERE id = $2`"],
    ["description", "`UPDATE topics SET first_session_description = $1 WHERE id = $2`"],
    ["name from unnest", "`UPDATE topics SET name = v.name FROM unnest($1::text[]) AS v(name) WHERE topics.id = $2`"],
    ["qualified table", "`UPDATE public.topics SET status = 'active', name = $1`"],
  ])("flags a new writer setting %s", (_label, sql) => {
    expect(w(sql)).toEqual(["x.ts#teamRename"]);
  });

  it.each([
    ["status only", "`UPDATE topics SET status = 'archived' WHERE name = $1`"],
    ["the annotation", "`UPDATE topics SET team_annotation = $1 WHERE name = $2`"],
    ["a different table", "`UPDATE session_topics SET name = $1`"],
    ["a column that merely contains the word", "`UPDATE topics SET topic_name = $1 WHERE id = $2`"],
    ["a SELECT", "`SELECT name FROM topics WHERE name = $1`"],
  ])("does not flag %s", (_label, sql) => {
    expect(w(sql)).toEqual([]);
  });
});

// #310 6.2: the restore signal fields are confined to the restore code, so no
// session view payload (or any other response) can carry them.
describe("changedFields / wordingSource stay out of session and realtime payloads (#310 6.2)", () => {
  it("wordingSource appears only in the restore route and its helper", () => {
    const mentions = productionSources()
      .filter((f) => /\bwordingSource\b/.test(f.text))
      .map((f) => f.rel)
      .sort();
    expect(mentions).toEqual(["routes/topics.ts", "sessions/restore-wording.ts"]);
  });

  it("changedFields appears in no session, snapshot or realtime source", () => {
    const sessionish = productionSources().filter(
      (f) =>
        f.rel.startsWith("realtime/") ||
        f.rel === "routes/sessions.ts" ||
        f.rel === "routes/facilitator-sessions.ts" ||
        f.rel === "sessions/session-topic-snapshot.ts",
    );
    expect(sessionish.length).toBeGreaterThan(0);
    expect(sessionish.filter((f) => /\bchangedFields\b|\bchanged_fields\b/.test(f.text)).map((f) => f.rel)).toEqual([]);
  });
});
