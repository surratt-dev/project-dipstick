# Security Review: #319 Zero-topic facilitator experience (design stage)

Reviewer: Tomás Ferreira, Security Analyst
Reviewed: design.md, proposal.md, specs/session-creation/spec.md. I also spot-checked `DraftSessionHost.tsx` (`refetchFacilitatorState`, `teamNameHint`) and the `facilitator-state` route header in `facilitator-sessions.ts`.

**Verdict: APPROVE, with 2 required spec edits (R1, R2) and 4 recommended items. No blocking security finding.**
This is a frontend-only change. It adds no endpoint, no new data, no new privilege and no new write path. Authorization stays where it is today, on the server: the `facilitator-state` route checks `sessions.facilitator_id = caller`. Nothing in the change relaxes that check or depends on the UI for it.

## 1. Copied message (origin + teamId): no leak, no injection

- **Disclosure: none new.**
  - The message holds a fixed sentence, `window.location.origin` and the route `teamId`. The origin is the app host the facilitator is already on. The teamId is already in their address bar, their API calls and the join/Topic Management links.
  - The UUID is not a secret or a capability. The target route is `ProtectedRoute` and the API authorizes by role, so a leaked link gives an outsider nothing.
  - It carries no session id, draft id, join token, facilitator identity or team name. The "no other data" rule is pinned by the exact-string test (D4). Good.
- **Open redirect: not applicable.** The string is only copied. It is not parsed, navigated to or used as a redirect target. No `returnTo` built from it, no `href` constructed from it.
- **Injection / spoofing of the pasted link:**
  - The origin comes from the browser, not from user input, so an attacker cannot choose it in this flow.
  - `teamId` comes from the route param, which the attacker controls only in their own tab. A user who edits their own URL ends up copying a message for a team they typed, and it contains only a team id. That is self-inflicted and harmless.
  - **R1 (required):** the spec says "`<teamId>` comes from the route" but does not say the value is validated. A param like `abc/../x`, or one with encoded characters, would be interpolated raw into the message. The recipient might paste it into a chat client that auto-links it. The route's own fetches would already fail 404 on a malformed id, but the copy button would still be offered. Either add a UUID-shape check on `teamId` before building the string (and hide or disable the copy control if it fails), or `encodeURIComponent` it. The current code interpolates `teamId` into API URLs unencoded, so apply the same fix there while you are in the file. Add a scenario for it.
- **Recipient-side phishing note (informational):** the message tells an admin to click a link and act. An attacker could send a lookalike message with a different origin. This feature does not create that risk. It does standardize a message format that admins will learn to trust. Mitigation is organizational: admins should check the host. The known `origin` mismatch behind a proxy (design Risks) makes the link wrong but not unsafe.
- **Proxy origin:** wrong-origin is a usability limitation, not a security one. If a canonical public-URL config exists, prefer it later. Not required now.

## 2. Repeated facilitator-state refetch: rate/abuse and auth paths

- **Rate:** at most 1 request per return event and per 1000 ms, only in the zero state, no timer. That is bounded by user action and is lower than the existing "Open the room" path.
  - A user toggling tabs quickly produces about 1 req/s at worst, per tab. Multiple tabs multiply it. This is acceptable for an authenticated, per-session-scoped GET.
  - I did not find a per-route rate limiter in `app.ts`. The route is read-only and cheap, but it is a DB query on every return. **R2 (recommended, not blocking):** confirm the backend has some global or per-user limiting (or note that it does not) in the threat model as an accepted risk. The design's "at most one per second" is a client-side courtesy, not a control. Do not treat it as abuse protection.
- **Authorization on each refetch:** unchanged. The server re-evaluates facilitator ownership every call. This is a benefit, because a revoked facilitator or a changed session is detected on the next return. Note the UI behaviour for that case in the next item.
- **Silent failure hides authorization loss (R3, required):**
  - D2 says `failed` changes nothing and shows nothing. In the current code, a non-OK response that is not session expiry (403, 404, 5xx) returns `failed`.
  - A facilitator whose access was revoked, or whose session was abandoned or deleted, would sit on a stale zero-topic page with no signal. The stale block still offers the copy button, and "Open the room" will fail later through its own path.
  - This is not a data exposure, but it is an auth-state-visibility gap. Distinguish 401/403/404 from network or 5xx failures. Either route 403/404 to the existing "not found / no access" view, or document explicitly that they are intentionally swallowed and why. Add a spec scenario either way. Silence is right for transient failures only.
- **Expired-draft / reauth path:** reuses the existing `detectSessionExpiry` and `setReauthRequired({ returnTo: pathname + search })`. That is a same-origin path, not an attacker-supplied URL, so I see no open redirect. No extra message avoids leaking state. Good. One check for the implementation task: the refetch must run on the page's own listener teardown when `reauthRequired` is set, so a focus event during the reauth redirect does not fire a second request.
- **`ok` with count 0 still calls `setLoadState`.** In the existing code a successful refetch replaces `loadState.data`. The spec requires "no rendered change" on count 0. Data from the server is the same type, so no security issue. If the response shows the session has left draft, `setLoadState` would mount `LiveReadinessView`, which contradicts "silent". Flag this to the implementer as a behaviour to define, not a vulnerability.
- **Event-listener lifecycle:** listeners are attached only in the zero state and must be removed on unmount and on recovery. Add a test for leak and double-attach (otherwise the 1000 ms guard hides a request-multiplication bug).
- **Audit logging:** a GET refetch needs no audit event, consistent with the existing facilitator-state handling. The 409 path deliberately gets no new audit row (non-goal). I accept that for this change. The visible gap is that the admin is not notified and nothing records that a facilitator asked for help (the "copy" is client-only). Not a security requirement here. See section 6.

## 3. Router-state team name in the heading: XSS/spoofing

- **XSS:** rendered as a React text child, so it is escaped. Safe, provided no one switches this to `dangerouslySetInnerHTML`, an `innerHTML` assignment, or puts it in `document.title` via an unsafe path. Add a test that renders a `<script>`/`<img onerror>` string and asserts it appears as literal text.
- **Spoofing (R4, recommended):**
  - `location.state` is client-controlled. It is set by the app's own navigation, but history state persists in the browser and a user (or a malicious extension) can alter it. Only the user's own tab is affected, so there is no cross-user impact.
  - The heading is an unverified label. A user cannot be tricked by someone else's data. The one theoretical vector is a crafted link that causes the app to navigate with attacker-chosen state. React Router state cannot be set from a URL, so this does not apply to links.
  - Add a length cap (for example 100 characters) and strip control and bidi characters (U+202A-202E, U+2066-2069) before rendering. The design says "no sanitising" is needed because the name is not copied, but bidi/very long strings still affect the page layout. This is cheap and removes the spoofing question.
  - The copied message deliberately excludes the name. That is the right decision, because it keeps unverified client data out of anything an admin acts on. Keep that invariant explicit, and note that if the follow-up adds a server-supplied `teamName` to the message, the sanitising rules come back (the proposal's "moot" statement is conditional on this).
- **UUID hiding:** replacing `Team ${teamId}` with "This team" is a small information-minimization improvement, not a control.

## 4. Clipboard use

- `navigator.clipboard.writeText` requires a secure context and a user gesture. It is triggered by an explicit click only, with no auto-copy and no `read`. That is the correct posture: write-only, user-initiated, fixed non-sensitive content.
- The clipboard is readable by other apps and by clipboard managers. The content is non-sensitive by construction, which is why the exact-string test matters. Keep it as a hard test.
- Rejected write or missing API: handled with the status text and the visible selectable message. No fallback `execCommand` or hidden textarea. Good (smaller surface).
- `role="status"` text is static strings, not interpolated from errors. No error detail leak.

## 5. Deferral of the `teamName` backend field

- **Accepted as deferred; I have not signed off the future field.** The deferral is the safer path: no new response field, no new disclosure decision, easy to revert.
- When the follow-up is opened, record the decision inputs now so they are not lost:
  1. Who may see the name: any authenticated facilitator of the session (a non-member facilitator already knows the team by selecting it, so low disclosure), or only members?
  2. Whether the 409 `NO_ACTIVE_TOPICS` body stays identifier-free (it must).
  3. Output encoding and sanitising when the name enters the admin message, since it becomes text that a human acts on (control/bidi characters, length, newlines that could forge a second line in the message).
  4. Which authorization check guards the field (the server-side facilitator row check, not a UI check).
- **Implicit decision to make explicit:** the follow-up issue should carry these four questions so the "Security has not signed off" statement in the proposal has something to be signed against.

## 6. Threat-model impact and deferred/implicit decisions

Threat-model impact: **none to existing entries; one note to add.** The lock rule (architecture 8.1.1(g), threat model #296: only `application_admin` can write canonical topics into a locked team) is not touched. The facilitator gains no ability and no self-service recovery. I want that stated in the threat model as a deliberate non-change.

Implicit or deferred decisions I found, with my position:

| # | Decision | Where | Position |
|---|---|---|---|
| a | `teamId` not validated before use in the copied string | D4 | **Required (R1)** |
| b | 403/404 swallowed as `failed` in the zero state | D2 | **Required (R3)** |
| c | No server-side rate limit relied on; client throttle is a courtesy | D2 | Record as accepted risk (R2) |
| d | Heading hint has no length/bidi limits | D5 | Recommended (R4) |
| e | No audit/notification that a facilitator asked an admin for help | Non-goals | Accepted. Revisit if admins miss requests. Not a security gap today |
| f | `origin` from `window.location` may differ behind a proxy | Risks | Accepted. Usability only |
| g | Backend `teamName` | Deferred | Accepted deferral. Carry the four questions in section 5 |
| h | Listener teardown on unmount, recovery and reauth | D2 | Add tests (no new request after teardown) |
| i | Locked-team Topic Management still blocks add | Risks | No change, no new claim. Good |
| j | 1-to-0 change after recovery goes unseen | D2 | Accepted. The server 409 is the authoritative backstop, which is the correct place for the check |

## Required before implementation

- **R1:** validate (UUID shape) or encode `teamId` before building the copied string and the message text. Hide or disable the copy control when invalid. Add a scenario.
- **R3:** define behaviour for 401/403/404 on the return refetch (route to the no-access/not-found view, or explicitly document silent handling). Add a scenario. Keep silence for network and 5xx errors.

## Recommended

- **R2:** note in the threat model that the backend has no demonstrated per-user rate limit on this GET, and that the client throttle is not a control.
- **R4:** cap length and strip control/bidi characters from the heading hint, plus a literal-text XSS test.
- Add tests: listener teardown on unmount, recovery and reauth; `ok` with count 0 causes no render change (including a response where the session has left draft).
- Ensure the exact-clipboard-string test includes a case with a hostile-looking route param.

No Security sign-off is needed on the final page copy (Devon's gate). I have no objection to its wording from a security standpoint: it contains none of the internal terms (`NO_ACTIVE_TOPICS`, `snapshot`, `assign-defaults`, `409`, `topic lock`, `first_session`), which also avoids exposing internal identifiers to a non-member facilitator.
