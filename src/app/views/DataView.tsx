import { useState } from 'preact/hooks';
import { auditFearless } from '../../core/fearless.ts';
import { coverageOf } from '../../core/dataset.ts';
import type { Dataset } from '../../core/types.ts';
import { defaultGitHubSince, loadFromExtract, loadFromFolder, loadFromGitHub, type GitHubProgress } from '../loader.ts';
import { Card } from '../ui.tsx';

export function DataView({ ds, onLoaded, onForget }: { ds: Dataset | null; onLoaded: (d: Dataset) => void; onForget?: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [githubSince, setGithubSince] = useState(defaultGitHubSince);
  const [githubAll, setGithubAll] = useState(false);
  const [githubProgress, setGithubProgress] = useState<Parameters<GitHubProgress>[0] | null>(null);
  const [controller, setController] = useState<AbortController | null>(null);

  const run = async (f: () => Promise<Dataset>) => {
    setErr(null);
    try { onLoaded(await f()); } catch (e) {
      if ((e as Error).name === 'AbortError') setGithubProgress(null);
      else setErr((e as Error).message);
    } finally { setBusy(null); setController(null); }
  };

  const cov = ds ? coverageOf(ds) : null;
  const audit = ds ? auditFearless(ds.series.filter((s) => s.valid)) : null;

  return (
    <div class="data-view">
      {!ds && (
        <section class="hero">
          <h1>Scout the draft. Survive Fearless.</h1>
          <p>Opponent pick/ban habits, how their pool collapses in Games 3–5, a Fearless-aware draft board with explainable win likelihood, and a one-page brief for the coaching staff.</p>
          <p class="muted">This site contains no match data. Load your own copy of the official GRID hackathon data; it is read and processed in this browser and never leaves your machine.</p>
        </section>
      )}
      <div class="grid3">
        <Card title="Load the GRID data folder" help="Fastest path for judges: pick the folder you cloned">
          <ol class="steps">
            <li><code>git clone --filter=blob:none --sparse https://github.com/cloud9esports/stl-hackathon-2026-grid-starter.git</code></li>
            <li><code>cd stl-hackathon-2026-grid-starter && git sparse-checkout set lol meta</code></li>
            <li>Pick that folder below (Chrome, Edge or Firefox). About 750 feeds (~370 MB compressed); parsing takes about 10–40 s depending on CPU cores.</li>
          </ol>
          <label class="file-btn">
            <input type="file" multiple {...({ webkitdirectory: '' } as Record<string, string>)} disabled={!!busy}
              onChange={(e) => {
                const files = (e.target as HTMLInputElement).files;
                if (files?.length) { setGithubProgress(null); setBusy('Reading feeds…'); run(() => loadFromFolder(files, (d, t, note) => setBusy(`Parsing feeds ${d}/${t}${note ? ` · ${note}` : ''}`))); }
              }} />
            Choose GRID folder…
          </label>
        </Card>
        <Card title="…or load a prepared extract" help="drafts.json made by `npm run build:data` on your machine">
          <p>Run <code>STL_DATA_DIR=… npm run build:data</code> in the project, then pick <code>data-local/drafts.json</code>. The extract holds GRID-derived data: keep it local, never share or commit it.</p>
          <label class="file-btn">
            <input type="file" accept=".json,application/json" disabled={!!busy}
              onChange={(e) => {
                const f = (e.target as HTMLInputElement).files?.[0];
                if (f) { setGithubProgress(null); setBusy('Reading extract…'); run(() => loadFromExtract(f)); }
              }} />
            Choose drafts.json…
          </label>
        </Card>
        <Card title="Load from the official repository" help="Downloads only the selected feeds to this browser; nothing is bundled or uploaded">
          <p>Load GRID files directly without cloning the repository. The default includes series from the last 12 months.</p>
          <label class="check"><input type="checkbox" checked={githubAll} disabled={!!busy} onChange={(e) => setGithubAll((e.target as HTMLInputElement).checked)} /> Load all available series</label>
          <label class="date-filter">Scheduled on or after
            <input type="date" value={githubSince} disabled={!!busy || githubAll} onInput={(e) => setGithubSince((e.target as HTMLInputElement).value)} />
          </label>
          <p class="muted small">Estimated at about 0.5 MB per series; the total is calculated after filtering the official index.</p>
          <button disabled={!!busy} onClick={() => {
            const abort = new AbortController();
            setController(abort);
            setBusy('Checking the official GRID index…');
            setGithubProgress(null);
            run(() => loadFromGitHub({ since: githubSince, all: githubAll, signal: abort.signal }, (progress) => {
              setGithubProgress(progress);
              if (progress.phase === 'index') setBusy('Checking the official GRID index…');
              else if (progress.phase === 'download') setBusy('Downloading official GRID feeds…');
              else setBusy('Parsing downloaded feeds…');
            }));
          }}>Load official data</button>
          {controller && <button class="ghost" onClick={() => controller.abort()}>Cancel</button>}
          {githubProgress && <div class="github-progress" aria-live="polite">
            {githubProgress.phase !== 'index' && <progress max={Math.max(1, githubProgress.total)} value={githubProgress.done} />}
            <p class="small">{githubProgress.phase === 'index' ? 'Reading series index and teams…' : githubProgress.phase === 'download'
              ? `Downloaded ${githubProgress.done}/${githubProgress.total} feeds · ${formatMb(githubProgress.downloadedBytes)} of ~${formatMb(githubProgress.estimatedBytes)} MB`
              : `Parsed ${githubProgress.done}/${githubProgress.total} feeds · ${formatMb(githubProgress.downloadedBytes)} of ~${formatMb(githubProgress.estimatedBytes)} MB downloaded`}</p>
            {githubProgress.phase === 'download' && <p class="muted small">{githubProgress.seriesCount} series selected</p>}
            {githubProgress.note && <p class="muted small">{githubProgress.note}</p>}
          </div>}
        </Card>
      </div>
      {busy && <p class="busy">{busy}</p>}
      {err && <p class="error">{err}</p>}

      {ds && cov && audit && (
        <>
          <Card title="Coverage" sub={<span class="muted">{ds.source} · built {ds.builtAt.slice(0, 16).replace('T', ' ')}</span>}>
            <div class="kpis">
              <div><b>{cov.series}</b><span>series ({cov.seriesValid} valid)</span></div>
              <div><b>{cov.games}</b><span>games ({cov.gamesWithFullDraft} with full draft)</span></div>
              <div><b>{cov.patches.length}</b><span>patches {cov.patches[0]}–{cov.patches[cov.patches.length - 1]}</span></div>
              <div><b>{cov.champions}</b><span>champions drafted</span></div>
            </div>
            <table class="tbl">
              <thead><tr><th>League</th><th class="num">Series</th><th class="num">Games</th><th>From</th><th>To</th></tr></thead>
              <tbody>
                {Object.entries(cov.byLeague).map(([l, v]) => (
                  <tr><td>{l}</td><td class="num">{v.series}</td><td class="num">{v.games}</td><td>{v.first.slice(0, 10)}</td><td>{v.last.slice(0, 10)}</td></tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card title="Rules check against the real data" help="Confirms which Fearless variant the leagues used">
            <ul class="facts">
              <li><b>Hard Fearless confirmed:</b> in {audit.seriesChecked} multi-game series, no champion was picked twice by the same team ({audit.sameTeamRepeats}) or by the other team ({audit.crossTeamRepeats}), including deciding games (no Game 5 reset).</li>
              <li><b>Draft order:</b> {audit.orderMatches}/{audit.orderChecked} drafts follow the 20-step order (6 bans · 6 picks · 4 bans · 4 picks, first-pick team leading).</li>
              <li><b>First pick ≠ blue side:</b> the first-pick team was blue in {audit.fpIsBlue}/{audit.orderChecked} games. 2026's "First Selection" lets a team choose side <i>or</i> pick order, so this tool tracks first-pick (FP) and second-pick (SP) separately from side.</li>
              <li>Roles are inferred (GRID does not label lanes): jungler = most jungle monsters, support = support item, lanes = player and champion history.</li>
            </ul>
          </Card>
          {onForget && <button class="ghost" onClick={onForget}>Forget loaded data in this browser</button>}
        </>
      )}
    </div>
  );
}

function formatMb(bytes: number): string {
  return (bytes / 1_000_000).toFixed(1);
}
