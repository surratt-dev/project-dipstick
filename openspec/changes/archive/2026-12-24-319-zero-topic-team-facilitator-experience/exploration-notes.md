# Exploration notes: #319 Facilitator experience for a zero-topic team

Explorer: Devon Calloway (Internal Champion). Explore only; nothing implemented.
Revision 2: incorporates Priya Nair (facilitator) and Marcus Delgado (BA) reviews. Code-verified answers are marked **[verified]**.
Branch: agent-team/319-zero-topic-team-facilitator-experience

## What the issue assumes vs. what exists

The issue was drafted from #296 before checking. #200 (zero-topic-team-recovery) already shipped most of it.

| Issue question | Finding (code inspected) |
|---|---|
| Is there an actionable message on `NO_ACTIVE_TOPICS`? | **Yes, two layers.** Backend `routes/facilitator-sessions.ts` (~L83, ~L1063) answers 409 with a message chosen by lock state. Locked: "...Ask an application administrator to assign the default topics, then try again. Your session is saved." Unlocked: "Add or restore a topic on Topic Management...". Frontend `pages/DraftSessionHost.tsx` shows `NO_ACTIVE_TOPICS_COPY` (names both paths) plus a "Go to Topic Management" link, with "Open the room" disabled. Spec: `openspec/specs/session-creation/spec.md` ~L148-150, L587-614. |
| Does the open page update after assign-defaults? | **No automatic update.** `activeTopicCount` comes from `facilitator-state`, fetched on mount (`loadFacilitatorState`). No polling, no visibilitychange, no push. `noActiveTopics` (L309) disables the button. The only refetch is inside `beginOpenTheRoom`, which the disabled button cannot fire. So the facilitator is stuck on the disabled state until a manual reload. The spec's "never needs a page reload to recover" only covers the refetch-failed path (button stays enabled); it does not cover the success path where count is 0 and the button is disabled. This is the real gap. |
| Tell an admin which team, without a screenshot? | **Not done, and deliberately limited.** Backend messages carry no identifier by design (spec ~L596). The draft page shows `teamLabel = teamNameHint ?? "Team <uuid>"` (L308), where the name comes from router state only; on reload or bookmark it falls back to the raw UUID. There is no copy control and no deep link for the admin. `AuthErrorPage` shows a correlationId "Reference", but nothing equivalent here. |

## Who is the reader, and what do they do next?

```
Facilitator (other team's engineer, NOT a member of this team)
   |  opens draft page -> count 0 -> disabled + copy
   |  locked team: cannot fix it themselves (by design, HLA 8.1.1(g))
   v
tells application_admin (Slack/email, today: screenshot)
   v
admin: Topic Management for that team -> "Assign default topics" (POST .../assign-defaults)
   v
facilitator: ??? page still says "no topics" until reload
```

Note the draft page copy says "if the team's topics are locked, ask an application administrator". The facilitator does not know the lock state and the copy hedges. The backend's lock-aware message is only visible on the refetch-failed path, so the sharper "Your session is saved." reassurance rarely reaches the user. Worth checking whether the draft page could use it, or the reassurance moved into the page copy.

## Ritual constraints in play (Devon's lens)

- **Facilitator-from-another-team is load-bearing.** Any "tell the admin" aid must not give the facilitator extra power over the team (no self-service assign). Keep recovery admin-only for a locked team (HLA states facilitators deliberately have no self-service recovery there; on an unlocked team the facilitator may already add or restore topics, see Verified). Do not let this issue become a way to loosen that.
- **Topic customization lock / default set is the baseline.** Copy must keep presenting "restore the default set" as the fix, not "add your own topics" for a locked team.
- **App should disappear into the background.** No polling banners, toasts or notification chrome. A quiet refetch on return to the tab, only while in the zero-topic state, fits; timer polling, a modal or an alert does not.
- **No data that enables individual comparison.** Team identifier in a message is a team-level fact only. Do not add session, score or participant data to any "report to admin" text.
- **Draft stays a draft.** The session is saved; facilitator must not be induced to recreate it (which could create duplicate drafts).
- **Devon is not the help desk.** The expected zero-topic count is 0 (`docs/deployment.md` "Zero-topic teams"), so this is a rare path. Keep the fix small; do not build an admin-notification subsystem.

## Verified in code (answers to the reviewers' factual questions)

1. **Topic Management for a non-member facilitator [verified].** `GET /api/v1/teams/:teamId/topics/all` (`routes/content.ts` ~L759) uses `checkStandingFacilitatorOrAdminAuthorization`. A standing facilitator who is not a member is admitted (read view; 403 `FACILITATOR_IS_TEAM_MEMBER` applies only to members, who cannot facilitate their own team anyway). So the existing "Go to Topic Management" link is **not** a dead end or 403 for the facilitator. What they can *do* there depends on lock state: the add-topic path is open only after the team's first session is completed (`LOCK_MESSAGE`, `routes/topics.ts`); `assign-defaults` is `application_admin` only. My earlier line "facilitators have no self-service recovery" is true for a **locked** team only. On an unlocked team the facilitator can add or restore a topic.
2. **Admin opening the shared link [verified].** The same shared check admits `application_admin` whatever their membership (#208), and the admin read is audited (#232). The route `/team/:teamId/topics` (`App.tsx` L107) is `ProtectedRoute` only, so the admin lands on the right team's page. B3 stands. (Admin sees the Assign default topics action there; I did not retest the UI end to end, only the route and auth path.)
3. **Team name visibility [verified].** `GET /api/v1/teams/eligible-for-session` (`facilitator-sessions.ts` ~L2609-2680) returns `teamName` for **every** active non-member team to any facilitator. The name is therefore already known to the facilitator and is not a new disclosure to them. `facilitator-state` currently returns no name (the draft page gets it from router state only).
4. **Draft expiry [verified].** A draft not advanced within 24 hours becomes inaccessible at read time (lazy expiry). A wait for an admin is normally minutes to hours, so low risk. If the draft expires, the existing `detectSessionExpiry` path in `refetchFacilitatorState` already routes to reauth; no new handling needed. Decision: note in copy nothing about expiry.
5. **Refetch mechanics [verified].** `refetchFacilitatorState` does `setLoadState({status:"loaded", data})` with no intermediate loading state, so a recheck does not blank the page. On non-OK it returns `failed` (or `expired`), leaving state untouched. It is already silent and does not touch `advanceState`.
6. **Draft copy and lock state.** The page does not know lock state (`facilitator-state` has no lock field). Decision (BA item 3): **(a)** keep lock-agnostic copy; do not add lock state to the API.

## Decisions (resolving the former "leaning/optional" items)

**D1. Classification (BA 1).** New ADDED requirement, not a defect against spec L148. L148 correctly requires disabled on an explicit 0, and the "never needs a reload" line covers only the refetch-failed path. We are completing the intent for the success path. Spec delta: ADDED requirements in `session-creation`; no MODIFIED text unless the zero-topic requirement's wording must reference the recheck control (then a one-line MODIFIED).

**D2. Issue retitle (BA 2).** Yes. #319's "no actionable message" premise was already met by #200. Retitle to: "Facilitator can recover the draft page and name the team to an admin without a reload or screenshot."

**D3. Recovery, in both (Priya 2, BA R1/R2).** I accept Priya's point that the wait is the pain and that automatic recovery matters more than a button. Both ship:
- **Return refetch (primary):** on `visibilitychange` to visible (and window `focus`, coalesced to one request), only while `noActiveTopics`, one silent `refetchFacilitatorState`. No message on failure or on "still zero". At most one request per event; none while one is in flight; none when count > 0.
- **"Check again" button (fallback):** next to the zero-topic copy. Disabled while in flight. Shows inline "Checking…" then, if still 0, a brief non-modal "Still no active topics." in an `aria-live="polite"` `role="status"` line. On failure: the same quiet "Couldn't check just now. Try again." status line (calm, not `role="alert"`). On count > 0: copy, copy-message control and button disappear and "Open the room" enables, with no layout flash, no banner; an `aria-live="polite"` region announces "Ready to open the room" (visually quiet).
- **No timer polling, ever.** I remove the earlier "modest interval" language (BA). **Pushback:** polling stays rejected; Priya's nervous-click problem is solved by return refetch, not a timer.
- The layout must not shift: the status line reserves its slot.

**D4. Copy for the admin (Priya 8, 9; BA R3).** One control: **"Copy message for an administrator"** (merges B2 and B3).
- Clipboard text is exactly: `Team <name> has no active topics, so a session can't open. Please assign the default topics: <origin>/team/<teamId>/topics`. When the name is unavailable (see D5) the first sentence reads `This team has no active topics...`.
- Contains team name, team link, nothing else: no session, score, participant, draft or facilitator data (testable: assert clipboard string equality).
- Confirmation: inline `role="status"` "Message copied". If the clipboard API is unavailable or rejects, show the same text in a read-only, selectable field.
- Works after reload (uses route param, not router state).
- **Pushback on one point of Priya's "one tap":** keep it one control, but not zero-control. No auto-copy.

**D5. Team name (Priya 9, BA 5).** Decision: **include**, via an additive optional `teamName` on `facilitator-state`, used as the heading and in the copied message in place of "Team <uuid>". Rationale: [verified] name is already disclosed to this facilitator via `eligible-for-session`; the facilitator authorization on `facilitator-state` is unchanged; the field is additive and does not touch the 409 bodies. **This makes the change not strictly frontend-only** (a one-field, same-authorization backend addition plus contract note). It needs a Security sign-off line before the proposal merges. **Fallback if Security declines:** drop the name, keep link-only message, and replace the heading with "This team" rather than a raw UUID (a UUID heading is the defect Priya names; I agree).

**D6. Page copy (Priya 6, 7; BA R4; BA item 3).** Lead with the admin ask, keep the member path as a conditional second clause (see pushback), always include reassurance. Proposed wording (Devon sign-off needed on final text):

> This team has no active topics yet, so the room can't open. Your session is saved. Ask an application administrator to assign the team's default topics; the button below copies a message you can send. If this team has already run a session, you can add or restore a topic on [Topic Management].

No jargon (`NO_ACTIVE_TOPICS`, snapshot, assign-defaults) appears. "Your session is saved." is always present (Priya 7).
- **Pushback on dropping the Topic Management link/"add" path (Priya 5, 6):** [verified] the destination works for a non-member facilitator and, on an unlocked team, is the fastest fix. Removing it would turn a minutes-long wait into an admin dependency for no protective gain. What I accept: lead with the admin ask, and word the add path conditionally, since the page does not know lock state. The ritual constraint holds either way: the lock still blocks the facilitator server-side.

**D7. Out of scope, explicit non-goals (BA 4, 6, section 4).** Admin-notification subsystem, polling/push, correlationId or audit row on the 409 (spec says the 409 writes no audit row; #320/#131 territory), any `ActiveTopicsEmptyState` (admin view) change (no defect named), lock state in the API, and Priya's "other member or admin opens the same draft" question (separate issue).

## Requirements (carry into the proposal; BA R1-R5, amended)

- **R1 Recover without reload** per D3, including: the 409 path from `Open the room` is unchanged; if topics are archived again between recheck and click, the existing 409 and actionable message still apply and R1 must not hide them.
- **R2 Return refetch** per D3; in.
- **R3 Name the team** per D4/D5.
- **R4 Copy** per D6; final wording signed off by Devon.
- **R5 Guardrails:** facilitator gains no new ability (no enabled retry, no self-service assign); button stays disabled on an explicit 0; reload, recheck and copy never create a second draft; 409 bodies still carry no team identifier (existing tests unchanged); recheck in one tab does not disturb another; two facilitators on different drafts of the same team recover independently.
- **Usability criterion (Priya):** once an admin assigns defaults, the facilitator's next action is zero taps (return refetch) or one (Check again), then Open the room.

## Things that could go wrong if the design drifts

- Self-service recovery added "to be helpful" for a locked team (breaks the lock and the other-team rule's spirit).
- Team name/ID in the 409 body (spec forbids; tests pin it).
- Enabling the button to permit retry (spec: only an explicit 0 disables; a retry just 409s).
- Timer polling hammering `facilitator-state`.
- **"Check again" or the status line shifting layout, or any message that reads like an error** (Priya). This is a calm, expected, rare wait.
- Return-refetch failures surfacing errors; they must stay silent.
- A silent refetch on an expired draft triggers reauth; that is existing behavior and acceptable (the session did expire).

## Specs and docs to touch
- `openspec/specs/session-creation/spec.md`: ADDED requirements (recheck, return refetch, admin message, copy, guardrails).
- `facilitator-state` response: additive optional `teamName` (see D5); update `requirements/design/REST API Contract.md` if D5 stands.
- `requirements/High-Level Architecture.md` 8.1.1(g): wording "costs a wait on an administrator" remains accurate; the add path applies on unlocked teams only.

## Plan
- Lightweight pipeline. Frontend change in `DraftSessionHost.tsx`, plus the one-field backend addition (D5) if Security agrees.
- 5-minute usability walk-through with Priya (zero topics, locked team, facilitator from another team), accepted.
- Accessibility acceptance: keyboard operable controls, `aria-live` status for recheck, copy confirmation and enablement.

## Still open
1. **Security sign-off on D5** (additive `teamName` on `facilitator-state`). Evidence: names already exposed by `eligible-for-session`. Fallback defined.
2. **Devon sign-off on final D6 wording** (to happen at proposal).
3. Whether the Topic Management page for a non-member facilitator on a locked zero-topic team explains itself clearly (the add action is blocked with `LOCK_MESSAGE`); verified auth, not UI copy. Priya's walk-through covers it.
