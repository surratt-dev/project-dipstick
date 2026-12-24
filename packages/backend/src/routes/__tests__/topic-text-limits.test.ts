import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Mocks — must be defined before importing the module under test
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

// #184 5.4a: the topic-write rate limiter is replaced by the shared "allowed"
// stand-in (helpers/topic-write-rate-limit-mock.ts); see that file for why.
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
import { Writable } from "node:stream";
import { TEAM_TOPIC_LIMITS, TEMPLATE_TOPIC_LIMITS } from "@dipstick/shared";
import { topicRoutes } from "../topics.js";
import { enforceTopicWriteRateLimit } from "./helpers/topic-write-rate-limit-mock.js";

// ---------------------------------------------------------------------------
// reconcile-topic-text-limits (#326): Add custom topic limits, trim on write,
// body limit, and check order. Mocked db, same harness as topics.test.ts.
// ---------------------------------------------------------------------------
const URL = "/api/v1/teams/11111111-1111-4111-8111-111111111111/topics";
const VALID = { name: "Team Health", prompt: "How healthy does the team feel?", voteType: "finger" };

async function buildApp(logLines?: string[]) {
  const stream = new Writable({
    write(chunk, _enc, cb) {
      logLines?.push(String(chunk));
      cb();
    },
  });
  const app = logLines ? Fastify({ logger: { level: "debug", stream } }) : Fastify();
  app.decorateRequest("session", null);
  app.addHook("onRequest", async (request) => {
    (request as unknown as Record<string, unknown>).session = { userId: "facilitator-1" };
  });
  app.register(topicRoutes);
  await app.ready();
  return app;
}

function passGates() {
  mockDbQuery.mockResolvedValueOnce({ rows: [{ global_role: "facilitator", is_member: false }] });
  mockDbQuery.mockResolvedValueOnce({ rows: [{ id: "11111111-1111-4111-8111-111111111111" }] });
  mockDbQuery.mockResolvedValueOnce({ rows: [{ count: "1" }] });
}

function insertClient() {
  const rows = [
    { rows: [] },
    { rows: [] },
    { rows: [] },
    { rows: [{ next_display_order: 0 }] },
    { rows: [{ id: "topic-new-1", created_at: new Date("2026-09-29T00:00:00.000Z") }] },
    { rows: [] },
    { rows: [] },
  ];
  let i = 0;
  const query = vi.fn((..._a: unknown[]) => Promise.resolve(rows[i++] ?? { rows: [] }));
  mockDbConnect.mockResolvedValueOnce({ query, release: vi.fn() });
  return query;
}

function insertParams(query: ReturnType<typeof insertClient>): unknown[] {
  const call = query.mock.calls.find((c) => (c[0] as string).includes("INSERT INTO topics"));
  return call![1] as unknown[];
}

const emoji = (n: number) => "\u{1F600}".repeat(n);

async function post(payload: unknown, logLines?: string[]) {
  const app = await buildApp(logLines);
  return app.inject({ method: "POST", url: URL, payload: payload as object });
}

describe("Add custom topic: team text limits (#326)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("the team limits are 100/500/800", () => {
    expect(TEAM_TOPIC_LIMITS).toEqual({ name: 100, prompt: 500, description: 800 });
  });

  it("AC-2: description 800 -> 201, 801 -> 422 firstSessionDescription", async () => {
    passGates();
    insertClient();
    expect((await post({ ...VALID, firstSessionDescription: "d".repeat(800) })).statusCode).toBe(201);
    passGates();
    const res = await post({ ...VALID, firstSessionDescription: "d".repeat(801) });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.field).toBe("firstSessionDescription");
  });

  it("AC-3: name 100/101 and prompt 500/501", async () => {
    passGates();
    insertClient();
    expect((await post({ ...VALID, name: "n".repeat(100), prompt: "p".repeat(500) })).statusCode).toBe(201);
    passGates();
    const n = await post({ ...VALID, name: "n".repeat(101) });
    expect(n.statusCode).toBe(422);
    expect(n.json().error.field).toBe("name");
    passGates();
    const p = await post({ ...VALID, prompt: "p".repeat(501) });
    expect(p.statusCode).toBe(422);
    expect(p.json().error.field).toBe("prompt");
  });

  it("AC-6: 100/500/800 emoji and the template maximum (60/400/800 emoji) are accepted", async () => {
    passGates();
    insertClient();
    const full = await post({ ...VALID, name: emoji(100), prompt: emoji(500), firstSessionDescription: emoji(800) });
    expect(full.statusCode).toBe(201);
    passGates();
    insertClient();
    const tpl = await post({
      ...VALID,
      name: emoji(TEMPLATE_TOPIC_LIMITS.name),
      prompt: emoji(TEMPLATE_TOPIC_LIMITS.prompt),
      firstSessionDescription: emoji(TEMPLATE_TOPIC_LIMITS.description),
    });
    expect(tpl.statusCode).toBe(201);
  });

  it("AC-6: 101 emoji name, 501 emoji prompt, 801 emoji description are rejected", async () => {
    for (const [field, value] of [
      ["name", emoji(101)],
      ["prompt", emoji(501)],
      ["firstSessionDescription", emoji(801)],
    ] as const) {
      vi.clearAllMocks();
      passGates();
      const res = await post({ ...VALID, [field]: value });
      expect(res.statusCode).toBe(422);
      expect(res.json().error.field).toBe(field);
    }
  });

  it("a trimmed value over 2x the limit gets 422", async () => {
    passGates();
    const res = await post({ ...VALID, firstSessionDescription: "d".repeat(1601) });
    expect(res.statusCode).toBe(422);
  });

  it("AC-9: 422 messages contain their decimal limit and never the submitted value", async () => {
    const secret = "DISTINCTIVE-SECRET-VALUE";
    for (const [field, value, limit] of [
      ["name", secret + "n".repeat(100), 100],
      ["prompt", secret + "p".repeat(500), 500],
      ["firstSessionDescription", secret + "d".repeat(800), 800],
    ] as const) {
      vi.clearAllMocks();
      passGates();
      const res = await post({ ...VALID, [field]: value });
      expect(res.statusCode).toBe(422);
      const message = res.json().error.message as string;
      expect(message).toContain(String(limit));
      expect(message).not.toContain(secret);
    }
  });

  it("BA G3: the failing value is never logged", async () => {
    passGates();
    const lines: string[] = [];
    const secret = "NEVER-LOG-THIS-DESCRIPTION";
    const res = await post({ ...VALID, firstSessionDescription: secret + "d".repeat(801) }, lines);
    expect(res.statusCode).toBe(422);
    expect(lines.length).toBeGreaterThan(0); // the logger is live, so the scan is not vacuous
    expect(lines.join("")).not.toContain(secret);
  });
});

describe("Add custom topic: stored text is trimmed (#326 D4)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("800 code points plus trailing spaces is accepted and stored without the spaces", async () => {
    passGates();
    const q = insertClient();
    const res = await post({ ...VALID, firstSessionDescription: "d".repeat(800) + "   " });
    expect(res.statusCode).toBe(201);
    expect(insertParams(q)[5]).toBe("d".repeat(800));
  });

  it("padded name, prompt and description are stored trimmed", async () => {
    passGates();
    const q = insertClient();
    const res = await post({ name: "  N  ", prompt: "\n P \t", voteType: "finger", firstSessionDescription: "  D  " });
    expect(res.statusCode).toBe(201);
    const params = insertParams(q);
    expect(params[1]).toBe("N");
    expect(params[2]).toBe("P");
    expect(params[5]).toBe("D");
  });

  it("a whitespace-only description is stored null", async () => {
    passGates();
    const q = insertClient();
    const res = await post({ ...VALID, firstSessionDescription: "   " });
    expect(res.statusCode).toBe(201);
    expect(insertParams(q)[5]).toBeNull();
  });
});

describe("Add custom topic: body limit and check order (#326)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("a body over 32 KiB gets 413 and creates nothing", async () => {
    const res = await post({ ...VALID, firstSessionDescription: "d".repeat(800) + " ".repeat(100000) });
    expect(res.statusCode).toBe(413);
    expect(mockDbConnect).not.toHaveBeenCalled();
    expect(mockDbQuery).not.toHaveBeenCalled();
  });

  it("a maximal all-astral JSON-escaped Add body (100/500/800) is under the limit and gets 201", async () => {
    passGates();
    insertClient();
    const escaped = "\\uD83D\\uDE00";
    const raw =
      `{"name":"${escaped.repeat(100)}","prompt":"${escaped.repeat(500)}","voteType":"finger",` +
      `"firstSessionDescription":"${escaped.repeat(800)}"}`;
    expect(raw.length).toBeGreaterThan(16 * 1024);
    expect(raw.length).toBeLessThan(32 * 1024);
    const app = await buildApp();
    const res = await app.inject({ method: "POST", url: URL, headers: { "content-type": "application/json" }, payload: raw });
    expect(res.statusCode).toBe(201);
  });

  it("a non-member sending an 801-code-point description gets 403, consumes no rate-limit budget and never reaches the validator", async () => {
    mockDbQuery.mockResolvedValueOnce({ rows: [{ global_role: "engineer", is_member: false }] });
    mockDbQuery.mockResolvedValue({ rows: [] }); // denial audit inserts, if any
    const res = await post({ ...VALID, firstSessionDescription: "d".repeat(801) });
    expect(res.statusCode).toBe(403);
    expect(enforceTopicWriteRateLimit).not.toHaveBeenCalled();
    expect(res.json().error.field).toBeUndefined();
  });
});
