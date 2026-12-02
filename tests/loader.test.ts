import { afterEach, describe, expect, it, vi } from 'vitest';
import { A_POOL, B_POOL, makeSeries } from './fixtures.ts';
import { loadFromGitHub } from '../src/app/loader.ts';
import type { IngestJob, IngestResult } from '../src/worker/ingest.worker.ts';

const baseUrl = 'https://raw.githubusercontent.com/cloud9esports/stl-hackathon-2026-grid-starter/main/';
let indexRows: { id: string; date: string; file: string }[] = [];

class MockWorker {
  onmessage: ((event: MessageEvent<IngestResult>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;

  postMessage(job: IngestJob): void {
    queueMicrotask(() => {
      const series = makeSeries(job.row.seriesId, ['alpha', 'beta'], [{
        fp: 'alpha', sp: 'beta', picks: { alpha: A_POOL, beta: B_POOL }, winner: 'alpha',
      }], { date: job.row.scheduled });
      this.onmessage?.({ data: { id: job.id, series } } as MessageEvent<IngestResult>);
    });
  }

  terminate(): void {}
}

function indexCsv(rows: typeof indexRows): string {
  return [
    'series_id,event,stage,scheduled_start,teams,file',
    ...rows.map((row) => `${row.id},LCS - Synthetic,Regular Season,${row.date},Alpha vs Beta,${row.file}`),
  ].join('\n');
}

function setupFetch(fetchFeed: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  indexRows = [
    { id: 'old', date: '2025-11-30T12:00:00Z', file: 'lol/events_old_grid.jsonl.zst' },
    { id: 'current', date: '2026-01-01T00:00:00Z', file: 'lol/events_current_grid.jsonl.zst' },
    { id: 'newer', date: '2026-04-15T12:00:00Z', file: 'lol/events_newer_grid.jsonl.zst' },
  ];
  vi.stubGlobal('Worker', MockWorker);
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === `${baseUrl}lol/series.csv`) return Promise.resolve(new Response(indexCsv(indexRows)));
    if (url === `${baseUrl}meta/teams.csv`) return Promise.resolve(new Response('title,team_id,name,other_names\nlol,alpha,Alpha,\nlol,beta,Beta,'));
    return Promise.resolve(fetchFeed(url, init));
  }));
}

afterEach(() => vi.unstubAllGlobals());

describe('loadFromGitHub', () => {
  it('filters the official index by scheduled date before downloading feeds', async () => {
    const feedUrls: string[] = [];
    setupFetch((url) => { feedUrls.push(url); return new Response('synthetic feed'); });
    const progress: Parameters<Parameters<typeof loadFromGitHub>[1]>[0][] = [];

    const dataset = await loadFromGitHub({ since: '2026-01-01' }, (state) => progress.push(state));

    expect(feedUrls.sort()).toEqual([
      `${baseUrl}lol/events_current_grid.jsonl.zst`,
      `${baseUrl}lol/events_newer_grid.jsonl.zst`,
    ]);
    expect(dataset.series.map((series) => series.seriesId)).toEqual(['current', 'newer']);
    expect(progress.find((state) => state.phase === 'download')).toMatchObject({ seriesCount: 2, total: 2 });
    expect(progress.find((state) => state.phase === 'download')?.estimatedBytes).toBeGreaterThan(0);
  });

  it('retries a feed after a 503 response', async () => {
    let attempts = 0;
    setupFetch((url) => {
      if (url.includes('events_retry')) return ++attempts === 1 ? new Response('', { status: 503 }) : new Response('synthetic feed');
      return new Response('synthetic feed');
    });
    indexRows = [{ id: 'retry', date: '2026-02-01T00:00:00Z', file: 'lol/events_retry_grid.jsonl.zst' }];

    const dataset = await loadFromGitHub({ since: '2026-01-01' }, () => {});

    expect(attempts).toBe(2);
    expect(dataset.series).toHaveLength(1);
  });

  it('aborts in-flight downloads without starting queued feed requests', async () => {
    let started!: () => void;
    const feedStarted = new Promise<void>((resolve) => { started = resolve; });
    const feedUrls: string[] = [];
    setupFetch((url, init) => {
      feedUrls.push(url);
      if (feedUrls.length === 1) started();
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      });
    });
    indexRows = Array.from({ length: 8 }, (_, i) => ({
      id: `series-${i}`, date: '2026-02-01T00:00:00Z', file: `lol/events_${i}_grid.jsonl.zst`,
    }));
    const controller = new AbortController();
    const loading = loadFromGitHub({ since: '2026-01-01', signal: controller.signal }, () => {}).catch((error: Error) => error);

    await feedStarted;
    expect(feedUrls).toHaveLength(6);
    controller.abort();
    const error = await loading;

    expect(error).toBeInstanceOf(Error);
    if (!(error instanceof Error)) throw new Error('Expected the aborted load to reject with an Error.');
    expect(error.name).toBe('AbortError');
    expect(feedUrls).toHaveLength(6);
  });

  it('reports and skips a feed that fails after its retries', async () => {
    const progress: Parameters<Parameters<typeof loadFromGitHub>[1]>[0][] = [];
    setupFetch((url) => url.includes('events_broken') ? new Response('', { status: 503 }) : new Response('synthetic feed'));
    indexRows = [
      { id: 'broken', date: '2026-02-01T00:00:00Z', file: 'lol/events_broken_grid.jsonl.zst' },
      { id: 'good', date: '2026-02-02T00:00:00Z', file: 'lol/events_good_grid.jsonl.zst' },
    ];

    const dataset = await loadFromGitHub({ since: '2026-01-01' }, (state) => progress.push(state));

    expect(dataset.series.map((series) => series.seriesId)).toEqual(['good']);
    expect(dataset.source).toContain('events_broken_grid.jsonl.zst');
    expect(progress.some((state) => state.note?.includes('Skipped lol/events_broken_grid.jsonl.zst'))).toBe(true);
  });
});