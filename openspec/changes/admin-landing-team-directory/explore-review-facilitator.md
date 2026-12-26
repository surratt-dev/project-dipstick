# Facilitator review (Priya Nair) — exploration notes for #202 Admin landing / team directory

## Framing
I'm not an admin and I don't run sessions through this screen. Most of #202 sits outside my live-session surface. My review therefore asks two things. Does this protect the session experience? Does it keep the admin from becoming a hidden third party in my room?

## What the notes get right
1. **Metadata-only directory, with last-session date explicitly refused.** A team that sees "last session: 5 weeks ago" next to its name in an admin list will read it as a compliance report. Keep that line.
2. **Capability flag, not `globalRole`.** This is consistent with how the app already works.
3. **No trend, vote or action-item links from the admin landing.** This matches my concern that the tool must not drift into performance reporting.
4. **Facilitator carve-out stays as is.** I must keep landing on `/sessions/new`. Changing that would be a regression for me.
5. **Dev convenience must not become a bypass (risk 9).** Agreed.

## Observations and concerns

### 1. The real pain point is a facilitator who can't get in, and that is under-explored
The notes treat the admin's zero-membership dead end as the bug. The same dead end hits facilitators. I facilitate for teams I don't belong to, so I have zero memberships. My path to `/sessions/new` depends on the `canFacilitateSessions` carve-out in the client.
- Do the redesigned precedence list and the new tests cover **my** path explicitly? The matrix says "role x membership x entry point". I'd like "facilitator, 0 memberships" named as a must-not-regress row at all three entry points. That includes direct `/no-team`.
- A refactor of the redirect logic is exactly where a facilitator regression slips in. If I land on a participant "no team" page minutes before a session, the tool has failed me when it matters most.

### 2. The combined admin and facilitator case is not moot for real people
The notes lean toward "RANK makes it admin-only, so the combined case doesn't arise." In practice, at a small company the person who keeps the machinery working is often also the person who facilitates. Devon himself might be one.
- If an IdP user with both claims silently loses facilitator capability, that's a surprising break. The `canFacilitateSessions` flag being false for them would look like a bug to the user, not a design choice.
- **Question:** is "admins cannot facilitate" a deliberate, documented rule? If it is, the spec should say so, and the admin landing should say so too. If it isn't, don't bake the assumption in quietly. The notes say it's a separate role-model decision. I agree, but record it as a known limitation in the proposal so nobody discovers it in production.

### 3. Admin-member landing: I think the recommendation is right, with one addition
Admins who are members keep their team landing. The notes mention an `/admin` link on `TeamPage`. Two usability concerns:
- **Facilitators and participants must never see the link.** The flag gates it, but this should be a test, not an intention.
- **The link must not show in a live session view or the facilitator control surface.** I don't want admin chrome near the reveal screen. It belongs only on the team home page.

### 4. What a team sees when an admin visits their page
Nothing in the notes covers whether participants can tell an admin has looked at their team page or member list. If admin access to `/team/:id` shows up in any member-visible way (a presence indicator, an audit entry visible to the team, a notification), it breaks psychological safety. If it doesn't, that's fine, and it's worth stating.
- **Question:** does an admin visiting `/team/:id` show up anywhere a team member can see? It shouldn't.
- Related: a non-member admin must not see a "Facilitate another team" block or a "Topics" link that suggests they can run or edit a session. The notes flag this (open question 6). I'd make it a requirement, not just a check. An admin who clicks "Topics" and hits a confusing 403 is a papercut. An admin who sees topic content is a rule violation.

### 5. Empty state and first-run experience
The empty-state copy depends on "where teams come from" (open question 7). That matters more than it looks. The new-team onboarding I care about starts with someone having a team to onboard. If the admin lands on an empty directory with no explanation of how a team gets created, a brand-new deployment feels broken on day one. Resolve this before writing copy. Also keep the copy in plain language: no jargon about "membership scopes" or "EM associations" on a page a new admin sees first.

### 6. Directory usability for the admin
- **Sort by name is fine for MVP.** But if there are many teams and no search, the admin scrolls. Fine for three teams, probably fine for a dozen. Note the threshold at which you'd revisit.
- **Deactivated teams:** show them, visibly marked, and keep them out of the way. An admin fixing memberships for a team that was just deactivated by mistake needs to find it. Hiding them makes recovery impossible from the UI.
- **Member count:** keep it. It helps the admin spot a team with zero members or one member, which is the typical sign of a broken setup.
- **EM presence:** useful to flag teams with no engineering manager association, but word it neutrally. "No EM linked" is fine. "Missing manager" sounds like a deficiency report.
- **Link target:** the directory goes to `/team/:id`. After the admin fixes a role, is there a way back to `/admin`? A back link or the persistent link from point 3 solves it. Otherwise the admin has to use the browser back button.

### 7. "Disappears into the background"
For me, the answer here is yes by omission. The admin landing doesn't touch live sessions at all, and that is the right outcome. The risk is indirect:
- Redirect logic is shared by every user at login. A regression there hits everyone before every session.
- Anything that adds latency or an extra redirect hop at login, such as an extra `/admin` bounce for non-admins, shows up for me every time.
- **Suggested addition:** state a non-regression requirement. For all non-admin users, post-login routing is unchanged in destination and in number of redirect hops.

### 8. Naming and copy
- "Team directory" is fine. Avoid "dashboard", "overview" or "reports" on this page, since those words invite the cross-team comparison use that the notes rightly reject.
- No participant copy on `/admin`, agreed. Also no facilitator copy such as "start a session".

## Questions
1. Is the facilitator, zero-membership path an explicit row in the test matrix at all three entry points?
2. Is "admins can't facilitate" a documented policy, or an accident of RANK? Will the combined-role user get any message explaining why they can't start a session?
3. Can anything an admin does on `/team/:id` (viewing, changing a role, adding an EM) be seen by that team's members in the UI? If a role change does show, is that intended?
4. Does an admin visiting `/team/:id` for a team they don't belong to see session-adjacent affordances (Topics, Facilitate, join link)?
5. How does a team come into existence today, and does the empty-state copy match it?
6. Do deactivated teams appear in the directory with a marker?
7. Does the admin have a way back from `/team/:id` to `/admin`?

## Suggested additions to the exploration
- Add "facilitator, 0 memberships" to the must-not-regress list, and a spec scenario for it.
- Add a non-regression requirement: non-admin post-login destinations and redirect-hop counts are unchanged.
- Record the combined admin and facilitator behaviour as an explicit, documented limitation (or decision) instead of "academic".
- Add a requirement that the admin link and any admin chrome appear only on the team home page, never in session or facilitator views.
- Add a requirement that non-member admins see no session-adjacent controls on `TeamPage` (Topics, Facilitate), tested.
- Add "no member-visible trace of admin viewing" as an explicit non-goal or constraint.
- Add a back-to-directory affordance on `/team/:id` for admins.
- Resolve "where teams come from" before drafting the empty-state copy.
- Keep neutral wording for EM presence and for deactivated teams. No deficiency framing.
- Keep the usability check with a real facilitator on the redirect change. It's small, but I'd like to confirm my login path still feels the same before it ships.

## Overall
The exploration is sound on scope discipline. It is thin on the facilitator login path, which is the highest-value thing to protect from a routing refactor. It is also thin on what team members might perceive from admin activity. With the additions above, I'd expect the tool to stay out of the way during sessions.
