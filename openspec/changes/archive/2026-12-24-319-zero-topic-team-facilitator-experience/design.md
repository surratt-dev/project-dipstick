## Context

`DraftSessionHost` loads `facilitator-state` once. `noActiveTopics` (count explicitly 0) disables "Open the room". `refetchFacilitatorState` already updates state without an intermediate loading state, returns `failed` or `expired` without touching state on non-OK, and does not touch `advanceState`. The route `/team/:teamId/topics` is `ProtectedRoute` only, so the link works for a non-member facilitator and an administrator.

## Goals / Non-Goals

**Goals:** facilitator recovers with zero taps (return refetch), then Open the room; the admin can be handed the team link in one control, surviving reload.
**Non-Goals:** polling/push, admin notification, a Check again button, backend or API change, team name in the message, 409 body or audit changes, lock state in the API, admin-view changes, self-service recovery on a locked team.

## Decisions

**D1. Classification.** New ADDED requirements, frontend-only. The explicit-0 disabled rule is correct; we complete the success path.

**D2. One recovery mechanism: return refetch.** Chosen over a Check again button (see proposal, rejected table). Listeners on `document` `visibilitychange` (handler checks `document.visibilityState === "visible"`) and `window` `focus`. Effect rules:
- Gate: loaded state is `draft` with `activeTopicCount === 0`, and `reauthRequired` is not set. The hook sits above all early returns in the component and derives this from `loadState` inside the effect (the component's `noActiveTopics` const is computed after the early returns and cannot be a dependency). Cleanup removes both listeners on unmount, on recovery, on leaving draft and when reauth is set, so no request fires after teardown.
- Throttle: a thin wrapper used only by the return handler holds `inFlightRef` and `lastStartRef` (refs, never state; `Date.now()` for the 1000 ms rule; no timer). Confirm, 422 and 409 refetches bypass it and are invisible to the guard. Guards in order: (1) count still explicitly 0; (2) skip if in flight; (3) skip if the last start was under 1000 ms ago.
- Result handling:
  - `ok` with count 1 or more: recover (D7).
  - `ok` with count 0 or absent: no rendered change, absence does not clear the block.
    - Implemented as `holdOnAbsentCount` (option on `refetchFacilitatorState`, passed only by the return handler alongside `surfaceGone`): for a `draft` result with `activeTopicCount === undefined` the refetch returns `ok` but does not call `setLoadState`, so the stored state is kept. Without it the shared refetch would replace the loaded state with the count-less data and silently drop the zero-topic block (absence read as recovery). Count 0 is stored as today (no visible change); a non-draft result still swaps in the live view. Confirm, 422 and 409 callers do not pass it. Recorded per the architect's implementation review.
  - `ok` with `currentSessionState` not `draft` (opened elsewhere): the existing in-place swap to `LiveReadinessView` is accepted as the one visible exception to "silent".
  - `failed` from network error or 5xx: change nothing, show nothing.
  - 403 or 404 (access revoked, session gone): not silent. The refetch is called with `surfaceGone`, which sets the existing `loadState` error view with the server message (same view as the initial-load error) and returns `gone`. Only the return handler passes this option; the confirm, 422 and 409 paths keep today's `failed` handling.
  - `expired`: the existing reauth path with no extra line.
- Silent = no DOM change, no announcement. A 1 to 0 change while the page is open after recovery is intentionally unseen (the guard runs only in the zero state); the server 409 is the backstop.
- Limits: the 1000 ms throttle is a client courtesy, not an abuse control. The backend has no demonstrated per-user rate limit on this read-only GET; recorded as an accepted risk (threat model note, task 2.4).

**D3. Open-the-room 409 keeps today's behavior (reversed after Engineering B1).** `noActiveTopics` stays derived from `loadState.data.activeTopicCount`. After a 409 the existing flow refetches; if the refetch returns 0 the zero-topic block (copy, message, Copy control) shows again and Open the room is disabled, as asserted today by `DraftSessionHost.roomOpen.test.tsx` "a 409 NO_ACTIVE_TOPICS refetches and shows only the disabled-state copy". That is correct UX because the facilitator needs the Copy control again, and it avoids a second source of truth. If the 409 refetch fails, the existing inline `advance-error` shows. The earlier "block does not reappear" rule is dropped. The test file's hard-coded copy constant is updated (task 1.5).

**D4. Admin message.** One function `buildAdminMessage(origin, teamId)` returns `This team has no active topics, so a session can't open. Please assign the default topics: ${origin}/team/${teamId}/topics` (ASCII apostrophe, `origin = window.location.origin`). Both the visible text and the clipboard write use it, so they cannot drift. No `encodeURIComponent`: instead `teamId` must match a UUID shape (`/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`); if it does not, the message and the Copy control are not rendered (the page copy constant is unchanged; an invalid id is a navigation error, not a supported state, and the route's own fetches 404). Message is rendered in a `<p>` as selectable text, not an input. The button calls `navigator.clipboard.writeText` through a second `useCopyToClipboard` instance (the page-level instance drives the join-link banner and must not be shared). Status element: `role="status"`, mounted empty in the zero-topic block, text "Message copied" or "Couldn't copy. Select the message above." (the hook's `unavailable` covers rejection and missing API). The text stays until the next click, the hook's existing 8 s auto-clear, or unmount; each click replaces it. No auto-copy. Tests assert clipboard string equality, built from `window.location.origin`, which pins "no other data". Wording note: use case 08 step 1 is reconciled to "a session can't open".

**D5. Heading, on both views.** `teamLabel` feeds the draft view and `LiveReadinessView`, so both show the same label. Label = router-state `teamName` after (a) stripping control characters and bidi controls (U+0000-001F, U+007F-009F, U+202A-202E, U+2066-2069), (b) `trim()`, (c) truncating to 100 characters; if empty, "This team". Never a UUID, never `Team <uuid>`. Rendered as a React text child (test with a `<script>`/`<img onerror>` string asserts literal text). The hint is never used in the copied message; if a follow-up puts a server `teamName` into the message, sanitising rules return.

**D6. Copy is lock-agnostic, testably.** The copy string is a constant used for every zero-topic render; the component receives no lock state. Forbidden-terms test on rendered text. Optional: extract a `ZeroTopicNotice` child (props `teamId` and a ref for focus), which must still take no lock-state prop.

**D7. Accessibility, recovery and focus.** Copy button is keyboard-operable. Two persistent elements are mounted in draft state before their text changes: the copy-status `role="status"` and the visually quiet `aria-live="polite"` region. Recovery message is a `recovered` flag written only by the return handler on a 0 to 1+ result; the region reads "Ready to open the room" only while `recovered && count >= 1`, so initial load with a count of 3 announces nothing, and a later 409 plus 0 refetch blanks it. It is not a second source of truth for the count. Focus: the handler captures `blockRef.current?.contains(document.activeElement)` synchronously before the state update, then a `useEffect` after the commit focuses a ref on "Open the room" if the flag was set. If the button is not rendered (confirming) or focus was on `body` or elsewhere, focus is not moved. The jsdom tests cover text, attributes and `document.activeElement`; announcements are verified manually (task 3.1).

## Rejected review items

| Item | From | Decision | Rationale |
|---|---|---|---|
| B1 option (b): suppress the block after a 409 with a sticky flag | Engineering | Rejected | Creates a second source of truth and leaves a disabled button with no explanation; option (a) adopted. |
| Add a `clearAfterMs` parameter to `useCopyToClipboard` | Engineering B2 | Rejected | The 8 s auto-clear is acceptable; amending the spec is cheaper than changing a shared hook. |
| `encodeURIComponent` for `teamId` | Security R1 (alternative) | Rejected | Would change the pinned string for unusual ids; UUID-shape validation chosen. |
| Encode `teamId` in existing API URLs in this file | Security R1 | Rejected, out of scope | Existing code, not touched by this change; malformed ids already 404. Noted for a separate hardening issue. |
| Extract `ZeroTopicNotice` | Engineering | Left optional | Implementer's call; behavior unchanged. |
| Prefer a canonical public-URL config over `window.location.origin` | Security | Deferred | Usability only; known limitation. |
| Audit or notification that a facilitator asked for help | Security 6(e) | Accepted non-goal | Not a security gap today. |

## Risks / Trade-offs

- A facilitator who never leaves the tab gets no refresh. Accepted: they are waiting on an admin; leaving and returning is the natural act. If real use shows otherwise, a button can be added later.
- Return refetch adds requests: at most one per return event and per second, only in the zero state. Client-side only; not an abuse control (accepted risk, no demonstrated backend per-user limit).
- Admin message omits the team name; the link identifies the team once opened. Follow-up if needed.
- `window.location.origin` may not match the URL used behind a proxy. Known limitation.
- Topic Management on a locked zero-topic team still blocks add. The existing link is untouched and no new claim about it is made.

## Migration Plan

None. Frontend-only; roll back by reverting the component.

## Open Questions

1. Devon sign-off on the final page copy (approval gate; re-sign-off on any change).
2. Follow-up issue for backend `teamName` (not a blocker). It SHALL carry four questions: (1) who may see the name (any facilitator of the session or members only); (2) the 409 `NO_ACTIVE_TOPICS` body stays identifier-free; (3) output encoding and sanitising when the name enters the admin message (control and bidi characters, length, newlines that could forge a line); (4) which server-side check guards the field (the facilitator row check, not the UI).
3. Threat model: add a note that the lock rule (#296) is deliberately untouched and that the client throttle is not a rate-limit control.
