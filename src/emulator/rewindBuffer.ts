export type RewindSnapshot =
  | { kind: 'jsnes'; capturedAt: number; state: unknown; frame: Uint32Array }
  | { kind: 'retroarch'; capturedAt: number; blob: Blob };

export class RewindRingBuffer {
  private items: RewindSnapshot[] = [];
  private readonly maxItems: number;

  constructor(maxItems = 60) {
    this.maxItems = maxItems;
  }

  push(snapshot: RewindSnapshot): void {
    this.items.push(snapshot);
    if (this.items.length > this.maxItems) {
      this.items.shift();
    }
  }

  pop(): RewindSnapshot | undefined {
    return this.items.pop();
  }

  clear(): void {
    this.items = [];
  }

  get length(): number {
    return this.items.length;
  }

  getSpanSeconds(): number {
    if (this.items.length < 2) return 0;
    const oldest = this.items[0].capturedAt;
    const newest = this.items[this.items.length - 1].capturedAt;
    return Math.max(0, (newest - oldest) / 1000);
  }
}
