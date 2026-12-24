# Proposal Review (BA) — #319 Zero-topic team facilitator experience

Reviewer: Marcus Delgado, Business Analyst
Reviewed: `proposal.md`, `design.md`, `specs/session-creation/spec.md`. Checked against `requirements/BRD.md` (FR-8.6, FR-1.7, FR-9.7, risk "first release ships without trend data"), `use cases/08 - Topic Management - Use Cases.md` ("Recover Zero-Topic Team") and `High-Level Architecture.md` 8.1.1.

## Verdict

**Approve with required changes.** The spec is better than most: it gives exact strings, `role` attributes, named scenarios and structural guardrails. Most capabilities can be built as written. I found 4 blocking gaps (B1–B4) where two engineers could build different things. Beyond those there are about a dozen smaller testability and wording issues. I also found a traceability gap: the change is not tied to any BRD or use-case text.

## Capability-by-capability

### Capability 1: Recover without reload

Specific enough: events (visibility, focus), the in-flight rule, the "no timer" rule, status strings and the "still 0 is silent" rule.

Vague or missing:

| # | Issue | Suggested concrete condition |
|---|---|---|
| B1 | "Coalescing the two events into at most one request" has no time window. A tab switch fires `visibilitychange` and `focus` within milliseconds, but the spec doesn't say how close is "coalesced". | State the rule as: a return event is ignored while a refetch is in flight. Or add a fixed window (for example 1 s), and have the test fire both events synchronously and assert exactly 1 request. |
| B2 | Focus management is unspecified. "Check again" is disabled while in flight, so a keyboard user loses focus. When the count becomes ≥1 the block (including the focused button) is removed, and focus falls to `<body>`. | While the check is in flight, use `aria-disabled` and keep the button focusable, or return focus to the status line. On success, move focus to "Open the room" or leave it on a persistent container. Add a scenario for it. Persona success criterion 2 (a facilitator runs a session without documentation) needs this to work with the keyboard. |
| 3 | "Silent" is ambiguous. Does it mean no visual change, or no loading flag? The design says `refetchFacilitatorState` has no intermediate loading state, but that is not stated in the spec. | Add: "a return refetch SHALL NOT change any rendered element or announce anything unless the count becomes ≥1." |
| 4 | An expired draft is handled in D2 ("existing reauth path") but is absent from the spec and scenarios. A return refetch is the most likely moment to hit expiry. | Add a scenario: refetch returns `expired` → existing reauth flow, with no "Couldn't check" line. Also say what Check again shows in that case. |
| 5 | The `failed` and `expired` result types are mixed. The spec only covers "fails". | Define: network or 5xx → the calm failure line; 401 → reauth; 404 or draft no longer a draft → existing behaviour. Name them. |
| 6 | "Status line slot reserved so layout does not shift" cannot be tested as written. | Give a testable form: the status element is always in the DOM (empty when idle) with a fixed `min-height`. |
| 7 | When does "Still no active topics." clear? Does it persist until the next click? What about a stale line after a later return refetch? | Say it is replaced on the next check and cleared when the block unmounts. A return refetch SHALL NOT clear or overwrite it. |
| 8 | "Ready to open the room" is a "visually quiet region" in D7 but only a "polite live region" in the spec. The live region must exist in the DOM before the text changes, or screen readers won't announce it. | Spec: "a persistent `aria-live="polite"` element, present while the page is mounted in draft state, whose text becomes 'Ready to open the room'". |
| 9 | Count transitions are untested: count absent → 0, count 0 → absent (a refetch returns no field), and ≥1 → 0 (an admin archives again while the page is open and no event has fired). | Add: a refetch that returns the count as absent leaves the zero-topic block as it was (do not clear on absence). State that 1→0 only appears after the next fetch, because the guard only runs in the zero state. Design should confirm this is intended. |
| 10 | The "Open the room" 409 scenario doesn't say whether the zero-topic block comes back after the 409. | Say whether the 409 sets `noActiveTopics` again, or only shows the existing message. Pick one. |

### Capability 2: Name the team to an admin

Specific: the exact template string, "name and link only", the fallback field and "no auto-copy".

| # | Issue | Suggested condition |
|---|---|---|
| B3 | Team-name edge cases are undefined. Empty string, whitespace-only, null, very long names and names containing newlines or `<` are all possible. A name with a newline would change the copied message and break the "exactly" assertion. | `teamName` is used only when `trim()` is non-empty. Collapse internal whitespace or newlines to a single space. Render it as text (never HTML). Add a scenario for an empty or whitespace-only name taking the "This team" path. Note: team names are already bounded elsewhere, so cite that bound. |
| B4 | Page copy says "the button below copies a message". There are two buttons (Copy message, Check again), plus a disabled "Open the room". | Say "the **Copy message for an administrator** button" in the copy, or restructure the copy so it doesn't point at position. This is a user-visible sentence the facilitator signs off on, so settle it now. |
| 11 | Apostrophes and ellipsis are inconsistent. The copy uses "can't" and "Checking…" in the proposal, with `...` in "This team has no active topics..." (an elision, not text). The exact-string test depends on U+0027 vs U+2019 and "…" vs "...". | Pin the characters (ASCII `'` and U+2026 "…") in the spec. Remove the elided form from the proposal and write the full sentence. |
| 12 | The wording differs from the admin-facing text in use case 08, "Recover Zero-Topic Team" (step 1, "so its sessions can't run. Assign the default topics…"). The message the facilitator sends and the screen the admin lands on use different words. | Align the terms. The admin button is "Assign default topics"; the message says "assign the default topics". That is good. Check "a session can't open" vs "its sessions can't run" and pick one phrase. |
| 13 | Clipboard fallback does not say whether the field is auto-focused or auto-selected, or whether "Message copied" is shown. The text must be easy to copy by hand. | Fallback: the field is read-only, labelled ("Message for an administrator"), selected on focus, with no "Message copied" status. Scenario: rejected write → field present, no confirmation line. |
| 14 | "Message copied" has no clear-down rule and may be announced twice on repeat clicks. | A repeat click re-announces. The line clears when the block unmounts (or after a fixed time). Say which. |
| 15 | `teamName` in a response with no `teamName` (old server, or Security fallback) is handled, but the scenario "Name unavailable" doesn't say whether the heading changes from "Team <uuid>" for the router-state hint. Today the heading is `teamNameHint ?? "Team <uuid>"`. | Define the order: server `teamName` → router hint → "This team". Never a UUID. Say whether the hint may be used in the copied message. |
| 16 | The backend change lacks acceptance criteria. "Additive optional `teamName`" has no test condition for: draft only, absent on live statuses, unchanged authorization, a non-facilitator caller still 403/404. | Add backend scenarios: draft `facilitator-state` for the session's facilitator includes `teamName`; any other caller gets the existing response; live and completed statuses omit it; a snapshot of the 409 body contains neither id nor name. |
| 17 | `<origin>` is `window.location.origin`. Behind a proxy, or in an installed or embedded context, this may not be the URL the admin uses. | Accept it, and say so in the design as a known limitation. |

### Capability 3: Team name from server

This is blocked on Security (D5), and the proposal says so. The fallback is a clear, buildable alternative.

- The fallback decision has no owner or date. Suggested: Security answers (a)–(d) before `tasks.md` is started, with a default of "ship the fallback" if no answer arrives. State this in the proposal so the work doesn't stall.
- **Ordering risk:** capabilities 1 and 2 share one page and one spec file. Make the fallback path a first-class scenario set so the PR is mergeable either way. Today "Name unavailable" covers only a runtime absence.

### Capability 4: Page copy

Specific: a single exact string, plus the forbidden terms.

- The Topic Management link wording ("add or restore a topic") conflicts with the fact that, on a locked team, a facilitator cannot do either. The design admits this (D6, Risk 4, Open Question 3). It is conditional ("If this team has already run a session…"), but on a locked team that has run a session, the team can't be locked. The condition therefore reads as "unlocked", which the facilitator can't see. Make it testable: the walk-through (OQ 3) must be a required task with a pass condition, not left open.
- "SHALL be lock-agnostic" is a design property, not a testable condition. Replace with: the copy string is identical for locked and unlocked teams, and the component has no lock-state input.
- "No jargon" is only enforced for three terms. Convert to a test: the rendered text contains none of `NO_ACTIVE_TOPICS`, `snapshot`, `assign-defaults`, `409`, `topic lock`, `first_session`.
- Devon sign-off (OQ 2) is on the page copy. Make this an explicit approval gate: no copy change after approval without re-sign-off, because tests pin the string.

## Traceability (required)

I found nothing in the proposal that cites a requirement. Please add a traceability note, in the same form as the existing #218, #299 and #216 notes in the BRD:

- **BRD FR-8.6** (restore canonical defaults, **partially met**): this change is a facilitator-side improvement to the zero-active-topics case #200 closed. It does not change FR-8.6's status.
- **BRD FR-1.7** (handle empty states gracefully): the zero-topic draft state is the same family. Cite it.
- **Use case 08, "Recover Zero-Topic Team"**: the *Trigger* ("A facilitator reports being blocked at room open…") should gain a path where the facilitator sends the generated message, and the *Main flow* step 1 wording should be reconciled (item 12). The proposal's "Modified Capabilities" lists only the OpenSpec spec; it should also list this use case, `REST API Contract.md` (already listed) and the BRD note.
- **Persona properties:** it improves "facilitator control surface" (the facilitator needs to know who can fix this), and it addresses my risk "edge cases discovered late … topic management and session state recovery". It does not touch simultaneous reveal. Note that explicitly so a reviewer doesn't have to ask.
- **Unmet-requirements question:** BRD OQ-1 (zero-session state) is about a team's first session, not zero topics. Make clear this change doesn't close it.

## Acceptance criteria — explicit vs implicit

Explicit (good): the clipboard string, status strings, no polling, no request when count ≥ 1, 409 body unchanged, Open the room stays disabled on an explicit 0.

Implicit and needing to be made explicit:

1. Focus behaviour (B2).
2. Name sanitising (B3).
3. Live-region persistence (item 8).
4. Reauth on expiry (items 4, 5).
5. Backend authorization and omission rules (item 16).
6. How the usability walk-through (OQ 3) is passed.
7. Whether tests assert at the unit or the integration level, for the "at most one request" rule. I recommend a component test with fake timers that fires both events and asserts one fetch.

## Suggested additional scenarios

- Both `visibilitychange` and `focus` fire together → exactly one request.
- A return event while Check again is in flight → no second request.
- Return refetch when count ≥ 1 → no request is made.
- Refetch result returns expired → reauth, no status line.
- Count becomes ≥1 with focus on Check again → focus lands on a defined element.
- `teamName` is empty, whitespace or contains a newline → "This team" or sanitised text, and the clipboard string matches the expected one.
- Clipboard rejection → the field is shown, no "Message copied".
- Locked and unlocked teams render identical copy.
- Backend: non-facilitator caller on draft state sees no name; live statuses omit `teamName`.

## Questions for the author

1. If Security declines D5, does the heading "This team" change the router-state path used today? (Item 15.)
2. Is a 1→0 transition while the page is open intended to be unseen until the next fetch? (Item 9.)
3. Who owns the usability walk-through, and what is the pass condition? (OQ 3.)

## Summary of blocking changes

- **B1:** define coalescing precisely.
- **B2:** define focus handling.
- **B3:** define team-name sanitising.
- **B4:** remove the positional "button below" from the page copy.
- Add traceability to FR-8.6, FR-1.7 and use case 08 "Recover Zero-Topic Team".
