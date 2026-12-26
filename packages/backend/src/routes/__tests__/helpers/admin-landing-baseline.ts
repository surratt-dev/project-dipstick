/**
 * admin-landing-team-directory (#202) task 0.2: the audit_log operations (and row counts) an
 * application administrator who is NOT a member of a team writes by viewing it, measured on the
 * unmodified code. Task 4.1 asserts the same set after the change.
 */
export const BASELINE_ADMIN_TEAM_VIEW_AUDIT = {
  "GET /api/v1/teams/:teamId": { "admin.team_detail_accessed": 1 },
  "GET /api/v1/teams/:teamId/members": { "admin.membership_list_accessed": 1 },
} as const;
