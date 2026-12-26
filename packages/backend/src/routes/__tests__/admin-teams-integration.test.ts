import { randomUUID } from "node:crypto";
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import {
  Fixture,
  buildFullApp,
  buildUnauthenticatedFullApp,
  loadModules,
  probeInfra,
  requireInfraOrThrow,
  SENTINEL_TEAM_ID,
  type Mods,
} from "./helpers/real-db.js";
import { buildLoggedFullApp, type LogLine } from "./helpers/maintenance-test-hygiene.js";
import { DENIAL_AUDIT_LIMIT, denialAuditKey } from "../../auth/denial-audit-limiter.js";

// ---------------------------------------------------------------------------
// admin-landing-team-directory (#202) tasks 2.7 to 2.9 against real Postgres and Redis.
//
// The shared test database holds other teams, so every assertion about the list filters to the
// teams this file created (a per-run name token); "empty database" and "template only" are unit
// cases in admin-teams.test.ts. The 150 ms timing floor is mocked so the ~40 requests stay fast;
// the unit test asserts it is applied.
// ---------------------------------------------------------------------------

vi.mock("../../content/timing-oracle.js", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  applyTimingFloor: async () => undefined,
}));

const infraUp = await probeInfra();
requireInfraOrThrow(infraUp, "admin-teams-integration.test.ts");

const URL_ = "/api/v1/admin/teams";
const FIVE_KEYS = ["deactivated", "engineeringManagerCount", "memberCount", "name", "teamId"];

describe.skipIf(!infraUp)("GET /api/v1/admin/teams (real Postgres + Redis, #202)", () => {
  let mods: Mods;
  let fx: Fixture;
  const tok = randomUUID().slice(0, 8);
  let adminId: string;
  const denialActors: string[] = [];
  let ids: Record<"zeta" | "alpha" | "beta" | "emile" | "removedEm" | "onlyRemoved" | "adminMember" | "deactivated", string>;

  async function createTeam(name: string, creator: string): Promise<string> {
    const id = randomUUID();
    await mods.db.query(`INSERT INTO teams (id, name, created_by_user_id) VALUES ($1, $2, $3)`, [id, name, creator]);
    fx.track(id);
    return id;
  }
  const mine = (teams: Array<{ name: string }>) => teams.filter((t) => t.name.includes(tok));

  beforeAll(async () => {
    mods = await loadModules();
    fx = new Fixture(mods.db);
    adminId = await fx.user("application_admin");

    // Order fixtures (no two names equal after lower(btrim()), which migration 12 forbids).
    ids = {
      zeta: await createTeam(` zeta-${tok}`, adminId),
      alpha: await createTeam(`Alpha-${tok}`, adminId),
      beta: await createTeam(`beta-${tok}`, adminId),
      emile: await createTeam(`Émile-${tok}`, adminId),
      removedEm: await createTeam(`count-removed-em-${tok}`, adminId),
      onlyRemoved: await createTeam(`count-only-removed-${tok}`, adminId),
      adminMember: await createTeam(`count-admin-member-${tok}`, adminId),
      deactivated: await createTeam(`deactivated-${tok}`, adminId),
    };

    // alpha: 3 active (one EM) + 1 removed -> memberCount 3, engineeringManagerCount 1.
    const [p1, p2, em, gone] = [await fx.user("senior_engineer"), await fx.user("senior_engineer"), await fx.user("engineering_manager"), await fx.user("senior_engineer")];
    await fx.member(ids.alpha, p1);
    await fx.member(ids.alpha, p2);
    await fx.member(ids.alpha, em, "engineering_manager");
    await fx.member(ids.alpha, gone);
    await mods.db.query(`UPDATE team_memberships SET removed_at = NOW() WHERE team_id = $1 AND user_id = $2`, [ids.alpha, gone]);

    // removedEm: one participant, and an EM row that was removed.
    const [p3, em2] = [await fx.user("senior_engineer"), await fx.user("engineering_manager")];
    await fx.member(ids.removedEm, p3);
    await fx.member(ids.removedEm, em2, "engineering_manager");
    await mods.db.query(`UPDATE team_memberships SET removed_at = NOW() WHERE team_id = $1 AND user_id = $2`, [ids.removedEm, em2]);

    // onlyRemoved: every membership removed.
    const [p4, em3] = [await fx.user("senior_engineer"), await fx.user("engineering_manager")];
    await fx.member(ids.onlyRemoved, p4);
    await fx.member(ids.onlyRemoved, em3, "engineering_manager");
    await mods.db.query(`UPDATE team_memberships SET removed_at = NOW() WHERE team_id = $1`, [ids.onlyRemoved]);

    // adminMember: an application administrator's membership counts.
    await fx.member(ids.adminMember, adminId);

    // Deactivated has no production writer today; seed it with SQL.
    await mods.db.query(`UPDATE teams SET deactivated_at = NOW() WHERE id = $1`, [ids.deactivated]);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const id of denialActors.splice(0)) await mods.redis.del(denialAuditKey(id));
  });
  afterAll(async () => {
    await fx?.cleanup();
    await mods?.redis.quit();
  });

  const listAs = async (userId: string) => {
    const app = await buildFullApp(mods, userId);
    try {
      return await app.inject({ method: "GET", url: URL_ });
    } finally {
      await app.close();
    }
  };
  const rowsFor = async (userId: string, operation: string) =>
    (
      await mods.db.query<{ team_id: string | null; metadata: Record<string, unknown>; actor_global_role: string }>(
        `SELECT team_id, metadata, actor_global_role FROM audit_log WHERE actor_user_id = $1 AND operation = $2`,
        [userId, operation],
      )
    ).rows;
  const nonAdmin = async (role: string) => {
    const id = await fx.user(role);
    denialActors.push(id);
    return id;
  };

  describe("authorization", () => {
    it.each(["engineering_manager", "facilitator", "senior_engineer", "engineer"])(
      "%s gets 403 ADMIN_AREA_ONLY with no team data",
      async (role) => {
        const res = await listAs(await nonAdmin(role));
        expect(res.statusCode).toBe(403);
        expect(res.json().error).toMatchObject({ category: "forbidden", code: "ADMIN_AREA_ONLY" });
        expect(res.body).not.toContain(tok);
        expect(res.headers["cache-control"]).toBe("no-store");
      },
    );

    it("a valid session whose users row is missing is a 403, not a 500", async () => {
      const ghost = randomUUID();
      denialActors.push(ghost);
      const res = await listAs(ghost);
      expect(res.statusCode).toBe(403);
      expect(res.json().error.code).toBe("ADMIN_AREA_ONLY");
      // The denial row names the unknown actor 'unknown' and still writes (no users row needed).
      await mods.db.query(`DELETE FROM audit_log WHERE actor_user_id = $1`, [ghost]);
    });

    it("the role is read live: demoted between two calls on one session, the second is 403 with no new sign-in", async () => {
      const user = await fx.user("application_admin");
      denialActors.push(user);
      const app = await buildFullApp(mods, user);
      try {
        expect((await app.inject({ method: "GET", url: URL_ })).statusCode).toBe(200);
        await fx.setRoles(user, ["facilitator"]);
        expect((await app.inject({ method: "GET", url: URL_ })).statusCode).toBe(403);
      } finally {
        await app.close();
      }
    });

    it("an anonymous caller's 401 equals the 401 of an unknown /api/v1/admin/* path (B1)", async () => {
      const app = await buildUnauthenticatedFullApp(mods);
      try {
        const known = await app.inject({ method: "GET", url: URL_ });
        const unknown = await app.inject({ method: "GET", url: "/api/v1/admin/zzz" });
        expect(known.statusCode).toBe(401);
        expect(unknown.statusCode).toBe(401);
        const strip = (r: { json: () => { error: Record<string, unknown> } }) => {
          const rest = { ...r.json().error };
          delete rest["correlationId"];
          return rest;
        };
        expect(strip(known)).toEqual(strip(unknown));
      } finally {
        await app.close();
      }
    });
  });

  describe("denial audit", () => {
    it("one refusal writes exactly one row: operation admin.teams_list_denied, team_id null, exactly four metadata keys", async () => {
      const user = await nonAdmin("facilitator");
      await listAs(user);
      const rows = await rowsFor(user, "admin.teams_list_denied");
      expect(rows).toHaveLength(1);
      expect(rows[0]!.team_id).toBeNull();
      expect(Object.keys(rows[0]!.metadata).sort()).toEqual(["correlation_id", "endpoint", "http_status", "reason"]);
      expect(rows[0]!.metadata).toMatchObject({ endpoint: `GET ${URL_}`, http_status: 403, reason: "ADMIN_AREA_ONLY" });
    });

    it("a hostile query string (<script>, 2,000 characters) never reaches the row", async () => {
      const user = await nonAdmin("facilitator");
      const app = await buildFullApp(mods, user);
      try {
        const res = await app.inject({ method: "GET", url: `${URL_}?x=${encodeURIComponent("<script>" + "y".repeat(2000))}` });
        expect(res.statusCode).toBe(403);
      } finally {
        await app.close();
      }
      const [row] = await rowsFor(user, "admin.teams_list_denied");
      const text = JSON.stringify(row!.metadata);
      expect(text).not.toContain("script");
      expect(text).not.toContain("yyyy");
      expect(row!.metadata["endpoint"]).toBe(`GET ${URL_}`);
    });

    it("the 11th denial in one window writes no row and logs topic.denial_audit_suppressed with the teams family", async () => {
      const user = await nonAdmin("facilitator");
      const lines: LogLine[] = [];
      const app = await buildLoggedFullApp(mods, user, lines);
      try {
        for (let i = 0; i < DENIAL_AUDIT_LIMIT.limit + 1; i++) {
          expect((await app.inject({ method: "GET", url: URL_ })).statusCode).toBe(403);
        }
      } finally {
        await app.close();
      }
      expect(await rowsFor(user, "admin.teams_list_denied")).toHaveLength(DENIAL_AUDIT_LIMIT.limit);
      const suppressed = lines.filter((l) => l["event"] === "topic.denial_audit_suppressed");
      expect(suppressed).toHaveLength(1);
      expect(suppressed[0]).toMatchObject({ family: URL_, reason: "limit", actorUserId: user });
    });

    it("a forced denial-audit failure is still the same 403", async () => {
      const user = await nonAdmin("facilitator");
      const baseline = await listAs(await nonAdmin("facilitator"));
      const original = mods.db.query.bind(mods.db) as (...a: unknown[]) => Promise<unknown>;
      vi.spyOn(mods.db, "query").mockImplementation(((sql: unknown, ...rest: unknown[]) =>
        /INSERT INTO audit_log/.test(String(sql)) ? Promise.reject(new Error("audit down")) : original(sql, ...rest)) as never);
      const res = await listAs(user);
      expect(res.statusCode).toBe(403);
      const strip = (b: { error: Record<string, unknown> }) => {
        const rest = { ...b.error };
        delete rest["correlationId"];
        return rest;
      };
      expect(strip(res.json())).toEqual(strip(baseline.json()));
    });
  });

  describe("the directory", () => {
    it("returns exactly the five keys with the contract types (release gate)", async () => {
      const res = await listAs(adminId);
      expect(res.statusCode).toBe(200);
      expect(res.headers["cache-control"]).toBe("no-store");
      const teams = (res.json() as { teams: Array<Record<string, unknown>> }).teams;
      expect(Object.keys(res.json())).toEqual(["teams"]);
      expect(mine(teams as Array<{ name: string }>).length).toBe(8);
      for (const t of teams) {
        expect(Object.keys(t).sort()).toEqual(FIVE_KEYS);
        expect(typeof t["teamId"]).toBe("string");
        expect(typeof t["name"]).toBe("string");
        expect(Number.isInteger(t["memberCount"])).toBe(true);
        expect(Number.isInteger(t["engineeringManagerCount"])).toBe(true);
        expect(typeof t["deactivated"]).toBe("boolean");
      }
    });

    it("counts only active memberships and reads the membership role", async () => {
      const teams = (await listAs(adminId)).json().teams as Array<{ teamId: string; memberCount: number; engineeringManagerCount: number; deactivated: boolean }>;
      const by = (id: string) => teams.find((t) => t.teamId === id)!;
      expect(by(ids.alpha)).toMatchObject({ memberCount: 3, engineeringManagerCount: 1, deactivated: false });
      expect(by(ids.removedEm)).toMatchObject({ memberCount: 1, engineeringManagerCount: 0 });
      expect(by(ids.onlyRemoved)).toMatchObject({ memberCount: 0, engineeringManagerCount: 0 });
      expect(by(ids.adminMember)).toMatchObject({ memberCount: 1, engineeringManagerCount: 0 });
      expect(by(ids.beta)).toMatchObject({ memberCount: 0, engineeringManagerCount: 0 });
    });

    it("is ordered by lower-cased name in byte order: a leading space first, non-ASCII last", async () => {
      const teams = mine((await listAs(adminId)).json().teams);
      const names = teams.map((t: { name: string }) => t.name);
      const pick = (prefix: string) => names.findIndex((n: string) => n.toLowerCase().includes(prefix));
      expect(names[0]).toBe(` zeta-${tok}`);
      expect(pick("alpha-")).toBeLessThan(pick("beta-"));
      expect(names[names.length - 1]).toBe(`Émile-${tok}`);
      expect(names).toEqual([...names].sort((a, b) => Buffer.compare(Buffer.from(a.toLowerCase()), Buffer.from(b.toLowerCase()))));
    });

    it("lists a deactivated team in name order with deactivated: true and no timestamp", async () => {
      const teams = (await listAs(adminId)).json().teams as Array<Record<string, unknown>>;
      const d = teams.find((t) => t["teamId"] === ids.deactivated)!;
      expect(d["deactivated"]).toBe(true);
      expect(Object.keys(d).sort()).toEqual(FIVE_KEYS);
    });

    it("never lists the template team", async () => {
      const exists = await mods.db.query(`SELECT 1 FROM teams WHERE id = $1`, [SENTINEL_TEAM_ID]);
      expect(exists.rowCount).toBe(1);
      const res = await listAs(adminId);
      expect((res.json().teams as Array<{ teamId: string }>).some((t) => t.teamId === SENTINEL_TEAM_ID)).toBe(false);
    });
  });

  describe("success audit", () => {
    it("writes exactly one row per read: admin.teams_listed, team_id null, metadata exactly { team_count }", async () => {
      const user = await fx.user("application_admin");
      const res = await listAs(user);
      const rows = await rowsFor(user, "admin.teams_listed");
      expect(rows).toHaveLength(1);
      expect(rows[0]!.team_id).toBeNull();
      expect(rows[0]!.actor_global_role).toBe("application_admin");
      expect(rows[0]!.metadata).toEqual({ team_count: res.json().teams.length });

      await listAs(user);
      expect(await rowsFor(user, "admin.teams_listed")).toHaveLength(2); // never deduplicated
    });

    it("a forced audit failure fails closed: generic 500, no team data, no row", async () => {
      const user = await fx.user("application_admin");
      const original = mods.db.query.bind(mods.db) as (...a: unknown[]) => Promise<unknown>;
      vi.spyOn(mods.db, "query").mockImplementation(((sql: unknown, ...rest: unknown[]) =>
        /INSERT INTO audit_log/.test(String(sql)) ? Promise.reject(new Error("audit down")) : original(sql, ...rest)) as never);
      const res = await listAs(user);

      expect(res.statusCode).toBe(500);
      expect(res.json().error).toMatchObject({ category: "internal_error", code: "ADMIN_TEAMS_FAILED" });
      expect(res.body).not.toContain(tok);
      expect(res.headers["cache-control"]).toBe("no-store");
      vi.restoreAllMocks();
      expect(await rowsFor(user, "admin.teams_listed")).toHaveLength(0);
    });
  });
});
