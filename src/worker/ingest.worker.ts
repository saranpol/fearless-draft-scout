// Web Worker: decompress one GRID .jsonl.zst feed in the browser and extract its drafts.
// The file is read from the user's disk and never leaves the machine.

import { Decompress } from 'fzstd';
import { LineSplitter } from '../core/lines.ts';
import { FeedScanner, chooseSession, seriesFromState, type SeriesIndexRow } from '../core/parse.ts';
import type { Series } from '../core/types.ts';

export interface IngestJob { id: number; file: File; row: SeriesIndexRow }
export type IngestResult = { id: number; series: Series | null; error?: string };

async function ingest(job: IngestJob): Promise<IngestResult> {
  const scanner = new FeedScanner();
  const lines = new LineSplitter((l) => scanner.push(l));
  const zstd = new Decompress((chunk, final) => lines.push(chunk, !!final));
  const reader = job.file.stream().getReader();
  let prev: Uint8Array | null = null;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (prev) zstd.push(prev);
    prev = value;
  }
  if (prev) zstd.push(prev, true);
  lines.push(new Uint8Array(0), true);
  const state = chooseSession(scanner.finish());
  return { id: job.id, series: state ? seriesFromState(state, job.row) : null };
}

self.onmessage = async (e: MessageEvent<IngestJob>) => {
  try {
    (self as unknown as Worker).postMessage(await ingest(e.data));
  } catch (err) {
    (self as unknown as Worker).postMessage({ id: e.data.id, series: null, error: (err as Error).message } satisfies IngestResult);
  }
};
