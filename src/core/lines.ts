// Incremental UTF-8 line splitter for decompressed byte chunks.

export class LineSplitter {
  private decoder = new TextDecoder('utf-8');
  private rest = '';
  private onLine: (line: string) => void;

  constructor(onLine: (line: string) => void) {
    this.onLine = onLine;
  }

  push(chunk: Uint8Array, final = false): void {
    const text = this.rest + this.decoder.decode(chunk, { stream: !final });
    let start = 0;
    for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', start)) {
      const line = text.charCodeAt(i - 1) === 13 ? text.slice(start, i - 1) : text.slice(start, i);
      if (line) this.onLine(line);
      start = i + 1;
    }
    this.rest = text.slice(start);
    if (final && this.rest) {
      this.onLine(this.rest);
      this.rest = '';
    }
  }
}
