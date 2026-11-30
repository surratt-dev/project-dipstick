# Proposal Review: Executive Stakeholder (Rachel Okonkwo)

Change: restore-default-topics-current-template (#310)
Focus: strategic alignment, proportionality, scope creep

## Verdict

Approve the intent. Approve scope with changes: the core fix is aligned and worth doing, but the proposal bundles more than the outcome needs. I want a trimmed first cut and a few questions answered before I would call this proportional.

## What I like

- It protects the thing I care about for organizational consistency: one shared vocabulary. If a restored topic asks a different question than every other team's, cross-team trend comparison quietly breaks. That is a real hit to the early-warning value of the dashboard.
- No toggle, no per-team "keep my wording", no modal, no acknowledgement. This keeps first-session and ongoing friction low. Good.
- No change to no-manager, simultaneous reveal, or cross-team reach. No new data exposure. The access-control guardrails I treat as non-negotiable are untouched, and the proposal says so explicitly.
- No migration, no new column, no new dependency. Low operational risk.
- Session snapshots are never touched, so history stays intact. That honors my longevity expectation.

## Concerns

1. **Proportionality / over-engineering.** The proposal is large for a restore behavior change: 5 specs (1 new, 4 modified), about 55 tasks, three new response fields, audit changes, a new `currentDefaultName` signal, duplicate-row tie-breaking, FOR SHARE locking, and doc edits across the API contract, BRD, and a use case. My standing ask is to ship usable value and iterate. Teams are not yet using restore at scale, and I am not aware of any adopting team blocked by this. Please state the evidence this is hitting real teams today, or confirm it is a correctness/consistency fix we are doing ahead of demand.

2. **Likely scope creep (candidates to defer):**
   - `annotationKept` and its result line. Nice to have; not required for "restore means the current question".
   - `currentDefaultName` on `defaultTopicsNotActive` (task 4.3 even admits it is unclear any frontend consumes it). Do not build a field with no confirmed reader.
   - Three separate quiet result lines. One generic line ("restored at the current default wording") covers the need; the retired/unlinked cases can be one line as well.
   - Per-topic `changed_fields` in audit. Justify against a real audit consumer or drop to a simple flag.
   - Concurrency test 6.9 and deadlock analysis are reasonable engineering but should not gate the first cut if risk is low.
   Core, keep: overwrite from active template, preserve annotation, fall back to team copy when template retired or unlinked, collision rule on the new name, snapshots untouched.

3. **Surprise to teams.** A team's restored topic can silently come back under a different name and prompt. That is the stated business rule, but it is exactly the kind of thing that feels like "the tool changed my stuff" and erodes trust in a team-owned ritual. The quiet line mitigates this; make sure it is actually visible when the wording changed, not only in an API field. Do not let "quiet" become "invisible".

4. **Open assumption A1 is a gate, not a footnote.** "Overwrite always" is only safe while no team-side edit of default topics exists. The proposal says it needs product owner confirmation before acceptance. I agree: that confirmation must happen before implementation starts, and the roadmap owner should say whether team-level topic editing is planned. If it is, this design gets reworked.

5. **BREAKING label.** The proposal calls this behavioral-breaking. Ask: do any teams have existing archived defaults that will change wording on their next restore? A short note on expected blast radius (how many teams, how many topics) would help me judge whether comms are needed. I do not want a facilitator surprised mid-session.

6. **Deferred dashboard follow-up.** Marking wording changes on the trend dashboard is correctly out of scope. It does matter to my goals, though: if a template edit changes a question, trend continuity for that topic is affected. Please do open that follow-up issue now so it is not lost; do not build it here.

## Requests before acceptance

- Product owner confirms A1 in writing.
- Split or phase: ship the core overwrite plus fallbacks plus collision rule first; put `annotationKept`, `currentDefaultName`, and per-field audit in a follow-up unless a named consumer exists.
- Facilitator sign-off on the result strings (already planned); reduce to as few strings as practical.
- Open the dashboard wording-change follow-up issue.
- State rough effort. If the trimmed version is not materially smaller than the current plan, tell me why.

## Alignment to success criteria

Indirect support for criteria 1 and 3 (comparable trend data across teams) and criterion 4 (no data exposure change, no evaluative framing). No direct effect on adoption or on closing action-item loops. That argues for keeping this change small and not letting it crowd out work that gets a first team to six sessions.
