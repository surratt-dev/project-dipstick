# Champion Final Sign-off: #319 Zero-topic team facilitator experience

Reviewer: Devon Calloway, Internal Champion

SIGN-OFF: CLEAN

## Ritual intent
- The change is frontend-only and touches only the zero-topic draft page. It adds a silent refetch when the tab regains focus, a plain-text admin message with a Copy button, and a "This team" heading fallback. There is no banner, toast, modal or polling, so the tool stays in the background.
- The copy is calm and matches the strings I approved. It says "Your session is saved" and sends the facilitator to an administrator. It doesn't hint at a workaround.

## Core constraints
- **No-manager rule:** unaffected. No participant or role logic changed.
- **Simultaneous reveal:** unaffected. No scoring, reveal or session-state transitions changed. The refetch only reads facilitator-state, and it only acts on a draft with an explicit count of 1 or more.
- **Facilitator from another team:** unaffected. The facilitator gains no new ability, and no new route or permission was added.

## Topic lock (#296 / HLA 8.1.1(g))
- The lock is respected. A facilitator on a locked team still can't fix the team's topics. They can only tell an application administrator, and the message text is identical whether or not the team is locked.
- The page takes no lock-state input. The old "if locked, ask an admin" clause is gone, so the page can't suggest a bypass.
- The copied message holds a fixed sentence and a team link built from a UUID-validated route id. It has no session, participant, facilitator or team-name data, so it can't be used to compare people.
- The Topic Management link is unchanged. The server-side lock still decides what that page allows.

## Minor notes (not blocking)
- The link uses `window.location.origin`, which may differ behind a proxy. This is a known limitation in the proposal.
- The team-name backend field was deferred, and that is correct. Don't add it without Security sign-off.
- Any later change to the pinned strings needs my re-sign-off.
