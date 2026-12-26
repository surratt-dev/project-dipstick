import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import {
  Fixture,
  buildFullApp,
  buildUnauthenticatedFullApp,
  loadModules,
  probeInfra,
  requireInfraOrThrow,
  type Mods,
} from "./helpers/real-db.js";
import { BASELINE_ADMIN_TEAM_VIEW_AUDIT } from "./helpers/admin-landing-baseline.js";

// ---------------------------------------------------------------------------
// admin-landing-team-directory (#202) tasks 0.2 and 0.3: CHARACTERIZATION on the unmodified
// code, committed before any production change. Real Postgres and Redis.
//
// 0.2 records, as constants, what an application administrator who is NOT a member of a team
// leaves behind when viewing it, so task 4.1 can prove this change adds nothing to /team/:id.
// "No member-visible trace" means no notification, presence entry or realtime message, and no
// audit_log rows beyond the ones the existing endpoints already write.
//
// 0.3 records the basis of the S-D B1 decision: an unknown /api/v1/admin/* path answers 401 to
// an anonymous caller (the global authMiddleware hook runs before routing) and Fastify's default
// 404 to an authenticated caller (no custom not-found handler exists).
// ---------------------------------------------------------------------------

const infraUp = await probeInfra();
requireInfraOrThrow(infraUp, "admin-landing-characterization-integration.test.ts");

describe.skipIf(!infraUp)("admin landing characterization (real Postgres + Redis, #202 0.2 and 0.3)", () => {
  let mods: Mods;
  let fx: Fixture;
  let adminId: string;
  let facilitatorId: string;
  let teamId: string;

  beforeAll(async () => {
    mods = await loadModules();
    fx = new Fixture(mods.db);
    adminId = await fx.user("application_admin");
    facilitatorId = await fx.user("facilitator");
    teamId = await fx.team(facilitatorId);
    await fx.member(teamId, facilitatorId);
  });
  afterAll(async () => {
    await fx?.cleanup();
    await mods?.redis.quit();
  });

  const adminRowsFor = async () =>
    (
      await mods.db.query<{ operation: string; n: string }>(
        `SELECT operation, count(*) AS n FROM audit_log WHERE actor_user_id = $1 GROUP BY operation ORDER BY operation`,
        [adminId],
      )
    ).rows.map((r) => [r.operation, Number(r.n)] as const);

  it.each([
    ["GET /api/v1/teams/:teamId", () => `/api/v1/teams/${teamId}`],
    ["GET /api/v1/teams/:teamId/members", () => `/api/v1/teams/${teamId}/members`],
  ] as const)("0.2: a non-member administrator viewing %s writes exactly the baseline audit rows and signals nothing", async (route, url) => {
    await mods.db.query(`DELETE FROM audit_log WHERE actor_user_id = $1`, [adminId]);
    const publish = vi.spyOn(mods.redis, "publish");
    const app = await buildFullApp(mods, adminId);
    try {
      const res = await app.inject({ method: "GET", url: url() });
      expect(res.statusCode).toBe(200);
    } finally {
      await app.close();
    }
    const expected = Object.entries(BASELINE_ADMIN_TEAM_VIEW_AUDIT[route]).sort(([a], [b]) => a.localeCompare(b));
    expect(await adminRowsFor()).toEqual(expected);
    // No realtime message, notification or presence write reached Redis pub/sub.
    expect(publish).not.toHaveBeenCalled();
    publish.mockRestore();
  });

  it("0.3: an unknown /api/v1/admin/zzz is 401 for an anonymous caller", async () => {
    const app = await buildUnauthenticatedFullApp(mods);
    try {
      const res = await app.inject({ method: "GET", url: "/api/v1/admin/zzz" });
      expect(res.statusCode).toBe(401);
      expect(res.json().error.category).toBe("session_expired");
    } finally {
      await app.close();
    }
  });

  it("0.3: an unknown /api/v1/admin/zzz is Fastify's default 404 for an authenticated caller", async () => {
    const app = await buildFullApp(mods, facilitatorId);
    try {
      const res = await app.inject({ method: "GET", url: "/api/v1/admin/zzz" });
      expect(res.statusCode).toBe(404);
      expect(JSON.stringify(res.json())).not.toContain("ADMIN_AREA_ONLY");
    } finally {
      await app.close();
    }
  });
});
