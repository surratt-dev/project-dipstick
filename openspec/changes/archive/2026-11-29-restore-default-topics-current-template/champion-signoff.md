VERDICT: CLEAN

# Internal Champion sign-off (Devon Calloway)

Change: restore-default-topics-current-template

## Ritual intent

Preserved, and in one respect strengthened. A restored default now carries the question the organization currently asks every team, so the shared vocabulary does not fork (BRD FR-8.6 baseline). Restore stays "easy to restore the baseline" without becoming a team-level customization path.

## Core constraints

- No-manager rule: unaffected. Restore remains behind the standing-facilitator-or-admin check and the customization lock; no participation or membership path is touched.
- Simultaneous reveal: unaffected. Restore writes only the team's `topics` row; `session_topics` snapshots, including a topic mid-reveal, are never touched (D16, stated requirement plus test).
- Facilitator from another team: unaffected. No session-start or facilitator-selection logic changed.
- Not configurable: no toggle, no per-team "keep my wording", no modal or acknowledgement. Overwrite is always. This is what I asked for.
- No cross-team reach: template read is a constant-scope, read-only SELECT; writes touch only the real team's rows. No individual or cross-team comparison surface added.
- Ritual feels like conversation: feedback is one quiet, transient, plain-text line, not UI chrome.

## Conditions (human gates, tracked in tasks section 8 and 10 merge gate and the PR body; not mine to close)

1. A1 (no team-side edit of default topics exists or is planned) confirmed by the product owner, name and date in the PR body.
2. Facilitator sign-off on the two screen strings; I sign off on the two admin-facing #216 constants (SCOPE_STATEMENT, RENAME_NOTICE) only as a reviewer of intent, and the strings stay provisional until the gate is checked.
3. Blast radius of teams with archived defaults and the backend-first deploy-order note carried in the PR body.

## Non-blocking watch items

- If a team-side topic edit is ever proposed, D1 (overwrite always) reopens; the A1 guard test is a best-effort tripwire only.
- Trend-dashboard wording-change marker is a noted follow-up, not built; wording changes could affect trend comparability and should be raised if teams report confusion.
