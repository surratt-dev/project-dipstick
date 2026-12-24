# Facilitator review (Priya Nair): exploration notes for #310

Scope: do the notes capture real facilitator pain, are usability concerns missing, and does the result keep the tool in the background during a session.

## Overall

The recommendation, overwrite always with a content-free signal, is right. The "team keeps wording that drifted from the template" outcome is the worse one for me. If three teams I facilitate ask the same topic with different wording, I can no longer compare their trends or hand a team to another facilitator without a "by the way, your question is different" conversation. Structurally restoring the current template text, with no toggle, matches how I want the ritual to work. This is a setup and maintenance action, and it should stay out of the live session.

The notes are written almost entirely from the champion's and the code's point of view. The facilitator's moment of use is barely described. My comments below fill that gap.

## Observations

1. **Restore is a pre-session action, and nobody will read a diff in the room.** I restore topics when preparing a session, or when a team wants a topic back at the start. If a restore surprises me mid-session setup, I lose attention I need for the room. The "wordingUpdated" signal is therefore the right size. A diff view, a confirmation dialog or a changelog would be too much. Keep it to one quiet line.

2. **The signal must tell me what I will be asking.** "Restored with the current default wording" is true but not useful. After restore I need to see the actual name and prompt that came back, in the same place I would see them in the topic list. If the wording changed, I want to read the new question before I put it in front of the team. The notes mention that the response "must say what was restored" for the race case. The UI needs the same thing in the normal case.

3. **A silent rename is the highest-friction case.** A team that remembers "Pawns" restores it and finds "Delivery". The list entry should show the name it will come back under (the notes already propose this). I would add a hint before the click when the name differs, for example "Delivery (formerly Pawns)", or at least show the new name before commit. A rename that is only visible after the fact looks like a bug to a participant.

4. **The collision case needs a message a facilitator can act on.** The 409 for a name collision on the new template name will confuse someone who restored "Pawns" and sees an error about "Delivery". The message must name the conflicting active topic and say what to do (archive or rename the custom one, or leave it). In bulk restore, a skipped entry must say why, by the name the user can see, not disappear silently.

5. **Annotation versus new prompt can mislead the team.** The notes accept that `team_annotation` may read oddly against a changed prompt. I accept that the annotation stays. But the facilitator should be able to see, when the wording changed and an annotation exists, that the two may no longer match. It does not need a prompt or a block. A small marker on that topic in the next session setup would be enough. Otherwise participants read the team's definition next to a question it was not written for, which is exactly the kind of confusion I would end up explaining aloud.

6. **First-session teams are the safest case, and the notes say little about them.** A new team starts from defaults, so no one has memory of the old wording. Confirm that assign-defaults and first-session descriptions stay consistent with what restore now produces. The restored description matters most here, since it is the onboarding text I lean on.

7. **A retired default restores the team's own copy, with no hint.** That fallback is reasonable. But a facilitator may think she restored the current default when she restored a retired one. The entry should be labelled in some way ("no longer in the default set") so my expectation matches the result.

8. **Unlinked default fallback is also invisible to me.** Same concern as 7. The facilitator cannot tell linked from unlinked, and shouldn't need to. If the result differs from "current default wording," the UI should say it did not update.

9. **History is safe, which matters to me.** Snapshots in `session_topics` mean a restore never changes past results or in-progress sessions. This is the property I care about most for trend continuity. The notes treat it as a fact; I would make it an explicit test and requirement, because a regression here would break trust in the trend dashboard.

10. **Trend comparability across the wording change.** If a restore changes the prompt between sessions, the trend line for that topic spans two different questions. The notes do not address whether the dashboard should mark that. Facilitators reading a trend after six sessions (my success criterion 4) need to know the question changed. At minimum, record this as a known limitation. Ideally, flag where wording changed, using the snapshots that already exist.

## Questions

- Is the restore action reachable only to people allowed to prepare a session, and never during a live session? Confirm that a restore cannot alter a session in progress, including the topic currently being revealed.
- In bulk restore, if some entries change wording and some do not, how is that summarised? One line ("3 restored, 1 with updated wording, 1 skipped, name in use") is the target.
- Does a facilitator who is not an admin ever see the "current wording" change, or only team members with topic management rights? Handoff between facilitators (my continuity goal) means whoever picks up the team should see what changed without asking.
- Who sees the template being edited? If an admin changes default wording, do teams learn of that only when they restore? I think that is acceptable, but it should be a deliberate decision.

## Suggested additions to the notes

1. A short "facilitator moment of use" section: when restore happens, what they are looking at, and what they need to see afterwards (new name and prompt in place, one-line wording-changed notice).
2. UI requirement: show the name a topic will come back under before the click, and the resulting wording after.
3. Error and skip messages written in terms the facilitator can see (visible names, a next step).
4. A marker for "wording changed and a team annotation exists."
5. A label for restores that fell back to the team's own copy (retired or unlinked default).
6. A note on trend continuity across a wording change, and a decision about whether to mark it.
7. A test that past and in-progress session snapshots are untouched, and that restore is not possible while a session is live on that topic (or is a defined no-op for it).
8. Keep the no-toggle stance, and keep all new UI quiet. Nothing here should add a modal, a nudge or a required acknowledgement.

## Verdict

The direction supports a tool that stays in the background: structural behaviour, no setting, no new mid-session surface. The gaps are mostly about what the facilitator can see at the moment of restore, and about renames and trends. These can be handled with small, quiet UI text rather than new mechanics.
