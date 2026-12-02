# JetBrains tooling

What was done with JetBrains tools, and nothing else. Dates are 2026-12-02 (UTC+7).

## WebStorm 2026.3

- The project is set up for WebStorm with shared run configurations in `.idea/runConfigurations/`
  (committed; the rest of `.idea/` is ignored): **build data** (`npm run build:data` with `STL_DATA_DIR`),
  **dev server**, **test**, **vitest (all tests, IDE runner)**, **validate model** and **production build**.
- WebStorm hosted the JetBrains Air session below. The agent's change was reviewed as a git diff
  and checked before it was committed.

## JetBrains Air in WebStorm, with Junie

[TODO-AIR.md](TODO-AIR.md) lists four scoped follow-up tasks, written so a coding agent can do each one alone
with clear acceptance checks. One of them was done through JetBrains Air.

| Task | Tool | What the tool did | Human review | Result |
|---|---|---|---|---|
| 4. Load straight from the official GRID repository (no clone) | JetBrains Air in WebStorm, agent **Junie** (Lite) | Read the loader, the Data screen and the tests; refactored the folder path and the new path onto one worker-pool function (`ingestJobs`); added `loadFromGitHub` (date filter, 6 parallel downloads, 2 retries, AbortController cancel, failed files skipped and reported); added the "Load from the official repository" card with the date filter, size estimate, progress and Cancel; added `tests/loader.test.ts` with a mocked `fetch`; updated the README. | Read the diff; ran `npm test` (55 pass, 4 new), `npm run typecheck` and `npm run check:no-data`; then loaded the last 12 months from the deployed site in Chrome: all feeds downloaded and parsed in about 33 s, with no clone. | Commit `ad5376b`. Judges can now try the tool with one click instead of cloning ~370 MB first. |

How the session ran: in WebStorm, **New Session** → agent **Junie** → JetBrains AI access **Junie Lite** (signed in
with the developer's JetBrains Account) → the task prompt pointed Junie at task 4 in `TODO-AIR.md` and told it to run
the three checks and not to commit, so the change could be reviewed first.

Tasks 1–3 in `TODO-AIR.md` (brief/series export, pick-order heatmap, feed integration and property tests) are **not
done**. They stay open as the next steps.

## Other tools

- **Claude Code** (Anthropic) wrote the first version: data exploration, the GRID parser, role inference, the Fearless
  rules audit, model validation, the UI and the tests (commits `dbdf16d`, `12b26ee`).
- GRID data stays on the developer's machine. No match data was sent to Junie for task 4; it worked on source code
  and synthetic test fixtures only.
