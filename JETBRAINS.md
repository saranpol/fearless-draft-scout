# JetBrains tooling

> Placeholder. To be completed by the developer while working in WebStorm and JetBrains Air,
> then summarised in the Devpost "tooling" section. Keep it factual: what was done in which
> tool, and what the tool contributed. Do not list anything that was not actually used.

## Project setup for WebStorm

- Open the folder in WebStorm. Node interpreter: Node 24 (`.nvmrc`).
- Shared run configurations (`.idea/runConfigurations/`, committed; the rest of `.idea/` is ignored):
  - **build data** — `npm run build:data` with `STL_DATA_DIR=$PROJECT_DIR$/../stl-hackathon-2026-grid-starter`
    (clone the GRID repo next to this project, or edit the variable).
  - **dev server** — `npm run dev` (Vite, http://localhost:5173).
  - **test** — `npm test` (Vitest, all suites).
  - **vitest (all tests, IDE runner)** — the same tests in WebStorm's Vitest runner (gutter icons, re-run failed, coverage).
  - **validate model** — `npm run validate:model` (held-out accuracy table).
  - **production build** — `npm run build` (type check + static build to `dist/`).

## Planned WebStorm work (fill in what was actually done)

- [ ] Debug the feed parser with breakpoints (`scripts/build-data.ts` → `src/core/parse.ts`) on one series file.
- [ ] Run the test suite with coverage in the Vitest runner; note the coverage numbers here.
- [ ] Use refactorings / inspections on `src/core/` (record anything notable).
- [ ] Use the HTTP client or browser debugger on the dev server if useful.

## JetBrains Air work

The follow-up tasks in [TODO-AIR.md](TODO-AIR.md) are to be implemented through JetBrains Air.
For each one, record here: the task, what Air did, what was reviewed or changed by hand, and the result
(tests added, screenshots).

| Task | Tool | What the tool did | Human review / edits | Result |
|---|---|---|---|---|
| 1. Brief + series export | JetBrains Air | _to fill_ | _to fill_ | _to fill_ |
| 2. Pick-order heatmap | JetBrains Air | _to fill_ | _to fill_ | _to fill_ |
| 3. Parser/worker integration + property tests | JetBrains Air | _to fill_ | _to fill_ | _to fill_ |

## Other tools

- Claude Code (Anthropic): initial implementation, see README "How it was built".
