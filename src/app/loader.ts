// Getting GRID data into the app. Four paths, none of which uploads anything:
//  1. pick the GRID starter repo folder -> feeds are decompressed in Web Workers;
//  2. download feeds from the official GRID repository -> process in Web Workers;
//  3. pick a drafts.json extract made by `npm run build:data`;
//  4. dev server only: /__local/drafts.json.
// The resulting dataset is cached in this browser's IndexedDB (local only).

import { parseSeriesIndex, parseTeams, type SeriesIndexRow } from '../core/parse.ts';
import { assignRoles, sortPlayersByRole } from '../core/roles.ts';
import type { Dataset, Series } from '../core/types.ts';
import type { IngestJob, IngestResult } from '../worker/ingest.worker.ts';

export type Progress = (done: number, total: number, note?: string) => void;
export type GitHubProgress = (progress: {
  phase: 'index' | 'download' | 'parse';
  done: number;
  total: number;
  downloadedBytes: number;
  estimatedBytes: number;
  seriesCount: number;
  note?: string;
}) => void;

export interface GitHubLoadOptions {
  since?: string;
  all?: boolean;
  signal?: AbortSignal;
}

const GRID_REPO = 'https://raw.githubusercontent.com/cloud9esports/stl-hackathon-2026-grid-starter/main/';
const ESTIMATED_BYTES_PER_SERIES = 370_000_000 / 745;

export function defaultGitHubSince(): string {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() - 1);
  return date.toISOString().slice(0, 10);
}

function relPath(f: File): string {
  // "stl-hackathon-2026-grid-starter/lol/events_1_grid.jsonl.zst" -> "lol/events_1_grid.jsonl.zst"
  const p = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
  const i = p.search(/(^|\/)(lol|meta)\//);
  if (i !== -1) return p.slice(p[i] === '/' ? i + 1 : i);
  // Loose files (no folder path): place them by name.
  const base = p.split('/').pop() ?? p;
  if (base === 'series.csv' || base.startsWith('events_')) return `lol/${base}`;
  if (base === 'teams.csv') return `meta/${base}`;
  return base;
}

export async function loadFromFolder(fileList: FileList | File[], onProgress: Progress): Promise<Dataset> {
  const files = new Map<string, File>();
  for (const f of Array.from(fileList)) files.set(relPath(f), f);
  const indexFile = files.get('lol/series.csv');
  const teamsFile = files.get('meta/teams.csv');
  if (!indexFile) throw new Error('lol/series.csv not found. Pick the root folder of your stl-hackathon-2026-grid-starter clone (with lol/ and meta/).');
  const index = parseSeriesIndex(await indexFile.text());
  const teams = teamsFile ? parseTeams(await teamsFile.text()) : {};
  const jobs: IngestJob[] = [];
  index.forEach((row, id) => { const f = files.get(row.file); if (f) jobs.push({ id, file: f, row }); });
  if (!jobs.length) throw new Error('No lol/events_*.jsonl.zst files found next to lol/series.csv.');

  const result = await ingestJobs(jobs, onProgress);
  return makeDataset(result.series, teams, `GRID folder (${jobs.length} feeds, parsed in this browser)`, onProgress, jobs.length, result.failed);
}

export async function loadFromGitHub(options: GitHubLoadOptions, onProgress: GitHubProgress): Promise<Dataset> {
  const { signal } = options;
  throwIfAborted(signal);
  onProgress({ phase: 'index', done: 0, total: 0, downloadedBytes: 0, estimatedBytes: 0, seriesCount: 0 });
  const [indexText, teamsText] = await Promise.all([
    fetchText(`${GRID_REPO}lol/series.csv`, signal),
    fetchText(`${GRID_REPO}meta/teams.csv`, signal),
  ]);
  const index = parseSeriesIndex(indexText);
  const since = options.all ? '' : (options.since || defaultGitHubSince());
  const selected = index.map((row, id) => ({ row, id }))
    .filter(({ row }) => options.all || (row.scheduled && row.scheduled.slice(0, 10) >= since));
  if (!selected.length) throw new Error(options.all ? 'No series found in the official GRID index.' : `No series scheduled on or after ${since}.`);

  const estimatedBytes = Math.round(selected.length * ESTIMATED_BYTES_PER_SERIES);
  const teams = parseTeams(teamsText);
  let downloadedBytes = 0;
  let done = 0;
  onProgress({ phase: 'download', done, total: selected.length, downloadedBytes, estimatedBytes, seriesCount: selected.length });
  const failed: string[] = [];
  const files = await downloadFeeds(selected, signal, (row, file, error) => {
    done++;
    if (file) downloadedBytes += file.size;
    else failed.push(`${row.file}: ${error ?? 'download failed'}`);
    onProgress({
      phase: 'download', done, total: selected.length, downloadedBytes, estimatedBytes,
      seriesCount: selected.length, note: file ? undefined : `Skipped ${row.file}: ${error ?? 'download failed'}`,
    });
  });
  throwIfAborted(signal);
  if (!files.size) throw new Error(`No feeds could be downloaded${failed.length ? ` (${failed.length} failed)` : ''}.`);

  const jobs = selected.flatMap(({ row, id }) => {
    const file = files.get(id);
    return file ? [{ id, file, row }] : [];
  });
  const result = await ingestJobs(jobs, (parsed, total, note) => onProgress({
    phase: 'parse', done: parsed, total, downloadedBytes, estimatedBytes, seriesCount: selected.length, note,
  }), signal);
  failed.push(...result.failed);
  const failedSummary = failed.length ? `, ${failed.length} skipped (${failed.join('; ')})` : '';
  return makeDataset(
    result.series, teams,
    `GRID official repository (${jobs.length} feeds${failedSummary}, processed in this browser)`,
    (parsed, total, note) => onProgress({ phase: 'parse', done: parsed, total, downloadedBytes, estimatedBytes, seriesCount: selected.length, note }),
    jobs.length, failed,
  );
}

async function fetchText(url: string, signal?: AbortSignal): Promise<string> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`GRID repository returned HTTP ${response.status} for ${url.slice(GRID_REPO.length)}.`);
  return response.text();
}

async function downloadFeeds(
  selected: { row: SeriesIndexRow; id: number }[],
  signal: AbortSignal | undefined,
  onDone: (row: SeriesIndexRow, file: File | null, error?: string) => void,
): Promise<Map<number, File>> {
  const files = new Map<number, File>();
  let next = 0;
  const workers = Array.from({ length: Math.min(6, selected.length) }, async () => {
    while (next < selected.length) {
      throwIfAborted(signal);
      const { row, id } = selected[next++];
      if (!row) continue;
      try {
        const file = await fetchFeed(row, signal);
        files.set(id, file);
        onDone(row, file);
      } catch (error) {
        if (signal?.aborted) throw abortError(signal);
        onDone(row, null, (error as Error).message);
      }
    }
  });
  await Promise.all(workers);
  return files;
}

async function fetchFeed(row: SeriesIndexRow, signal?: AbortSignal): Promise<File> {
  const path = row.file.startsWith('lol/') ? row.file : `lol/${row.file}`;
  const url = `${GRID_REPO}${path.split('/').map(encodeURIComponent).join('/')}`;
  let lastError: Error = new Error('download failed');
  for (let attempt = 0; attempt < 3; attempt++) {
    throwIfAborted(signal);
    try {
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      return new File([blob], path.split('/').pop() ?? 'feed.jsonl.zst', { type: blob.type });
    } catch (error) {
      if (signal?.aborted) throw abortError(signal);
      lastError = error as Error;
      if (attempt < 2) await wait(100 * 2 ** attempt, signal);
    }
  }
  throw lastError;
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { signal?.removeEventListener('abort', cancel); resolve(); }, ms);
    const cancel = () => { clearTimeout(timer); signal?.removeEventListener('abort', cancel); reject(abortError(signal)); };
    signal?.addEventListener('abort', cancel, { once: true });
  });
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError(signal);
}

function abortError(signal?: AbortSignal): Error {
  return signal?.reason instanceof Error ? signal.reason : new DOMException('Loading cancelled.', 'AbortError');
}

async function ingestJobs(jobs: IngestJob[], onProgress: Progress, signal?: AbortSignal): Promise<{ series: Series[]; failed: string[] }> {
  if (!jobs.length) return { series: [], failed: [] };
  const n = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1, jobs.length));
  const series: Series[] = [];
  const failed: string[] = [];
  let next = 0, done = 0;
  await new Promise<void>((resolve, reject) => {
    const workers: Worker[] = [];
    let active = n;
    const finish = () => {
      for (const worker of workers) worker.terminate();
      signal?.removeEventListener('abort', abort);
      resolve();
    };
    const abort = () => {
      for (const worker of workers) worker.terminate();
      signal?.removeEventListener('abort', abort);
      reject(abortError(signal));
    };
    signal?.addEventListener('abort', abort, { once: true });
    const send = (worker: Worker, current: { job: IngestJob | null }) => {
      if (signal?.aborted) { abort(); return; }
      const job = jobs[next++];
      if (!job) {
        active--;
        if (!active) finish();
        return;
      }
      current.job = job;
      try { worker.postMessage(job); } catch (error) { failed.push(`${job.row.file}: ${(error as Error).message}`); onProgress(++done, jobs.length, `Skipped ${job.row.file}`); send(worker, current); }
    };
    for (let i = 0; i < n; i++) {
      const worker = new Worker(new URL('../worker/ingest.worker.ts', import.meta.url), { type: 'module' });
      workers.push(worker);
      const current: { job: IngestJob | null } = { job: null };
      const complete = (result?: IngestResult, reason?: string) => {
        const job = current.job;
        if (job) {
          if (result?.series) series.push(result.series);
          else failed.push(`${job.row.file}: ${reason ?? 'no valid draft state'}`);
          onProgress(++done, jobs.length, result?.series ? undefined : `Skipped ${job.row.file}: ${reason ?? 'no valid draft state'}`);
        }
        current.job = null;
        send(worker, current);
      };
      worker.onmessage = (e: MessageEvent<IngestResult>) => complete(e.data, e.data.error);
      worker.onerror = (e: ErrorEvent) => { e.preventDefault(); complete(undefined, e.message || 'worker failed'); };
      send(worker, current);
    }
  });
  return { series, failed };
}

function makeDataset(
  series: Series[], teams: Dataset['teams'], source: string, onProgress: Progress, total: number, failed: string[],
): Dataset {
  series.sort((a, b) => a.scheduled.localeCompare(b.scheduled) || a.seriesId.localeCompare(b.seriesId));
  onProgress(total, total, failed.length ? `${failed.length} files skipped` : 'inferring roles');
  assignRoles(series);
  sortPlayersByRole(series);
  return { schema: 1, builtAt: new Date().toISOString(), source, series, teams };
}

export async function loadFromExtract(file: File): Promise<Dataset> {
  const ds = JSON.parse(await file.text()) as Dataset;
  if (ds.schema !== 1 || !Array.isArray(ds.series)) throw new Error('Not a Fearless Draft Scout extract (drafts.json).');
  return ds;
}

export async function loadDevExtract(): Promise<Dataset | null> {
  if (!import.meta.env.DEV) return null;
  const r = await fetch('/__local/drafts.json');
  return r.ok ? ((await r.json()) as Dataset) : null;
}

// ---------- IndexedDB cache (this browser only) ----------

const DB = 'fearless-draft-scout';
function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function cacheDataset(ds: Dataset | null): Promise<void> {
  const d = await db();
  await new Promise<void>((resolve, reject) => {
    const tx = d.transaction('kv', 'readwrite');
    if (ds) tx.objectStore('kv').put(ds, 'dataset'); else tx.objectStore('kv').delete('dataset');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function cachedDataset(): Promise<Dataset | null> {
  try {
    const d = await db();
    return await new Promise((resolve) => {
      const req = d.transaction('kv').objectStore('kv').get('dataset');
      req.onsuccess = () => resolve((req.result as Dataset) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}
