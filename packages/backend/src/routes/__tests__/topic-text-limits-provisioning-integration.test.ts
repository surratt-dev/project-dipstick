import { describe, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { probeInfra, requireInfraOrThrow, SENTINEL_TEAM_ID } from "./helpers/real-db.js";
import { useMaintenanceTemplate } from "./helpers/maintenance-test-hygiene.js";
import { TEMPLATE_TOPIC_LIMITS, TEAM_TOPIC_LIMITS } from "@dipstick/shared";

// ---------------------------------------------------------------------------
// reconcile-topic-text-limits (#326) task 2.7, AC-7: provisioning copies the
// template's text unchanged. CHARACTERIZATION ONLY: green with no production
// change. The copy is SQL (INSERT ... SELECT), so it can only be shown against
// real Postgres; like every real-DB file this skips when Postgres/Redis are
// not up. Edits one template default by direct UPDATE; useMaintenanceTemplate
// holds the template lock and restores the template after each test.
// ---------------------------------------------------------------------------

const infraUp = await probeInfra();
requireInfraOrThrow(infraUp, "topic-text-limits-provisioning-integration.test.ts");

const EMOJI = "\u{1F600}";

describe.skipIf(!infraUp)("provisioning copies maximal template text unchanged (real Postgres, #326 AC-7)", () => {
  const h = useMaintenanceTemplate();
  const db = () => h.mods.db;

  /** Makes the first active template default carry a maximal prompt and description; returns its id. */
  async function maximiseTemplateDefault(): Promise<{ id: string; prompt: string; description: string }> {
    const prompt = EMOJI.repeat(TEMPLATE_TOPIC_LIMITS.prompt);
    const description = EMOJI.repeat(TEAM_TOPIC_LIMITS.description);
    const id = (
      await db().query<{ id: string }>(
        `SELECT id FROM topics WHERE team_id = $1 AND is_default = true AND status = 'active' ORDER BY display_order, id LIMIT 1`,
        [SENTINEL_TEAM_ID],
      )
    ).rows[0]!.id;
    await db().query(`UPDATE topics SET prompt = $2, first_session_description = $3 WHERE id = $1`, [id, prompt, description]);
    return { id, prompt, description };
  }

  async function copyOf(teamId: string, templateId: string) {
    return (
      await db().query<{ prompt: string; first_session_description: string | null }>(
        `SELECT prompt, first_session_description FROM topics WHERE team_id = $1 AND template_topic_id = $2`,
        [teamId, templateId],
      )
    ).rows;
  }

  it("team creation copies a 400-emoji prompt and an 800-emoji description exactly", async () => {
    const t = await maximiseTemplateDefault();
    const owner = await h.fx.user("facilitator");
    const app = await h.appFor(owner);
    const res = await app.inject({ method: "POST", url: "/api/v1/teams", payload: { name: `Limits ${randomUUID()}` } });
    expect(res.statusCode).toBe(201);
    const teamId = res.json().teamId as string;
    h.fx.track(teamId);

    const rows = await copyOf(teamId, t.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.prompt).toBe(t.prompt);
    expect(rows[0]!.first_session_description).toBe(t.description);
  });

  it("assign-defaults copies a 400-emoji prompt and an 800-emoji description exactly", async () => {
    const t = await maximiseTemplateDefault();
    const owner = await h.fx.user("facilitator");
    const teamId = await h.fx.team(owner); // no topics: the zero-topic state assign-defaults serves
    const admin = await h.fx.user("application_admin");
    const app = await h.appFor(admin);
    const res = await app.inject({ method: "POST", url: `/api/v1/teams/${teamId}/topics/assign-defaults` });
    expect(res.statusCode).toBe(201);

    const rows = await copyOf(teamId, t.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.prompt).toBe(t.prompt);
    expect(rows[0]!.first_session_description).toBe(t.description);
  });
});
