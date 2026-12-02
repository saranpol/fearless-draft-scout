# Fearless Draft Scout

**Draft preparation for pro League of Legends coaches, built for Fearless Draft.**
Pick an opponent and a series format. From official GRID match data, the app shows what repeats in their drafts, how their champion pool collapses in Games 2–5, a draft board that tracks a live series under Fearless rules with recommended bans and picks, an explainable win estimate, and a one-page brief you can print.

Entry for **Cloud9 x JetBrains: Sky's The Limit Hackathon 2026**, Category 2 (League of Legends): Macro Scouting & Draft Management. Blueprint: *Modular Draft Organizer supporting Fearless Draft rules*, with draft-tendency analysis and early-objective context.

> **No match data ships with this app or this repository.** You load your own copy of the official GRID hackathon data; it is decompressed and analysed inside your browser and never uploaded anywhere. See [Data licence](#data-licence-how-we-read-it).

---

## What it does for a coach

| Tab | Coaching question it answers |
|---|---|
| **Tendencies** | *What pick/ban tendencies repeat most often for this opponent?* First ban and first pick by draft position (first-pick vs second-pick team), ban phase 1 vs phase 2 (targeted) bans, which role they lock first, what the league bans against them, champion pool per role with W-L, by-patch picks, and first-objective rates (first blood, grubs, dragon, Herald, tower, Baron). Every number is `k/n` with a 95% interval on hover and a sample-size tag (`solid` / `moderate` / `thin`). |
| **Fearless pools** | *How does their draft shift in a Game 3, 4 or 5?* Win rate, share of comfort picks, share of first-time picks and first-pick role by game number (empirical, from their real Bo3/Bo5 series). A **pool depletion forecast** per role for Games 1–5 that uses the games already played in your tracked series and projects the rest. Their real series, game by game, so you can see what they fell back to. |
| **Draft board** | Tracks a live series game by game under **hard / soft Fearless, Bo3 / Bo5** (configurable, plus an optional final-game reset). Locks out used champions for both teams, shows why a champion is unavailable, recommends bans and picks with a one-line reason each, predicts the opponent's likely picks and bans, and shows a win likelihood that updates per pick with its four contributions (side, team strength, champion strength, comfort). |
| **Pre-match brief** | A printable one-pager: "how to win" insights phrased like the hackathon brief, each with its numbers and sample size, a Game 1 ban plan, and a quick-reference column. |
| **Win model** | The model card: features, coefficients, held-out accuracy against baselines, calibration, and accuracy per draft stage. |
| **Data** | Load data, coverage table, and a rules check run on the real data. |

Screenshots (Cloud9 Kia vs LYON, data loaded from the official repository in the browser):

| Tendencies | Fearless pools |
|---|---|
| ![Tendencies](docs/screenshots/tendencies.png) | ![Fearless pools](docs/screenshots/fearless-pools.png) |
| **Draft board** | **Pre-match brief** |
| ![Draft board](docs/screenshots/draft-board.png) | ![Pre-match brief](docs/screenshots/brief.png) |

### Example output (real data, LCS 2026)

From the brief for **Team Liquid Alienware** (57 games in 2026):

- *Their comfort runs out by Game 3.* In Game 1, 53% of their picks come from their top-3 per role; in Game 3+ that is 36%, with 28% first-time picks. Win rate 14/19 in Game 1 vs 10/18 in Game 3+.
- *Narrow MID pool (Quid).* Three champions cover 42% of their MID games: Ryze (10), Orianna (8), Yone (6). If they play their favourites in Games 1–2, only 68% of their historical MID pool is left for Game 3.
- *Signature pick: Naafiri.* When Naafiri was off the table for them (banned, taken, or used earlier in the series) they won 5/12 (42%), vs 30/45 (67%) when it was available. The app labels this as the largest gap among their 29 frequent picks, so part of it is selection luck: a lead for VOD review, not a law.

For **LYON** (Cloud9's most frequent 2026 opponent, 61 games): first-pick team win rate 17/23, Rumble is their most common B1 (5/23), and they take first Baron in 33/58 games, winning 94% of those (the brief does not use Baron as a "plan" because it mostly follows from a lead).

---

## Quick start for judges

1. Open the deployed app (link in the Devpost submission).
2. On the welcome screen or **Data** tab, choose **Load from the official repository**. By default it loads series scheduled in the last 12 months; choose a different date or **Load all available series** to change the window. Feeds are downloaded directly from GitHub, decompressed in Web Workers, and cached only in your browser's IndexedDB. **Cancel** stops the load; **Forget loaded data** on the Data tab clears the cache.
3. If you already have the data locally, the folder and `drafts.json` options remain available as alternatives.

Defaults: "Our team" = Cloud9 Kia, opponent = their most frequent recent opponent. Change both in the header.

## Run locally

Requires Node 24 (`.nvmrc`).

```bash
npm install
npm test                     # 51 unit tests (synthetic fixtures, no GRID data needed)
npm run dev                  # http://localhost:5173, shows the Data screen

# Optional: build a local extract so `npm run dev` opens straight into your data
STL_DATA_DIR=../stl-hackathon-2026-grid-starter npm run build:data   # ~15 s, writes data-local/ (git-ignored)
npm run validate:model       # prints the held-out validation table
npm run brief -- "Team Liquid" --since 2026-01-01                       # text brief in the terminal

npm run build                # static site in dist/ (contains no data)
npm run check:no-data        # fails if any GRID data file is tracked or staged
```

### Load your own GRID files

Any of these works, and none uploads anything:

- **Official repository** (welcome screen or Data tab): choose a date window to download directly from GitHub without cloning. Only the selected feeds are fetched; the data is processed in your browser and cached in its IndexedDB.
- **Folder picker** (Data tab): the repo root with `lol/` and `meta/`. You can also multi-select `lol/series.csv`, `meta/teams.csv` and any subset of `lol/events_*.jsonl.zst` files to analyse only some series.
- **Extract**: `npm run build:data` writes `data-local/drafts.json` (5 MB). Pick it with **Choose drafts.json…**. It contains GRID-derived data, so keep it on your machine.
- **Dev server**: `npm run dev` serves `data-local/drafts.json` at a dev-only route that does not exist in the production build.

---

## Data and coverage

Built from every League of Legends feed in the official starter repo (sparse checkout of `lol/` and `meta/`).

| League | Series | Games | From | To |
|---|---:|---:|---|---|
| LCK (Cup, Split 2, Split 3 2025) | 210 | 554 | 2025-01-15 | 2025-09-28 |
| LEC (Winter/Spring/Summer 2025, Versus/Spring 2026) | 275 | 550 | 2025-01-18 | 2026-06-07 |
| LTA North 2025 | 86 | 189 | 2025-01-25 | 2025-09-07 |
| LTA South 2025 | 86 | 194 | 2025-01-25 | 2025-09-07 |
| LTA Cross-Conference 2025 | 13 | 40 | 2025-02-15 | 2025-09-28 |
| LCS (Split 1–3, Promotion 2026) | 75 | 212 | 2026-01-24 | 2026-10-12 |
| **Total** | **745** | **1,739** | | |

- 728 of 745 series end `valid: true`; the 17 invalid ones are excluded from all statistics. 1,723 games have a complete 20-action draft; the model and stats use the 1,684 complete games from valid series.
- 439 Bo3, 133 Bo5 and 173 Bo1 series (Bo1s count for tendencies, not for the Fearless game-number analysis).
- 28 patches, 15.1 to 16.17; 156 distinct champions drafted.
- Cloud9 Kia: 53 series, 142 games (LTA North 2025 and LCS 2026).

## Methodology

**1. Parsing (data → games).** Each feed is streamed line by line; only lines carrying a full series state are kept, and only the last one per feed session is parsed (the final box score). That gives, per game: the 20 draft actions in order (`draftActions` with drafter and sequence number), both teams' sides, winner, patch (`titleVersion`), duration and players with champions. Two GRID quirks are handled: (a) the first dragon cannot be read from `completedFirst`, which GRID sets per drake *type*, so it comes from the first `player-completed-slay*Drake` event of each game; (b) a few feeds miss a player's champion, which is recovered from that team's unmatched draft pick. Files with two feed sessions keep the last valid session with games. The same TypeScript code runs in Node (`npm run build:data`, 15 s for all 745 files using Node 24's built-in zstd) and in the browser (Web Workers + [`fzstd`](https://github.com/101arrowz/fzstd), 11 s).

**2. Roles.** GRID does not label lanes, and its player order is *not* a role order: only 72.0% of player-games sit in the player's usual slot. Roles are inferred: jungler = most jungle monsters killed, support = support quest item (else fewest lane minions), and top/mid/bot = the assignment of the remaining three that best fits each player's usual role and each champion's usual role, iterated from a short seed list of lane champions. After inference, 99.9% of player-games are in the player's most common role.

**3. Fearless rules.** LoL Esports' wording for 2025: *"Once a champion is selected, it becomes unavailable for both teams for the remainder of the series"*, with the normal 10 bans per game on top ([Looking Ahead: LoL Esports 2025](https://lolesports.com/en-GB/news/looking-ahead-lol-esports-2025)). Riot extended it to the whole 2025 season in March 2025 and confirmed it for 2026 ([Esports.gg](https://esports.gg/news/league-of-legends/fearless-draft-will-stay-in-lol-esports/); [Sheep Esports, 7 Nov 2025](https://x.com/Sheep_Esports/status/1986729079299592611)). In 2026 Riot added **First Selection**: the team that earns it chooses side *or* draft order ([Season Start 2026](https://lolesports.com/en-AU/news/season-start-2026-lol-esports)). The engine encodes this as configurable rules (`hard` / `soft` / `off`, Bo1/3/5, optional final-game reset as in some lower leagues) and models draft order as first-pick (FP) / second-pick (SP) team, separate from side. Checked against the data:
   - **Hard Fearless confirmed**: in all 569 multi-game series, no champion was picked twice, by the same team (0) or by the other team (0), including deciding Game 5s (no reset).
   - **Draft order**: 1,721 of 1,723 complete drafts follow the 20-step order (6 bans, 6 picks, 4 bans, 4 picks; FP leads phase 1, SP leads phase 2).
   - **First pick ≠ blue side in 2026**: the FP team was blue in 100% of 2025 games, but in only 139/239 LEC 2026 and 69/212 LCS 2026 games.

**4. Tendencies.** Counts per team over a scouting window (the team's latest season by default, or last 6 months, or all). Rates are shown as `k/n` with Wilson 95% intervals; sample tags: `thin` < 6 games, `moderate` 6–14, `solid` ≥ 15. "Comfort" = the team's top-3 champions per role in the window; "first-time pick" = a champion the team had not played earlier in the window. Fearless shift uses Bo3/Bo5 games only, bucketed by game number.

**5. Pool depletion forecast.** For each role, the share of the opponent's historical games in that role that were played on champions still available in Game *g*. Games already entered on the Draft Board use their real picks; later games assume both teams play their most-played available champion per role. That assumption is deliberately simple and is stated in the UI.

**6. Win model.** Logistic regression with four features, each computed only from games played before the game being predicted:

| Feature | Definition |
|---|---|
| side | intercept (blue-side advantage) |
| elo | team Elo difference / 100 (K = 24 over all prior games; pulled halfway to 1500 after a 60-day break, i.e. between splits/seasons) |
| champ | Σ over revealed picks of logit(recent pro win rate of the champion), 120-day half-life, shrunk with 20 pseudo-games (blue − red) |
| comfort | Σ over revealed picks of log(1 + the team's recency-weighted games on the champion), 180-day half-life (blue − red) |

Each game contributes 11 rows (0 to 10 picks revealed, in draft order), so one model updates pick by pick. Validation is chronological: trained on the first 75% of games (1,263, through LEC Versus 2026 early weeks), tested on the last 25% (421 games from 2026-01-24, LEC and LCS 2026).

| Held-out predictor (421 games) | Accuracy | Log loss | Brier |
|---|---:|---:|---:|
| Constant: blue-side rate from training (51.7%) | 55.1% | 0.690 | 0.249 |
| Elo + side only | 66.3% | 0.637 | 0.221 |
| Model before the draft (0 picks) | 66.3% | 0.637 | 0.221 |
| **Model after the full draft (10 picks)** | **67.5%** | **0.637** | **0.221** |

Calibration on the test set (full draft): predicted 16/33/51/69/84% vs observed 20/26/53/70/69% in the five 20-point buckets (n = 10, 68, 169, 145, 29); the top bucket is over-confident. **Honest reading:** almost all of the signal is team strength. Draft features add about one point of accuracy and nothing in log loss, which matches the common finding that pro drafts are close to balanced once team strength is known. The live number is therefore shown as a small adjustment with its contributions, not as a verdict. Note on tuning: K = 24 was fixed in advance; the off-season Elo regression was added after seeing that 2025 ratings carried into 2026 rosters, and that choice was checked on the same 2026 hold-out, so the 66–67% is slightly optimistic. The model is retrained in the browser on whatever data you load (it is never shipped).

**7. Recommendations and insights.** Ban score = opponent pick rate × (1 + 2 × shrunk win-rate lift), down-weighted when that role is already locked, plus how much of their *remaining* role pool the champion represents under Fearless. Pick score = model win-likelihood change + denial value (how often the opponent picks it, if their role is open) + our comfort. Insights are generated from fixed templates, each with numbers and sample size. The "signature pick" insight compares the opponent's win rate when a champion was off the table (banned, taken, or used earlier in the series) vs available; it is observational, and when it is the largest gap among many candidates the text says so.

## Limitations and what is not verified

- Role inference is heuristic (99.9% self-consistent, but not checked against an official role label, which the data does not have).
- Win-rate differences (e.g. "when X is banned they win less") are correlations on small samples, not causal effects.
- The pool projection assumes teams play their most-played available champion; real teams adapt.
- "First Selection" choices (who got it and what they chose) are not in the data, only the outcome (side and draft order).
- Champion portraits come from Riot's Data Dragon CDN at runtime; offline, the app shows initials.
- Tested in Chrome (folder picker and Web Workers). Firefox and Edge support the same APIs but were not tested.

## Data licence: how we read it

The GRID data is proprietary and licensed only for building, demonstrating and judging hackathon projects ([LICENSE.md of the data repo](https://github.com/cloud9esports/stl-hackathon-2026-grid-starter/blob/main/LICENSE.md)). Our reading:

- **Never in this repo.** No `.zst`, `.jsonl`, `meta/` or `series.csv` copy, and no extract. `.gitignore` blocks them and `npm run check:no-data` fails if any is tracked or staged. Tests use made-up fixtures.
- **Derived aggregates in a public demo: not clearly allowed, so we don't.** §3(a) forbids making "the Data, or any part or derivative of it" available to any third party, explicitly including websites. §4(b) allows showing "results, statistics, charts and other outputs derived from the Data" to **judges and organizers** and in hackathon demos, and says projects "should otherwise load the Data from this repository rather than bundle it". The data README calls aggregate results fine to commit, but a public website reaches people who are not judges, and the LICENSE controls. So the deployed site ships no data and no aggregates; it loads the user's own copy in the browser (judges already have the data). If the organizers confirm in writing that a small aggregate demo is fine, it can be added.
- **Allowed and used:** screenshots, the demo video and the numbers in this README (outputs shown for judging, §4(b) and the data README's "Your code, charts, screenshots and aggregate results are fine to commit").
- **Model.** The win model is trained inside the project on the loaded data, is not distributed and is not used after the hackathon (§3(d)).
- **AI tools.** The data was processed with Claude Code on the developer's machine (§4(c)).
- After the hackathon, the licence to use the data ends; the code stays MIT.

## How it was built (tooling)

- **Claude Code** (Anthropic) wrote most of the code, tests and this README, under the developer's direction, in one session: data exploration, the parser, role inference, rules audit, model validation and the UI.
- **JetBrains Air in WebStorm, with Junie**: built "Load from the official repository" (TODO-AIR task 4), reviewed and checked by hand. Details, including what was *not* done with JetBrains tools: [JETBRAINS.md](JETBRAINS.md). Shared WebStorm run configurations live in `.idea/runConfigurations`, and [TODO-AIR.md](TODO-AIR.md) lists the scoped agent tasks.

## Project layout

```
src/core/        pure TypeScript, shared by Node and the browser
  parse.ts       GRID feed scanning and conversion        roles.ts     role inference
  fearless.ts    rules engine, draft order, audit          dataset.ts   filters, team views, coverage
  tendencies.ts  pick/ban stats, Fearless shift            pool.ts      pool depletion forecast
  winmodel.ts    features, logistic regression, validation recommend.ts ban/pick recommendations
  insights.ts    "how to win" sentences                    stats.ts     Wilson intervals, shrinkage
src/worker/      in-browser .zst ingestion (Web Worker)
src/app/         Preact UI (views/, loader, Data Dragon icons)
scripts/         build-data, validate-model, brief, check-no-data
tests/           Vitest unit tests on synthetic fixtures
```

## Licence

Code: [MIT](LICENSE). The MIT licence covers the source code in this repository only. It does not cover the GRID match data used with it, which is proprietary (GRID eSports GmbH, Riot Games, Inc. and Cloud9 Esports, Inc.), licensed separately for the Sky's The Limit 2026 hackathon, and is not included in this repository. League of Legends and champion names and images are the property of Riot Games, Inc.

Fearless Draft Scout isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc. Match data is provided by GRID. Not affiliated with Cloud9 or JetBrains.
