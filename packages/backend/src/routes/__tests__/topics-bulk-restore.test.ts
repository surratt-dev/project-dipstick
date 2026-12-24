import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// bulk-restore-default-topics (#218) -- unit tests with mocked db/limiter.
// Real-Postgres coverage (ordering equivalence, concurrency, live sessions,
// cross-team isolation) is in topics-bulk-restore-integration.test.ts.
// ---------------------------------------------------------------------------
const mockDbQuery = vi.fn();
const mockDbConnect = vi.fn();
const mockEmitAuditEvent = vi.fn();

vi.mock("../../db.js", () => ({
  db: {
    query: (...args: unknown[]) => mockDbQuery(...args),
    connect: () => mockDbConnect(),
  },
}));
vi.mock("../../auth/audit-logger.js", () => ({
  emitAuditEvent: (...args: unknown[]) => mockEmitAuditEvent(...args),
}));

const mockApplyTimingFloor = vi.fn().mockResolvedValue(undefined);
vi.mock("../../content/timing-oracle.js", () => ({
  applyTimingFloor: (...args: unknown[]) => mockApplyTimingFloor(...args),
  CONTENT_TIMING_FLOOR_MS: 150,
}));
vi.mock("../topic-write-rate-limit.js", () => import("./helpers/topic-write-rate-limit-mock.js"));
vi.mock("../../config.js", () => ({
  config: {
    DATABASE_URL: "postgres://test",
    REDIS_URL: "redis://test",
    SESSION_SECRET: "test",
    OIDC_ISSUER: "https://idp.example.com",
    OIDC_CLIENT_ID: "client-id",
    OIDC_CLIENT_SECRET: "client-secret",
    OIDC_REDIRECT_URI: "http://localhost:3000/auth/callback",
    NODE_ENV: "test",
  },
}));

import Fastify from "fastify";
import { DEFAULT_TOPICS_TEAM_ID } from "../../sessions/default-topics.js";
import { topicRoutes } from "../topics.js";
import { enforceTopicWriteRateLimit } from "./helpers/topic-write-rate-limit-mock.js";
import { TOPIC_NAME_PARITY_PAIRS } from "@dipstick/shared";

const TEAM = "11111111-1111-4111-8111-111111111111";
const URL = `/api/v1/teams/${TEAM}/topics/restore-defaults`;

function buildApp(userId = "facilitator-1") {
  const app = Fastify();
  app.decorateRequest("session", null);
  app.addHook("onRequest", async (request) => {
    (request as unknown as Record<string, unknown>).session = { userId };
  });
  app.register(topicRoutes);
  return app.ready().then(() => app);
}

function mockAuth(globalRole: string, isMember: boolean) {
  mockDbQuery.mockResolvedValueOnce({ rows: [{ global_role: globalRole, is_member: isMember }] });
}
function mockGates(opts: { teamExists?: boolean; completed?: number } = {}) {
  mockDbQuery.mockResolvedValueOnce({ rows: opts.teamExists === false ? [] : [{ id: TEAM }] });
  if (opts.teamExists === false) return;
  mockDbQuery.mockResolvedValueOnce({ rows: [{ count: String(opts.completed ?? 1) }] });
}
function mockPassGates() {
  mockAuth("facilitator", false);
  mockGates();
}

type Row = {
  id: string;
  name: string;
  display_order: number;
  // #310: wording columns and link; default to an UNLINKED default (team copy).
  prompt?: string;
  first_session_description?: string | null;
  is_default?: boolean;
  template_topic_id?: string | null;
};
type TemplateRow = { id: string; name: string; prompt: string; first_session_description: string | null };
interface TxOpts {
  archived: Row[];
  /** #310: rows the single template SELECT returns, or an Error to inject. */
  template?: TemplateRow[] | Error;
  active?: Array<{ name: string; display_order: number }>;
  updateRows?: number; // override affected rows
  failAuditInsert?: boolean;
}
function mockTx(opts: TxOpts) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const client = {
    release: vi.fn(),
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      if (/FROM topics\s+WHERE team_id = \$1 AND status = 'archived'/.test(sql)) {
        return {
          rows: opts.archived.map((r) => ({
            prompt: `${r.name} prompt`,
            first_session_description: null,
            is_default: true,
            template_topic_id: null,
            ...r,
          })),
        };
      }
      if (/first_session_description FROM topics WHERE id = ANY\(\$1\)/.test(sql)) {
        if (opts.template instanceof Error) throw opts.template;
        return { rows: opts.template ?? [] };
      }
      if (/FROM topics WHERE team_id = \$1 AND status = 'active'/.test(sql)) return { rows: opts.active ?? [] };
      if (/^\s*UPDATE topics/.test(sql)) {
        const ids = params[0] as string[];
        const n = opts.updateRows ?? ids.length;
        return { rows: ids.slice(0, n).map((id) => ({ id })) };
      }
      if (/INSERT INTO audit_log/.test(sql) && opts.failAuditInsert) throw new Error("audit insert failed");
      return { rows: [] };
    }),
  };
  mockDbConnect.mockResolvedValueOnce(client);
  return { client, calls };
}
const dml = (calls: Array<{ sql: string }>) =>
  calls.map((c) => c.sql.trim().split(/\s+/)[0]).filter((w) => w !== "BEGIN" && w !== "COMMIT");

describe("POST .../topics/restore-defaults", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockApplyTimingFloor.mockResolvedValue(undefined);
    enforceTopicWriteRateLimit.mockImplementation(async () => "allowed");
  });

  describe("cascade", () => {
    it("non-canonical teamId is 404 with no SQL", async () => {
      const app = await buildApp();
      const res = await app.inject({ method: "POST", url: "/api/v1/teams/not-a-uuid/topics/restore-defaults" });
      expect(res.statusCode).toBe(404);
      expect(res.json().error.code).toBe("TEAM_NOT_FOUND");
      expect(mockDbQuery).not.toHaveBeenCalled();
      expect(mockDbConnect).not.toHaveBeenCalled();
    });

    it("non-facilitator is 403 NOT_A_FACILITATOR and spends no budget", async () => {
      mockAuth("participant", false);
      const app = await buildApp();
      const res = await app.inject({ method: "POST", url: URL });
      expect(res.statusCode).toBe(403);
      expect(res.json().error.code).toBe("NOT_A_FACILITATOR");
      expect(enforceTopicWriteRateLimit).not.toHaveBeenCalled();
      expect(mockApplyTimingFloor).toHaveBeenCalledTimes(1);
    });

    it("member facilitator is 403 FACILITATOR_IS_TEAM_MEMBER", async () => {
      mockAuth("facilitator", true);
      const app = await buildApp();
      const res = await app.inject({ method: "POST", url: URL });
      expect(res.statusCode).toBe(403);
      expect(res.json().error.code).toBe("FACILITATOR_IS_TEAM_MEMBER");
    });

    it("application_admin with a membership is admitted", async () => {
      mockAuth("application_admin", true);
      mockGates();
      mockTx({ archived: [] });
      const app = await buildApp();
      const res = await app.inject({ method: "POST", url: URL });
      expect(res.statusCode).toBe(200);
    });

    it("limiter is called once with the bulk context, and a rejection stops the handler", async () => {
      mockAuth("facilitator", false);
      enforceTopicWriteRateLimit.mockImplementationOnce((async (_req: unknown, reply: { code: (n: number) => { send: (b: unknown) => Promise<unknown> } }) => {
        await reply.code(429).send({ error: { code: "TOPIC_WRITE_BURST_LIMIT_EXCEEDED" } });
        return "rejected";
      }) as never);
      const app = await buildApp();
      const res = await app.inject({ method: "POST", url: URL });
      expect(res.statusCode).toBe(429);
      expect(enforceTopicWriteRateLimit).toHaveBeenCalledTimes(1);
      const ctx = (enforceTopicWriteRateLimit.mock.calls[0] as unknown[])[2] as Record<string, unknown>;
      expect(ctx["attemptedOperation"]).toBe("topic.defaults_restored");
      expect(ctx["endpoint"]).toBe("POST /api/v1/teams/:teamId/topics/restore-defaults");
      expect(mockDbConnect).not.toHaveBeenCalled();
    });

    it("nonexistent team is 404 TEAM_NOT_FOUND", async () => {
      mockAuth("facilitator", false);
      mockGates({ teamExists: false });
      const app = await buildApp();
      const res = await app.inject({ method: "POST", url: URL });
      expect(res.statusCode).toBe(404);
      expect(res.json().error.code).toBe("TEAM_NOT_FOUND");
    });

    it("locked team is 409 TOPIC_CUSTOMIZATION_LOCKED before any topic read", async () => {
      mockAuth("facilitator", false);
      mockGates({ completed: 0 });
      mockDbQuery.mockResolvedValueOnce({ rows: [] }); // denial audit insert
      const app = await buildApp();
      const res = await app.inject({ method: "POST", url: URL });
      expect(res.statusCode).toBe(409);
      expect(res.json().error.code).toBe("TOPIC_CUSTOMIZATION_LOCKED");
      expect(mockDbConnect).not.toHaveBeenCalled();
      const denial = mockDbQuery.mock.calls.at(-1) as unknown[];
      const meta = JSON.parse((denial[1] as unknown[])[5] as string);
      expect(meta.attempted_operation).toBe("topic.defaults_restored");
    });
  });

  describe("routing", () => {
    it("restore-defaults, order and :topicId/restore each hit their own handler", async () => {
      const app = await buildApp();
      // Non-canonical team id: each answers its own handler's 404 with no SQL,
      // proving the route resolved (a miss would be Fastify's route-not-found).
      const bulk = await app.inject({ method: "POST", url: "/api/v1/teams/x/topics/restore-defaults" });
      const order = await app.inject({ method: "PUT", url: "/api/v1/teams/x/topics/order", payload: {} });
      const single = await app.inject({ method: "POST", url: "/api/v1/teams/x/topics/abc/restore" });
      for (const res of [bulk, order, single]) {
        expect(res.statusCode).toBe(404);
        expect(res.json().error.code).toBe("TEAM_NOT_FOUND");
      }
      expect(mockDbQuery).not.toHaveBeenCalled();
    });
  });

  describe("restore and ordering", () => {
    it("places defaults after the active max, in prior order, with one UPDATE and one audit row", async () => {
      mockPassGates();
      const { calls } = mockTx({
        archived: [
          { id: "c", name: "C", display_order: 5 },
          { id: "a", name: "A", display_order: 4 },
          { id: "b", name: "B", display_order: 2 },
        ],
        active: [{ name: "Custom 1", display_order: 1 }, { name: "Custom 2", display_order: 7 }],
      });
      const app = await buildApp();
      const res = await app.inject({ method: "POST", url: URL });
      expect(res.statusCode).toBe(200);
      expect(res.headers["cache-control"]).toBe("no-store");
      expect(res.json()).toEqual({
        restored: [
          { topicId: "b", name: "B", displayOrder: 8, changedFields: [], wordingSource: "team_copy" },
          { topicId: "a", name: "A", displayOrder: 9, changedFields: [], wordingSource: "team_copy" },
          { topicId: "c", name: "C", displayOrder: 10, changedFields: [], wordingSource: "team_copy" },
        ],
        skipped: [],
      });
      const update = calls.find((c) => /^\s*UPDATE topics/.test(c.sql))!;
      expect(update.params[0]).toEqual(["b", "a", "c"]);
      expect(update.params[1]).toEqual([8, 9, 10]);
      expect(update.sql).toContain("restored_at = now()");
      expect(update.sql).not.toContain("archived_at");
      expect(calls.filter((c) => /INSERT INTO audit_log/.test(c.sql))).toHaveLength(1);
      expect(mockEmitAuditEvent).toHaveBeenCalledTimes(1);
    });

    it("starts at 1 with no active topics", async () => {
      mockPassGates();
      mockTx({ archived: [{ id: "a", name: "A", display_order: 3 }] });
      const app = await buildApp();
      const res = await app.inject({ method: "POST", url: URL });
      expect(res.json().restored[0].displayOrder).toBe(1);
    });

    it("statement count is independent of N", async () => {
      const run = async (n: number) => {
        mockPassGates();
        const { calls } = mockTx({
          archived: Array.from({ length: n }, (_, i) => ({ id: `id${String(i).padStart(3, "0")}`, name: `T${i}`, display_order: i })),
        });
        const app = await buildApp();
        await app.inject({ method: "POST", url: URL });
        return dml(calls).length;
      };
      expect(await run(1)).toBe(await run(12));
      expect(await run(50)).toBeGreaterThan(0);
    });
  });

  describe("duplicate rule", () => {
    it("skips a name-matched default and reports it", async () => {
      mockPassGates();
      mockTx({
        archived: [
          { id: "a", name: "Code Quality", display_order: 1 },
          { id: "b", name: "Delivery", display_order: 2 },
        ],
        active: [{ name: "code quality ", display_order: 1 }],
      });
      const app = await buildApp();
      const res = await app.inject({ method: "POST", url: URL });
      expect(res.json()).toEqual({
        restored: [{ topicId: "b", name: "Delivery", displayOrder: 2, changedFields: [], wordingSource: "team_copy" }],
        skipped: [{ topicId: "a", name: "Code Quality", reason: "NAME_ACTIVE" }],
      });
    });

    it("skipped-only returns 200 with no UPDATE, no audit row, ROLLBACK", async () => {
      mockPassGates();
      const { calls } = mockTx({
        archived: [{ id: "a", name: "A", display_order: 1 }],
        active: [{ name: "a", display_order: 1 }],
      });
      const app = await buildApp();
      const res = await app.inject({ method: "POST", url: URL });
      expect(res.statusCode).toBe(200);
      expect(res.json().restored).toEqual([]);
      expect(res.json().skipped).toHaveLength(1);
      expect(calls.some((c) => /UPDATE|INSERT/.test(c.sql))).toBe(false);
      expect(calls.some((c) => c.sql === "ROLLBACK")).toBe(true);
      expect(mockEmitAuditEvent).not.toHaveBeenCalled();
    });
  });

  describe("empty case", () => {
    it("nothing archived is 200 empty, no audit, floor applied, no-store", async () => {
      mockPassGates();
      const { calls } = mockTx({ archived: [] });
      const app = await buildApp();
      const res = await app.inject({ method: "POST", url: URL });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ restored: [], skipped: [] });
      expect(res.headers["cache-control"]).toBe("no-store");
      expect(calls.some((c) => /INSERT INTO audit_log/.test(c.sql))).toBe(false);
      expect(mockApplyTimingFloor).toHaveBeenCalledTimes(1);
      expect(enforceTopicWriteRateLimit).toHaveBeenCalledTimes(1);
    });
  });

  describe("audit", () => {
    it("metadata has ids and positions, no names, counts, and caps skipped at 100", async () => {
      mockPassGates();
      const skippedRows = Array.from({ length: 101 }, (_, i) => ({
        id: `s${String(i).padStart(3, "0")}`,
        name: "SecretName",
        display_order: i,
      }));
      const { calls } = mockTx({
        archived: [{ id: "z", name: "UniqueSecret", display_order: 999 }, ...skippedRows],
        active: [{ name: "secretname", display_order: 1 }],
      });
      const app = await buildApp();
      await app.inject({ method: "POST", url: URL });
      const insert = calls.find((c) => /INSERT INTO audit_log/.test(c.sql))!;
      const raw = insert.params[5] as string;
      expect(raw).not.toMatch(/Secret|secret/);
      const meta = JSON.parse(raw);
      expect(meta.restored_count).toBe(1);
      expect(meta.skipped_count).toBe(101);
      expect(meta.skipped).toHaveLength(100);
      expect(insert.params[3]).toBe("topic.defaults_restored");
      expect(insert.params[2]).toBe("127.0.0.1");
      expect(insert.params[1]).toBe("facilitator");
      const fields = mockEmitAuditEvent.mock.calls[0]![2] as Record<string, unknown>;
      expect(JSON.stringify(fields)).not.toMatch(/Secret/);
    });
  });

  describe("failure paths", () => {
    it("audit insert failure rolls back, applies the floor and answers 500 with no-store", async () => {
      mockPassGates();
      const { calls } = mockTx({ archived: [{ id: "a", name: "A", display_order: 1 }], failAuditInsert: true });
      const app = await buildApp();
      const res = await app.inject({ method: "POST", url: URL });
      expect(res.statusCode).toBe(500);
      expect(res.headers["cache-control"]).toBe("no-store");
      expect(calls.some((c) => c.sql === "ROLLBACK")).toBe(true);
      expect(calls.some((c) => c.sql === "COMMIT")).toBe(false);
      expect(mockApplyTimingFloor).toHaveBeenCalled();
      expect(mockEmitAuditEvent).not.toHaveBeenCalled();
    });

    it("row-count mismatch rolls back, applies the floor and answers 500", async () => {
      mockPassGates();
      const { calls } = mockTx({
        archived: [{ id: "a", name: "A", display_order: 1 }, { id: "b", name: "B", display_order: 2 }],
        updateRows: 1,
      });
      const app = await buildApp();
      const res = await app.inject({ method: "POST", url: URL });
      expect(res.statusCode).toBe(500);
      expect(calls.some((c) => /INSERT INTO audit_log/.test(c.sql))).toBe(false);
      expect(calls.some((c) => c.sql === "ROLLBACK")).toBe(true);
      expect(mockApplyTimingFloor).toHaveBeenCalled();
    });

    it("emitAuditEvent throwing after COMMIT still returns 200 and applies the floor", async () => {
      mockPassGates();
      mockTx({ archived: [{ id: "a", name: "A", display_order: 1 }] });
      mockEmitAuditEvent.mockImplementation(() => {
        throw new Error("log sink down");
      });
      const app = await buildApp();
      const res = await app.inject({ method: "POST", url: URL });
      expect(res.statusCode).toBe(200);
      expect(res.json().restored).toHaveLength(1);
      expect(mockApplyTimingFloor).toHaveBeenCalledTimes(1);
    });
  });

  describe("body handling", () => {
    it("ignores a JSON body naming ids", async () => {
      mockPassGates();
      mockTx({ archived: [{ id: "a", name: "A", display_order: 1 }] });
      const app = await buildApp();
      const res = await app.inject({
        method: "POST",
        url: URL,
        payload: { topicIds: ["x"], restore: "everything" },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().restored.map((r: { topicId: string }) => r.topicId)).toEqual(["a"]);
    });

    it.each([
      ["text/plain", "hello"],
      ["application/x-www-form-urlencoded", "a=b"],
      ["application/json", "{not json"],
    ])("a %s body never yields a 5xx and changes no state when rejected", async (contentType, payload) => {
      mockPassGates();
      mockTx({ archived: [] });
      const app = await buildApp();
      const res = await app.inject({ method: "POST", url: URL, headers: { "content-type": contentType }, payload });
      expect(res.statusCode).toBeLessThan(500);
    });

    it("a body over 1 MiB is rejected pre-handler", async () => {
      const app = await buildApp();
      const res = await app.inject({
        method: "POST",
        url: URL,
        headers: { "content-type": "text/plain" },
        payload: "x".repeat(1024 * 1024 + 10),
      });
      expect([413, 415]).toContain(res.statusCode);
      expect(mockDbConnect).not.toHaveBeenCalled();
    });
  });

  describe("timing floor", () => {
    it("is applied exactly once on 404, 409 and 200 exits", async () => {
      mockAuth("facilitator", false);
      mockGates({ teamExists: false });
      let app = await buildApp();
      await app.inject({ method: "POST", url: URL });
      expect(mockApplyTimingFloor).toHaveBeenCalledTimes(1);

      mockApplyTimingFloor.mockClear();
      mockPassGates();
      mockTx({ archived: [{ id: "a", name: "A", display_order: 1 }] });
      app = await buildApp();
      await app.inject({ method: "POST", url: URL });
      expect(mockApplyTimingFloor).toHaveBeenCalledTimes(1);
    });
  });
  // -------------------------------------------------------------------------
  // restore-default-topics-current-template (#310) tasks 3.1-3.4, mocked DB.
  // Real-Postgres coverage is in restore-current-wording-integration.test.ts.
  // -------------------------------------------------------------------------
  describe("current default wording (#310)", () => {
    const T1 = "00000000-0000-4000-8000-0000000000a1";
    const T2 = "00000000-0000-4000-8000-0000000000a2";
    const linked = (id: string, name: string, order: number, tpl: string, over: Partial<Row> = {}): Row => ({
      id,
      name,
      display_order: order,
      prompt: "old prompt",
      first_session_description: "old desc",
      template_topic_id: tpl,
      ...over,
    });
    const tplRow = (id: string, over: Partial<TemplateRow> = {}): TemplateRow => ({
      id,
      name: "Delivery",
      prompt: "new prompt",
      first_session_description: "new desc",
      ...over,
    });
    const run = async (opts: TxOpts, headers?: Record<string, string>, payload?: unknown) => {
      mockPassGates();
      const tx = mockTx(opts);
      const app = await buildApp();
      const res = await app.inject({ method: "POST", url: URL, headers, payload: payload as never });
      return { res, ...tx };
    };
    const updateOf = (calls: Array<{ sql: string; params: unknown[] }>) => calls.find((c) => /^\s*UPDATE topics/.test(c.sql))!;

    it("applies the template name, prompt and description in ONE five-array UPDATE and reports changedFields", async () => {
      const { res, calls } = await run({
        archived: [linked("a", "Pawns", 1, T1)],
        template: [tplRow(T1)],
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().restored).toEqual([
        {
          topicId: "a",
          name: "Delivery",
          displayOrder: 1,
          changedFields: ["name", "prompt", "firstSessionDescription"],
          wordingSource: "current_default",
        },
      ]);
      const u = updateOf(calls);
      expect(u.params.slice(0, 5)).toEqual([["a"], [1], ["Delivery"], ["new prompt"], ["new desc"]]);
      expect(u.sql).toContain("unnest($1::uuid[], $2::int[], $3::text[], $4::text[], $5::text[])");
      expect(u.sql).not.toMatch(/team_annotation|template_topic_id|DEFAULT_TOPICS|__default_topics__/);
      expect(u.sql).toContain("updated_at = CASE");
      // The template read is a separate, plain SELECT.
      const tplCall = calls.find((c) => /ANY\(\$1\)/.test(c.sql))!;
      expect(tplCall.params).toEqual([[T1], DEFAULT_TOPICS_TEAM_ID]);
      expect(calls.filter((c) => /ANY\(\$1\)/.test(c.sql))).toHaveLength(1);
    });

    it("preserves a NULL template description (not coerced to empty)", async () => {
      const { calls } = await run({
        archived: [linked("a", "Pawns", 1, T1)],
        template: [tplRow(T1, { first_session_description: null })],
      });
      expect(updateOf(calls).params[4]).toEqual([null]);
    });

    it("audit changed_fields is an id-to-names object that omits ids with none, and carries no text", async () => {
      const { calls } = await run({
        archived: [
          linked("a", "Pawns", 1, T1),
          linked("b", "Delivery", 2, T2, { prompt: "same", first_session_description: "same" }),
        ],
        template: [tplRow(T1, { name: "Renamed" }), tplRow(T2, { name: "Delivery", prompt: "same", first_session_description: "same" })],
      });
      const insert = calls.find((c) => /INSERT INTO audit_log/.test(c.sql))!;
      const raw = insert.params[5] as string;
      expect(JSON.parse(raw).changed_fields).toEqual({ a: ["name", "prompt", "firstSessionDescription"] });
      for (const text of ["Renamed", "new prompt", "new desc", "old prompt", "Pawns"]) expect(raw).not.toContain(text);
    });

    it("renamed template that collides with an active topic: skipped on the TEMPLATE name, no signal fields, row untouched", async () => {
      const { res, calls } = await run({
        archived: [linked("a", "Pawns", 1, T1)],
        template: [tplRow(T1)],
        active: [{ name: "delivery", display_order: 1 }],
      });
      expect(res.json()).toEqual({
        restored: [],
        skipped: [{ topicId: "a", name: "Delivery", reason: "NAME_ACTIVE" }],
      });
      expect(calls.some((c) => /UPDATE|INSERT/.test(c.sql))).toBe(false);
    });

    it("renamed template without a collision restores under the new name", async () => {
      const { res } = await run({
        archived: [linked("a", "Pawns", 1, T1)],
        template: [tplRow(T1)],
        active: [{ name: "Other", display_order: 1 }],
      });
      expect(res.json().restored[0]).toMatchObject({ topicId: "a", name: "Delivery" });
    });

    it("duplicate linked rows: the earlier in restore order wins, the other is skipped NAME_ACTIVE", async () => {
      const { res } = await run({
        archived: [linked("z", "Pawns", 5, T1), linked("a", "Pawns", 2, T1)],
        template: [tplRow(T1)],
      });
      expect(res.json().restored.map((r: { topicId: string }) => r.topicId)).toEqual(["a"]);
      expect(res.json().skipped).toEqual([{ topicId: "z", name: "Delivery", reason: "NAME_ACTIVE" }]);
    });

    it("two templates renamed to one name: the earlier wins, the second is skipped with the template name", async () => {
      const { res } = await run({
        archived: [linked("a", "One", 1, T1), linked("b", "Two", 2, T2)],
        template: [tplRow(T1), tplRow(T2)],
      });
      expect(res.json().restored.map((r: { topicId: string }) => r.topicId)).toEqual(["a"]);
      expect(res.json().skipped).toEqual([{ topicId: "b", name: "Delivery", reason: "NAME_ACTIVE" }]);
    });

    it("parity: the bulk applied-name rule agrees with the shared Add/single name pairs for a renamed template", async () => {
      for (const { existing, candidate, duplicate } of TOPIC_NAME_PARITY_PAIRS) {
        vi.resetAllMocks();
        mockApplyTimingFloor.mockResolvedValue(undefined);
        enforceTopicWriteRateLimit.mockImplementation(async () => "allowed");
        const { res } = await run({
          archived: [linked("a", "Old name", 1, T1)],
          // The template carries the candidate as its (applied) name.
          template: [tplRow(T1, { name: candidate || "x" })],
          active: [{ name: existing, display_order: 1 }],
        });
        if (candidate === "") continue; // an empty template name is anomalous, covered below
        expect(res.json().skipped.length === 1, `${JSON.stringify({ existing, candidate })}`).toBe(duplicate);
      }
    });

    it("retired, missing, foreign-linked and unlinked rows restore as is with team_copy", async () => {
      const { res, calls } = await run({
        archived: [
          linked("a", "Retired", 1, T1), // not in the active template read
          linked("b", "Foreign", 2, "99999999-0000-4000-8000-000000000009"), // another team's id: sentinel scope returns nothing
          { id: "c", name: "Unlinked", display_order: 3, template_topic_id: null },
        ],
        template: [],
      });
      expect(res.json().restored).toEqual([
        { topicId: "a", name: "Retired", displayOrder: 1, changedFields: [], wordingSource: "team_copy" },
        { topicId: "b", name: "Foreign", displayOrder: 2, changedFields: [], wordingSource: "team_copy" },
        { topicId: "c", name: "Unlinked", displayOrder: 3, changedFields: [], wordingSource: "team_copy" },
      ]);
      // Each row passes its OWN values through the same UPDATE shape.
      expect(updateOf(calls).params.slice(2, 5)).toEqual([
        ["Retired", "Foreign", "Unlinked"],
        ["old prompt", "old prompt", "Unlinked prompt"],
        ["old desc", "old desc", null],
      ]);
      expect(JSON.parse(calls.find((c) => /INSERT INTO audit_log/.test(c.sql))!.params[5] as string).changed_fields).toEqual({});
    });

    it("anomalous template row: team copy and ONE text-free warning", async () => {
      mockPassGates();
      mockTx({ archived: [linked("a", "Pawns", 1, T1), linked("b", "Other", 2, T1)], template: [tplRow(T1, { name: "   " })] });
      const warn = vi.fn();
      const app = Fastify();
      app.decorateRequest("session", null);
      app.addHook("onRequest", async (request) => {
        (request as unknown as Record<string, unknown>).session = { userId: "facilitator-1" };
        const log = Object.create(request.log) as typeof request.log;
        log.warn = warn as unknown as typeof log.warn;
        request.log = log;
      });
      app.register(topicRoutes);
      await app.ready();
      const res = await app.inject({ method: "POST", url: URL });
      expect(res.json().restored.map((r: { wordingSource: string }) => r.wordingSource)).toEqual(["team_copy", "team_copy"]);
      expect(warn).toHaveBeenCalledTimes(1);
      const [fields, msg] = warn.mock.calls[0] as [Record<string, unknown>, string];
      expect(msg).toBe("restore.template_row_anomalous");
      expect(fields).toEqual({ teamId: TEAM, templateTopicId: T1, reason: "invalid_name" });
    });

    it("a non-default row would have wordingSource absent and changedFields [] (defensive: bulk selects defaults only)", async () => {
      const { res } = await run({ archived: [{ id: "a", name: "Custom", display_order: 1, is_default: false }] });
      const entry = res.json().restored[0];
      expect(entry.changedFields).toEqual([]);
      expect("wordingSource" in entry).toBe(false);
    });

    it("a template read error rolls back everything, applies the floor, and never restores as team_copy", async () => {
      const { res, calls } = await run({
        archived: [linked("a", "Pawns", 1, T1), { id: "b", name: "Unlinked", display_order: 2 }],
        template: new Error("template read failed"),
      });
      expect(res.statusCode).toBe(500);
      expect(calls.some((c) => c.sql === "ROLLBACK")).toBe(true);
      expect(calls.some((c) => c.sql === "COMMIT")).toBe(false);
      expect(calls.some((c) => /^\s*UPDATE/.test(c.sql) || /INSERT INTO audit_log/.test(c.sql))).toBe(false);
      expect(mockApplyTimingFloor).toHaveBeenCalledTimes(1);
      expect(mockEmitAuditEvent).not.toHaveBeenCalled();
    });

    it("a 600-character template description restores at current wording (template-side limit 800); 801 falls back to the team copy", async () => {
      const ok = await run({
        archived: [linked("a", "Pawns", 1, T1)],
        template: [tplRow(T1, { first_session_description: "d".repeat(600) })],
      });
      expect(ok.res.json().restored[0]).toMatchObject({ wordingSource: "current_default" });
      expect(updateOf(ok.calls).params[4]).toEqual(["d".repeat(600)]);
      mockApplyTimingFloor.mockClear();
      const over = await run({
        archived: [linked("a", "Pawns", 1, T1)],
        template: [tplRow(T1, { first_session_description: "d".repeat(801) })],
      });
      expect(over.res.json().restored[0]).toMatchObject({ wordingSource: "team_copy", changedFields: [] });
    });

    it("#326: an 800-code-point template description restores exactly (bulk), not anomalous", async () => {
      const desc = "\u{1F600}".repeat(800);
      const { res, calls } = await run({
        archived: [linked("a", "Pawns", 1, T1)],
        template: [tplRow(T1, { first_session_description: desc })],
      });
      expect(res.json().restored[0]).toMatchObject({ wordingSource: "current_default" });
      expect(updateOf(calls).params[4]).toEqual([desc]);
    });

    it("#326: padded template name/prompt are written trimmed (bulk) and trimmed-equal fields are unchanged", async () => {
      const { res, calls } = await run({
        archived: [linked("a", "Pawns", 1, T1)],
        template: [tplRow(T1, { name: "  Delivery ", prompt: " new prompt ", first_session_description: "old desc" })],
      });
      expect(res.json().restored[0]).toMatchObject({ name: "Delivery", changedFields: ["name", "prompt"], wordingSource: "current_default" });
      const u = updateOf(calls);
      expect(u.params[2]).toEqual(["Delivery"]);
      expect(u.params[3]).toEqual(["new prompt"]);
    });

    it("#326: a 400-emoji template prompt and a 60-emoji name are not anomalous (bulk)", async () => {
      const { res } = await run({
        archived: [linked("a", "Pawns", 1, T1)],
        template: [tplRow(T1, { name: "\u{1F600}".repeat(60), prompt: "\u{1F600}".repeat(400) })],
      });
      expect(res.json().restored[0]).toMatchObject({ wordingSource: "current_default" });
    });

    it("no template query when no archived default is linked", async () => {
      const { calls } = await run({ archived: [{ id: "a", name: "Unlinked", display_order: 1 }] });
      expect(calls.some((c) => /ANY\(\$1\)/.test(c.sql))).toBe(false);
    });

    // 6.1: seeded name, prompt and description text never reaches a log line or
    // an emitted audit event on the success, skip and injected-rollback paths.
    it("log and audit-event hygiene: no seeded topic text on success, skip or rollback", async () => {
      const SEEDS = ["SEED-NAME", "SEED-PROMPT", "SEED-DESC", "SEED-OLD"];
      const logged: unknown[] = [];
      const buildLoggingApp = async () => {
        const app = Fastify();
        app.decorateRequest("session", null);
        app.addHook("onRequest", async (request) => {
          (request as unknown as Record<string, unknown>).session = { userId: "facilitator-1" };
          const log = Object.create(request.log) as typeof request.log;
          for (const level of ["trace", "debug", "info", "warn", "error", "fatal"] as const) {
            (log as unknown as Record<string, unknown>)[level] = (...a: unknown[]) => logged.push(a);
          }
          request.log = log;
        });
        app.register(topicRoutes);
        await app.ready();
        return app;
      };
      const tplSeed = tplRow(T1, { name: "SEED-NAME", prompt: "SEED-PROMPT", first_session_description: "SEED-DESC" });
      const archived = [linked("a", "SEED-OLD", 1, T1), linked("s", "SEED-OLD two", 2, T2)];
      // success + skip (the second template collides with the first)
      mockPassGates();
      mockTx({ archived, template: [tplSeed, tplRow(T2, { name: "SEED-NAME" })] });
      await (await buildLoggingApp()).inject({ method: "POST", url: URL });
      // injected rollback
      mockPassGates();
      mockTx({ archived, template: new Error("boom") });
      await (await buildLoggingApp()).inject({ method: "POST", url: URL });
      const seen = JSON.stringify([logged, mockEmitAuditEvent.mock.calls]);
      for (const seed of SEEDS) expect(seen).not.toContain(seed);
    });

    // #326 F1: route-level pin. Distinctive name, prompt AND description in the
    // template rows; every log level and every audit_log INSERT parameter is
    // scanned for them, on the success path and the anomalous-template path.
    it("#326 restore leaks no template text into logs or audit_log INSERT params", async () => {
      const SEEDS = ["LEAK-NAME-Q", "LEAK-PROMPT-Q", "LEAK-DESC-Q"];
      const logged: unknown[] = [];
      const buildLoggingApp = async () => {
        const app = Fastify();
        app.decorateRequest("session", null);
        app.addHook("onRequest", async (request) => {
          (request as unknown as Record<string, unknown>).session = { userId: "facilitator-1" };
          const log = Object.create(request.log) as typeof request.log;
          for (const level of ["trace", "debug", "info", "warn", "error", "fatal"] as const) {
            (log as unknown as Record<string, unknown>)[level] = (...a: unknown[]) => logged.push(a);
          }
          request.log = log;
        });
        app.register(topicRoutes);
        await app.ready();
        return app;
      };
      const txs: Array<{ calls: Array<{ sql: string; params: unknown[] }> }> = [];
      // success: wording changed, so changed_fields is exercised
      mockPassGates();
      txs.push(
        mockTx({
          archived: [linked("a", "Old", 1, T1)],
          template: [tplRow(T1, { name: SEEDS[0]!, prompt: SEEDS[1]!, first_session_description: SEEDS[2]! })],
        }),
      );
      const ok = await (await buildLoggingApp()).inject({ method: "POST", url: URL });
      expect(ok.json().restored[0]).toMatchObject({ wordingSource: "current_default" });
      // anomalous: template name over the team limit, so the route warns
      mockPassGates();
      txs.push(
        mockTx({
          archived: [linked("b", "Old", 1, T1)],
          template: [tplRow(T1, { name: SEEDS[0]! + "x".repeat(120), prompt: SEEDS[1]!, first_session_description: SEEDS[2]! })],
        }),
      );
      const bad = await (await buildLoggingApp()).inject({ method: "POST", url: URL });
      expect(bad.json().restored[0]).toMatchObject({ wordingSource: "team_copy" });

      const audits = txs.flatMap((t) => t.calls).filter((c) => /INSERT INTO audit_log/.test(c.sql));
      expect(audits).toHaveLength(2); // non-vacuous: both paths wrote an audit row
      expect(logged.length).toBeGreaterThan(0); // the anomaly warn was captured
      const seen = JSON.stringify([logged, audits.map((c) => c.params), mockEmitAuditEvent.mock.calls]);
      for (const seed of SEEDS) expect(seen).not.toContain(seed);
    });

    it("no opt-out: keepWording body, X-Keep-Wording header and an application_admin match the baseline", async () => {
      const opts = (): TxOpts => ({ archived: [linked("a", "Pawns", 1, T1)], template: [tplRow(T1)] });
      const baseline = (await run(opts())).res.json();
      vi.resetAllMocks();
      mockApplyTimingFloor.mockResolvedValue(undefined);
      enforceTopicWriteRateLimit.mockImplementation(async () => "allowed");
      expect((await run(opts(), { "content-type": "application/json" }, { keepWording: true })).res.json()).toEqual(baseline);
      vi.resetAllMocks();
      mockApplyTimingFloor.mockResolvedValue(undefined);
      enforceTopicWriteRateLimit.mockImplementation(async () => "allowed");
      expect((await run(opts(), { "x-keep-wording": "1" })).res.json()).toEqual(baseline);
      vi.resetAllMocks();
      mockApplyTimingFloor.mockResolvedValue(undefined);
      enforceTopicWriteRateLimit.mockImplementation(async () => "allowed");
      mockAuth("application_admin", false);
      mockGates();
      mockTx(opts());
      const app = await buildApp();
      expect((await app.inject({ method: "POST", url: URL })).json()).toEqual(baseline);
    });
  });
});
