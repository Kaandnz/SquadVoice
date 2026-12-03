/**
 * "Klip": keeps the last 30 seconds of the call (everyone's voice + your mic) in memory
 * and saves it on demand, as a WAV download or a short clip posted to the room chat.
 * It is opt-in, stays on this device, and other members see that it is on.
 */

export const CLIP_SECONDS = 30;
/** Clip posted to chat: short and narrow-band so it fits the 350 000-char attachment cap. */
export const CHAT_CLIP_SECONDS = 15;
export const CHAT_CLIP_RATE = 8_000;
export const DOWNLOAD_CLIP_RATE = 24_000;

/** Fixed-size ring buffer of mono samples. */
export class SampleRing {
  private buf: Float32Array;
  private write = 0;
  private filled = 0;

  constructor(readonly capacity: number) {
    this.buf = new Float32Array(capacity);
  }

  push(samples: Float32Array): void {
    let src = samples;
    if (src.length >= this.capacity) {
      src = src.subarray(src.length - this.capacity);
    }
    const first = Math.min(src.length, this.capacity - this.write);
    this.buf.set(src.subarray(0, first), this.write);
    if (first < src.length) this.buf.set(src.subarray(first), 0);
    this.write = (this.write + src.length) % this.capacity;
    this.filled = Math.min(this.capacity, this.filled + src.length);
  }

  get length(): number {
    return this.filled;
  }

  /** The last `count` samples (default: all), oldest first. */
  snapshot(count = this.filled): Float32Array {
    const n = Math.min(count, this.filled);
    const out = new Float32Array(n);
    const start = (this.write - n + this.capacity) % this.capacity;
    const first = Math.min(n, this.capacity - start);
    out.set(this.buf.subarray(start, start + first), 0);
    if (first < n) out.set(this.buf.subarray(0, n - first), first);
    return out;
  }

  clear(): void {
    this.write = 0;
    this.filled = 0;
  }
}

/** Box-filter downsampling (good enough for speech; avoids most aliasing). */
export function downsample(samples: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (toRate >= fromRate) return samples.slice();
  const ratio = fromRate / toRate;
  const outLength = Math.floor(samples.length / ratio);
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j += 1) sum += samples[j];
    out[i] = end > start ? sum / (end - start) : 0;
  }
  return out;
}

/** 16-bit PCM mono WAV. */
export function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const bytesPerSample = 2;
  const dataBytes = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 16, true);
  ascii(36, 'data');
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

/** Peak-normalises quiet clips (up to +18 dB) so they are audible when played back. */
export function normalize(samples: Float32Array, targetPeak = 0.9, maxGain = 8): Float32Array {
  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  if (peak === 0) return samples.slice();
  const gain = Math.min(maxGain, targetPeak / peak);
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) out[i] = samples[i] * gain;
  return out;
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export function clipFileName(now: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `squadvoice-klip-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}-${p(
    now.getHours(),
  )}${p(now.getMinutes())}${p(now.getSeconds())}.wav`;
}

/**
 * Mixes the given streams into a ring buffer through Web Audio. Streams are reconciled
 * with setStreams() (cheap to call often); dispose() releases everything.
 */
export class CallClipRecorder {
  private ctx: AudioContext;
  private mixer: GainNode;
  private processor: ScriptProcessorNode;
  private sink: GainNode;
  private sources = new Map<string, { stream: MediaStream; node: MediaStreamAudioSourceNode }>();
  readonly ring: SampleRing;

  constructor(ctx: AudioContext = new AudioContext()) {
    this.ctx = ctx;
    this.ring = new SampleRing(Math.round(ctx.sampleRate * CLIP_SECONDS));
    this.mixer = ctx.createGain();
    this.processor = ctx.createScriptProcessor(4096, 1, 1);
    // ScriptProcessor only runs when connected to the destination; keep it silent
    this.sink = ctx.createGain();
    this.sink.gain.value = 0;
    this.mixer.connect(this.processor);
    this.processor.connect(this.sink);
    this.sink.connect(ctx.destination);
    this.processor.onaudioprocess = (e) => {
      this.ring.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    };
  }

  get sampleRate(): number {
    return this.ctx.sampleRate;
  }

  async resume(): Promise<void> {
    if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => {});
  }

  /** Makes the mix exactly these streams (keyed by any stable id). */
  setStreams(streams: Map<string, MediaStream>): void {
    for (const [id, entry] of this.sources) {
      const next = streams.get(id);
      if (next !== entry.stream || next.getAudioTracks().every((t) => t.readyState === 'ended')) {
        try {
          entry.node.disconnect();
        } catch {
          // already gone
        }
        this.sources.delete(id);
      }
    }
    for (const [id, stream] of streams) {
      if (this.sources.has(id) || stream.getAudioTracks().length === 0) continue;
      try {
        const node = this.ctx.createMediaStreamSource(stream);
        node.connect(this.mixer);
        this.sources.set(id, { stream, node });
      } catch {
        // A stream without live audio; picked up again on the next reconcile
      }
    }
  }

  /** WAV of the last `seconds`, at `rate`. */
  takeWav(seconds: number, rate: number): { wav: ArrayBuffer; durationMs: number } {
    const raw = this.ring.snapshot(Math.round(seconds * this.ctx.sampleRate));
    const samples = normalize(downsample(raw, this.ctx.sampleRate, rate));
    return { wav: encodeWav(samples, rate), durationMs: (raw.length / this.ctx.sampleRate) * 1000 };
  }

  dispose(): void {
    for (const { node } of this.sources.values()) {
      try {
        node.disconnect();
      } catch {
        // ignore
      }
    }
    this.sources.clear();
    this.processor.onaudioprocess = null;
    try {
      this.processor.disconnect();
      this.mixer.disconnect();
      this.sink.disconnect();
    } catch {
      // ignore
    }
    this.ring.clear();
    void this.ctx.close().catch(() => {});
  }
}
