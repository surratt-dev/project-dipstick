# Proposal Review: reconcile-topic-text-limits (#326)

**Reviewer:** Rachel Okonkwo, VP Engineering (Executive Stakeholder)
**Focus:** Strategic alignment, proportionality of scope, scope creep
**Verdict:** APPROVE, with two scope-trimming requests and one question. None of them blocks starting.

---

## 1. Does this serve adoption?

Yes, and indirectly. The first-session description is the on-ramp text. It is how a team that has no champion learns to run the ritual. That is my top adoption risk. A restore that errors, clips the wording, or silently falls back to the team's own copy would undermine the one place where we have already written the guidance for them. The product owner chose "raise the limit, never clip the baseline", and I agree. The change protects a promise that is already made, and the stored data is unchanged. This is correctness work on the on-ramp. It is not new capability.

I would not call this a headline adoption item. Nothing here moves a team toward its sixth session or its first closed action item. It is justified as a cheap safeguard, not as a growth lever. I am approving it on that basis.

## 2. Is the scope proportional to the value?

Mostly. The core fix is small and well bounded:

- Team description limit goes from 500 to 800.
- One shared constants file.
- The invariant that template max is at most team max.

Those three pieces are proportionate, and they stop the drift from recurring. The constants file is worth it because the same numbers live in three places and two units today.

The restraint is good, and I want to keep it:

- no migration
- no DB CHECK
- no env var or admin setting
- no team-side edit
- nothing built for the in-session display

The non-goals list is the best part of this proposal. Rollback is a code revert, and I can defend that.

## 3. Scope creep and misaligned priorities

**a. Unit change to code points for team Add (name, prompt, description).**
This is the item I would challenge. The invariant needs "same unit" for the comparison to mean anything, so there is a real argument for it. But it changes validation behavior for all three fields, not only the one that was broken. It also forces the Add form's counters and `maxLength` handling to change (design D4), which brings in frontend work. The 500-to-800 change alone fixes the reported defect. Ask: confirm that the unit change is required for correctness. If the only case that benefits is emoji, consider whether it can be split out or sequenced as its own task, so the urgent fix does not wait on frontend counter work. If it is genuinely needed for the invariant, keep it, and the proposal should say so in one sentence.

**b. Restore writes trimmed name and prompt, and `changedFields` compares trimmed values.**
This is adjacent hardening of #310 behavior. It has a defensible rationale, since a padded template value should not report a spurious change. But it is not required by the 500-to-800 decision. Ask: confirm it is cheap and covered by the same tests. If it is not, defer it. It is low-risk, so I would not hold the change for it.

**c. Docs and follow-up list.**
The REST contract, `deployment.md`, and five spec files is a fair documentation load for a limit change. It is acceptable because it is the cost of fixing the drift. I like that the follow-ups are filed as follow-ups and not folded in. Keep that discipline. The future in-session display requirement, the DB CHECK, and the `anomalous` surfacing should stay as backlog items and must not creep into tasks.

**d. Priority question.**
This change has no user-visible benefit to a team today. No screen renders the description yet. I want to be sure it is not displacing work that moves the success criteria, such as the dashboard, trend views, or first-session onboarding flow. Ask: confirm that this is a short, bounded item and not a multi-day sprint. It reads that way, but the team lead should say so.

## 4. Things I explicitly approve

- Declining the "12 topics restored" outcome report, the overage count in errors, the counter threshold change, and the projector usability gate. That is good scope discipline.
- Keeping access and visibility out of scope. Nothing here touches who can see what, and nothing makes the data feel evaluative. That is my non-negotiable area, and it is untouched.
- No retention or data-longevity impact.

## 5. Conditions for approval

1. State in the proposal whether the code-point unit change for all three fields is required for correctness or is a convenience (3a). If it is a convenience, split it out or mark it as droppable.
2. Keep the follow-ups as follow-ups. Do not expand tasks to include them.
3. Confirm the effort is small relative to its value (3d).

## 6. Question for the team

Is any real team already holding or trying to add a description over 500 characters? If not, this is preventive. That is fine, but it should be sized as preventive work and not pulled ahead of anything that gets a first team using the app.

— Rachel Okonkwo
