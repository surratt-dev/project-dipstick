import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import {
  Fixture,
  buildFullApp,
  loadModules,
  probeInfra,
  requireInfraOrThrow,
  SENTINEL_TEAM_ID,
  type Mods,
} from "./helpers/real-db.js";
import { BASELINE_ADMIN_TEAM_VIEW_AUDIT } from "./helpers/admin-landing-baseline.js";

// ---------------------------------------------------------------------------
// admin-landing-team-directory (#202) task 4.1, against real Postgres and Redis.
//
// (1) Following the directory's link, an administrator who is not a member of the team writes
//     EXACTLY the audit rows recorded on the unmodified code (helpers/admin-landing-baseline.ts,
//     measured by task 0.2) plus the one admin.teams_listed row for the directory load, and sends
//     no member-visible signal. Do not remove an audit row to satisfy a count.
// (2) The four member-management endpoints admit a non-member application administrator and
//     otherwise only their documented roles, and no response body carries votes, trend or
//     action-item data.
// ---------------------------------------------------------------------------

const infraUp = await probeInfra();
requireInfraOrThrow(infraUp, "admin-landing-team-views-integration.test.ts");

const SESSION_CONTENT_KEYS = /vote|trend|action[_-]?item|reveal|topic|session(?!Created)/i;
const keysDeep = (v: unknown, out: string[] = []): string[] => {
  if (Array.isArray(v)) v.forEach((x) => keysDeep(x, out));
  else if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      out.push(k);
      keysDeep(x, out);
    }
  }
  return out;
};

describe.skipIf(!infraUp)("an administrator viewing a team they do not belong to (real Postgres + Redis, #202 4.1)", () => {
  let mods: Mods;
  let fx: Fixture;
  let teamId: string;
  let admin: string;
  let participant: string;
  let teamEm: string;
  let outsiderFacilitator: string;
  let outsiderEngineer: string;
  let candidateEm: string;

  beforeAll(async () => {
    mods = await loadModules();
    fx = new Fixture(mods.db);
    admin = await fx.user("application_admin");
    participant = await fx.user("senior_engineer");
    teamEm = await fx.user("engineering_manager");
    outsiderFacilitator = await fx.user("facilitator");
    outsiderEngineer = await fx.user("senior_engineer");
    candidateEm = await fx.user("engineering_manager");
    teamId = await fx.team(outsiderFacilitator);
    await fx.member(teamId, participant);
    await fx.member(teamId, teamEm, "engineering_manager");
  });
  afterAll(async () => {
    await fx?.cleanup();
    await mods?.redis.quit();
  });

  const call = async (as: string, method: "GET" | "PATCH" | "POST", url: string, payload?: object) => {
    const app = await buildFullApp(mods, as);
    try {
      return await app.inject({ method, url, ...(payload ? { payload } : {}) });
    } finally {
      await app.close();
    }
  };
  const auditFor = async (userId: string) =>
    Object.fromEntries(
      (
        await mods.db.query<{ operation: string; n: string }>(
          `SELECT operation, count(*) AS n FROM audit_log WHERE actor_user_id = $1 GROUP BY operation`,
          [userId],
        )
      ).rows.map((r) => [r.operation, Number(r.n)]),
    );

  it("directory load then click-through: the audit rows are the 0.2 baseline plus one admin.teams_listed, and nothing is broadcast", async () => {
    const viewer = await fx.user("application_admin");
    const publish = vi.spyOn(mods.redis, "publish");

    expect((await call(viewer, "GET", "/api/v1/admin/teams")).statusCode).toBe(200);
    expect((await call(viewer, "GET", `/api/v1/teams/${teamId}`)).statusCode).toBe(200);
    expect((await call(viewer, "GET", `/api/v1/teams/${teamId}/members`)).statusCode).toBe(200);

    expect(await auditFor(viewer)).toEqual({
      "admin.teams_listed": 1,
      ...BASELINE_ADMIN_TEAM_VIEW_AUDIT["GET /api/v1/teams/:teamId"],
      ...BASELINE_ADMIN_TEAM_VIEW_AUDIT["GET /api/v1/teams/:teamId/members"],
    });
    expect(publish).not.toHaveBeenCalled(); // no realtime message, notification or presence write
    publish.mockRestore();
  });

  it("role-change visibility to members is unchanged: the existing team.role_changed row, nothing new", async () => {
    // Promoting to EM through this route is prohibited by design (use TEAM-006), so demote one.
    const actor = await fx.user("application_admin");
    const demoted = await fx.user("engineering_manager");
    await fx.member(teamId, demoted, "engineering_manager");
    const res = await call(actor, "PATCH", `/api/v1/teams/${teamId}/members/${demoted}/role`, { role: "participant" });
    expect(res.statusCode, JSON.stringify(res.json())).toBe(200);
    expect(await auditFor(actor)).toEqual({ "team.role_changed": 1 });
  });

  describe("GET /teams/:id and GET /teams/:id/members", () => {
    it.each([
      ["GET team", () => `/api/v1/teams/${teamId}`],
      ["GET members", () => `/api/v1/teams/${teamId}/members`],
    ] as const)("%s: admitted for a non-member administrator, a member and the team's EM; refused for other roles; no session content", async (_l, url) => {
      for (const who of [admin, participant, teamEm]) {
        const res = await call(who, "GET", url());
        expect(res.statusCode, who).toBe(200);
        const bad = keysDeep(res.json()).filter((k) => SESSION_CONTENT_KEYS.test(k));
        expect(bad).toEqual([]);
      }
      for (const who of [outsiderFacilitator, outsiderEngineer]) {
        const res = await call(who, "GET", url());
        expect(res.statusCode, who).toBe(403);
        expect(JSON.stringify(res.json())).not.toMatch(/Snapshot Test Team/);
      }
    });
  });

  describe("PATCH role and POST managers", () => {
    it("PATCH role: a non-member administrator and the team's EM are admitted; a participant and an outsider facilitator are refused", async () => {
      const body = { role: "participant" };
      expect((await call(participant, "PATCH", `/api/v1/teams/${teamId}/members/${participant}/role`, body)).statusCode).toBe(403);
      expect((await call(outsiderFacilitator, "PATCH", `/api/v1/teams/${teamId}/members/${participant}/role`, body)).statusCode).toBe(403);
      const byAdmin = await call(admin, "PATCH", `/api/v1/teams/${teamId}/members/${participant}/role`, body);
      expect(byAdmin.statusCode).toBe(200);
      const byEm = await call(teamEm, "PATCH", `/api/v1/teams/${teamId}/members/${participant}/role`, body);
      expect(byEm.statusCode).toBe(200);
      for (const res of [byAdmin, byEm]) {
        expect(keysDeep(res.json()).filter((k) => SESSION_CONTENT_KEYS.test(k))).toEqual([]);
      }
    });

    it("POST managers: only an application administrator is admitted", async () => {
      const payload = { engineeringManagerUserId: candidateEm };
      for (const who of [participant, teamEm, outsiderFacilitator, outsiderEngineer]) {
        expect((await call(who, "POST", `/api/v1/teams/${teamId}/managers`, payload)).statusCode, who).toBe(403);
      }
      const res = await call(admin, "POST", `/api/v1/teams/${teamId}/managers`, payload);
      expect([200, 201]).toContain(res.statusCode);
      expect(keysDeep(res.json()).filter((k) => SESSION_CONTENT_KEYS.test(k))).toEqual([]);
    });
  });

  it("GET /teams/<template id>/members: a non-admin gets the ordinary 403, an administrator the generic team-not-found, no data", async () => {
    const nonAdmin = await call(outsiderEngineer, "GET", `/api/v1/teams/${SENTINEL_TEAM_ID}/members`);
    expect(nonAdmin.statusCode).toBe(403);
    const asAdmin = await call(admin, "GET", `/api/v1/teams/${SENTINEL_TEAM_ID}/members`);
    expect(asAdmin.statusCode).toBe(404);
    expect(asAdmin.json().error).toMatchObject({ code: "TEAM_NOT_FOUND" });
    expect(Object.keys(asAdmin.json())).toEqual(["error"]);
    // And the directory never offers it.
    const directory = await call(admin, "GET", "/api/v1/admin/teams");
    expect((directory.json().teams as Array<{ teamId: string }>).some((t) => t.teamId === SENTINEL_TEAM_ID)).toBe(false);
  });
});
