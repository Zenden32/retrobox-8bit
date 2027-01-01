const WORKLET_CODE = `
class RetroAudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.capacity = 8192;
    this.bufferL = new Float32Array(this.capacity);
    this.bufferR = new Float32Array(this.capacity);
    this.readPos = 0;
    this.writePos = 0;
    this.count = 0;

    this.port.onmessage = (e) => {
      if (e.data.type === "clear") {
        this.readPos = 0;
        this.writePos = 0;
        this.count = 0;
        return;
      }
      if (e.data.type === "samples") {
        const left = e.data.left;
        const right = e.data.right;
        const len = left.length;
        if (this.count + len > this.capacity) {
          const drop = this.count + len - this.capacity;
          this.readPos = (this.readPos + drop) % this.capacity;
          this.count -= drop;
        }
        for (let i = 0; i < len; i++) {
          this.bufferL[this.writePos] = left[i];
          this.bufferR[this.writePos] = right[i];
          this.writePos = (this.writePos + 1) % this.capacity;
        }
        this.count += len;
      }
    };
  }

  process(_inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length < 2) return true;
    const outL = output[0];
    const outR = output[1];
    const size = outL.length;

    if (this.count < size) {
      for (let i = 0; i < this.count; i++) {
        outL[i] = this.bufferL[this.readPos];
        outR[i] = this.bufferR[this.readPos];
        this.readPos = (this.readPos + 1) % this.capacity;
      }
      for (let i = this.count; i < size; i++) {
        outL[i] = 0;
        outR[i] = 0;
      }
      this.count = 0;
      this.port.postMessage({ type: "underrun" });
    } else {
      for (let i = 0; i < size; i++) {
        outL[i] = this.bufferL[this.readPos];
        outR[i] = this.bufferR[this.readPos];
        this.readPos = (this.readPos + 1) % this.capacity;
      }
      this.count -= size;
    }
    return true;
  }
}
registerProcessor("retrobox-audio-processor", RetroAudioProcessor);
`;

const BATCH_SIZE = 128;

export class AudioEngine {
  private audioCtx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private gainNode: GainNode | null = null;
  private filterNode: BiquadFilterNode | null = null;
  private batchL = new Float32Array(BATCH_SIZE);
  private batchR = new Float32Array(BATCH_SIZE);
  private batchPos = 0;
  private volume = 0.75;
  private muted = false;
  private warmTvFilter = true;
  private starting = false;
  private onUnderrun: (() => void) | null = null;

  constructor(onUnderrun?: () => void) {
    this.onUnderrun = onUnderrun ?? null;
  }

  getSampleRate(): number {
    return this.audioCtx?.sampleRate ?? 48000;
  }

  async start(): Promise<void> {
    if (this.audioCtx) {
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume().catch(() => {});
      }
      return;
    }
    if (this.starting || typeof window === 'undefined' || !window.AudioContext) {
      return;
    }

    this.starting = true;
    try {
      const ctx = new window.AudioContext();
      this.audioCtx = ctx;

      const gain = ctx.createGain();
      gain.gain.value = this.muted ? 0 : this.volume;
      this.gainNode = gain;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = this.warmTvFilter ? 9500 : 20000;
      this.filterNode = filter;

      filter.connect(gain);
      gain.connect(ctx.destination);

      if (ctx.audioWorklet) {
        const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' });
        const url = URL.createObjectURL(blob);
        try {
          await ctx.audioWorklet.addModule(url);
        } finally {
          URL.revokeObjectURL(url);
        }

        const node = new AudioWorkletNode(ctx, 'retrobox-audio-processor', {
          outputChannelCount: [2],
        });
        node.port.onmessage = (e) => {
          if (e.data?.type === 'underrun' && this.onUnderrun) {
            this.onUnderrun();
          }
        };
        node.connect(filter);
        this.workletNode = node;
      }

      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
    } catch {
      // Audio failed to initialize cleanly; fail silently
    } finally {
      this.starting = false;
    }
  }

  async resume(): Promise<void> {
    if (!this.audioCtx) {
      await this.start();
    } else if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume().catch(() => {});
    }
  }

  clearBuffer(): void {
    this.batchPos = 0;
    this.workletNode?.port.postMessage({ type: 'clear' });
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.gainNode && this.audioCtx) {
      this.gainNode.gain.setValueAtTime(this.muted ? 0 : this.volume, this.audioCtx.currentTime);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.gainNode && this.audioCtx) {
      this.gainNode.gain.setValueAtTime(this.muted ? 0 : this.volume, this.audioCtx.currentTime);
    }
  }

  setWarmTvFilter(enabled: boolean): void {
    this.warmTvFilter = enabled;
    if (this.filterNode && this.audioCtx) {
      this.filterNode.frequency.setValueAtTime(
        enabled ? 9500 : 20000,
        this.audioCtx.currentTime
      );
    }
  }

  writeSample = (left: number, right: number): void => {
    if (!this.workletNode || this.muted) return;
    this.batchL[this.batchPos] = left;
    this.batchR[this.batchPos] = right;
    this.batchPos++;
    if (this.batchPos >= BATCH_SIZE) {
      this.workletNode.port.postMessage({
        type: 'samples',
        left: this.batchL.slice(),
        right: this.batchR.slice(),
      });
      this.batchPos = 0;
    }
  };

  flush(): void {
    if (this.batchPos > 0 && this.workletNode && !this.muted) {
      this.workletNode.port.postMessage({
        type: 'samples',
        left: this.batchL.slice(0, this.batchPos),
        right: this.batchR.slice(0, this.batchPos),
      });
      this.batchPos = 0;
    } else {
      this.batchPos = 0;
    }
  }

  destroy(): void {
    this.workletNode?.disconnect();
    this.workletNode = null;
    this.filterNode?.disconnect();
    this.filterNode = null;
    this.gainNode?.disconnect();
    this.gainNode = null;
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }
}
