# Facilitator review (Priya Nair): #319 exploration notes

Verified against `packages/frontend/src/pages/DraftSessionHost.tsx`: the zero-topic `<p>`, the "Go to Topic Management" link, and the button `disabled={noActiveTopics || ...}` are as described (L398-420). `teamLabel` falls back to `Team ${teamId}` (L308). The stuck-until-reload claim is credible from the code, since no refetch path runs while the button is disabled.

## Observations

1. **The stuck page is the real pain, and the notes find it.** If I'm in the room waiting for an admin, I need to know when I can go. A page that says "no topics" after the admin has fixed it is a trust problem. I'd reload, and then I'd wonder what else on the page is stale.
2. **Timing matters more than the notes suggest.** This usually happens just before a session, with people waiting. The pain is the wait. Quiet auto-recovery (focus refetch, A3) is worth more than a "Check again" button. The button alone makes me do the checking, and I'll click it nervously every 20 seconds. I'd make A3 the primary fix and A2 the fallback, or ship both. They're cheap.
3. **"Check again" needs visible feedback.** If I click and nothing changes, I can't tell "still zero" from "didn't work". Show a brief inline "Still no active topics" or "Checking…" line. Don't use a toast, since you ruled those out.
4. **When the count becomes nonzero, the copy and link should vanish and the button enable without anything flashing or moving.** No banner and no "Topics found!" celebration. It should just be ready.
5. **The "Go to Topic Management" link is a dead end for me.** I'm facilitating for another team and I'm not a member. The notes treat this link as fine, but it's the first thing I'd click. Please check what I see when I land there. If it shows a 403 or an empty list, the link is worse than useless. Either hide it for non-members or make the destination explain itself.
6. **The current copy leads with the wrong action for me.** "Add or restore a topic on Topic Management" comes first, and it only works for members of an unlocked team. I don't know the lock state. For a facilitator from another team, the actionable sentence is "ask an administrator". Lead with that and drop the "add" path unless the page knows I can do it. The notes' option C goes this way, and I support it.
7. **"Your session is saved" is the key sentence for me.** My first fear is that I have to rebuild the draft. The notes say this reassurance rarely reaches the page. I agree it should be in the page copy, always. It's more valuable to me than the team link.
8. **The "tell the admin" aid is only useful if it's one tap.** I'll be pasting into Slack on a phone or a second window. A single "Copy message for an administrator" is better than separate "copy ID" and "copy link" controls. It could read: "Team <name> has no active topics, so a session can't open. Please assign the default topics: <link>". This is B2 and B3 merged, and it sets the wording so I don't have to write it under pressure. It must contain no session, score or participant data (your constraint stands).
9. **Showing a raw UUID as the heading is hostile.** `<h1>Team 3f2a-…</h1>` after reload is exactly the screenshot-to-admin problem. I picked the team by name, so the name is no secret from me. Resolve B1 (does the name need a security look?) rather than deferring it. The copied message is much better with a name in it, because an admin can't act on a UUID alone.
10. **Don't add admin tooling.** I agree with keeping this frontend-only, with no notification subsystem and no audit row.

## Questions

- What exactly does a non-member facilitator see at `/team/:teamId/topics`? Does the admin see the right team when they open my link? (Open question 3 in the notes is the most important one for me.)
- If the admin assigns defaults while the room is open for the facilitator in another tab, does the focus refetch cover it?
- With A3, what happens if I'm away long and the page refetches on return and fails (network)? It should stay quiet and keep the existing copy, not show an error.
- Is the draft's expiry (there's an `expired` state) a risk during a long wait for an admin? If the draft can expire while I wait, I need to know. If it's days, it's fine.
- Can another team member or admin open the same draft room without me? Not for this issue, but it affects who I'd tell.

## Suggested additions to the notes

- A **usability criterion**: from the moment the admin assigns defaults, the facilitator's next action takes at most one tap, and with focus refetch zero.
- Cover **accessibility** of the status change: when the button enables, an `aria-live="polite"` region should announce it. Keep it visually quiet.
- Say what **copy the facilitator never sees**: no jargon like `NO_ACTIVE_TOPICS`, "snapshot" or "assign-defaults". I'm not a team admin and don't know those words.
- Put the **test with me** in the plan. I offered to do usability testing. A 5-minute walk-through of "zero topics, locked team, I'm from another team" with the draft page is enough.
- Add to "things that could go wrong": a **"Check again" button that changes layout**, or a message that sounds like an error. This is a calm, expected, rare wait, not a failure.

## Does this lead to a tool that disappears into the background?

Mostly yes. The scope is small, quiet and client-only, and the constraints (no polling banners, no toasts, no self-service recovery) are right. It falls short only on two points: the stale page needs automatic recovery and not just a button (obs. 2), and the copy and link are written for a member who can fix things, not for the facilitator I actually am here (obs. 5, 6, 9).
