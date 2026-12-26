## Why

Devon's view: the Health Check has to be adoptable by a team I have never spoken to. A zero-topic team is a rare path (the expected count is 0, see `docs/deployment.md` "Zero-topic teams"), but when it happens the facilitator is an engineer from another team who, on a locked team, cannot fix it themselves. That is by design (High-Level Architecture 8.1.1(g)) and I will not loosen it. The cost is a wait on an application administrator. The tool should make that wait short and calm, and it should not make the facilitator do anything clumsy to get through it.

#200 already shipped the actionable message, so #319's original premise ("no actionable message") was already met. Inspecting the code shows two real gaps on the success path:

1. **Stuck until reload.** `DraftSessionHost` reads `activeTopicCount` once on mount. After an admin assigns the defaults, "Open the room" stays disabled on an explicit 0, and the only refetch lives inside the button's own handler, which a disabled button cannot fire.
2. **Naming the team means a screenshot.** After a reload the heading is a raw UUID and there is nothing to hand the admin. The route already carries the team id, so a link is enough to name the team.

Issue #319 is retitled: "Facilitator can recover the draft page and hand an admin a link without a reload or screenshot."

## Scope (reduced after BA and Executive review)

Because the expected count is 0, scope is held to the smallest set that makes the path testable. This is a **frontend-only, lightweight** change: one recovery mechanism, one copy control, one copy edit.

## What Changes

- **Recover without reload (one mechanism).** While the draft page shows an explicit `activeTopicCount` of 0, one silent `refetchFacilitatorState` runs when the tab becomes visible or the window regains focus. Rules: gated on draft state with a count of 0; skipped while a refetch is in flight; skipped if the previous refetch started less than 1000 ms ago (this is the coalescing rule, so `visibilitychange` and `focus` fired together make exactly one request); never when the count is not 0; no timer, ever. A 403 or 404 on that refetch shows the existing load-error view (silence is for network and 5xx only). Silent means no rendered change and no announcement unless the count becomes 1 or more. When it does, the zero-topic block disappears, "Open the room" enables, a persistent `aria-live="polite"` element announces "Ready to open the room", and if focus was inside the removed block it moves to "Open the room".
- **Hand the admin the link.** One control, **Copy message for an administrator**, copies exactly: `This team has no active topics, so a session can't open. Please assign the default topics: <origin>/team/<teamId>/topics`. Link and fixed sentence only, no team name, so there is nothing to sanitise and nothing new to disclose. It works after reload (route param, not router state); the control is shown only when the route id is UUID-shaped. The same message is always visible on the page as plain selectable text, so a rejected clipboard write needs no separate fallback field. A persistent `role="status"` line (own hook instance; stays until the next click, the hook's 8 s auto-clear, or unmount) shows "Message copied", or "Couldn't copy. Select the message above." if the write rejects.
- **Heading never shows a UUID**, on both draft and live views. Order: router-state `teamName` (control and bidi characters stripped, trimmed, capped at 100 characters, non-empty), else "This team". Rendered as text.
- **Page copy** (final text for Devon sign-off, below).
- **Guardrails stay structural:** the button stays disabled on an explicit 0, no self-service assign, 409 bodies unchanged and identifier-free, after a 409 the existing behavior is kept (a 0 refetch brings the zero-topic block back), no second draft is ever created, no lock state added to the API, no backend change.

### Final page copy (Devon sign-off gate)

> This team has no active topics yet, so the room can't open. Your session is saved. Ask an application administrator to assign the team's default topics. The Copy message for an administrator button gives you a message to send.

Characters are pinned: ASCII apostrophe `'`, no ellipsis. The existing "Go to Topic Management" link element is left exactly as it is today (not part of the sentence, not reworded, no conditional clause). Once I sign off, any change to this string needs re-sign-off, because tests pin it.

Rendered text must contain none of: `NO_ACTIVE_TOPICS`, `snapshot`, `assign-defaults`, `409`, `topic lock`, `first_session`. The copy is identical for locked and unlocked teams, and the component takes no lock-state input.

## Rejected and deferred suggestions

| Suggestion | From | Decision | Rationale |
|---|---|---|---|
| Keep both focus refetch and **Check again** | original proposal | **Rejected** | They are one mechanism twice. Keeping the focus refetch also removes B2 (button disabled while in flight, focus lost), items 3, 6, 7 (status line, reserved slot, stale line) and four status strings. Priya asked for focus refetch as primary, the VP agrees, and it needs no UI, which matches my "disappear into the background" concern. Cost: a facilitator who stays on the tab, with no focus change, sees nothing until they switch away and back. That is acceptable: they are waiting on an admin by definition and will leave the tab. |
| Backend `teamName` on `facilitator-state` | original proposal | **Deferred** to a follow-up | Link-only message works, Security has not signed off, and the VP wants team boundaries confirmed in writing. Frontend-only is easier to revert. Follow-up issue to be opened (it carries Security's four questions: who may see the name, 409 body stays identifier-free, encoding and sanitising in the message, and the server-side authorization check): "Show team name on the draft page and in the admin message (needs Security sign-off D5 and the BA's backend scenarios, item 16)". Heading falls back to "This team". Reopen only if real use shows admins cannot tell which team from the link. |
| Separate read-only clipboard fallback field | BA 13 / Exec 4 | **Rejected** | Replaced by always showing the message as plain selectable text. No state machine, no focus or select-on-focus rules. |
| Topic Management conditional second clause | original proposal | **Rejected** | The page cannot know lock state, so the clause could mislead on a locked team. Removing it also retires the locked-team walk-through (old OQ 3) as a blocker and removes B4's positional copy. The existing link element is untouched. |
| Name sanitising rules (BA B3) | BA | **Made moot** | No team name is copied. The heading hint is rendered as React text, trimmed, with empty or whitespace falling back to "This team". |
| Timed coalescing window as a pure alternative | BA B1 | **Adopted in combination** | In-flight guard plus a 1000 ms minimum gap between refetch starts. Tests: both events fired synchronously make one request; a return event during an in-flight request makes none. |
| Suppress the zero-topic block after a 409 | design review (Engineering B1), option (b) | **Rejected** | Contradicts the existing test and needs a second source of truth; the block reappearing is correct because the facilitator needs the Copy control again. |
| `clearAfterMs` on `useCopyToClipboard` | Engineering B2 | **Rejected** | The status stays until the next click, the 8 s auto-clear or unmount; the spec was amended instead. |
| `encodeURIComponent` or encoding API URLs | Security R1 | **Rejected** | UUID-shape validation of the route id instead; existing API URLs are out of scope. |
| Treat as a lightweight pipeline | Exec 6 | **Accepted** | Stages already run; no further backend, Security or UX walk-through stages. |

## Traceability

- **BRD FR-8.6** (restore canonical defaults, **partially met**): facilitator-side improvement to the zero-active-topics case #200 closed. Status is unchanged. Traceability note to be added in the BRD in the #218 form.
- **BRD FR-1.7** (handle empty states gracefully): the zero-topic draft state is the same family. Cited, status unchanged.
- **Use case 08, "Recover Zero-Topic Team":** the Trigger gains a path where the facilitator sends the generated message; the wording of main flow step 1 is reconciled with the message ("a session can't open").
- **Persona properties:** improves the facilitator control surface and the BA's edge-case risk; does not touch simultaneous reveal, the no-manager rule or facilitator-from-another-team.
- **BRD OQ-1** (a team's first session, zero sessions) is a different case and is not closed by this change.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `session-creation`: ADDED requirements for zero-topic recovery on return, the admin message, and the zero-topic page copy. The old zero-topic sentence in "Draft-status landing after session creation" is superseded and edited in place at spec sync.

## Impact

- `packages/frontend/src/pages/DraftSessionHost.tsx` (copy, return refetch, copy control, two persistent status elements, heading fallback) and the tests in `DraftSessionHost.test.tsx` and `DraftSessionHost.roomOpen.test.tsx` (old copy constant).
- `openspec/specs/session-creation/spec.md`, `requirements/BRD.md` (traceability note), `requirements/use cases/08 - Topic Management - Use Cases.md`.
- No backend, no `REST API Contract.md` change.
- Known limitation: `<origin>` is `window.location.origin`; behind a proxy it may differ from the URL an admin uses.

## Constraints preserved (non-goals)

Facilitator gains no new ability. No admin-notification subsystem, no polling or push, no correlationId or audit row on the 409, no change to the admin `ActiveTopicsEmptyState`, no lock state in the API, and the "other member or admin opens the same draft" question is a separate issue. The application stays in the background: no banner, toast, modal or alert. No session, score, participant, draft, facilitator or team-name data appears in the copied text.

## Devon sign-off (task 0.1)

Reviewed by the Internal Champion persona (Devon Calloway) on the strings above.

**Verdict: APPROVED as drafted. No rewording.**

- Final page copy: approved. It is calm and reassuring ("Your session is saved"), points to the administrator rather than offering a workaround, and does not hint that the lock can be bypassed. No jargon.
- Admin message `This team has no active topics, so a session can't open. Please assign the default topics: <origin>/team/<teamId>/topics`: approved. Fixed sentence plus link, nothing identifying.
- Status strings "Message copied" / "Couldn't copy. Select the message above." and "Ready to open the room": approved. Quiet, no banner or modal, which keeps the tool in the background.
- Standing condition: any later change to these strings needs a new sign-off, because tests pin them.
