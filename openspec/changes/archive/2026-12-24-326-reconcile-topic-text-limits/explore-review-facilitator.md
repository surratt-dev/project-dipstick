# Facilitator review (Priya Nair) — #326 Reconcile topic text limits

Reviewed: `exploration-notes.md`. Lens: first-session facilitation, in-room friction, tool disappearing into the background.

## Overall
The notes are strong on data integrity and weak on what a facilitator sees. Almost all of it is about validators, constants and migrations. Very little is about the room. I agree with the direction (b): never clip the first-session text. The risk is that raising the cap to 800 creates a display problem the notes list as unverified (open question 4) but don't treat as a gate.

## Observations

1. **Truncated or clipped first-session description is the real pain point, and it is under-weighted.** My first session with a new team depends on that text. I read it aloud or point people at it. If any surface (lobby, facilitator view, participant vote screen, topic card) clips at about 500 chars or uses a fixed-height box, an 800-char description would hide the end, which is often the "what a 5 vs a 1 means" part. Option (b) makes this more likely. Open question 4 should be a blocking verification before the change ships, not a footnote.
2. **Restore is a trust moment.** I restore defaults right before a new team's first session, often under time pressure. The notes cover "silently falls back to team copy (`anomalous`)". From my seat, a silent fallback is the worst outcome. I'd think I restored the current wording and walk in with stale text. Open question 6 is dismissed as out of scope; I'd want at least the restore result to say which topics were restored and which were not.
3. **I need to know what happened without reading a log.** Restore should report the plain outcome ("12 topics restored to current wording"), not changed-field internals. Trimmed-versus-untrimmed whitespace diffs must not show up as "changed" topics. That would make me distrust the diff. The trimmed `changedFields` fix is good for this reason, so keep it.
4. **Emoji and unit mismatch can hit a real user.** A facilitator who writes a custom topic with a few emoji or curly quotes should not see "too long" at a count that looks under the limit. The frontend counter and the server must agree. Notes propose code points on the server and UTF-16 `maxLength` in the browser. That means the browser can stop someone typing before the server would, which is mildly confusing, or a counter can read "498/800" while typing is blocked. Please decide which the counter shows and make `maxLength` not the thing that silently eats input.
5. **Paste behavior.** Facilitators paste from docs and Slack. A browser `maxLength` silently drops the overflow on paste, so I would not notice the end is gone. Prefer a visible counter and an inline error over a silent cut. This is the form-level version of the clipping concern.
6. **Counter and threshold copy.** "400 / 500" becoming "640 / 800" is noted. Check that the 80% warning isn't noisy at 800 and that the counter is readable, not just present. I should see how much room is left without doing math.
7. **Error message wording.** Messages are said to derive from constants. Good. They should tell me the limit and how far over I am ("Description is 37 characters over the 800 limit"), not just "invalid".
8. **Description length in the room.** Notes say "800 chars is still short". On a shared screen in a live session, 800 chars is about 5 to 6 lines of body text. Is that readable on a projected screen at the font size we use, without scrolling? A scrolling description mid-session is exactly the sort of thing that pulls me out of the room.
9. **Asymmetry is invisible to me, and that's fine.** Admins see 60/400/800. Facilitators see 100/500/800. I don't need to know; but if I copy a template topic into a custom one, nothing should fail because of the gap. That is the invariant, so I support it.
10. **No edit for team topics.** I am surprised the form only adds. If I fix a typo in a custom topic today, I must archive and re-add. Not this change's job, but open question 5 should be raised to product as friction, not just recorded as a future constraint.

## Questions

- Which screens render `first_session_description`? Do any clamp, truncate, or use a tooltip? (blocking for 800)
- Is there a first-session view where the description is the main content? How does it look at 800 chars on a typical laptop and a projector?
- On restore, what does the facilitator see when a row is classified `anomalous`? Can that happen to a legal template row after this change, or only on corruption?
- Does the counter measure what the server measures? What happens on paste over the limit?
- Do any existing team rows already exceed 500 (open question 2)? How do they display and can I still use them?

## Suggested additions to the notes

- Add a **render check** to the task list: confirm every display surface for description, name and prompt at max length (800 / 100 / 500, plus an emoji-heavy case) with no clipping, no overlap, and no required scrolling that would break a live session.
- Add a **UX acceptance criterion**: counter and server agree on length; paste over limit shows an error, not a silent cut; error message states the limit and the overage.
- Add a **restore feedback criterion**: restore reports which topics were restored; an `anomalous` fallback is visible to the facilitator, or explicitly ruled out as impossible for legal rows.
- Add a **whitespace criterion**: a restore that only differs by whitespace reports no change.
- Promote open question 4 from "check before raising" to a gating item for option (b).
- I'm happy to run the usability check on the Add form and the restore flow before this goes to a first team.

## Does this lead to a tool that disappears?
Mostly yes, provided the display check passes. The best outcome for me is that nobody ever notices the limits, which holds if restore always works and long text never gets cut. The notes protect the data path well. They need an equal commitment to the screen the room is looking at.
