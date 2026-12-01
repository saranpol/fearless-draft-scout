// Getting GRID data into the app. Three paths, none of which uploads anything:
//  1. pick the GRID starter repo folder -> feeds are decompressed in Web Workers;
//  2. pick a drafts.json extract made by `npm run build:data`;
//  3. dev server only: /__local/drafts.json.
// The resulting dataset is cached in this browser's IndexedDB (local only).

import { parseSeriesIndex, parseTeams } from '../core/parse.ts';
import { assignRoles, sortPlayersByRole } from '../core/roles.ts';
import type { Dataset, Series } from '../core/types.ts';
import type { IngestJob, IngestResult } from '../worker/ingest.worker.ts';

export type Progress = (done: number, total: number, note?: string) => void;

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

  const n = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));
  const series: Series[] = [];
  let next = 0, done = 0;
  await Promise.all(Array.from({ length: n }, () => new Promise<void>((resolve) => {
    const w = new Worker(new URL('../worker/ingest.worker.ts', import.meta.url), { type: 'module' });
    const send = () => {
      if (next >= jobs.length) { w.terminate(); resolve(); return; }
      w.postMessage(jobs[next++]);
    };
    w.onmessage = (e: MessageEvent<IngestResult>) => {
      if (e.data.series) series.push(e.data.series);
      onProgress(++done, jobs.length);
      send();
    };
    w.onerror = () => { onProgress(++done, jobs.length, 'a file failed to parse'); send(); };
    send();
  })));
  series.sort((a, b) => a.scheduled.localeCompare(b.scheduled) || a.seriesId.localeCompare(b.seriesId));
  onProgress(done, jobs.length, 'inferring roles');
  assignRoles(series);
  sortPlayersByRole(series);
  return { schema: 1, builtAt: new Date().toISOString(), source: `GRID folder (${jobs.length} feeds, parsed in this browser)`, series, teams };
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
