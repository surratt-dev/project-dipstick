# Tasks: 311-template-topic-id-matching

Order of work: 1 (read-only checks) -> 2 (migration, helper, tests) -> 3 (copy) -> 4 (read path) -> 5 (notice, docs) -> 6 (verification). The Priya Nair notice sign-off (5.1) is a long-lead human gate: draft the text and ask on day one, in parallel with the rest. The release gates in 2.6 and 6.3 run against real environments and can proceed while sections 3 to 5 are coded.

## 1. Pre-checks (read-only; no code written in this section)

- [x] 1.1 Record that `template-snapshot.ts` is safe under RESTRICT (it deletes only non-default template rows and updates in place). Record the result of `grep -rn "DELETE FROM topics" src` in the PR.
- [x] 1.2 Confirm no path in `src` deletes a template row, no `ON DELETE CASCADE` from `teams` reaches a template row, and no code path sets `is_default = false` on a row that can be linked (it would become a 23514). Record the greps.
- [x] 1.3 Confirm the active-rows read in `routes/content.ts` selects `name` for every active row, unfiltered and unlimited (precondition of design Decision 8). A read only; if it is false, stop and return to the Architect before 4.1.
- [x] 1.4 Confirm design.md Decision 4 (RESTRICT and CHECK kept; no unique index, no `ON CONFLICT`, no plain index unless 6.4 shows a need) is the agreed shape. No work.

## 2. Migration 24

- [x] 2.0 Draft, as SQL, the backfill statement and the two runbook queries (count of unlinked `is_default` team rows; row-level listing). The queries have one source of truth: a SQL fixture beside the migration tests (`packages/backend/src/__tests__/fixtures/template-link-runbook.sql` or the nearest existing fixture location). The migration tests (2.4) run the fixture; `docs/deployment.md` (5.2) copies it, and a test asserts the doc contains the fixture text verbatim. Review the SQL before 2.1.
- [x] 2.1 Write `packages/backend/migrations/24_template_topic_id.sql`: markers exactly `-- Up Migration` / `-- Down Migration`. Header states (a) the rationale, (b) the legacy-rows explanation (unlinked rows are expected and are handled by #310 and the runbook), (c) "template defaults are archived, never deleted", (d) a one-sentence "Rollback:", and the implicit-transaction model and locking. Up per design Decision 11: `SET LOCAL lock_timeout = '200ms'`, `ADD COLUMN IF NOT EXISTS template_topic_id` with FK (RESTRICT), backfill from 2.0, drop-if-exists then CHECK `NOT VALID` with `::uuid` literal, `VALIDATE`, `RESET lock_timeout`. No `RAISE NOTICE`. SQL comment that in-statement uniqueness rests on the ranking, not the `NOT EXISTS`. Down: CHECK, then column.
- [x] 2.2 Fix `maintenance-test-hygiene.ts#restoreWholeTemplate` (needs the column from 2.1 applied to the test database): before it deletes template rows created since `startedAt`, set `template_topic_id = NULL` on any team row linked to them (order-independent; NULL always satisfies the CHECK).
- [x] 2.3 Mandatory sentinel drift test in `template-team-migration-integration.test.ts`: `DEFAULT_TOPICS_TEAM_ID` equals the literal in migration 24, and the CHECK rejects a link on a template-team row.
- [x] 2.4 Migration tests on seeded data, every case in the delta spec: backfill including the four-row and linked-plus-sibling cases; no team ends with two rows linked to one template row or a row with two links; backfill ignores template-team rows and custom rows; idempotence; rolling-deploy re-run (insert a team's default rows with a NULL link as an old build would, re-run the backfill: the first run links them, the second updates 0); the runbook count query (from 2.0) returns the expected count and returns 0 on an empty database or empty template; migration output contains no team id, row id or topic name; down-then-up loses no data; a failing last statement leaves the column absent (one transaction); manual replay of the Up statements succeeds; database refusals (custom/template link, delete of a referenced template row, SQLSTATE 23503).
- [x] 2.5 Record in the PR the manual `down 24` run (then up again) on a local database.
- [x] 2.6 Release gate (merge gate, not a coding gate; needs 2.0 and 2.1). Per environment, run the runbook count query as a read-only SELECT form of the ranking (or inside a transaction that rolls back); never run the writing statement to get a count. Report the unlinked-default count and team count. The PR note carries counts only; row-level output stays with the operator and is never pasted into a PR or issue. If small, keep the runbook to the one query and one re-run check.

## 3. Copy path

- [x] 3.1 `copyCanonicalDefaults`: add `template_topic_id` (and `id` in the SELECT) to the single INSERT...SELECT. No `ON CONFLICT`, no UPDATE.
- [x] 3.2 Structural tests (regex on SQL text, not substring counts). Extract the `template-writer-structural` scanner into a shared helper; that test's assertions stay byte-identical. (a) Extend the E8 test: one `INSERT INTO topics` containing `template_topic_id`, no UPDATE, no `ON CONFLICT`. (b) New test: the only SQL in `packages/backend/src` writing `template_topic_id` is `copyCanonicalDefaults`; it inherits the scanner's exclusion of tests and migrations, and its regex covers both `UPDATE ... SET template_topic_id` and `INSERT ... (template_topic_id ...)`. (c) One negative self-test: a fixture string with a rogue writer fails the scan.
- [x] 3.3 Copy-path tests (what the copy does, not what the read shows): team creation links rows; assign-defaults links rows; assign-defaults on a team whose topics are all archived and linked (200; fresh linked active rows inserted; archived rows stay archived with their own text; `topicCount` and audit `topic_count` equal the rows inserted); custom add leaves NULL; two teams link independently.
- [x] 3.4 Link survives rename and archive (spec "Rename and archive keep the link"): a team renames its copy, archives it, restores it, and the admin renames the template default; assert `template_topic_id` is unchanged throughout and restore reactivates the same row id.

## 4. defaultTopicsNotActive

- [x] 4.1 `routes/content.ts`: join on `template_topic_id = dt.id`, select the team row's name; keep one entry per default and the ordering. Suppression in application code with `normalizeTopicNameForMatch` imported from `@dipstick/shared`; team name/row id for linked rows, template id/name otherwise. Ordering `(status='active') DESC, id` `LIMIT 1` is load-bearing (several linked rows per default are possible). Update the mocked row shape in `content.test.ts` (new team-name column) in the same commit.
- [x] 4.2 Link-based read tests (extend `default-topics-not-active-integration`, `content.test.ts`): rename invisible, including a team-renamed copy ("Our pulse"); archived linked default offered under the team's name; an archived custom topic with a default's name does not hide it; an active custom topic with a different name does not hide it; a custom same-name topic no longer hides it by spelling alone; a team holding an archived and an active linked row for one default does not see it listed; archived template default omitted; two-team read (team B holds a differently named linked row for the same template default; team A's response is unaffected).
- [x] 4.3 Suppression tests: active same-name row suppresses (custom row, and a default linked to a different template default), including a case/surrounding-space variant (the `normalizeTopicNameForMatch` behavior); restore of a surfaced duplicate answers 409 `TOPIC_NAME_ACTIVE`.
- [x] 4.4 Unlinked legacy default: the unlinked entry's template id on TOPIC-005 answers the existing 404 and writes nothing; positive half: a team with an unlinked row whose name differs from every template default gets every active default it lacks listed with template id and name, shape unchanged.
- [x] 4.5 Shared-definition tests (MODIFIED requirement): set equality (an empty team against a healthy template and against an archived-default template) and set difference (a team holding some defaults by link). Name the existing test that asserted the old name-based equality and update it; do not delete or weaken it.
- [x] 4.6 No-leak and no-touch tests: `templateTopicId` is absent from `defaultTopicsNotActive` and from every other reader of `topics` (team topic list; add, rename, archive, restore and assign-defaults responses; maintenance endpoints). A template rename touches no team: no team topic row, link, `session_topics` snapshot or team audit row differs before and after.
- [x] 4.7 Review checks (not tests): no route log line emits the topic row wholesale; existing #299 rename coverage still applies; Topic Management needs no change (it does not read the field).

## 5. Copy and docs

- [x] 5.1 Grep every reader and writer of `RENAME_NOTICE` and the phrase "name-based matching"; confirm no team-facing screen references the notice. Replace `RENAME_NOTICE` with the exact text in the delta; update tests that pin it (equality plus forbidden-phrase assertions). Gate: Priya Nair signs off the text before merge (start the request early).
- [x] 5.2 Wording corrections, checklist: REST API Contract TOPIC-002 (l.683-707) and maintenance (l.1196, l.1226); use case 08 (l.233); BRD traceability (l.329) plus a new FR-8.6 note for #311; `requirements/entities-and-relationships.md` (add the Topic copied-from line, or note it is internal); `topic-customization-lock` note on `defaultTopicsNotActive`; `docs/deployment.md` (the runbook queries copied verbatim from the 2.0 fixture, post-drain re-run: migration DB role, keep the `is_default`/non-template predicates, record operator, time and updated-row count in the deployment ticket, second run updates 0; one-sentence rollback; fix the "stops pairing" sentence); `High-Level Architecture.md` 8.1.1 (h): add the reopen trigger "use of `template_topic_id` to propagate template content into existing team rows" (the trust claim and residual risk are unchanged).
- [x] 5.3 PR note: the unlinked count (2.6). If it is more than a handful of teams' worth, stop and escalate to Brian before the release announcement. Flag Issue #311 acceptance #3 narrowing as a product-owner decision. Comment on #310 with the two deferrals: it must decide on a uniqueness index before relying on one row per default, and it must handle unlinked rows (fallback to the team's own row when no template row matches).

## 6. Verification

- [x] 6.1 Run backend, shared and frontend suites; `template-writer-structural` assertions (unmodified; only the scanner is extracted), the #188 guard, canonical-defaults-no-duplicate-names and seed integration pass; no existing test deleted or weakened.
- [x] 6.2 Review the diff against the Scope Exclusions and the listed files; `routes/topics.ts` (assign-defaults gate) must be unchanged. If it touches the lock, `planDefaultRestore`, session screens, manager participation, facilitator-from-another-team or trends, or adds files beyond the proposal, stop and return to the Executive.
- [x] 6.3 Staging, on a production-sized copy: run migration 24, record its duration and that no lock-timeout error occurred (`VALIDATE` scans `topics`); record in the PR.
- [x] 6.4 Run `EXPLAIN` on the `defaultTopicsNotActive` lateral join and on the RESTRICT check against seeded data; record the result. Add a plain index only if it shows a need (design Decision 4).
- [x] 6.5 Post-merge deploy checklist (not code): after old instances drain, run the backfill under the migration DB role, enter operator, time and updated-row count in the deployment ticket, and confirm a second run updates 0.

---

## Archive note (2026-10-18)

Archived with 5 tasks intentionally left open because they need external action: 2.6, 5.1 (sign-off), 5.3, 6.3, 6.5. Delta specs were already synced to main specs before archive; no re-sync performed. Archived without prompting per instruction.

## Task 5.1 completion note (2026-11-29)

**Grep done.** Searched the repo (excluding `archive/`, `node_modules`, `.git`) for `RENAME_NOTICE` and "name-based matching".
- `RENAME_NOTICE` is defined in `packages/backend/src/sessions/default-topic-maintenance.ts` and used in one response path, the admin rename route in `packages/backend/src/routes/admin-default-topics.ts`. The rest are tests, which pin the exact text and assert the forbidden phrases are absent, and the main spec `admin-default-topic-maintenance`.
- `packages/frontend/src` has no reference to the notice, so no team-facing screen uses it.
- "name-based matching" has no hits outside the archive.
- The constant already equals the delta spec text verbatim, so no code change was needed.

**Sign-off.** Brian Surratt signs off the `RENAME_NOTICE` text as it stands (2026-11-29). The gate above named Priya Nair (Facilitator); this records Brian's sign-off, not hers. Whether it also satisfies her gate is Brian's call.

## Release gates waived, 5.3 closed (2026-11-29)

The application is pre-alpha and no environment holds data that matters, so Brian Surratt waived the data-dependent gates:
- 2.6 (unlinked count and escalation), 6.3 (staging timing of migration 24) and 6.5 (post-deploy backfill re-run) are waived: there is no existing data to count, time or re-run.
- 5.3: Brian, as product owner, accepts narrowing issue #311 acceptance #3 to any **linked** default. The uniqueness and unlinked-row deferrals were posted as a comment on #310. The PR note carries no count because there is none.

The archive note above is unchanged and records the state at archive time.
