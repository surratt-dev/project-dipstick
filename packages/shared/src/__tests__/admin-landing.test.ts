import { describe, it, expect, expectTypeOf } from "vitest";
import { resolveLanding } from "../index.js";
import type { AdminTeamSummary, AdminTeamsResponse, AuthSession } from "../index.js";

// ---------------------------------------------------------------------------
// admin-landing-team-directory (#202) task 1.1.
// ---------------------------------------------------------------------------

describe("AdminTeamSummary is locked to exactly five keys", () => {
  // Compile-time: `Record<keyof AdminTeamSummary, true>` must list every key and no other, so adding
  // or removing a key in the interface fails the shared build (tsc) before any test runs.
  const FIVE_KEYS: Record<keyof AdminTeamSummary, true> = {
    teamId: true,
    name: true,
    memberCount: true,
    engineeringManagerCount: true,
    deactivated: true,
  };

  it("has exactly teamId, name, memberCount, engineeringManagerCount, deactivated", () => {
    expect(Object.keys(FIVE_KEYS).sort()).toEqual(
      ["deactivated", "engineeringManagerCount", "memberCount", "name", "teamId"].sort(),
    );
    expectTypeOf<keyof AdminTeamSummary>().toEqualTypeOf<
      "teamId" | "name" | "memberCount" | "engineeringManagerCount" | "deactivated"
    >();
  });

  it("types each key as the contract says", () => {
    expectTypeOf<AdminTeamSummary["teamId"]>().toBeString();
    expectTypeOf<AdminTeamSummary["name"]>().toBeString();
    expectTypeOf<AdminTeamSummary["memberCount"]>().toBeNumber();
    expectTypeOf<AdminTeamSummary["engineeringManagerCount"]>().toBeNumber();
    expectTypeOf<AdminTeamSummary["deactivated"]>().toBeBoolean();
    expectTypeOf<AdminTeamsResponse>().toEqualTypeOf<{ teams: AdminTeamSummary[] }>();
  });
});

describe("AuthSession.canAdministerTeams", () => {
  it("is a required boolean next to canFacilitateSessions, with no raw role field", () => {
    expectTypeOf<AuthSession["canAdministerTeams"]>().toEqualTypeOf<boolean>();
    expectTypeOf<AuthSession>().not.toHaveProperty("globalRole");
    expectTypeOf<AuthSession["user"]>().not.toHaveProperty("globalRole");
  });
});

describe("resolveLanding: exhaustive precedence table (S-L, one definition)", () => {
  const firstTeamIds = [null, "team-1"] as const;
  const bools = [false, true] as const;

  const cases = firstTeamIds.flatMap((firstTeamId) =>
    bools.flatMap((canAdministerTeams) =>
      bools.map((canFacilitateSessions) => ({ firstTeamId, canAdministerTeams, canFacilitateSessions })),
    ),
  );

  it("covers all eight combinations", () => {
    expect(cases).toHaveLength(8);
  });

  it.each(cases)("%j", (input) => {
    const expected =
      input.firstTeamId !== null
        ? `/team/${input.firstTeamId}`
        : input.canAdministerTeams
          ? "/admin"
          : input.canFacilitateSessions
            ? "/sessions/new"
            : "/no-team";
    expect(resolveLanding(input)).toBe(expected);
  });

  it("a membership beats the admin and facilitator destinations", () => {
    expect(resolveLanding({ firstTeamId: "t", canAdministerTeams: true, canFacilitateSessions: true })).toBe("/team/t");
  });

  it("admin beats facilitator when both are set (combined-claims pin)", () => {
    expect(resolveLanding({ firstTeamId: null, canAdministerTeams: true, canFacilitateSessions: true })).toBe("/admin");
  });
});
