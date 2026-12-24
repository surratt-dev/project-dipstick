# Propose review: Business Analyst (Marcus Delgado)

Change: `reconcile-topic-text-limits` (#326). Reviewed: proposal.md, the five spec deltas, and (for cross-check) design.md and tasks.md, against `openspec/specs/*` and `requirements/design/REST API Contract.md`.

## Verdict

**Approve with required changes.** The product decision is clear and the user value is intact: nothing in the baseline is clipped, restore and copy-on-create can't write text Add refuses. Capabilities are mostly implementable as written. There is **one blocking sync problem** (restore delta is ADDED but contradicts existing main text), **two should-fix spec accuracy problems**, and a handful of acceptance-criteria gaps.

## 1. Delta-to-main sync check

| Delta | Operation | Header vs main | Verdict |
|---|---|---|---|
| `add-custom-topic` "Add Custom Topic validates required fields and rejects invalid submissions with 422" | MODIFIED | Exact match (main L59) | OK. Delta restates all main scenarios except two, which it deliberately replaces (see 1a). |
| `topic-management-screen` "The add form collects name, prompt, vote type, and an optional description with copy that promises no in-session display" | MODIFIED | Exact match (L617) | OK. See 1b on helper-text punctuation. |
| `topic-management-screen` "Submitting validates required fields on the client before any request" | MODIFIED | Exact match (L651) | OK. |
| `admin-default-topic-maintenance` "Template limits never exceed the team limits..." | ADDED | New header, no clash | OK. Overlaps main L84 (see 1d). |
| `default-topic-provisioning` "Copying the default set accepts any legal template text" | ADDED | New header, no clash | OK. |
| `restore-at-current-default-wording` "Restore writes the template's trimmed name and prompt..." | ADDED | New header | **BLOCKING, see 1c.** |

**1a. add-custom-topic scenarios.** Main has seven scenarios; the delta has nine. The main scenarios "A name exceeding 100 characters is rejected", "A prompt exceeding 500…", and "A firstSessionDescription exceeding 500…" are replaced by boundary scenarios. Because MODIFIED replaces the whole requirement, the old 500 scenario is dropped. That is correct. Confirm the archive sync does not leave the old "exceeding 500" scenario behind (it will not if sync replaces the block).

**1b. Helper text strings.** Main writes `helper text exactly "A short label for this screen and trend views.", \`maxLength\` 100.` The delta writes `"…trend views.".` with an extra period after the closing quote. For an "exactly" string, trailing punctuation outside the quotes is noise. Use `helper text exactly "A short label for this screen and trend views." Limit 100 characters.` The same applies to the other three helper strings. Copy the quoted strings byte-for-byte from main (they are identical today; verified by eye, not by script).

**1c. BLOCKING: restore delta contradicts main text, and ADDED is the wrong operation.** Two existing main requirements say the opposite of the new delta:
- "A restore reports which fields changed, by name only" (restore-at-current-default-wording L33/35): "The comparison SHALL be exact string equality on stored values, **with no trim** or case folding (so 'Pawns' to 'pawns ' is a change)". The new ADDED requirement says `changedFields` compares the **trimmed** template value. After sync, main would hold two SHALLs that disagree.
- "Restoring a default topic sets it to the current template wording (FR-8.6a)" (L9) says restore sets name/prompt "to the template's values", untrimmed.

Fix: convert to MODIFIED for "A restore reports which fields changed, by name only" (replace the "no trim" sentence, keep the rest of that requirement and all its scenarios, including the NULL-vs-empty-description rule and `wordingSource`), and either MODIFY L9 or have the ADDED text explicitly say it refines it. Note the "Pawns" to "pawns " example in main becomes a non-change for the trailing-space case; call that out in the delta because it reverses a documented scenario, and check whether a main scenario asserts it.

**1d. admin-default-topic-maintenance duplication.** Main L84 already states 60/400/800 in code points after trim, constants in code, and `limits`. The ADDED requirement repeats that and adds the invariant plus the shared-constant source. Acceptable, but say "see also" or fold the shared-constants sentence into L84 via MODIFIED so there is one place that lists the numbers. Minimum: the ADDED text should not restate "limits remain constants in code, not configuration" in a way that can drift from L84.

**1e. Other main prose still carrying the old number.** `requirements/design/REST API Contract.md` L740-742 (`Max 500 characters`, "Not trimmed by the server"), L1044 (annotation, correctly untouched), L1171/1186 (template limits; unchanged values). `openspec/specs/topic-management-screen` L11 implementation note and `topic-customization-lock` L651 mention the copy routine but not a number; no change needed. Task 5.3 covers sync; I'd make it a checklist with those specific locations.

## 2. Are the capabilities specific enough?

Mostly yes. The numbers, unit, field names, error field names and message strings are explicit. Where I would tighten:

### Capability: add-custom-topic (backend validation)
Vague or missing:
- **"characters"** in the requirement text while the unit is code points. Say "Unicode code points after trim" in the sentence that carries the limit, not only in the following sentence. Right now "exceeds 100 characters" and "counted as code points" sit apart.
- **"a value made of emoji is counted by its visible characters" is wrong.** Code points are not visible characters: a family emoji (ZWJ sequence) is 7 code points, a flag is 2, "é" in NFD is 2. Delete the phrase or say "each code point counts once; combined emoji sequences count as more than one." Otherwise a facilitator or tester will file a bug on the first ZWJ emoji.
- **Stored description: trimmed or not?** Scenario says "the stored description equals the submitted text." Design D5 says the team description is "not trimmed server-side today". Yet the limit is evaluated "after trim". So a description of 800 code points plus trailing spaces is accepted and stored with the spaces. State it: "Length is evaluated on the trimmed value; the stored value is the submitted value (unchanged behaviour)", or decide to trim on store. Pick one; testers need it.
- **Error message text** for name and prompt: "state the current limit from that constant" has no exact string. Give the template, e.g. `"<field> must be at most <n> characters"`, or state that exact wording is free but must contain the decimal limit. The test in 4.2 ("message contains the limit") is the real acceptance check; write it in the spec.
- **Lone surrogates / unpaired code units.** Count behaviour is undefined (`codePointLength` counts a lone surrogate as 1). Say so or state that the field is not otherwise sanitised (consistent with the non-goal that the admin format guard doesn't apply).

Suggested concrete conditions (each one a scenario):
1. name 100 cp = 201; 101 cp = 422 `name`. (present)
2. prompt 500 / 501. (present)
3. description 800 / 801. (present; add whitespace-padded variant: 800 cp + 5 trailing spaces = 201.)
4. description 500 UTF-16-unit emoji string of 400 emoji → 201 and 800 emoji → 201 (present for 800; keep).
5. 422 message for each of name / prompt / description contains its own limit number.
6. Template legal maximum accepted: **make this scenario a data example**: template 60/400/800 (use emoji for the 400 prompt) submitted to Add returns 201. The current GIVEN is abstract.
7. Fixed-order scenario: a body with an 801-cp description sent by a non-facilitator still returns 403, not 422 (already in main's ordering requirement; no change needed, just note regression coverage).

### Capability: admin-default-topic-maintenance (invariant + shared constants)
- "a unit test SHALL fail if it is broken" is a good, testable AC. Make the test location explicit (it lives where? shared package or backend). Task 1.2 says unit test but not file.
- "Changing any limit SHALL keep the invariant" has no enforcement beyond that test; fine.
- The description sentence "The values SHALL be defined once" is not provable by test (design says so: prose checklist). Add a verifiable condition: **no numeric literal 500/800/100 for team text limits remains in `packages/backend/src` or `packages/frontend/src`** except the annotation limit and the 2x paste bound. A grep-based check in review or a lint-style test is cheap. Task 2.5 is the nearest; promote it to an acceptance condition.
- Add a scenario: raising the **template** description max to 801 without raising team fails the invariant test (the fail-it-can-fail proof).
- `limits` payload scenario compares to constant; good. Keep field mapping explicit: `nameMax`↔`name`, `promptMax`↔`prompt`, `descriptionMax`↔`description`.

### Capability: restore-at-current-default-wording
- Scenarios are concrete and good (800-cp description, padded name/prompt, trim-equal, 400 emoji prompt).
- **"inserted directly in the database"**: fine for the test, but say why a padded row can exist (the admin path trims; the DB has no CHECK). One clause prevents the reviewer asking if it is reachable.
- **Description trim on restore is undefined for padded descriptions.** Name/prompt are written trimmed; description "as the template value". Template descriptions are stored trimmed by admin maintenance, so a padded one is also direct-insert only. State: "description is written as stored, not trimmed, and compared as stored," so the asymmetry is deliberate.
- **Bulk vs single**: the 800-cp scenario says "(single or bulk)"; the other three scenarios say only "restored". Say each applies to both, and name bulk-restore-default-topics and restore-topic as affected main specs (they currently contain no limit text, so no delta needed, but the reader should know).
- `anomalous` definition: it appears in no main spec (grep: only a mention of "team copy" fallback at L87). The delta uses `anomalous` as if it were a defined term. Define it in one sentence ("the linked template row fails the template field rules, so restore falls back to `team_copy`") or cite design/#310. As written, a tester reading only the spec cannot tell what "not anomalous" asserts. What observable result is it? A logged warning plus `wordingSource: team_copy`? Say which.
- Concrete missing condition: **`wordingSource` is `current_default`** for the 800-cp and 400-emoji scenarios. That is the externally visible proof the team got the baseline's real wording, which is the product point (proposal "Why").

### Capability: default-topic-provisioning
- One scenario; adequate. Add: **template description at 800 cp with an emoji-heavy prompt (400 cp)** copied equal in both team creation and assign-defaults as separate scenarios (the scenario says "or", which means one test could cover only one path). Split into two WHEN/THEN pairs so both are asserted.
- "SHALL NOT truncate or alter" is testable by equality. Good.

### Capability: topic-management-screen
- Counters in code points: specify whether the counter counts **after trim or raw**. Server counts after trim. A field of 800 emoji plus trailing spaces would show "803 / 800" under raw counting and be accepted by the server. State "after trim" for the counter and for the over-limit error, and add a scenario.
- **`maxLength` of twice the limit "MAY"**: "MAY" makes this untestable and leaves two valid builds. Either SHALL (matches design D4, which says it does) or drop the sentence. If SHALL, the boundary needs a scenario: 800 emoji (1600 units) fits exactly under `maxLength=1600`; the form SHALL NOT clip. Note for Name: 100 emoji = 200 units, `maxLength 200`, fine.
- **Paste above `maxLength`**: browsers silently truncate pasted text beyond `maxLength`. "Input SHALL never be silently cut" then has an exception for text over 2x limit. Say the exception, or the sentence is false. Preferred: state that a paste exceeding 2x the limit is cut by the browser at that bound and that this is accepted, since the result is still over the limit and cannot be submitted successfully anyway... but wait, truncated to exactly 2x, a 1600-unit all-ASCII paste would be 1600 cp > 800 and still blocked. The facilitator sees "Keep the description to 800 characters or fewer." Acceptable; document it.
- Message "Keep the description to 800 characters or fewer." is a literal with a number. Design says messages derive from constants (AC-9). The frontend spec text is fine as an example, but add "built from `TEAM_TOPIC_LIMITS`" or the frontend will ship another literal.
- Over-limit **Name** and **Prompt** use different phrasing ("Enter a topic name of up to 100 characters.") than the description message. Not a defect, but the over-limit client message for Name is the same copy as the server-field message; fine. Confirm that blank-name ("Enter a topic name.") vs too-long-name use different strings, as the delta implies.
- Scenario "Emoji are counted as one character each": same ZWJ caveat as above ("one character" ≠ one visible glyph). Say "each emoji that is a single code point".
- Missing scenarios: a **Name of 101 code points** (client-side block) and **Prompt of 501** — only the description is exercised at the client level. Task 4.7 says "name/prompt counters unchanged"; make the client over-limit behaviour a scenario for all three fields.
- `aria-describedby` and live-region rules are unchanged; confirm the counter text "800 / 800" at exactly the limit does not use error styling (only >limit does).

## 3. Acceptance criteria: explicit or implicit?

The proposal's "Review dispositions" refers to "AC-1 to AC-12" (in exploration revision 2), but **the proposal itself lists no ACs**, and the spec deltas don't cite them. tasks.md back-references AC numbers (AC-1…AC-12) that a reader of the proposal cannot resolve. Either put the AC table in the proposal (one line each, mapped to a spec scenario) or add a traceability table to design.md. I'd want, per my own practice, a mapping like:

| AC | Condition | Where it is asserted |
|---|---|---|
| AC-1 | template max <= team max, per field | admin delta scenario "Invariant holds"; task 1.2 |
| AC-2 | description 800 ok / 801 rejected | add-custom-topic "Description limit boundary" |
| AC-3 | name 100/101, prompt 500/501 | add-custom-topic boundary scenarios |
| AC-4 | 800-cp template description restores exact, not anomalous | restore delta |
| AC-5/12 | trimmed write, trimmed compare | restore delta (needs MODIFIED, see 1c) |
| AC-6 | emoji counted in code points | add-custom-topic + screen scenarios |
| AC-7 | copy-on-create / assign-defaults accept 800 | provisioning delta |
| AC-8/10/11 | counter, maxLength, inline error | screen deltas |
| AC-9 | messages derive from constants | **no spec scenario**; only task 2.2/4.2 |

AC-9 is currently implicit in the specs (only "no literal number in the validator"). That's an implementation constraint, not user-visible behaviour; the observable condition is "422 message contains the current limit", which I recommend promoting to a scenario for name, prompt and description.

## 4. Vague language flagged

- "Raising the limit only widens what is accepted, so no stored value can start failing." True for validation, but **rollback** (design) leaves 501-800 descriptions stored that the older build would reject on re-Add. The proposal's Rollout says "nothing stored depends on 800 except any descriptions teams add afterward". Fine, but say explicitly: "no read path validates stored team descriptions against the team limit" (verify; otherwise a rolled-back build could break a read).
- "Verified display safety: no surface truncates below 800" is an assertion with no evidence cited. List the files checked (Topic Management page component, `GET /topics` handler, begin-voting payload builder) so a reviewer can re-verify.
- "Teams that never use a description over 500 see no difference." Also true of emoji users: they see a **looser** Add (code points). Mention explicitly in the rollout note, since it is a user-visible behaviour change beyond the 500→800 headline.
- "Docs … and any team description limit" (deployment.md): "any" is open-ended; task 5.2 says grep. Fine as a task, but name the grep terms.
- Proposal non-goal "Add has no custom body limit and the Fastify default fits": 800 emoji is ~3.2 KB of UTF-8 per field; fits easily under the default 1 MiB. Say the number, not "fits".

## 5. Requirements traceability and persona concerns

- **Topic history preservation / default set visible and easy to restore** (my standing concerns): this change supports them. The `anomalous` fallback is the risk: a restore that silently falls back to the team's own copy defeats "restore at the baseline's real wording". The proposal chooses to defer surfacing it; I accept that, but the **#310 hazard remains for emoji-heavy templates until 2.4 lands**, so the 400-emoji restore scenario is the highest-value test here. Keep it.
- No requirement in `requirements/` is contradicted by raising the team description limit. The only requirements-side text to update is the REST API Contract (L740-742 and the DEFTOPIC note around L1171). OQ-7 (annotation limits) stays untouched and the proposal correctly says so. I did not find a use-case document that states a description limit; if one exists in `requirements/use-cases`, task 5.1 should grep it too.
- The Add form still tells facilitators the description is "shown on this screen only". Raising to 800 doesn't change that promise. Good; the "no in-session display" copy rule is preserved verbatim.

## 6. Required / recommended changes (summary)

**Required**
1. Convert the restore delta to MODIFIED for "A restore reports which fields changed, by name only" (and reconcile L9); remove the "no trim" contradiction; note the reversed "Pawns"/"pawns " example.
2. Remove "counted by its visible characters"; state code-point semantics precisely (ZWJ sequences, flags).
3. Decide and state whether the stored team description is trimmed (and the 800 + trailing-space case).
4. Define `anomalous` observably in the restore delta (log marker and/or `wordingSource: team_copy`) and assert `wordingSource: current_default` in the 800-cp and 400-emoji scenarios.
5. Put AC-1…AC-12 (or their mapping to scenarios) where a reviewer can see them; add the missing AC-9 scenario (422 message contains the limit for name, prompt, description).

**Recommended**
6. Counter and over-limit check: say "after trim"; make `maxLength` 2x a SHALL; document the browser paste cut at the bound.
7. Add client over-limit scenarios for Name (101) and Prompt (501); split provisioning scenario into create and assign-defaults; add the "invariant test can fail" scenario.
8. Fix the helper-text punctuation noise in the screen delta.
9. Cite the files checked for "no surface truncates below 800".
10. Mention the emoji-user loosening in the Rollout note.
