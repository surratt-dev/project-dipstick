# Proposal Review: Executive Stakeholder (Rachel Okonkwo)

**Change:** admin-landing-team-directory (#202)
**Focus:** Strategic alignment, proportionality, scope creep
**Verdict:** Approve with minor conditions

## Summary

I support this. It fixes a real adoption defect. A new Application Admin lands on participant copy that tells them to ask for a join link. That is a bad first impression for the person I need to keep the machinery running across teams. I would not defend it if it had come back as a bug in my org.

The proposal is also disciplined about the thing I care most about. Adding the first endpoint that lists every team is where a cross-team comparison view usually starts. The proposal fences that off. The fixed six-key set is a release blocker. There are no session counts, no "last session" date and no identity data. Admins get no view of votes, trends or action items. I am glad "Last session" was cut. I would have objected to it too, because it reads as a compliance report. That fits my point that this is the team's data, not management's reporting tool.

## Strategic alignment

- **Adoption:** Good. Onboarding the admin role cleanly supports my concern that nobody should hit a dead end on first use. The change is small and doesn't depend on a champion.
- **Access controls (non-negotiable for me):** Good. The endpoint is the gate and checks the role live on each call. The client flag only decides where to land. `globalRole` stays out of the client, and non-admins get no existence disclosure. Admins stay out of session content, which matches UC-01.
- **Surveillance risk:** The directory is team metadata only. The `memberCount` and `engineeringManagerCount` fields are acceptable because they are administrative. They do not describe anyone's performance.
- **Manager boundary:** Untouched. There is no admin facilitate or participate switch, and no dev bypass. Good.

## Proportionality

Scope is proportionate. It is one admin page, one read-only endpoint, one session flag and one routing precedence list. There is no migration. The non-goals list is long and deliberate (default topics UI, team create, pagination, admin participation, dev seed). That is the restraint I asked for.

## Concerns and requests

1. **Cost of the audit seam.** The change adds a denial-audit seam, a timing floor and a fail-open audit row for a read of team metadata. The denial audit is justified by the existence-disclosure rule. I ask the engineer to reuse the existing seam beside `default-maintenance-denial-audit.ts` and not build new infrastructure. If it grows beyond that, flag it to me.
2. **Known limitation: admins cannot facilitate.** An admin who is also a facilitator loses facilitation without warning. In a small org, the person who champions the practice may well hold both claims. That is a possible adoption risk and the one I'm most uneasy about. I accept the deferral because the role-model change belongs in its own issue. Please make sure a follow-up issue exists, and add some way to learn how often it happens. A pinned test is not enough. The alternative is silent confusion for a champion, and champions are my scarcest resource.
3. **Routing precedence change is public API.** Adding `canAdministerTeams` to `/auth/session` is small. Hop counts and destinations for non-admins must stay unchanged, and the proposal says so. I want that test to be a hard gate.
4. **"Admins with memberships land on the team page."** That is stated as unchanged and open to revisit. I agree. Don't revisit it inside this change.
5. **Follow-ups.** The non-goals say "follow-up issue" several times. Create those issues. Do not let them quietly become part of this change.

## Scope creep check

I see none. The one item to watch is the `TeamPage` "Admin" link and the hiding of the Facilitate block and Topics link for non-member admins. That is a legitimate consequence of the admin landing and not feature growth. Keep it to that.

## Conditions for approval

- The exact-key-set test stays a release blocker. Any future request to add fields such as session counts or last-session dates comes back to me.
- No new UI or endpoints beyond what is listed.
- Follow-up issues exist for the admin-and-facilitator combination and the default topics UI.
