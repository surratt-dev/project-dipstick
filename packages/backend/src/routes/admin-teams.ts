import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { AdminTeamSummary, AdminTeamsResponse } from "@dipstick/shared";
import { db } from "../db.js";
import { isApplicationAdmin } from "../auth/role-map.js";
import { emitAuditEvent } from "../auth/audit-logger.js";
import { recordMaintenanceDenial } from "../auth/default-maintenance-denial-audit.js";
import type { SessionData } from "../auth/session-store.js";
import { applyTimingFloor } from "../content/timing-oracle.js";
import { DEFAULT_TOPICS_TEAM_ID } from "../sessions/default-topics.js";
import { buildErrorEnvelope } from "./error-envelope.js";

// ---------------------------------------------------------------------------
// GET /api/v1/admin/teams -- admin-team-directory (#202).
//
// The first endpoint that lists every team, for the administrator's /admin landing. It returns
// team METADATA ONLY, exactly five keys per team (AdminTeamSummary in @dipstick/shared, a locked
// contract: it must never become a cross-team comparison surface). No session counts, last-session
// date, vote, trend or action-item data, no per-user or facilitator identity, no creation date.
//
// Check order (same as admin-default-topics.ts):
//   1. authentication: the global authMiddleware onRequest hook answers 401 before this handler
//      (identical to an unknown /api/v1/admin/* path, decision B1; this route adds no 401 path);
//   2. live users.global_role read, every call, never the session store or a cache;
//   3. 403 ADMIN_AREA_ONLY for any non-admin, a body that never varies with the data (a missing
//      users row is the same 403), with a fail-open bounded denial audit row;
//   4. one list query, then a fail-closed success audit row, then the response.
// applyTimingFloor runs on every return of this handler. It equalizes the 403 and 200 paths for
// consistency with the sibling route; it is NOT a secrecy control (the caller knows their own
// role), so a slow 200 for a long list is not a defect.
// Cache-Control: no-store on every response (200, 403, 500).
// ---------------------------------------------------------------------------

const ROUTE = "/api/v1/admin/teams";
const NOT_ADMIN_MESSAGE = "Only an application administrator can view the team directory.";
const GENERIC_FAILURE_MESSAGE = "The team directory could not be loaded. Try again.";

/**
 * One statement, named columns, no SELECT *. The template team is excluded by id (a bind
 * parameter carrying DEFAULT_TOPICS_TEAM_ID: no id literal and no name comparison in the SQL).
 * Counts use only active memberships (removed_at IS NULL); engineeringManagerCount reads the
 * membership role, never users.global_role. ORDER BY is the lower-cased name in byte order
 * (COLLATE "C", so it does not depend on the database locale), then id as a defensive tie-break
 * (names are unique case- and whitespace-insensitively, migration 12).
 */
export const ADMIN_TEAMS_LIST_SQL = `SELECT t.id AS team_id,
       t.name AS name,
       (count(m.id) FILTER (WHERE m.removed_at IS NULL))::int AS member_count,
       (count(m.id) FILTER (WHERE m.removed_at IS NULL AND m.role = 'engineering_manager'))::int AS engineering_manager_count,
       (t.deactivated_at IS NOT NULL) AS deactivated
  FROM teams t
  LEFT JOIN team_memberships m ON m.team_id = t.id
 WHERE t.id <> $1
 GROUP BY t.id, t.name, t.deactivated_at
 ORDER BY lower(t.name) COLLATE "C", t.id`;

interface TeamRow {
  team_id: string;
  name: string;
  member_count: number;
  engineering_manager_count: number;
  deactivated: boolean;
}

/** Built field by field, never spread: a new teams column cannot reach the response. */
function toSummary(row: TeamRow): AdminTeamSummary {
  return {
    teamId: row.team_id,
    name: row.name,
    memberCount: row.member_count,
    engineeringManagerCount: row.engineering_manager_count,
    deactivated: row.deactivated,
  };
}

async function send(
  reply: FastifyReply,
  startTime: number,
  status: number,
  body: unknown,
): Promise<FastifyReply> {
  await applyTimingFloor(startTime);
  return reply.code(status).header("Cache-Control", "no-store").send(body);
}

/** The generic 500: no SQL, driver text, table name or count; the same shape whatever the database holds. */
async function sendFailure(request: FastifyRequest, reply: FastifyReply, startTime: number, err: unknown) {
  const envelope = buildErrorEnvelope("internal_error", GENERIC_FAILURE_MESSAGE, "ADMIN_TEAMS_FAILED");
  // The raw error is logged (by SQLSTATE class only when it has one), never sent.
  request.log.error(
    { correlationId: envelope.error.correlationId, sqlstate: (err as { code?: unknown } | null)?.code },
    "admin team directory failed",
  );
  return send(reply, startTime, 500, envelope);
}

export async function adminTeamsRoutes(app: FastifyInstance): Promise<void> {
  app.get(ROUTE, async (request, reply) => {
    const startTime = Date.now();
    reply.header("Cache-Control", "no-store");
    const session = request.session as unknown as SessionData;

    let globalRole: string | null;
    try {
      const result = await db.query<{ global_role: string }>(`SELECT global_role FROM users WHERE id = $1`, [
        session.userId,
      ]);
      globalRole = result.rows[0]?.global_role ?? null;
    } catch (err) {
      return sendFailure(request, reply, startTime, err);
    }

    if (!isApplicationAdmin(globalRole)) {
      const envelope = buildErrorEnvelope("forbidden", NOT_ADMIN_MESSAGE, "ADMIN_AREA_ONLY");
      // family, operation, reason and the route template are call-site constants, never request data.
      await recordMaintenanceDenial({
        log: request.log,
        actorUserId: session.userId,
        actorGlobalRole: globalRole,
        actorIp: request.ip,
        method: "GET",
        routeTemplate: ROUTE,
        correlationId: envelope.error.correlationId,
        family: ROUTE,
        operation: "admin.teams_list_denied",
        reason: "ADMIN_AREA_ONLY",
      });
      return send(reply, startTime, 403, envelope);
    }

    let teams: AdminTeamSummary[];
    try {
      const result = await db.query<TeamRow>(ADMIN_TEAMS_LIST_SQL, [DEFAULT_TOPICS_TEAM_ID]);
      teams = result.rows.map(toSummary);

      // Fail-closed success audit, like admin.membership_list_accessed and admin.topic_config_accessed:
      // a plain awaited INSERT after the read and before the response, metadata EXACTLY { team_count }
      // (no ids, no names). If it fails, the caller gets the generic 500 and no team data.
      await db.query(
        `INSERT INTO audit_log
           (actor_user_id, actor_global_role, actor_ip, operation, team_id, metadata)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          session.userId,
          "application_admin",
          request.ip,
          "admin.teams_listed",
          null,
          JSON.stringify({ team_count: teams.length }),
        ],
      );
      emitAuditEvent(request.log, "admin.teams_listed", {
        actorUserId: session.userId,
        actorGlobalRole: "application_admin",
        actorIp: request.ip,
        teamCount: teams.length,
      });
    } catch (err) {
      return sendFailure(request, reply, startTime, err);
    }

    const body: AdminTeamsResponse = { teams };
    return send(reply, startTime, 200, body);
  });
}
