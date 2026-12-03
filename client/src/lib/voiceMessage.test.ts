// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ATTACHMENT_URL_MAX_CHARS,
  VOICE_MESSAGE_MAX_MS,
  VoiceMessageRecorder,
  formatClipDuration,
  isAudioAttachment,
  pickVoiceMimeType,
  voiceMessageName,
} from './voiceMessage';

describe('helpers', () => {
  it('picks the first supported recording format', () => {
    expect(pickVoiceMimeType((t) => t === 'audio/webm;codecs=opus')).toBe('audio/webm;codecs=opus');
    expect(pickVoiceMimeType((t) => t.startsWith('audio/mp4'))).toBe('audio/mp4;codecs=mp4a.40.2');
    expect(pickVoiceMimeType(() => false)).toBeNull();
    expect(
      pickVoiceMimeType(() => {
        throw new Error('nope');
      }),
    ).toBeNull();
  });

  it('formats durations and names', () => {
    expect(formatClipDuration(0)).toBe('0:00');
    expect(formatClipDuration(7_400)).toBe('0:07');
    expect(formatClipDuration(60_000)).toBe('1:00');
    expect(voiceMessageName(12_000)).toBe('Sesli mesaj (0:12)');
  });

  it('tells voice messages from images', () => {
    expect(isAudioAttachment('data:audio/webm;base64,AAAA')).toBe(true);
    expect(isAudioAttachment('data:image/webp;base64,AAAA')).toBe(false);
    expect(isAudioAttachment('/uploads/a.png')).toBe(false);
    expect(isAudioAttachment(null)).toBe(false);
  });
});

/** Minimal MediaRecorder: emits one chunk of `chunkBytes` when stopped. */
class FakeRecorder {
  static chunkBytes = 3000;
  static isTypeSupported: (t: string) => boolean = (t) => t === 'audio/webm;codecs=opus';
  state: 'inactive' | 'recording' = 'inactive';
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(
    public stream: MediaStream,
    public options: MediaRecorderOptions,
  ) {}
  start() {
    this.state = 'recording';
  }
  stop() {
    this.state = 'inactive';
    queueMicrotask(() => {
      this.ondataavailable?.({ data: new Blob([new Uint8Array(FakeRecorder.chunkBytes)]) });
      this.onstop?.();
    });
  }
}

describe('VoiceMessageRecorder', () => {
  let t = 0;
  const trackStop = vi.fn();
  const fakeStream = { getTracks: () => [{ stop: trackStop }] } as unknown as MediaStream;

  beforeEach(() => {
    t = 0;
    trackStop.mockReset();
    FakeRecorder.chunkBytes = 3000;
    vi.stubGlobal('MediaRecorder', FakeRecorder);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('records a clip as a data URL with its duration, at a low Opus bitrate', async () => {
    const rec = new VoiceMessageRecorder(async () => fakeStream, () => t);
    await rec.start();
    expect(rec.recording).toBe(true);
    t = 12_300;
    const clip = await rec.stop();
    expect(clip?.dataUrl).toMatch(/^data:audio\/webm;base64,/);
    expect(clip?.durationMs).toBe(12_300);
    expect(trackStop).toHaveBeenCalled();
    expect(rec.recording).toBe(false);
  });

  it('asks the caller to stop at the time limit', async () => {
    const onAutoStop = vi.fn();
    const rec = new VoiceMessageRecorder(async () => fakeStream, () => t);
    await rec.start(onAutoStop);
    vi.advanceTimersByTime(VOICE_MESSAGE_MAX_MS - 1);
    expect(onAutoStop).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onAutoStop).toHaveBeenCalledOnce();
    t = VOICE_MESSAGE_MAX_MS + 500;
    expect((await rec.stop())?.durationMs).toBe(VOICE_MESSAGE_MAX_MS);
  });

  it('cancel releases the mic and yields nothing', async () => {
    const rec = new VoiceMessageRecorder(async () => fakeStream, () => t);
    await rec.start();
    rec.cancel();
    expect(trackStop).toHaveBeenCalled();
    expect(rec.recording).toBe(false);
    expect(await rec.stop()).toBeNull();
  });

  it('refuses clips that would not fit in a message', async () => {
    FakeRecorder.chunkBytes = Math.ceil((ATTACHMENT_URL_MAX_CHARS * 3) / 4) + 10;
    const rec = new VoiceMessageRecorder(async () => fakeStream, () => t);
    await rec.start();
    await expect(rec.stop()).rejects.toThrow(/çok uzun/);
  });

  it('fails clearly where recording is unsupported', async () => {
    FakeRecorder.isTypeSupported = () => false;
    const rec = new VoiceMessageRecorder(async () => fakeStream, () => t);
    await expect(rec.start()).rejects.toThrow(/desteklemiyor/);
    FakeRecorder.isTypeSupported = (x: string) => x === 'audio/webm;codecs=opus';
  });
});
