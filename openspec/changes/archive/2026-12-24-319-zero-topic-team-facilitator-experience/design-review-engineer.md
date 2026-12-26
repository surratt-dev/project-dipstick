# Design Review: Full Stack Engineer (Marcus Oyelaran), #319

Verdict: **Implementable as a frontend-only change, but approve only after fixing B1 and B2.** Both are contradictions between the spec and the code that exists today. Everything else is small clarification. I checked `DraftSessionHost.tsx`, `DraftSessionHost.test.tsx`, `DraftSessionHost.roomOpen.test.tsx`, `useCopyToClipboard.ts` and `test-setup.ts`.

## Blockers

**B1. D3 and the 409 scenario contradict the existing 409 behavior and its test.**
- D3 and the "Topics archived again before the click" scenario say that after a 409 "the zero-topic block does not come back and `noActiveTopics` is not re-set".
- Today `noActiveTopics` is derived (`data.activeTopicCount === 0`). The 409 path calls `refetchFacilitatorState`, which does `setLoadState`.
- The existing test "a 409 NO_ACTIVE_TOPICS refetches and shows only the disabled-state copy" (`DraftSessionHost.roomOpen.test.tsx:289`) asserts the opposite. After the refetch returns 0, `open-the-room-no-topics` is shown and Open the room is disabled.
- The inline comment in `openTheRoom` says the same: "The refetched count drives the disabled state".
- Both rules cannot hold. The design must pick one:
  - (a) Keep today's behavior: the block reappears after a 409 plus a 0 refetch. This is the correct UX, because the facilitator needs the Copy control again. Rewrite D3 and the scenario to match.
  - (b) Suppress the block. That needs a new sticky `recovered` flag, which is the "second source of truth" this design otherwise avoids. It also leaves a facilitator with a disabled or erroring button and no explanation.
- **Recommendation: (a).** After a 409 the existing message path shows and the block returns, because the count really is 0. Drop the "does not reappear" language from the proposal, D3, and both specs. It is also a testing trap, since no 409 test can satisfy both rules.

**B2. The 8-second auto-clear in `useCopyToClipboard` conflicts with the "persistent" status.**
- The design says the `role="status"` element is "persistent" and "replaced on each click". The existing hook (`useCopyToClipboard.ts`) clears `copied` to `idle` after `CONFIRMATION_CLEAR_MS = 8000`.
- The tasks do not say whether to reuse the hook.
- Reusing it as-is makes "Message copied" disappear after 8 s. That is probably acceptable, but it is not what the spec says.
- Not reusing it duplicates the feature-detect and try/catch logic that was deliberately centralized.
- A second hook instance is needed either way. The page-level `copy` and `copyStatus` already drive the join-link banner, and sharing one status would show "Link copied" and "Message copied" together.
- **Recommendation:** reuse the hook with a second instance. Amend the spec to "stays until the next click, or until the 8 s auto-clear, or until unmount". The region stays mounted (empty) and only its text changes. Alternatively add an optional `clearAfterMs` parameter to the hook. Either way, state the decision in design.md.
- The hook's `unavailable` status covers both the missing API and a rejected write. That matches the spec's "rejects or unavailable" copy.
- **Test note:** the existing clipboard tests use `Object.defineProperty(navigator, "clipboard", ...)` (see `setClipboard`) with real or fake timers. Reuse that helper. Under `userEvent`, fake timers need `advanceTimers` or `shouldAdvanceTime`.

## Concerns (must be specified before tasks start)

**C1. Where the throttle state lives.**
- "In flight" and "last started" are cross-cutting. The same `refetchFacilitatorState` serves the confirm, 422 and 409 paths.
- Put two refs (`inFlightRef`, `lastStartRef`) inside a thin wrapper used only by the return handler, or inside `refetchFacilitatorState` itself.
- The wrapper is cleaner and does not change the confirm paths. The cost is that a confirm-path refetch is invisible to the guard.
- Say which one is chosen. Do not store the guard in `useState`, because it would re-render and the handler would close over stale values.
- Use `Date.now()` for the 1000 ms rule. Tests then need `vi.useFakeTimers()` with `vi.setSystemTime`, or `vi.advanceTimersByTime`. "No timer" is satisfied.

**C2. Listener effect.**
- Deps should be `[noActiveTopics, refetch...]`, and the `visibilitychange` handler must check `document.visibilityState === "visible"`.
- The `focus` listener goes on `window`. The `visibilitychange` listener goes on `document`.
- The effect must also be gated on `currentSessionState === "draft"`. Otherwise a lobby session that somehow reports 0 would attach listeners. The "silent refetch" is also safe there because `setLoadState` mounts `LiveReadinessView`.
- The hooks must sit above the early returns (`if (!teamId...)`, `reauthRequired`, `loadState.status === ...`). Otherwise React hooks order breaks. `noActiveTopics` is computed after those returns today, so derive it from `loadState` inside the effect instead.
- The 1 to 0 limitation in D2 is real and acceptable.
- A refetch that returns `currentSessionState !== "draft"` (opened elsewhere) swaps in the live view. That is a visible DOM change that "silent" does not mention. Add a one-line scenario or an exception.

**C3. The "Ready to open the room" live region is not derivable from count.**
- It must announce only on the 0 to 1+ transition, not on initial load with a count of 3. It needs a `recovered` flag, or a message string set by the return handler.
- The region must be mounted in draft state before the text changes, otherwise screen readers will not announce it. This is correctly noted in D7, but the flag is not.
- The region persists in the draft view for the rest of its life. Define when it clears.
- This is a second piece of state next to B1(b). It is fine if (a) is chosen, because the flag is only a message.

**C4. Focus move on recovery.**
- The focus target, "Open the room", is a conditionally rendered button. When `advanceState.phase === "confirming"` it is not rendered. It needs a ref.
- The check is `block.contains(document.activeElement)`, done before the state update commits, because the block is already gone afterward.
- Do it in the handler, using a ref to the block, or capture `activeElement` synchronously and focus in a `useEffect` after the commit.
- The copy button inside the block is the likely focused element. If the facilitator clicked Copy while the refetch was pending, `document.activeElement` can also be `body`. Specify that case explicitly. The design says "otherwise not moved", which is fine.
- Test with `userEvent.tab()` to the copy button, then `expect(document.activeElement)`.

**C5. Heading change affects the live view too.**
- `teamLabel` is also passed to `LiveReadinessView`. If `teamLabel` changes to "This team" in one place, both views change.
- The spec says "the page heading". State whether the live view shows "This team" as well. I recommend yes, since a UUID is just as bad there.
- I found no existing test pinning `Team team-1`, but grep the e2e folder before merging.
- Note that the current code uses `teamNameHint ?? ...`. It does not trim, so a whitespace-only hint renders as blank today. The new trim logic fixes that.

**C6. The existing copy is pinned elsewhere.**
- `DraftSessionHost.roomOpen.test.tsx:21` hard-codes the old `NO_ACTIVE_TOPICS_COPY`. The tests at lines ~289 to 340 use it.
- Tasks 1.1 and 1.5 must list updating that file, not just `DraftSessionHost.test.tsx`.

## Smaller items

- **Message rendering.** Render it in a `<p>`, or `<code>` with `user-select: text`. Do not put it in an `<input readonly>`.
- **Copy-text pinning.** Make the clipboard string and the visible text come from one function so they cannot drift. Test both against the same literal.
- **`window.location.origin` in jsdom** is `http://localhost:3000` or similar. Build the expected string from `window.location.origin` in the test, as the join-link tests do.
- **`teamId` encoding.** `teamId` is a UUID route param, so no encoding is needed. Do not add `encodeURIComponent`, because it would change the pinned string for unusual ids.
- **Forbidden-terms test.** `data-testid` attributes are not rendered text, so the check is safe. The existing "Go to Topic Management" link is within the block, and it is fine.
- **Reauth on `expired`.** The existing handler already sets `reauthRequired`. No new line is added. This is already correct.
- **Unmount safety.** An in-flight return refetch resolving after unmount calls `setLoadState`. React 18 does not warn about this. Clearing listeners in the cleanup is enough.
- **Test setup.**
  - `vi.clearAllMocks()` does not reset `global.fetch`.
  - Mock `fetch` per test.
  - The helper `mockFetchSequence` uses `mockResolvedValueOnce`. An unexpected extra request returns `undefined` and throws inside the `try`, so it returns `failed` silently. That could hide an over-fetch.
  - For "exactly one request", assert `fetchMock.mock.calls.length` explicitly.
- **Firing events in tests.**
  - `window.dispatchEvent(new Event("focus"))` and `document.dispatchEvent(new Event("visibilitychange"))` both work in jsdom.
  - Set visibility with `Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" })`.
  - Wrap the dispatches in `act()`.
- **`aria-live` assertions.** jsdom cannot test announcements. Tasks 3.1 and 3.2 correctly depend on a manual accessibility pass. Say that explicitly. The unit test only asserts text and attributes.

## Boundaries and coupling

- **Boundaries are clean.** There is one component and no API change. The route `/team/:teamId/topics` is `ProtectedRoute` only, as the proposal says.
- **Coupling risk: the refetch result drives two things.** It drives loaded data (shared with the confirm paths) and the new `recovered` message. Keep the return handler as the only writer of `recovered`, so it stays local.
- **Technology.** No new dependencies are needed. `navigator.clipboard.writeText` requires a secure context. In plain HTTP deployments it is `undefined`, and the `unavailable` path handles that, with visible selectable text as the fallback. That is a sound choice, and the proposal's rejection of a separate fallback field is right.
- **File size.** `DraftSessionHost.tsx` is about 570 lines. A new `ZeroTopicNotice` child component (props: `teamId`, `ref`) would keep the diff reviewable and avoid growing the top-level hook list. It must still take no lock-state prop, which D6 requires. Optional.

## Suggested task changes

1. Add a task: decide and document the 409 behavior (B1), then update `DraftSessionHost.roomOpen.test.tsx` and its copy constant.
2. Add a task: decide on hook reuse for the status (B2) and add a second `useCopyToClipboard` instance.
3. Add the `recovered` flag and the focus-ref mechanics to 1.3.
4. Add the effect-ordering note (hooks above the early returns) to 1.2.
5. Add scenarios for the opened-elsewhere result and for the live-view heading.
