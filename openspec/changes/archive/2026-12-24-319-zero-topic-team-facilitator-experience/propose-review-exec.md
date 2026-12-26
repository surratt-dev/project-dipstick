# Executive Review: #319 Zero-topic team facilitator experience

Reviewer: Rachel Okonkwo, VP Engineering (Executive Stakeholder)
Focus: strategic alignment, scope proportionality, scope creep.

## Verdict: Approve with changes (trim scope, and one question for Security)

## Strategic alignment
- **Serves adoption.** My main worry is that a team's first session has friction and no champion to push through it. A facilitator who is stuck on a zero-topic team and can't tell an admin which team it is would give up. Fixing that serves the "low-friction first session" ask.
- **Keeps the access model intact.** The proposal explicitly does not loosen the lock (8.1.1(g)). It adds no self-service assign and no lock state in the API. That is what I need.
- **Keeps the app in the background.** There is no banner, toast or modal. The copy is calm. That fits the "not a management reporting tool" framing.

## Proportionality: the value is small
The proposal's own text says the zero-topic path is rare and the expected count is 0. Even so, it adds:
- a focus and visibility refetch with coalescing,
- a Check again button with four status strings,
- a copy-to-admin control with a clipboard fallback field,
- a backend API change (`teamName`),
- a new spec requirement and edits to the REST contract and the spec.

That is a lot of machinery for a path that should never be used. This is the kind of internal-tool creep I want to avoid.

## Flags
1. **Scope creep: two features.** Check again plus the focus refetch is one recovery mechanism shipped twice. Pick one. I'd keep the focus/visibility refetch, because it needs no extra UI, and drop the button. If the button stays, the focus refetch is the one to cut.
2. **Backend change for a rare path.** `teamName` on `facilitator-state` is a cross-layer API change, and it needs Security sign-off. It exists mainly to make the heading and the copied message nicer. The proposal already has a fallback (link-only copy, heading "This team"). I'd **ship the fallback first** and add `teamName` only if real use shows people need it. That also keeps the change frontend-only, which is easier to review and revert.
3. **Data exposure question (needs Security).** Returning the team name to a facilitator who is a non-member of a locked team is a small disclosure. The proposal says it adds no session, score or participant data. The name is low-risk. Even so, "team boundaries" are my non-negotiable, so I want Security to confirm in writing, not by inference. This is another reason to defer `teamName`.
4. **Clipboard fallback field.** A read-only selectable field as a second path is an edge case within an edge case. A plain visible text block that the user can select is enough. Don't build a state machine for it.
5. **Copy and spec churn.** Five status strings and a rewritten page paragraph are fine, but keep this to one sentence of guidance plus the controls. The Topic Management conditional second clause adds a lock-state caveat the page can't resolve. Drop it, or keep it only if Devon explicitly wants it.
6. **Process cost.** A proposal for a path with an expected count of 0 should not need a full pipeline. Treat it as a lightweight change.

## What I'd ship
- Focus/visibility refetch, so the facilitator is unblocked without a reload.
- Copy message for an administrator, with the link and the link-only fallback wording, and no backend change.
- Updated page copy.

Defer: Check again button, `teamName`, clipboard fallback field.

## Non-negotiables I'm checking
- No new data visible outside team boundaries: OK, provided `teamName` is deferred or Security signs off.
- No management-surveillance feel: OK. The copied text contains no session data.
- Manager read-only boundary: not affected.

## Requested before approval
1. Decision on Check again vs. focus refetch (one, not both).
2. Security's written sign-off on `teamName`, or move it to a follow-up.
3. Confirmation that no admin-notification subsystem or polling creeps in later. The proposal rules it out and I agree.
