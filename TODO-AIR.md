# Follow-up tasks for JetBrains Air

Three scoped tasks to implement through JetBrains Air. Each is independent, has clear acceptance
criteria and must keep the data rules: no GRID data or extracts in the repo, tests use synthetic
fixtures (`tests/fixtures.ts`), and `npm test`, `npm run typecheck` and `npm run check:no-data` stay green.

---

## 1. Export: brief to Markdown and the tracked series to JSON/CSV

**Why:** coaches paste the brief into Discord/Notion and want the draft board's series saved after a scrim block.

**Scope**
- `src/core/export.ts` (pure):
  - `briefToMarkdown(oppName, usName, views, insights, options)` → Markdown with the same sections as the Brief tab
    (header with window and record, "How to win" list with `n=` tags, Game 1 ban plan, quick reference tables).
  - `seriesToJson(board)` and `seriesToCsv(board)` → one row per draft action: game, seq, slot label (e.g. `FP B1`),
    team, action, champion, plus the game winner. CSV must quote champion names with apostrophes/commas correctly.
- UI: "Copy as Markdown" and "Download .md" on the Brief tab; "Export series (CSV / JSON)" and "Import series (JSON)"
  on the Draft board (import validates with the rules engine and rejects illegal Fearless picks with a clear message).

**Acceptance**
- Unit tests in `tests/export.test.ts`: Markdown snapshot for a fixture team; CSV round-trip of names like `Kai'Sa`
  and `Nunu & Willump`; JSON import rejects a Game 2 pick that was played in Game 1 under hard Fearless.
- Exported files contain only what the user sees (no raw feed data).

---

## 2. Pick-order heatmap (role × draft slot) with flex detection

**Why:** "Which role do they show in each pick slot?" is a core draft-prep question the Tendencies tab only answers for the first pick.

**Scope**
- `src/core/tendencies.ts`: `pickSlotRoles(views, draftPos)` → for each of the team's five pick slots
  (FP: B1, B2-3, B4-5 → slots 1..5; SP: R1-2, R3, R4, R5), the share of each role, with `n`.
  Also `flexPicks(views)` → champions the team has played in 2+ roles, with counts per role.
- UI: a heatmap card on the Tendencies tab (rows = pick slots, columns = TOP/JNG/MID/BOT/SUP, cell = share,
  tooltip `k/n`), switchable FP/SP like the other cards, plus a small "Flex picks" list. Follow the existing
  dark theme; cells must stay readable when printed.

**Acceptance**
- Tests on synthetic fixtures: slot mapping for FP and SP (slot 1 for SP is the first of the two R1-R2 picks),
  shares sum to 1 per slot, flex detection finds a champion played TOP and MID.
- Screenshot added to `docs/screenshots/` and referenced from the README.

---

## 3. Test suite expansion: compressed-feed integration test + rules property tests

**Why:** the parser is tested on in-memory objects; the real path (zstd → lines → scanner → series) and the worker
are not covered, and the Fearless engine is only tested by examples.

**Scope**
- `tests/feed-integration.test.ts`: build a synthetic two-game GRID feed (envelopes with `grid-started-feed`,
  partial events, drake events, a final full state) in the test, compress it with Node's `zlib.zstdCompressSync`,
  then run the same path as `scripts/build-data.ts` (decompress stream → `FeedScanner` → `chooseSession` →
  `seriesFromState`) and assert drafts, sides, winner, first dragon and the two-session handling.
  Also run it through `fzstd` + `LineSplitter` (the browser path) with chunk sizes that split UTF-8 characters.
- `tests/fearless.property.test.ts` with `fast-check` (dev dependency): for random series histories,
  (a) hard locks ⊇ soft locks for every team; (b) no legal pick under hard rules is a champion played earlier;
  (c) `resetInFinalGame` yields no locks only in the final game; (d) `DRAFT_ORDER` always alternates as specified.
- Add `npm run test:coverage` (Vitest coverage, v8) and record the numbers in JETBRAINS.md.

**Acceptance**
- All new tests pass locally and in the GitHub workflow; total coverage for `src/core/` reported.

---

## 4. Load straight from the official GRID repository (no clone)

**Why:** judges and coaches should not have to clone ~370 MB before they can try the tool. The data license asks
projects to "load the Data from this repository rather than bundle it", and the repository's raw files are served
by GitHub with `Access-Control-Allow-Origin: *`.

**Scope**
- `src/app/loader.ts`: `loadFromGitHub(options, onProgress)` fetches `lol/series.csv` and `meta/teams.csv` from
  `https://raw.githubusercontent.com/cloud9esports/stl-hackathon-2026-grid-starter/main/`, filters the index
  (option: only series scheduled on/after a date, default the last 12 months; option: all), then downloads each
  `lol/events_*.jsonl.zst` as a Blob (max 6 parallel requests, 2 retries with backoff) and feeds it to the existing
  ingest worker pool. Nothing is stored except the existing local IndexedDB cache.
- Refactor so the folder and GitHub paths share one worker-pool function.
- UI (Data tab and the welcome screen): a third card "Load from the official repository" with the date filter,
  an estimate of the download size from the chosen series count, progress (files and MB), and a Cancel button
  (AbortController). Keep the existing two cards.

**Acceptance**
- Unit test with a mocked `fetch`: index filtering by date, retries on a 503, abort stops new requests, a failed file
  is reported and skipped without failing the whole load.
- Manual check in the browser on the deployed site: loading 2026 series works end to end.
- `npm run check:no-data` stays green (no data is added to the repo or the build).
