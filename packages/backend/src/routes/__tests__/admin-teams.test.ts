import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import Fastify, { type FastifyInstance } from "fastify";
import type { AdminTeamSummary } from "@dipstick/shared";

// ---------------------------------------------------------------------------
// admin-landing-team-directory (#202) tasks 2.7 to 2.9 as a unit test: no database or Redis.
// The role read, the list query, the audit insert, the timing floor and the denial seam are
// mocked; the route's own behaviour is real (check order, the five-key serializer, the fail-closed
// success audit, the generic 500). The same behaviour against real Postgres is in
// admin-teams-integration.test.ts.
// ---------------------------------------------------------------------------

const m = vi.hoisted(() => ({ query: vi.fn(), denial: vi.fn(), floor: vi.fn(), emit: vi.fn() }));

vi.mock("../../db.js", () => ({ db: { query: (...a: unknown[]) => m.query(...a) } }));
vi.mock("../../config.js", () => ({ config: { DATABASE_URL: "postgres://test", REDIS_URL: "redis://test" } }));
vi.mock("../../content/timing-oracle.js", () => ({
  applyTimingFloor: (...a: unknown[]) => m.floor(...a),
  CONTENT_TIMING_FLOOR_MS: 150,
}));
vi.mock("../../auth/default-maintenance-denial-audit.js", () => ({
  recordMaintenanceDenial: (...a: unknown[]) => m.denial(...a),
}));
vi.mock("../../auth/audit-logger.js", () => ({ emitAuditEvent: (...a: unknown[]) => m.emit(...a) }));

import { adminTeamsRoutes, ADMIN_TEAMS_LIST_SQL } from "../admin-teams.js";
import { DEFAULT_TOPICS_TEAM_ID } from "../../sessions/default-topics.js";

const URL_ = "/api/v1/admin/teams";
const FIVE_KEYS = ["deactivated", "engineeringManagerCount", "memberCount", "name", "teamId"];

let app: FastifyInstance;

function row(i: number, over: Partial<Record<string, unknown>> = {}) {
  return {
    team_id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    name: `Team ${i}`,
    member_count: i,
    engineering_manager_count: i % 2,
    deactivated: false,
    ...over,
  };
}

/** Route the mocked db by SQL text: role read, list, audit insert. */
function dbAs(opts: { role?: string | null; teams?: unknown[]; listError?: boolean; auditError?: boolean; roleError?: boolean }) {
  m.query.mockImplementation(async (sql: string) => {
    if (/FROM users/.test(sql)) {
      if (opts.roleError) throw Object.assign(new Error("secret table users exploded"), { code: "57P01" });
      return { rows: opts.role === null ? [] : [{ global_role: opts.role ?? "application_admin" }] };
    }
    if (/FROM teams/.test(sql)) {
      if (opts.listError) throw Object.assign(new Error('relation "teams" does not exist: SELECT secret'), { code: "42P01" });
      return { rows: opts.teams ?? [] };
    }
    if (/INSERT INTO audit_log/.test(sql)) {
      if (opts.auditError) throw new Error("audit insert failed");
      return { rows: [] };
    }
    throw new Error(`unexpected SQL: ${sql}`);
  });
}

const stripCorrelation = (body: { error: Record<string, unknown> }) => {
  const rest = { ...body.error };
  delete rest["correlationId"];
  return rest;
};
const volatileHeaders = new Set(["date", "content-length", "x-correlation-id"]);
const stableHeaders = (h: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(h).filter(([k]) => !volatileHeaders.has(k)));

beforeEach(async () => {
  vi.clearAllMocks();
  m.floor.mockResolvedValue(undefined);
  m.denial.mockResolvedValue(undefined);
  app = Fastify();
  app.decorateRequest("session", null as never);
  app.addHook("onRequest", async (request) => {
    (request as unknown as Record<string, unknown>).session = { userId: "actor-1" };
  });
  await app.register(adminTeamsRoutes);
  await app.ready();
});
afterEach(async () => {
  await app.close();
});

describe("authorization (2.7)", () => {
  it.each(["engineering_manager", "facilitator", "senior_engineer", "engineer"])(
    "%s gets 403 ADMIN_AREA_ONLY, the standard envelope, no team data, and the list query never runs",
    async (role) => {
      dbAs({ role, teams: [row(1), row(2)] });
      const res = await app.inject({ method: "GET", url: URL_ });

      expect(res.statusCode).toBe(403);
      expect(res.json().error).toMatchObject({ category: "forbidden", code: "ADMIN_AREA_ONLY" });
      expect(Object.keys(res.json().error).sort()).toEqual(["category", "code", "correlationId", "message"]);
      expect(res.body).not.toMatch(/Team \d|team_id|teamId|memberCount/);
      expect(m.query.mock.calls.some((c) => /FROM teams/.test(String(c[0])))).toBe(false);
      expect(m.query.mock.calls.some((c) => /INSERT INTO audit_log/.test(String(c[0])))).toBe(false);
    },
  );

  it("a valid session whose users row is missing is the same 403, not a 500", async () => {
    dbAs({ role: null });
    const res = await app.inject({ method: "GET", url: URL_ });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("ADMIN_AREA_ONLY");
  });

  it("the 403 body and headers are equal whether the database holds 0 or 500 teams (minus correlationId)", async () => {
    dbAs({ role: "facilitator", teams: [] });
    const few = await app.inject({ method: "GET", url: URL_ });
    dbAs({ role: "facilitator", teams: Array.from({ length: 500 }, (_, i) => row(i + 1)) });
    const many = await app.inject({ method: "GET", url: URL_ });

    expect(stripCorrelation(few.json())).toEqual(stripCorrelation(many.json()));
    expect(stableHeaders(few.headers)).toEqual(stableHeaders(many.headers));
  });

  it("reads the role live on every call", async () => {
    dbAs({ role: "application_admin", teams: [] });
    expect((await app.inject({ method: "GET", url: URL_ })).statusCode).toBe(200);
    dbAs({ role: "facilitator" });
    expect((await app.inject({ method: "GET", url: URL_ })).statusCode).toBe(403);
    expect(m.query.mock.calls.filter((c) => /FROM users/.test(String(c[0])))).toHaveLength(2);
  });

  it("applies the timing floor on the 403 and on the 200, each once, with the handler's start time", async () => {
    dbAs({ role: "facilitator" });
    await app.inject({ method: "GET", url: URL_ });
    expect(m.floor).toHaveBeenCalledTimes(1);
    expect(typeof m.floor.mock.calls[0]![0]).toBe("number");

    m.floor.mockClear();
    dbAs({ role: "application_admin", teams: [row(1)] });
    await app.inject({ method: "GET", url: URL_ });
    expect(m.floor).toHaveBeenCalledTimes(1);
    expect(typeof m.floor.mock.calls[0]![0]).toBe("number");
  });

  it("records the denial through the seam with call-site constants, and a hostile query string reaches none of it", async () => {
    dbAs({ role: "facilitator" });
    const hostile = "<script>" + "x".repeat(2000);
    const res = await app.inject({ method: "GET", url: `${URL_}?x=${encodeURIComponent(hostile)}` });

    expect(res.statusCode).toBe(403);
    expect(m.denial).toHaveBeenCalledTimes(1);
    const arg = m.denial.mock.calls[0]![0] as Record<string, unknown>;
    expect(arg).toMatchObject({
      actorUserId: "actor-1",
      actorGlobalRole: "facilitator",
      method: "GET",
      routeTemplate: URL_,
      family: URL_,
      operation: "admin.teams_list_denied",
      reason: "ADMIN_AREA_ONLY",
    });
    expect(JSON.stringify(arg, (_k, v) => (typeof v === "function" ? undefined : v))).not.toContain("script");
    expect(res.body).not.toContain("script");
  });

  it("the role-read failure is the generic 500, with no driver text", async () => {
    dbAs({ roleError: true });
    const res = await app.inject({ method: "GET", url: URL_ });
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toMatch(/users|exploded|57P01/);
    expect(res.headers["cache-control"]).toBe("no-store");
  });
});

describe("list query and serializer (2.8)", () => {
  it("each element has exactly the five keys, with the contract types", async () => {
    dbAs({ teams: [row(1), row(2, { deactivated: true, engineering_manager_count: 3 })] });
    const res = await app.inject({ method: "GET", url: URL_ });

    expect(res.statusCode).toBe(200);
    const { teams } = res.json() as { teams: AdminTeamSummary[] };
    expect(Object.keys(res.json())).toEqual(["teams"]);
    for (const t of teams) expect(Object.keys(t).sort()).toEqual(FIVE_KEYS);
    expect(teams[0]).toEqual({
      teamId: "00000000-0000-4000-8000-000000000001",
      name: "Team 1",
      memberCount: 1,
      engineeringManagerCount: 1,
      deactivated: false,
    });
    expect(teams[1]).toEqual({
      teamId: "00000000-0000-4000-8000-000000000002",
      name: "Team 2",
      memberCount: 2,
      engineeringManagerCount: 3,
      deactivated: true,
    });
  });

  it("a column added to the query result cannot reach the response (field-by-field serializer)", async () => {
    dbAs({ teams: [row(1, { created_at: "2024-01-01", deactivated_at: "2024-02-02", last_session: "x", extra: 1 })] });
    const { teams } = (await app.inject({ method: "GET", url: URL_ })).json() as { teams: AdminTeamSummary[] };
    expect(Object.keys(teams[0]!).sort()).toEqual(FIVE_KEYS);
    expect(JSON.stringify(teams)).not.toMatch(/2024|last_session/);
  });

  it("issues exactly one list statement for 50 teams, and no per-team query", async () => {
    dbAs({ teams: Array.from({ length: 50 }, (_, i) => row(i + 1)) });
    const res = await app.inject({ method: "GET", url: URL_ });

    expect(res.json().teams).toHaveLength(50);
    const sqls = m.query.mock.calls.map((c) => String(c[0]));
    expect(sqls.filter((s) => /FROM teams/.test(s))).toHaveLength(1);
    expect(sqls).toHaveLength(3); // role read, one list, one audit insert
  });

  it("excludes the template by a bind parameter carrying DEFAULT_TOPICS_TEAM_ID: no id literal, no name, no SELECT *", async () => {
    dbAs({ teams: [] });
    await app.inject({ method: "GET", url: URL_ });

    const listCall = m.query.mock.calls.find((c) => /FROM teams/.test(String(c[0])))!;
    expect(listCall[0]).toBe(ADMIN_TEAMS_LIST_SQL);
    expect(listCall[1]).toEqual([DEFAULT_TOPICS_TEAM_ID]);
    expect(ADMIN_TEAMS_LIST_SQL).toMatch(/WHERE t\.id <> \$1/);
    expect(ADMIN_TEAMS_LIST_SQL).not.toContain(DEFAULT_TOPICS_TEAM_ID);
    expect(ADMIN_TEAMS_LIST_SQL).not.toMatch(/__default_topics__|\*\s*FROM|SELECT\s+\*/i);
    expect(ADMIN_TEAMS_LIST_SQL).toMatch(/ORDER BY lower\(t\.name\) COLLATE "C", t\.id/);
    expect(ADMIN_TEAMS_LIST_SQL).toMatch(/FILTER \(WHERE m\.removed_at IS NULL\)/);
    expect(ADMIN_TEAMS_LIST_SQL).toMatch(/deactivated_at IS NOT NULL\) AS deactivated/);
  });

  it("an empty result is 200 { teams: [] }", async () => {
    dbAs({ teams: [] });
    const res = await app.inject({ method: "GET", url: URL_ });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ teams: [] });
  });

  it("sends Cache-Control: no-store on the 200 and the 403", async () => {
    dbAs({ teams: [] });
    expect((await app.inject({ method: "GET", url: URL_ })).headers["cache-control"]).toBe("no-store");
    dbAs({ role: "engineer" });
    expect((await app.inject({ method: "GET", url: URL_ })).headers["cache-control"]).toBe("no-store");
  });
});

describe("success audit and failure envelope (2.9)", () => {
  it("writes exactly one audit row with metadata exactly { team_count } and team_id null, before the response", async () => {
    dbAs({ teams: [row(1), row(2), row(3)] });
    const res = await app.inject({ method: "GET", url: URL_ });

    expect(res.statusCode).toBe(200);
    const inserts = m.query.mock.calls.filter((c) => /INSERT INTO audit_log/.test(String(c[0])));
    expect(inserts).toHaveLength(1);
    const params = inserts[0]![1] as unknown[];
    expect(params[0]).toBe("actor-1");
    expect(params[1]).toBe("application_admin");
    expect(params[3]).toBe("admin.teams_listed");
    expect(params[4]).toBeNull();
    expect(JSON.parse(params[5] as string)).toEqual({ team_count: 3 });
    expect(m.emit).toHaveBeenCalledWith(expect.anything(), "admin.teams_listed", expect.objectContaining({ teamCount: 3 }));
  });

  it("a non-admin 403 writes no success row", async () => {
    dbAs({ role: "facilitator" });
    await app.inject({ method: "GET", url: URL_ });
    expect(m.emit).not.toHaveBeenCalledWith(expect.anything(), "admin.teams_listed", expect.anything());
  });

  it("a forced success-audit failure is the generic 500 and returns no team data", async () => {
    dbAs({ teams: [row(1), row(2)], auditError: true });
    const res = await app.inject({ method: "GET", url: URL_ });

    expect(res.statusCode).toBe(500);
    expect(res.json().error).toMatchObject({ category: "internal_error", code: "ADMIN_TEAMS_FAILED" });
    expect(res.body).not.toMatch(/Team \d|teamId|teams"/);
    expect(res.body).not.toMatch(/audit insert failed/);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(m.emit).not.toHaveBeenCalledWith(expect.anything(), "admin.teams_listed", expect.anything());
  });

  it("a forced list failure is the generic 500 whose shape does not depend on the data, with no SQL or driver text", async () => {
    dbAs({ listError: true });
    const res = await app.inject({ method: "GET", url: URL_ });

    expect(res.statusCode).toBe(500);
    expect(res.body).not.toMatch(/does not exist|SELECT|42P01|secret/);
    expect(res.headers["cache-control"]).toBe("no-store");

    // Same envelope shape whichever failure it was (audit insert vs list query).
    dbAs({ teams: [row(1)], auditError: true });
    const other = await app.inject({ method: "GET", url: URL_ });
    expect(stripCorrelation(res.json())).toEqual(stripCorrelation(other.json()));
    expect(m.floor).toHaveBeenCalled();
  });
});
