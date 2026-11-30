import { describe, it, expect } from "vitest";
import { Pool } from "pg";
import { probeInfra, requireInfraOrThrow, SENTINEL_TEAM_ID, sessionTopicRows } from "./helpers/real-db.js";
import { useMaintenanceTemplate } from "./helpers/maintenance-test-hygiene.js";

// ---------------------------------------------------------------------------
// restore-default-topics-current-template (#310) -- real Postgres.
//
// Single restore (TOPIC-005), bulk restore, TOPIC-002 appliedName, audit shape,
// fallbacks, locked-team, snapshots, and the concurrent-template-edit read
// (task 6.3). Edits the template by direct UPDATE under the shared template
// lock; useMaintenanceTemplate restores it from a snapshot after every test.
//
// The `topic.restored` / `topic.defaults_restored` audit shapes are pinned
// here: no production reader of either operation exists (design fact 7), so
// the #271 audit-reader inventory needs no edit.
// ---------------------------------------------------------------------------

const infraUp = await probeInfra();
requireInfraOrThrow(infraUp, "restore-current-wording-integration.test.ts");

interface TeamRow {
  id: string;
  name: string;
  prompt: string;
  first_session_description: string | null;
  status: string;
  template_topic_id: string | null;
  team_annotation: string | null;
  annotation_updated_by: string | null;
  annotation_updated_at: Date | null;
  updated_at: Date;
  is_default: boolean;
}

describe.skipIf(!infraUp)("restore at the current default wording (real Postgres, #310)", () => {
  const h = useMaintenanceTemplate();
  let tpl: Array<{ id: string; name: string; prompt: string; first_session_description: string | null }>;

  const db = () => h.mods.db;

  async function loadTemplate() {
    tpl = (
      await db().query(
        `SELECT id, name, prompt, first_session_description FROM topics
          WHERE team_id = $1 AND is_default = true AND status = 'active' ORDER BY display_order, id`,
        [SENTINEL_TEAM_ID],
      )
    ).rows;
    expect(tpl.length).toBeGreaterThanOrEqual(3);
  }

  async function editTemplate(id: string, f: { name?: string; prompt?: string; description?: string | null; status?: string }) {
    await db().query(
      `UPDATE topics SET name = COALESCE($2, name), prompt = COALESCE($3, prompt),
              first_session_description = CASE WHEN $4::boolean THEN $5 ELSE first_session_description END,
              status = COALESCE($6::topic_status, status),
              archived_at = CASE WHEN $6::text = 'archived' THEN now() ELSE archived_at END
        WHERE id = $1`,
      [id, f.name ?? null, f.prompt ?? null, f.description !== undefined, f.description ?? null, f.status ?? null],
    );
  }

  async function setup() {
    await loadTemplate();
    const actor = await h.fx.user("facilitator");
    const team = await h.fx.team(actor);
    await h.fx.unlock(team, actor);
    return { actor, team };
  }

  /** An archived linked default carrying the team's own (older) wording. */
  async function archivedLinked(team: string, templateId: string, over: { name?: string; order?: number } = {}) {
    const id = await h.fx.topic(team, {
      name: over.name ?? "Team copy name",
      prompt: "Team copy prompt?",
      displayOrder: over.order ?? 1,
      status: "archived",
      templateTopicId: templateId,
      annotation: "Our definition",
    });
    await db().query(`UPDATE topics SET first_session_description = 'Team copy description' WHERE id = $1`, [id]);
    return id;
  }

  async function row(id: string): Promise<TeamRow> {
    return (
      await db().query<TeamRow>(
        `SELECT id, name, prompt, first_session_description, status, template_topic_id, team_annotation,
                annotation_updated_by, annotation_updated_at, updated_at, is_default FROM topics WHERE id = $1`,
        [id],
      )
    ).rows[0]!;
  }

  const single = (team: string, topic: string) => `/api/v1/teams/${team}/topics/${topic}/restore`;
  const bulk = (team: string) => `/api/v1/teams/${team}/topics/restore-defaults`;

  async function auditOf(team: string, operation: string) {
    return (
      await db().query<{ metadata: Record<string, unknown> }>(
        `SELECT metadata FROM audit_log WHERE team_id = $1 AND operation = $2 ORDER BY "timestamp"`,
        [team, operation],
      )
    ).rows;
  }

  // -----------------------------------------------------------------------
  // Single restore
  // -----------------------------------------------------------------------
  it("single: applies the template's name, prompt and description; annotation, provenance and link untouched; audit has names only", async () => {
    const { actor, team } = await setup();
    const t = tpl[0]!;
    await editTemplate(t.id, { name: "Delivery Flow", prompt: "New prompt text?", description: "New description" });
    const id = await archivedLinked(team, t.id);
    const before = await row(id);

    const res = await (await h.appFor(actor)).inject({ method: "POST", url: single(team, id) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      topicId: id,
      name: "Delivery Flow",
      status: "active",
      changedFields: ["name", "prompt", "firstSessionDescription"],
      wordingSource: "current_default",
    });

    const after = await row(id);
    expect(after).toMatchObject({
      name: "Delivery Flow",
      prompt: "New prompt text?",
      first_session_description: "New description",
      status: "active",
      template_topic_id: t.id,
      team_annotation: "Our definition",
      is_default: true,
    });
    expect(after.annotation_updated_by).toBe(before.annotation_updated_by);
    expect(after.annotation_updated_at).toEqual(before.annotation_updated_at);
    expect(after.updated_at.getTime()).toBeGreaterThan(before.updated_at.getTime()); // D20

    const audit = await auditOf(team, "topic.restored");
    expect(audit).toHaveLength(1);
    expect(audit[0]!.metadata).toEqual({ topic_id: id, changed_fields: ["name", "prompt", "firstSessionDescription"] });
    const raw = JSON.stringify(audit);
    for (const text of ["Delivery Flow", "New prompt text", "New description", "Team copy", "Our definition"]) {
      expect(raw).not.toContain(text);
    }
  });

  it("single: a template equal to the team copy reports changedFields [] and leaves updated_at alone", async () => {
    const { actor, team } = await setup();
    const t = tpl[1]!;
    const id = await h.fx.topic(team, { name: t.name, prompt: t.prompt, displayOrder: 1, status: "archived", templateTopicId: t.id });
    await db().query(`UPDATE topics SET first_session_description = $2 WHERE id = $1`, [id, t.first_session_description]);
    const before = await row(id);

    const res = await (await h.appFor(actor)).inject({ method: "POST", url: single(team, id) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ changedFields: [], wordingSource: "current_default" });
    expect((await row(id)).updated_at).toEqual(before.updated_at);
    expect((await auditOf(team, "topic.restored"))[0]!.metadata).toEqual({ topic_id: id, changed_fields: [] });
  });

  it("single: a renamed template colliding with an active topic is 409 on the template name; row unchanged, no audit row", async () => {
    const { actor, team } = await setup();
    const t = tpl[0]!;
    await editTemplate(t.id, { name: "Delivery Flow", prompt: "New prompt?" });
    const id = await archivedLinked(team, t.id, { name: "Pawns" });
    await h.fx.topic(team, { name: "delivery flow", displayOrder: 1 });
    const before = await row(id);

    const res = await (await h.appFor(actor)).inject({ method: "POST", url: single(team, id) });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("TOPIC_NAME_ACTIVE");
    expect(res.json().error.message).toBe(
      '"Delivery Flow" (restoring "Pawns") is already in use by an active topic. Archive that topic first, or leave this one archived.',
    );
    expect(await row(id)).toEqual(before);
    expect(await auditOf(team, "topic.restored")).toHaveLength(0);
  });

  it("single: without a collision the rename lands; an already-active restore does not overwrite", async () => {
    const { actor, team } = await setup();
    const t = tpl[0]!;
    await editTemplate(t.id, { name: "Delivery Flow" });
    const id = await archivedLinked(team, t.id, { name: "Pawns" });
    const app = await h.appFor(actor);
    expect((await app.inject({ method: "POST", url: single(team, id) })).statusCode).toBe(200);
    await editTemplate(t.id, { name: "Changed Again", prompt: "Again?" });
    const again = await app.inject({ method: "POST", url: single(team, id) });
    expect(again.statusCode).toBe(422);
    expect(again.json().error.code).toBe("TOPIC_ALREADY_ACTIVE");
    expect(await row(id)).toMatchObject({ name: "Delivery Flow", status: "active" });
  });

  it("single: retired, missing, unlinked and foreign-linked rows restore the team copy; custom has no wordingSource", async () => {
    const { actor, team } = await setup();
    const app = await h.appFor(actor);

    // retired: the template row is archived.
    await editTemplate(tpl[0]!.id, { name: "Retired Name", status: "archived" });
    const retired = await archivedLinked(team, tpl[0]!.id, { name: "Team retired", order: 1 });
    // foreign: linked to ANOTHER real team's ACTIVE topic. FK allows any topic; the CHECK needs is_default.
    const other = await h.fx.team(await h.fx.user("facilitator"));
    const foreignTarget = await h.fx.topic(other, { name: "OTHER TEAM SECRET", prompt: "OTHER PROMPT?", displayOrder: 1, isDefault: true });
    const foreign = await h.fx.topic(team, { name: "Team foreign", prompt: "Mine?", displayOrder: 2, status: "archived", isDefault: true });
    await db().query(`UPDATE topics SET template_topic_id = $2 WHERE id = $1`, [foreign, foreignTarget]);
    // unlinked default and a custom topic.
    const unlinked = await h.fx.topic(team, { name: "Team unlinked", prompt: "Unlinked?", displayOrder: 3, status: "archived", isDefault: true });
    const custom = await h.fx.topic(team, { name: "Team custom", prompt: "Custom?", displayOrder: 4, status: "archived" });

    for (const [id, name, prompt] of [
      [retired, "Team retired", "Team copy prompt?"],
      [foreign, "Team foreign", "Mine?"],
      [unlinked, "Team unlinked", "Unlinked?"],
    ] as const) {
      const res = await app.inject({ method: "POST", url: single(team, id) });
      expect(res.statusCode, id).toBe(200);
      expect(res.json()).toMatchObject({ name, changedFields: [], wordingSource: "team_copy" });
      expect(await row(id)).toMatchObject({ name, prompt, status: "active" });
      expect(res.body).not.toContain("OTHER TEAM SECRET");
    }
    const c = await app.inject({ method: "POST", url: single(team, custom) });
    expect(c.statusCode).toBe(200);
    expect(c.json().changedFields).toEqual([]);
    expect("wordingSource" in c.json()).toBe(false);
    await db().query(`UPDATE topics SET template_topic_id = NULL WHERE id = $1`, [foreign]);
  });

  it("single: TOPIC-005 called with a TEMPLATE topic id is the existing team-scoped 404", async () => {
    const { actor, team } = await setup();
    const res = await (await h.appFor(actor)).inject({ method: "POST", url: single(team, tpl[0]!.id) });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe("TOPIC_NOT_FOUND");
  });

  it("single: application_admin on a locked team is 409 TOPIC_CUSTOMIZATION_LOCKED and nothing is read or changed", async () => {
    await loadTemplate();
    const admin = await h.fx.user("application_admin");
    const owner = await h.fx.user("facilitator");
    const team = await h.fx.team(owner); // no completed session: locked
    const id = await archivedLinked(team, tpl[0]!.id);
    await editTemplate(tpl[0]!.id, { name: "Locked Rename" });
    const before = await row(id);
    const res = await (await h.appFor(admin)).inject({ method: "POST", url: single(team, id) });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("TOPIC_CUSTOMIZATION_LOCKED");
    expect(await row(id)).toEqual(before);
  });

  it("single: no opt-out (body, header, application_admin all apply the template)", async () => {
    const { team } = await setup();
    await editTemplate(tpl[0]!.id, { name: "Forced Name" });
    const admin = await h.fx.user("application_admin");
    const id = await archivedLinked(team, tpl[0]!.id);
    const res = await (await h.appFor(admin)).inject({
      method: "POST",
      url: single(team, id),
      headers: { "content-type": "application/json", "x-keep-wording": "1" },
      payload: { keepWording: true },
    });
    expect(res.statusCode).toBe(200);
    expect((await row(id)).name).toBe("Forced Name");
  });

  it("restore writes no template row and no session snapshot changes (completed and in-progress), and payloads carry no signal fields", async () => {
    const { actor, team } = await setup();
    await h.fx.topic(team, { name: "Custom active", displayOrder: 1 });
    const t = tpl[0]!;
    await editTemplate(t.id, { name: "Snapshot Rename", prompt: "Snapshot prompt?" });
    const id = await archivedLinked(team, t.id, { order: 2 });
    const app = await h.appFor(actor);
    const draft = await app.inject({ method: "POST", url: `/api/v1/teams/${team}/sessions/draft` });
    expect(draft.statusCode).toBe(201);
    const sessionId = draft.json().sessionId as string;
    expect((await app.inject({ method: "POST", url: `/api/v1/teams/${team}/sessions/${sessionId}/advance` })).statusCode).toBe(200);
    const snapBefore = await sessionTopicRows(db(), sessionId);
    const templateBefore = JSON.stringify((await db().query(`SELECT * FROM topics WHERE team_id = $1 ORDER BY id`, [SENTINEL_TEAM_ID])).rows);

    // The room is open, so single restore is blocked by the lock gate or succeeds; either way snapshots must not change.
    await app.inject({ method: "POST", url: single(team, id) });
    await app.inject({ method: "POST", url: bulk(team) });
    expect(await sessionTopicRows(db(), sessionId)).toEqual(snapBefore);
    expect(JSON.stringify(snapBefore)).not.toMatch(/changedFields|wordingSource/);
    expect(JSON.stringify((await db().query(`SELECT * FROM topics WHERE team_id = $1 ORDER BY id`, [SENTINEL_TEAM_ID])).rows)).toBe(templateBefore);
  });

  // -----------------------------------------------------------------------
  // Bulk restore
  // -----------------------------------------------------------------------
  it("bulk: mixed classes in ONE statement; applies template wording, preserves a NULL description, team-copy rows unchanged", async () => {
    const { actor, team } = await setup();
    await editTemplate(tpl[0]!.id, { name: "Bulk Renamed", prompt: "Bulk new prompt?", description: null });
    await editTemplate(tpl[1]!.id, { status: "archived" }); // retired
    const a = await archivedLinked(team, tpl[0]!.id, { name: "Bulk old", order: 1 });
    const b = await archivedLinked(team, tpl[1]!.id, { name: "Bulk retired", order: 2 });
    const c = await h.fx.topic(team, { name: "Bulk unlinked", prompt: "U?", displayOrder: 3, status: "archived", isDefault: true });

    const res = await (await h.appFor(actor)).inject({ method: "POST", url: bulk(team) });
    expect(res.statusCode).toBe(200);
    expect(res.json().skipped).toEqual([]);
    expect(res.json().restored).toEqual([
      { topicId: a, name: "Bulk Renamed", displayOrder: 1, changedFields: ["name", "prompt", "firstSessionDescription"], wordingSource: "current_default" },
      { topicId: b, name: "Bulk retired", displayOrder: 2, changedFields: [], wordingSource: "team_copy" },
      { topicId: c, name: "Bulk unlinked", displayOrder: 3, changedFields: [], wordingSource: "team_copy" },
    ]);
    expect(await row(a)).toMatchObject({ name: "Bulk Renamed", prompt: "Bulk new prompt?", first_session_description: null, team_annotation: "Our definition", template_topic_id: tpl[0]!.id });
    expect(await row(b)).toMatchObject({ name: "Bulk retired", prompt: "Team copy prompt?", first_session_description: "Team copy description" });
    expect((await row(c)).first_session_description).toBeNull(); // NULL stays NULL

    const audit = await auditOf(team, "topic.defaults_restored");
    expect(audit).toHaveLength(1);
    expect(audit[0]!.metadata["changed_fields"]).toEqual({ [a]: ["name", "prompt", "firstSessionDescription"] });
    const raw = JSON.stringify(audit);
    for (const text of ["Bulk Renamed", "Bulk new prompt", "Bulk old", "Team copy", "Our definition"]) expect(raw).not.toContain(text);
  });

  it("bulk: a renamed template colliding with an active topic is skipped on the template name; duplicate linked rows keep the earlier", async () => {
    const { actor, team } = await setup();
    await editTemplate(tpl[0]!.id, { name: "Collide Name" });
    await editTemplate(tpl[1]!.id, { name: "Dup Name" });
    await h.fx.topic(team, { name: "collide name", displayOrder: 1 });
    const collider = await archivedLinked(team, tpl[0]!.id, { name: "Old A", order: 2 });
    const d1 = await archivedLinked(team, tpl[1]!.id, { name: "Dup one", order: 3 });
    const d2 = await archivedLinked(team, tpl[1]!.id, { name: "Dup two", order: 4 });
    const before = await row(collider);

    const res = await (await h.appFor(actor)).inject({ method: "POST", url: bulk(team) });
    expect(res.statusCode).toBe(200);
    expect(res.json().restored.map((r: { topicId: string }) => r.topicId)).toEqual([d1]);
    expect(res.json().skipped).toEqual([
      { topicId: collider, name: "Collide Name", reason: "NAME_ACTIVE" },
      { topicId: d2, name: "Dup Name", reason: "NAME_ACTIVE" },
    ]);
    expect(await row(collider)).toEqual(before);
    expect((await row(d2)).status).toBe("archived");
  });

  it("bulk: a row linked to another real team's active topic restores as team_copy with none of that team's text", async () => {
    const { actor, team } = await setup();
    const other = await h.fx.team(await h.fx.user("facilitator"));
    const foreignTarget = await h.fx.topic(other, { name: "OTHER TEAM SECRET", prompt: "OTHER PROMPT?", displayOrder: 1, isDefault: true });
    const foreign = await h.fx.topic(team, { name: "Mine foreign", prompt: "Mine?", displayOrder: 1, status: "archived", isDefault: true });
    await db().query(`UPDATE topics SET template_topic_id = $2 WHERE id = $1`, [foreign, foreignTarget]);
    const res = await (await h.appFor(actor)).inject({ method: "POST", url: bulk(team) });
    expect(res.statusCode).toBe(200);
    expect(res.json().restored).toEqual([{ topicId: foreign, name: "Mine foreign", displayOrder: 1, changedFields: [], wordingSource: "team_copy" }]);
    expect(await row(foreign)).toMatchObject({ name: "Mine foreign", prompt: "Mine?" });
    expect(res.body).not.toContain("OTHER");
    await db().query(`UPDATE topics SET template_topic_id = NULL WHERE id = $1`, [foreign]);
  });

  it("single and bulk: a 600-character template description restores at current wording; 801 falls back", async () => {
    const { actor, team } = await setup();
    const app = await h.appFor(actor);
    await editTemplate(tpl[0]!.id, { description: "d".repeat(600) });
    const a = await archivedLinked(team, tpl[0]!.id, { name: "Long single" });
    const r1 = await app.inject({ method: "POST", url: single(team, a) });
    expect(r1.statusCode).toBe(200);
    expect(r1.json().wordingSource).toBe("current_default");
    expect((await row(a)).first_session_description).toBe("d".repeat(600));

    await editTemplate(tpl[1]!.id, { description: "e".repeat(800) });
    const b = await archivedLinked(team, tpl[1]!.id, { name: "Long bulk", order: 2 });
    await editTemplate(tpl[2]!.id, { description: "f".repeat(801) });
    const c = await archivedLinked(team, tpl[2]!.id, { name: "Too long", order: 3 });
    const r2 = await app.inject({ method: "POST", url: bulk(team) });
    expect(r2.statusCode).toBe(200);
    const byId = new Map((r2.json().restored as Array<{ topicId: string; wordingSource: string }>).map((e) => [e.topicId, e]));
    expect(byId.get(b)!.wordingSource).toBe("current_default");
    expect(byId.get(c)!.wordingSource).toBe("team_copy");
    expect((await row(b)).first_session_description).toBe("e".repeat(800));
    expect((await row(c)).first_session_description).toBe("Team copy description");
  });

  it("bulk: an anomalous template row falls back to the team copy", async () => {
    const { actor, team } = await setup();
    await editTemplate(tpl[0]!.id, { name: "x".repeat(101) });
    const id = await archivedLinked(team, tpl[0]!.id, { name: "Fallback" });
    const res = await (await h.appFor(actor)).inject({ method: "POST", url: bulk(team) });
    expect(res.json().restored).toEqual([{ topicId: id, name: "Fallback", displayOrder: 1, changedFields: [], wordingSource: "team_copy" }]);
  });

  // -----------------------------------------------------------------------
  // TOPIC-002 appliedName and defaultTopicsNotActive
  // -----------------------------------------------------------------------
  it("TOPIC-002: archived entries carry appliedName for every class; defaultTopicsNotActive lists the template name", async () => {
    const { actor, team } = await setup();
    await editTemplate(tpl[0]!.id, { name: "Applied Name", prompt: "SECRET-TPL-PROMPT?", description: "SECRET-TPL-DESC" });
    await editTemplate(tpl[1]!.id, { status: "archived" });
    const linked = await archivedLinked(team, tpl[0]!.id, { name: "Old linked", order: 1 });
    const retired = await archivedLinked(team, tpl[1]!.id, { name: "Old retired", order: 2 });
    const unlinked = await h.fx.topic(team, { name: "Old unlinked", displayOrder: 3, status: "archived", isDefault: true });
    const custom = await h.fx.topic(team, { name: "Old custom", displayOrder: 4, status: "archived" });

    const res = await (await h.appFor(actor)).inject({ method: "GET", url: `/api/v1/teams/${team}/topics/all` });
    expect(res.statusCode).toBe(200);
    const byId = new Map((res.json().archived as Array<{ topicId: string; name: string; appliedName: string }>).map((e) => [e.topicId, e]));
    expect(byId.get(linked)).toMatchObject({ name: "Old linked", appliedName: "Applied Name" });
    expect(byId.get(retired)).toMatchObject({ name: "Old retired", appliedName: "Old retired" });
    expect(byId.get(unlinked)!.appliedName).toBe("Old unlinked");
    expect(byId.get(custom)!.appliedName).toBe("Old custom");

    const listed = res.json().defaultTopicsNotActive as Array<{ topicId: string; name: string; isArchived: boolean }>;
    expect(listed.find((d) => d.topicId === linked)).toEqual({ topicId: linked, name: "Applied Name", isArchived: true });
    expect(listed.find((d) => d.topicId === retired)).toBeUndefined(); // archived template: not offered
    expect(res.body).not.toContain("SECRET-TPL"); // no template text but the name
  });

  it("TOPIC-002 / defaultTopicsNotActive: an unlinked default lists the template id, and restoring it answers 404, never 500", async () => {
    const { actor, team } = await setup();
    const res = await (await h.appFor(actor)).inject({ method: "GET", url: `/api/v1/teams/${team}/topics/all` });
    const listed = res.json().defaultTopicsNotActive as Array<{ topicId: string }>;
    expect(listed.map((d) => d.topicId)).toContain(tpl[0]!.id);
    const r = await (await h.appFor(actor)).inject({ method: "POST", url: single(team, tpl[0]!.id) });
    expect(r.statusCode).toBe(404);
  });

  it("TOPIC-002: a custom topic with a default's name no longer hides the default; another team's links do not affect the read", async () => {
    const { actor, team } = await setup();
    const other = await h.fx.team(await h.fx.user("facilitator"));
    await h.fx.topic(other, { name: "Theirs", displayOrder: 1, status: "archived", templateTopicId: tpl[0]!.id });
    await h.fx.topic(team, { name: tpl[1]!.name, displayOrder: 1, status: "archived" }); // custom, same name
    const res = await (await h.appFor(actor)).inject({ method: "GET", url: `/api/v1/teams/${team}/topics/all` });
    const names = (res.json().defaultTopicsNotActive as Array<{ name: string; topicId: string }>).map((d) => d.topicId);
    expect(names).toContain(tpl[0]!.id);
    expect(names).toContain(tpl[1]!.id);
  });

  // -----------------------------------------------------------------------
  // 6.3 Concurrency: the template read is a whole version
  // -----------------------------------------------------------------------
  it("a restore that reads the template while it alternates between two versions gets exactly one whole version", async () => {
    const { actor, team } = await setup();
    const t = tpl[0]!;
    const A = { name: "Version A", prompt: "Prompt A?", description: "Description A" };
    const B = { name: "Version B", prompt: "Prompt B?", description: "Description B" };
    await editTemplate(t.id, { name: A.name, prompt: A.prompt, description: A.description });

    const flipper = new Pool({ connectionString: process.env["DATABASE_URL"], max: 1 });
    let stop = false;
    const flipping = (async () => {
      let useB = true;
      while (!stop) {
        const v = useB ? B : A;
        await flipper.query(`UPDATE topics SET name = $2, prompt = $3, first_session_description = $4 WHERE id = $1`, [t.id, v.name, v.prompt, v.description]);
        useB = !useB;
      }
    })();

    try {
      const app = await h.appFor(actor);
      const seen = new Set<string>();
      for (let i = 0; i < 25; i++) {
        const id = await archivedLinked(team, t.id, { name: `Concurrent ${i}`, order: i + 1 });
        const res = await app.inject({ method: "POST", url: single(team, id) });
        expect(res.statusCode).toBe(200);
        const r = await row(id);
        const version = [r.name, r.prompt, r.first_session_description].join("|");
        expect([`${A.name}|${A.prompt}|${A.description}`, `${B.name}|${B.prompt}|${B.description}`]).toContain(version);
        seen.add(version);
        // Free the name so the next iteration's restore does not collide with this one.
        await db().query(`UPDATE topics SET status = 'archived', archived_at = now() WHERE id = $1`, [id]);
        await db().query(`UPDATE topics SET display_order = -display_order - 1000 WHERE id = $1`, [id]);
      }
      expect(seen.size).toBeGreaterThanOrEqual(1);
    } finally {
      stop = true;
      await flipping;
      await flipper.end();
    }
  }, 120_000);
});
