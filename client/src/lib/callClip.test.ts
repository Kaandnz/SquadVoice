import { describe, expect, it } from 'vitest';
import {
  ATTACHMENT_URL_MAX_CHARS,
} from './voiceMessage';
import {
  CHAT_CLIP_RATE,
  CHAT_CLIP_SECONDS,
  SampleRing,
  arrayBufferToBase64,
  clipFileName,
  downsample,
  encodeWav,
  normalize,
} from './callClip';

const seq = (from: number, to: number) => Float32Array.from({ length: to - from }, (_, i) => from + i);

describe('SampleRing', () => {
  it('keeps the newest samples in order across wrap-around', () => {
    const ring = new SampleRing(5);
    ring.push(seq(0, 3));
    expect(Array.from(ring.snapshot())).toEqual([0, 1, 2]);
    ring.push(seq(3, 7));
    expect(ring.length).toBe(5);
    expect(Array.from(ring.snapshot())).toEqual([2, 3, 4, 5, 6]);
    expect(Array.from(ring.snapshot(2))).toEqual([5, 6]);
  });

  it('handles a single push bigger than the ring', () => {
    const ring = new SampleRing(4);
    ring.push(seq(0, 10));
    expect(Array.from(ring.snapshot())).toEqual([6, 7, 8, 9]);
    ring.clear();
    expect(ring.length).toBe(0);
    expect(ring.snapshot()).toHaveLength(0);
  });
});

describe('downsample', () => {
  it('averages blocks to the lower rate', () => {
    const out = downsample(Float32Array.from([1, 3, 5, 7, 9, 11]), 48_000, 16_000);
    expect(Array.from(out)).toEqual([3, 9]);
    expect(downsample(Float32Array.from([1, 2]), 8_000, 16_000)).toEqual(Float32Array.from([1, 2]));
  });
});

describe('encodeWav', () => {
  it('writes a valid 16-bit mono PCM header and clamps samples', () => {
    const wav = encodeWav(Float32Array.from([0, 1, -1, 2]), 8_000);
    const v = new DataView(wav);
    const text = (o: number, n: number) =>
      String.fromCharCode(...new Uint8Array(wav, o, n));
    expect(text(0, 4)).toBe('RIFF');
    expect(text(8, 4)).toBe('WAVE');
    expect(v.getUint16(20, true)).toBe(1);
    expect(v.getUint16(22, true)).toBe(1);
    expect(v.getUint32(24, true)).toBe(8_000);
    expect(v.getUint16(34, true)).toBe(16);
    expect(v.getUint32(40, true)).toBe(8);
    expect(wav.byteLength).toBe(52);
    expect([v.getInt16(44, true), v.getInt16(46, true), v.getInt16(48, true), v.getInt16(50, true)]).toEqual([
      0, 32767, -32768, 32767,
    ]);
  });
});

describe('normalize', () => {
  it('lifts quiet audio, never past the gain limit, and leaves silence alone', () => {
    expect(Math.max(...normalize(Float32Array.from([0.1, -0.45])))).toBeCloseTo(0.2, 5);
    expect(Math.min(...normalize(Float32Array.from([0.1, -0.45])))).toBeCloseTo(-0.9, 5);
    expect(Math.max(...normalize(Float32Array.from([0.01])))).toBeCloseTo(0.08, 5);
    expect(Array.from(normalize(new Float32Array(3)))).toEqual([0, 0, 0]);
  });
});

describe('chat clip size', () => {
  it('a full chat clip fits in a message attachment', () => {
    const wav = encodeWav(new Float32Array(CHAT_CLIP_SECONDS * CHAT_CLIP_RATE), CHAT_CLIP_RATE);
    const dataUrl = `data:audio/wav;base64,${arrayBufferToBase64(wav)}`;
    expect(dataUrl.length).toBeLessThan(ATTACHMENT_URL_MAX_CHARS);
  });

  it('base64 matches the bytes', () => {
    const buf = new Uint8Array([0, 1, 2, 250, 255]).buffer;
    expect(arrayBufferToBase64(buf)).toBe(Buffer.from([0, 1, 2, 250, 255]).toString('base64'));
  });
});

describe('clipFileName', () => {
  it('is sortable and safe for every OS', () => {
    expect(clipFileName(new Date(2026, 11, 3, 21, 5, 9))).toBe('squadvoice-klip-2026-12-03-210509.wav');
  });
});
