# BA review of exploration notes: #319 zero-topic team facilitator experience

Reviewer: Marcus Delgado (Business Analyst)
Input: `exploration-notes.md` (Devon Calloway)

## Verdict

The findings are good and traceable to code and spec. The gap (stale disabled page) is real and well evidenced. The options and scope are not yet requirements. Several places say "leaning", "possibly", "optional" or "worth checking". Those need a decision before a proposal. Below: clarifications, vague areas, and suggested rewrites with acceptance conditions.

## 1. Clarifications needed (blockers for the proposal)

1. **Bug or by-design? (Open Q1)** The notes cite spec L148 (button disabled on explicit 0) and the "never needs a reload" intent, and say they conflict. The proposal must state which: *defect against existing requirement* or *new requirement*. This changes the traceability chain and the spec delta wording (MODIFIED vs ADDED). Decide it, don't carry it as a question.
2. **Issue premise (Open Q5).** #319 asked for an actionable message; #200 already delivers one. Decide the retitle and scope before drafting. The proposal's "why" depends on it. Suggested: retitle to "Facilitator can recover the draft page and name the team to an admin without a reload or screenshot".
3. **Which messaging is authoritative on the draft page?** The notes say page copy hedges on lock state because the facilitator doesn't know it, while the backend message is lock-aware but rarely seen. State which of these is the requirement: (a) the page keeps the hedged copy and adds "Your session is saved", or (b) the page learns lock state. (b) implies an API change and conflicts with "frontend-only". Pick (a) unless there is evidence otherwise.
4. **Does the admin link work for a non-member admin? (Open Q3)** B3 depends on this. It is a factual check, not a design question, so verify it before the proposal. If it fails, B3 is out.
5. **Team name exposure (Open Q2, B1).** The notes guess "probably nil" disclosure. Either get a Security answer or drop B1 from scope. Don't ship "B1 only if safe".
6. **Admin view (Open Q4).** Out of scope unless someone names a concrete defect. Say so.

## 2. Vague areas

| Where | Problem | What is missing |
|---|---|---|
| A.2 "Check again" | No behavior defined | What the control does when count is still 0 (feedback?), when it becomes >0 (button enables? copy disappears?), on refetch failure, and while in flight (double-click) |
| A.3 focus refetch | "Pairs well", "optional" | In or out? Throttle? Only while count is 0? |
| "quiet refetch... modest interval" (Ritual constraints) | "Modest" is untestable, and it contradicts A.4 (polling rejected) | Pick one: no polling. Remove the interval language |
| B.2 / B.3 "Copy team reference" / "Copy link" | Two controls, or one? What text is copied? | Exact clipboard content; confirmation feedback; clipboard-unavailable fallback |
| B "no extra data" | Stated as a constraint, not a testable rule | List what the copied text may contain (team id/link only) |
| C Copy | One example sentence, no final wording | Final copy for both the locked and unknown-lock cases; confirm the exact phrase "Your session is saved." appears |
| "Frontend-only change" | Asserted, but A.2 needs the existing `refetchFacilitatorState` to behave on a disabled page | Confirm no backend or test pin changes |
| Fallback label "Team <uuid>" after reload | Notes treat it as acceptable | Is the raw-UUID label itself a defect? If B1 is dropped, the copy-reference control is the only mitigation. Say so |
| Accessibility | Not mentioned | Status announcement after "Check again"; keyboard operation; copy-confirmation announcement |

## 3. Suggested requirement rewrites with acceptance conditions

**R1: Recover without reload.** While the draft page shows the zero-topic state, the facilitator can re-check the team's active topic count without reloading.
- Given a draft page with 0 active topics, a "Check again" control is visible next to the zero-topic message.
- When the count is still 0 after Check again, the page stays disabled and shows a brief, non-modal "Still no active topics" line (no toast, no alert).
- When an admin has assigned defaults and the count is now >0, "Open the room" becomes enabled and the zero-topic message and "Check again" are removed, with no reload and no loss of the draft.
- When the refetch fails, the existing refetch-failed behavior is unchanged (button enabled; spec L148 area).
- While a re-check is in flight the control is disabled, so double clicks send one request.
- The control calls the existing `facilitator-state` fetch only. No new endpoint and no audit row.

**R2: Refetch on return (decide in or out; suggest IN).** When the tab becomes visible again while in the zero-topic state, the page re-checks once, silently.
- No refetch happens when count > 0.
- At most one request per visibility change. No timer-based polling, ever.

**R3: Naming the team for an administrator.** The facilitator can hand the admin a team reference without a screenshot.
- The zero-topic state shows a "Copy link for an administrator" control. It copies the admin Topic Management URL for that team (`/team/:teamId/topics`).
- The clipboard text contains only that URL. No session, score, participant or draft data.
- Success is confirmed inline ("Link copied"). If clipboard access fails, the URL is shown as selectable text.
- It works after reload or bookmark, because it depends on the route param, not router state.
- The 409 response bodies still carry no team identifier (the existing tests keep passing unchanged).

**R4: Copy.** The zero-topic message tells the facilitator what to send and reassures them about the draft.
- It contains the phrases: send this link to an application administrator; your session is saved.
- It does not offer "add your own topics" as a facilitator action, and it presents restoring the default set as the fix.
- Final wording is signed off by Devon (ritual tone) before implementation.

**R5: Guardrails (negative requirements, each testable).**
- The facilitator gains no new ability to change team topics (no self-service assign, no enabled retry that creates anything).
- The "Open the room" button stays disabled on an explicit 0.
- Reloading, rechecking and copying never create a second draft.

## 4. Items to keep out of the proposal

- Admin-notification subsystem, polling, push, correlationId/audit on the 409 (rejected in the notes; record it as an explicit non-goal, with the #320/#131 reference).
- B1 (team name via `facilitator-state`) unless Security answers before the proposal.
- Any `ActiveTopicsEmptyState` change.

## 5. Edge cases the notes don't cover (my QA habit)

- Two facilitators on different drafts for the same zero-topic team: both must recover independently.
- Admin assigns defaults, then someone archives topics again before the facilitator clicks Open the room: the existing 409 path must still give the actionable message. Confirm R1 doesn't hide it.
- Team becomes locked or unlocked between page load and recheck. The copy must still be valid either way (the hedged copy handles this).
- Draft opened in two tabs: recheck in one must not disturb the other (the notes assert this; make it an acceptance test).
- Slow or offline recheck: the in-flight state must time out into the existing failure behavior.

## 6. Traceability

Chain to record in the proposal: facilitator-from-another-team need (HLA 8.1.1(g)) → #200 behavior (spec L148, L587-614) → gap (no success-path recovery, no team reference) → R1-R5. Spec delta goes in `openspec/specs/session-creation/spec.md` only.

## 7. Readiness

Ready for a lightweight proposal once items 1, 2, 4 and 5 in section 1 are answered, and R2 is decided in or out. Items 3 and 6 can be settled inside the proposal.
