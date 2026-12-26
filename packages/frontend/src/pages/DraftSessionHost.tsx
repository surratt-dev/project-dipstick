import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { buildJoinLinkPath, type FacilitatorSessionStateResponse } from "@dipstick/shared";
import { ReauthRequiredTreatment } from "../components/ReauthRequiredTreatment.js";
import { LobbyParticipantRoster } from "../components/LobbyParticipantRoster.js";
import { detectSessionExpiry } from "../http/sessionExpiry.js";
import { useCopyToClipboard } from "../hooks/useCopyToClipboard.js";
import { useConnectionHealth } from "../realtime/connectionHealth.js";
import { buildSessionWebSocketUrl } from "./SessionConnectionHost.js";

// ---------------------------------------------------------------------------
// DraftSessionHost — the real, refresh-safe route from design.md Decision D6
// (/team/:teamId/session/:sessionId).
//
// One shared host component, rehydrated the same way regardless of how it's
// reached (create-flow navigation, a refresh, a direct/bookmarked hit, or
// the POST /draft 409's resume affordance): it always fetches
// GET .../facilitator-state on mount and renders the draft control view when
// currentSessionState === 'draft', or a live participant-readiness view
// otherwise. No new backend endpoint is needed -- the authorization
// (facilitator_id === caller) and the data this route needs already exist on
// that endpoint (task 7.2).
//
// teamName is not part of facilitator-state's response (a facilitator is, by
// design, not a member of this team, so the membership-gated
// GET /api/v1/teams/:teamId cannot be used here without dragging in a second
// authorization path). When available -- the create flow's navigation, or
// the confirm screen's 409 resume affordance, both of which already know the
// team's name from the eligible-teams list -- it's passed through router
// state as a display hint. On a refresh or a bare bookmark hit there is no
// such hint, and the view falls back to "This team" (never the team id).
// ---------------------------------------------------------------------------

interface NavigationState {
  teamName?: string;
  lastSessionAt?: string | null;
  // inline-team-creation, tasks.md 5.6/5.7: set only by SessionCreationPage's
  // new-team submit navigation. Scoped to that one navigation so the
  // existing-team landing copy is never altered by this flag's absence.
  newTeamCreated?: boolean;
}

type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "loaded"; data: FacilitatorSessionStateResponse };

// session-topics-snapshot-at-creation design.md Decision 7: "checking" is
// the pending state while the confirm's silent refetch is in flight (further
// clicks are ignored); "confirming" carries the fresh active topic count;
// "failed" shows an inline error and leaves "Open the room" enabled: the
// next click re-runs the confirm refetch, which is the authoritative check
// (after a 409 whose refetch failed, it lands on the confirm or on the
// zero-topic disabled state, so the page never gets stuck; architect
// implementation review S3).
type AdvanceState =
  | { phase: "idle" }
  | { phase: "checking" }
  | { phase: "confirming"; activeTopicCount: number | undefined }
  | { phase: "submitting" }
  | { phase: "failed"; message: string };

type RefetchResult =
  | { kind: "ok"; data: FacilitatorSessionStateResponse }
  | { kind: "failed" }
  | { kind: "expired" };

/** Only the return handler passes options, so it is the only caller that can see "gone". */
interface RefetchOptions {
  /** 403/404 set the load-error view and return "gone" (the return handler only). */
  surfaceGone?: boolean;
  /** Keep the current state when a draft result carries no count (absence is not zero). */
  holdOnAbsentCount?: boolean;
}
type RefetchFn = {
  (): Promise<RefetchResult>;
  (options: RefetchOptions): Promise<RefetchResult | { kind: "gone" }>;
};

const RETURN_REFETCH_MIN_GAP_MS = 1000;
const TEAM_LABEL_MAX_LENGTH = 100;
const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isStrippedChar(code: number): boolean {
  return (
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069)
  );
}

/** Heading label: control and bidi characters stripped, trimmed, capped; never a team id. */
function buildTeamLabel(hint: string | undefined): string {
  if (typeof hint !== "string") return "This team";
  let cleaned = "";
  for (let i = 0; i < hint.length; i += 1) {
    if (!isStrippedChar(hint.charCodeAt(i))) cleaned += hint[i];
  }
  const label = Array.from(cleaned.trim()).slice(0, TEAM_LABEL_MAX_LENGTH).join("");
  return label.length > 0 ? label : "This team";
}

/** One source for the visible admin message and the clipboard write. */
function buildAdminMessage(origin: string, teamId: string): string {
  return `This team has no active topics, so a session can't open. Please assign the default topics: ${origin}/team/${teamId}/topics`;
}

const NO_ACTIVE_TOPICS_COPY =
  "This team has no active topics yet, so the room can't open. Your session is saved. Ask an application administrator to assign the team's default topics. The Copy message for an administrator button gives you a message to send.";

/** The room-open confirmation copy, with the singular for one topic. */
function roomOpenConfirmCopy(activeTopicCount: number | undefined): string {
  // An older backend may omit the count; never invent one.
  const topics =
    activeTopicCount === undefined
      ? "topics"
      : `${activeTopicCount} ${activeTopicCount === 1 ? "topic" : "topics"}`;
  return (
    `Opening the room lets participants join immediately and locks in this session's ${topics} ` +
    "in their current order. Topic changes after this apply to your next session. This cannot be undone."
  );
}

// session-lobby-routing-gap design.md D1: no "confirming" phase -- Start
// Session has no confirmation step, matching SessionLobbyPage's
// handleStartSession (SessionLobbyPage.tsx) rather than openTheRoom's.
type StartSessionState = { phase: "idle" } | { phase: "submitting" } | { phase: "failed"; message: string };

export function DraftSessionHost() {
  const { teamId, sessionId } = useParams<{ teamId: string; sessionId: string }>();
  const location = useLocation();
  const navState = location.state as NavigationState | null;
  const teamNameHint = navState?.teamName;
  const lastSessionAtHint = navState?.lastSessionAt;
  const newTeamCreated = navState?.newTeamCreated ?? false;

  const [loadState, setLoadState] = useState<LoadState>({ status: "loading" });
  const [advanceState, setAdvanceState] = useState<AdvanceState>({ phase: "idle" });
  const [startSessionState, setStartSessionState] = useState<StartSessionState>({ phase: "idle" });
  // http-session-expiry-reauth-parity design.md Decision 1a: always
  // role="facilitator" on this page — gated on canFacilitateSessions before
  // rendering at all, no derivation needed.
  const [reauthRequired, setReauthRequired] = useState<{ returnTo: string } | null>(null);
  // join-link-display-copy design.md D1: invoked once at this level so both
  // branches (draft-control-view, live-readiness-view) share one status --
  // the "Link copied" banner and its timer survive the draft->lobby
  // transition performed in place by openTheRoom() (design.md D4).
  const { copy, status: copyStatus } = useCopyToClipboard();
  // Separate instance: the admin-message status must not share the join-link banner's.
  const { copy: copyAdminMessage, status: adminCopyStatus } = useCopyToClipboard();
  const [recovered, setRecovered] = useState(false);
  const blockRef = useRef<HTMLDivElement | null>(null);
  const openButtonRef = useRef<HTMLButtonElement | null>(null);
  const focusWasInBlockRef = useRef(false);
  const inFlightRef = useRef(false);
  const lastStartRef = useRef(Number.NEGATIVE_INFINITY);

  const loadFacilitatorState = useCallback(async () => {
    if (!teamId || !sessionId) return;
    setLoadState({ status: "loading" });
    try {
      const res = await fetch(`/api/v1/teams/${teamId}/sessions/${sessionId}/facilitator-state`, {
        credentials: "include",
      });
      if (!res.ok) {
        const { isSessionExpired, body } = await detectSessionExpiry(res);
        if (isSessionExpired) {
          setReauthRequired({ returnTo: window.location.pathname + window.location.search });
          return;
        }
        setLoadState({
          status: "error",
          message: (body as { error?: { message: string } } | null)?.error?.message ?? "Unable to load this session.",
        });
        return;
      }
      const data = (await res.json()) as FacilitatorSessionStateResponse;
      setLoadState({ status: "loaded", data });
    } catch {
      setLoadState({ status: "error", message: "Network error loading this session." });
    }
  }, [teamId, sessionId]);

  useEffect(() => {
    void loadFacilitatorState();
  }, [loadFacilitatorState]);

  // session-topics-snapshot-at-creation design.md Decision 7: a SILENT
  // refetch for the confirm, post-422, and post-409 paths. Unlike
  // loadFacilitatorState it never sets loadState to "loading" or "error"
  // (which would replace the control view and reset the copy-link banner);
  // on success it replaces loadState.data in place, which mounts
  // LiveReadinessView if the session has left draft. Session expiry still
  // goes through detectSessionExpiry.
  const refetchFacilitatorState = useCallback(async (options?: RefetchOptions) => {
    if (!teamId || !sessionId) return { kind: "failed" } as const;
    try {
      const res = await fetch(`/api/v1/teams/${teamId}/sessions/${sessionId}/facilitator-state`, {
        credentials: "include",
      });
      if (!res.ok) {
        // detectSessionExpiry owns the single body read.
        const { isSessionExpired, body } = await detectSessionExpiry(res);
        if (isSessionExpired) {
          setReauthRequired({ returnTo: window.location.pathname + window.location.search });
          return { kind: "expired" } as const;
        }
        if (options?.surfaceGone && (res.status === 403 || res.status === 404)) {
          setLoadState({
            status: "error",
            message: (body as { error?: { message: string } } | null)?.error?.message ?? "Unable to load this session.",
          });
          return { kind: "gone" } as const;
        }
        return { kind: "failed" } as const;
      }
      const data = (await res.json()) as FacilitatorSessionStateResponse;
      const hold =
        options?.holdOnAbsentCount &&
        data.currentSessionState === "draft" &&
        data.activeTopicCount === undefined;
      if (!hold) setLoadState({ status: "loaded", data });
      return { kind: "ok", data } as const;
    } catch {
      return { kind: "failed" } as const;
    }
  }, [teamId, sessionId]) as RefetchFn;

  // Zero state derived from loadState (the component's noActiveTopics const is
  // computed after the early returns and cannot be a dependency).
  const zeroTopicDraft =
    !reauthRequired &&
    loadState.status === "loaded" &&
    loadState.data.currentSessionState === "draft" &&
    loadState.data.activeTopicCount === 0;

  // Return refetch: one silent refetch when the tab becomes visible or the
  // window regains focus, only in the zero state. Throttled by refs (in
  // flight, and 1000 ms between starts); no timer; not an abuse control.
  useEffect(() => {
    if (!zeroTopicDraft) return;
    const onReturn = async () => {
      if (inFlightRef.current) return;
      if (Date.now() - lastStartRef.current < RETURN_REFETCH_MIN_GAP_MS) return;
      inFlightRef.current = true;
      lastStartRef.current = Date.now();
      // Captured before the refetch commits any state change.
      focusWasInBlockRef.current = !!blockRef.current?.contains(document.activeElement);
      try {
        const result = await refetchFacilitatorState({ surfaceGone: true, holdOnAbsentCount: true });
        if (
          result.kind === "ok" &&
          result.data.currentSessionState === "draft" &&
          typeof result.data.activeTopicCount === "number" &&
          result.data.activeTopicCount >= 1
        ) {
          setRecovered(true);
        } else {
          focusWasInBlockRef.current = false;
        }
      } finally {
        inFlightRef.current = false;
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") void onReturn();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onReturn);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onReturn);
    };
  }, [zeroTopicDraft, refetchFacilitatorState]);

  // Re-arm recovery whenever the zero block (re)appears, so a second
  // recovery (recover -> 409 re-zero -> recover) flips `recovered` again and
  // re-runs the focus move and the announcement.
  useEffect(() => {
    if (zeroTopicDraft) setRecovered(false);
  }, [zeroTopicDraft]);

  // After the recovery commit, move focus to Open the room only if it was
  // inside the removed block.
  useEffect(() => {
    if (recovered && focusWasInBlockRef.current) {
      openButtonRef.current?.focus();
    }
    focusWasInBlockRef.current = false;
  }, [recovered]);

  // "Open the room": refetch first so the confirmation's count is never
  // stale, and show it only once the refetch returns.
  async function beginOpenTheRoom() {
    if (advanceState.phase === "checking" || advanceState.phase === "submitting") return;
    setAdvanceState({ phase: "checking" });
    const result = await refetchFacilitatorState();
    if (result.kind === "expired") return;
    if (result.kind === "failed") {
      setAdvanceState({
        phase: "failed",
        message: "Couldn't check this session's topics. Please try again.",
      });
      return;
    }
    const { data } = result;
    if (data.currentSessionState !== "draft" || data.activeTopicCount === 0) {
      // Opened elsewhere (the live view mounts, no error), or no active
      // topics (the disabled state applies instead of the confirmation).
      setAdvanceState({ phase: "idle" });
      return;
    }
    setAdvanceState({ phase: "confirming", activeTopicCount: data.activeTopicCount });
  }

  async function openTheRoom() {
    if (!teamId || !sessionId) return;
    setAdvanceState({ phase: "submitting" });
    try {
      const res = await fetch(`/api/v1/teams/${teamId}/sessions/${sessionId}/advance`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        const { isSessionExpired, body } = await detectSessionExpiry(res);
        if (isSessionExpired) {
          setReauthRequired({ returnTo: window.location.pathname + window.location.search });
          return;
        }
        const error = (body as { error?: { message?: string; code?: string } } | null)?.error;
        const message = error?.message ?? "Could not open the room. Please try again.";

        if (res.status === 422) {
          // Most often a double-click: the first request already opened the
          // room. Decide from the refetched status, never from the message.
          const result = await refetchFacilitatorState();
          if (result.kind === "expired") return;
          if (result.kind === "ok" && result.data.currentSessionState !== "draft") {
            setAdvanceState({ phase: "idle" });
            return;
          }
          setAdvanceState({ phase: "failed", message });
          return;
        }

        if (res.status === 409 && error?.code === "NO_ACTIVE_TOPICS") {
          // The refetched count drives the disabled state, whose copy is the
          // only message shown. The server message appears only if the
          // refetch fails; the button then stays enabled, and its next
          // click re-runs the confirm refetch (no separate retry control).
          const result = await refetchFacilitatorState();
          if (result.kind === "expired") return;
          setAdvanceState(
            result.kind === "ok" ? { phase: "idle" } : { phase: "failed", message },
          );
          return;
        }

        setAdvanceState({ phase: "failed", message });
        return;
      }
      // Task 7.5: update in place, no navigation.
      setLoadState((prev) =>
        prev.status === "loaded"
          ? { status: "loaded", data: { ...prev.data, currentSessionState: "lobby" } }
          : prev,
      );
      setAdvanceState({ phase: "idle" });
    } catch {
      setAdvanceState({ phase: "failed", message: "Network error opening the room. Please try again." });
    }
  }

  // session-lobby-routing-gap design.md D1: the lobby -> pre_session
  // trigger. Same POST /api/v1/sessions/:sessionId/start SessionLobbyPage's
  // handleStartSession calls, and the same in-place-update-on-success /
  // inline-retry-on-failure pattern as openTheRoom above.
  async function startSession() {
    if (!sessionId) return;
    setStartSessionState({ phase: "submitting" });
    try {
      const res = await fetch(`/api/v1/sessions/${sessionId}/start`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        const { isSessionExpired, body } = await detectSessionExpiry(res);
        if (isSessionExpired) {
          setReauthRequired({ returnTo: window.location.pathname + window.location.search });
          return;
        }
        setStartSessionState({
          phase: "failed",
          message: (body as { error?: { message: string } } | null)?.error?.message ?? "Couldn't start the session. Try again.",
        });
        return;
      }
      setLoadState((prev) =>
        prev.status === "loaded"
          ? { status: "loaded", data: { ...prev.data, currentSessionState: "pre_session" } }
          : prev,
      );
      setStartSessionState({ phase: "idle" });
    } catch {
      setStartSessionState({ phase: "failed", message: "Network error starting the session. Please try again." });
    }
  }

  if (!teamId || !sessionId) return null;

  if (reauthRequired) {
    return <ReauthRequiredTreatment role="facilitator" returnTo={reauthRequired.returnTo} />;
  }

  if (loadState.status === "loading") {
    return <p>Loading session…</p>;
  }

  if (loadState.status === "error") {
    return (
      <div style={{ fontFamily: "system-ui, sans-serif", padding: "2rem" }}>
        <p role="alert" data-testid="draft-session-host-error">
          {loadState.message}
        </p>
      </div>
    );
  }

  const { data } = loadState;
  const teamLabel = buildTeamLabel(teamNameHint);
  const readyAnnouncement =
    recovered && typeof data.activeTopicCount === "number" && data.activeTopicCount >= 1
      ? "Ready to open the room"
      : "";
  const adminMessage = UUID_SHAPE.test(teamId) ? buildAdminMessage(window.location.origin, teamId) : null;
  const noActiveTopics = data.activeTopicCount === 0;
  // join-link-display-copy design.md D1: computed exactly once and passed
  // into whichever branch renders, never rebuilt separately per branch.
  const joinUrl = `${window.location.origin}${buildJoinLinkPath(data.joinToken)}`;

  // join-link-display-copy design.md D4: shared banner/fallback rendering
  // for both branches -- only the badge (draft-only) differs between them.
  function renderCopyControl(testidPrefix: string) {
    return (
      <>
        <button type="button" data-testid={`${testidPrefix}-copy-button`} onClick={() => void copy(joinUrl)}>
          Copy link
        </button>
        {copyStatus === "copied" && (
          <div
            role="status"
            aria-live="polite"
            data-testid={`${testidPrefix}-copied-banner`}
            style={{
              marginTop: "0.5rem",
              padding: "0.75rem 1rem",
              backgroundColor: "#e8f5e9",
              border: "1px solid #a5d6a7",
              borderRadius: "4px",
            }}
          >
            Link copied
          </div>
        )}
      </>
    );
  }

  // participant-readiness-view design.md D1 correction (engineering review
  // Finding 2): this branch is a MOUNT/UNMOUNT gate, not an inline render --
  // LiveReadinessView is its own child component that owns the
  // useConnectionHealth call and the roster hook. Rendering it only here
  // (data.currentSessionState !== "draft") means the WebSocket subscription
  // is never opened while the session is still `draft`, where a facilitator
  // has no valid grant path (session-subscriber-access-helper.ts's
  // LIVE_FACILITATOR_STATUSES excludes `draft`) -- calling
  // useConnectionHealth unconditionally at this component's top level would
  // self-DoS every draft-control-view facilitator against our own
  // CLOSE_UNAUTHORIZED rejection via connectionHealth.ts's exponential
  // reconnect backoff.
  if (data.currentSessionState !== "draft") {
    return (
      <LiveReadinessView
        sessionId={sessionId}
        teamLabel={teamLabel}
        newTeamCreated={newTeamCreated}
        data={data}
        joinUrl={joinUrl}
        renderCopyControl={renderCopyControl}
        startSessionState={startSessionState}
        onStartSession={() => void startSession()}
      />
    );
  }

  return (
    <div
      data-testid="draft-control-view"
      style={{ fontFamily: "system-ui, sans-serif", padding: "2rem", maxWidth: "480px", margin: "0 auto" }}
    >
      <h1>{teamLabel}</h1>
      <p>This session is in draft. Review the details below before opening the room.</p>
      <p data-testid="draft-last-session-context" style={{ color: "#616161" }}>
        {lastSessionAtHint
          ? `Last session: ${new Date(lastSessionAtHint).toLocaleDateString()}`
          : "No completed sessions on record for this team."}
      </p>

      <div style={{ marginTop: "1rem" }}>
        <div style={{ fontSize: "0.875rem", fontWeight: 600, color: "#757575" }}>JOIN LINK</div>
        <p data-testid="draft-join-link" style={{ color: "#9e9e9e" }}>
          {joinUrl}{" "}
          <span data-testid="draft-join-link-badge">
            This link works already — anyone who opens it before you open the room won't see a waiting screen yet.
          </span>
        </p>
        {renderCopyControl("draft-join-link")}
      </div>

      {advanceState.phase === "failed" && (
        <p role="alert" data-testid="advance-error">
          {advanceState.message}
        </p>
      )}

      {/* session-topics-snapshot-at-creation design.md Decision 7: defence
          in depth (zero active topics is unreachable through the API), so a
          plain line and a link, nothing more. Only an explicit 0 disables;
          an absent count never does. */}
      {noActiveTopics && (
        <div ref={blockRef} data-testid="zero-topic-block">
          <p data-testid="open-the-room-no-topics">
            {NO_ACTIVE_TOPICS_COPY}{" "}
            <Link to={`/team/${teamId}/topics`} data-testid="open-the-room-no-topics-link">
              Go to Topic Management
            </Link>
          </p>
          {adminMessage !== null && (
            <>
              <p data-testid="admin-message">{adminMessage}</p>
              <button
                type="button"
                data-testid="admin-message-copy-button"
                onClick={() => void copyAdminMessage(adminMessage)}
              >
                Copy message for an administrator
              </button>
            </>
          )}
          <div role="status" data-testid="admin-message-status">
            {adminCopyStatus === "copied"
              ? "Message copied"
              : adminCopyStatus === "unavailable"
                ? "Couldn't copy. Select the message above."
                : ""}
          </div>
        </div>
      )}
      <div
        aria-live="polite"
        data-testid="open-the-room-live-region"
        style={{
          position: "absolute",
          width: "1px",
          height: "1px",
          overflow: "hidden",
          clip: "rect(0 0 0 0)",
          whiteSpace: "nowrap",
        }}
      >
        {readyAnnouncement}
      </div>

      {advanceState.phase !== "confirming" && (
        <button
          type="button"
          data-testid="open-the-room"
          ref={openButtonRef}
          disabled={
            noActiveTopics ||
            advanceState.phase === "checking" ||
            advanceState.phase === "submitting"
          }
          aria-busy={advanceState.phase === "checking" || undefined}
          onClick={() => void beginOpenTheRoom()}
        >
          {advanceState.phase === "checking" ? "Checking…" : "Open the room"}
        </button>
      )}

      {advanceState.phase === "confirming" && (
        <div data-testid="open-the-room-confirm" style={{ marginTop: "0.75rem" }}>
          <p data-testid="open-the-room-confirm-copy">{roomOpenConfirmCopy(advanceState.activeTopicCount)}</p>
          <button type="button" data-testid="open-the-room-confirm-yes" onClick={() => void openTheRoom()}>
            Yes, open the room
          </button>
          <button
            type="button"
            data-testid="open-the-room-confirm-cancel"
            onClick={() => setAdvanceState({ phase: "idle" })}
            style={{ marginLeft: "0.5rem" }}
          >
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// LiveReadinessView — participant-readiness-view design.md Decision D1
// (correction, engineering review Finding 2), tasks.md 4.1/4.2.
//
// The extracted, formerly-inline `live-readiness-view` branch. Rendered by
// DraftSessionHost ONLY once data.currentSessionState !== "draft" (see that
// mount/unmount gate above) -- owning useConnectionHealth here, rather than
// at DraftSessionHost's top level, means the socket opens exactly once the
// session leaves `draft`, not on every facilitator visit regardless of
// status.
//
// Reuses the same useConnectionHealth pattern SessionLobbyPage already
// demonstrates (SessionLobbyPage.tsx's `connect` + useConnectionHealth
// call). The roster hook (useParticipantRoster) is the same shared
// implementation rendered on SessionLobbyPage's lobby branch (task 4.2) --
// no independently-drifting copy.
// ---------------------------------------------------------------------------

interface LiveReadinessViewProps {
  sessionId: string;
  teamLabel: string;
  newTeamCreated: boolean;
  data: FacilitatorSessionStateResponse;
  joinUrl: string;
  renderCopyControl: (testidPrefix: string) => JSX.Element;
  startSessionState: StartSessionState;
  onStartSession: () => void;
}

function LiveReadinessView({
  sessionId,
  teamLabel,
  newTeamCreated,
  data,
  joinUrl,
  renderCopyControl,
  startSessionState,
  onStartSession,
}: LiveReadinessViewProps) {
  const connect = useCallback(() => new WebSocket(buildSessionWebSocketUrl(sessionId)), [sessionId]);
  const { socket } = useConnectionHealth(connect);

  return (
    <div
      data-testid="live-readiness-view"
      style={{ fontFamily: "system-ui, sans-serif", padding: "2rem" }}
    >
      <h1>{teamLabel}</h1>
      {/* task 5.7, design.md D2: new-team-specific acknowledgment, scoped
          to the navigation that just created this team -- does not alter
          the existing-team flow's landing copy, which never sets
          newTeamCreated. */}
      {newTeamCreated && (
        <p data-testid="new-team-landing-acknowledgment">
          Team created. Default topics assigned.
        </p>
      )}
      {/* session-lobby-routing-gap design.md D1/D2/D5: the lobby -> pre_session
          trigger (Start Session), the navigate-away link that closes the
          transition instead of relocating the dead end (pre_session/active/
          wrap_up), and the untouched static text for genuinely terminal
          statuses (complete/abandoned) -- not a new dead end, since nothing
          about those statuses is actionable. */}
      {data.currentSessionState === "lobby" && (
        <div data-testid="live-readiness-lobby">
          {/* design.md D5/task 4.1: heading and control label aligned with
              SessionLobbyPage's lobby-branch "Session Lobby" heading and
              "Start Session" button, so landing on either surface
              mid-transition reads as the same product. */}
          <h2>Session Lobby</h2>
          <p>Waiting for participants to join. Start the session when you're ready.</p>
          <button
            type="button"
            data-testid="start-session-button"
            onClick={onStartSession}
            disabled={startSessionState.phase === "submitting"}
          >
            {startSessionState.phase === "submitting" ? "Starting…" : "Start Session"}
          </button>
          {startSessionState.phase === "failed" && (
            <p role="alert" data-testid="start-session-error" style={{ color: "#c62828", marginTop: "0.5rem" }}>
              {startSessionState.message}
            </p>
          )}

          {/* participant-readiness-roster, tasks.md 4.2/6.1: active while
              currentSessionState === "lobby" -- the only status this
              change's roster covers (design.md Non-Goals: no visual
              continuity across the lobby -> active transition). Its own
              child component (shared with SessionLobbyPage) so
              useParticipantRoster's initial fetch fires only during lobby,
              not for every non-draft status this WebSocket subscription
              otherwise covers. */}
          <LobbyParticipantRoster sessionId={sessionId} socket={socket} joinUrl={joinUrl} />
        </div>
      )}

      {(data.currentSessionState === "pre_session" ||
        data.currentSessionState === "active" ||
        data.currentSessionState === "wrap_up") && (
        <div data-testid="live-readiness-navigate">
          <p>The room is open. Session status: {data.currentSessionState}.</p>
          <Link to={`/session/${sessionId}`} data-testid="live-session-navigate-link">
            Go to the session
          </Link>
        </div>
      )}

      {(data.currentSessionState === "complete" || data.currentSessionState === "abandoned") && (
        <p>The room is open. Session status: {data.currentSessionState}.</p>
      )}

      <div style={{ marginTop: "1rem" }}>
        <div style={{ fontSize: "0.875rem", fontWeight: 600, color: "#757575" }}>JOIN LINK</div>
        {/* design.md D5: full-emphasis body text once joinable -- no muted
            color, no badge (badge is draft-only, per spec.md). */}
        <p data-testid="live-join-link">{joinUrl}</p>
        {renderCopyControl("live-join-link")}
      </div>
    </div>
  );
}
