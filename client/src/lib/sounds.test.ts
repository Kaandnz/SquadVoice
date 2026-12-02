// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const platform = vi.hoisted(() => ({ android: false }));
vi.mock('./platformAudio', () => ({ isAndroidAudioRuntime: () => platform.android }));

import { playCustomAudioClip, stopAllSoundboard } from './sounds';

const CLIP = 'data:audio/wav;base64,UklGRgAAAABXQVZF';

function installFakeAudioContext() {
  const sources: Array<{ start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }> = [];
  const gains: Array<{ gain: { value: number } }> = [];
  class FakeAudioContext {
    state = 'running';
    destination = {};
    resume = vi.fn(async () => {});
    decodeAudioData = vi.fn(async () => ({ duration: 1 }));
    createBufferSource() {
      const source = {
        buffer: null,
        onended: null,
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      sources.push(source);
      return source;
    }
    createGain() {
      const gain = { gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() };
      gains.push(gain);
      return gain;
    }
  }
  vi.stubGlobal('AudioContext', FakeAudioContext);
  return { sources, gains };
}

describe('custom soundboard clips', () => {
  let audioCtor: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    audioCtor = vi.fn(() => ({ volume: 1, play: vi.fn(() => Promise.resolve()), pause: vi.fn() }));
    vi.stubGlobal('Audio', audioCtor);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(8) })),
    );
  });

  afterEach(() => {
    stopAllSoundboard();
    platform.android = false;
    vi.unstubAllGlobals();
  });

  it('on Android plays through Web Audio, never an <audio> element that would pause YouTube', async () => {
    platform.android = true;
    const { sources, gains } = installFakeAudioContext();

    playCustomAudioClip(CLIP, 0.5);
    await vi.waitFor(() => expect(sources[0]?.start).toHaveBeenCalled());

    expect(audioCtor).not.toHaveBeenCalled();
    expect(gains[0].gain.value).toBe(0.5);

    // "Stop all" still silences it
    stopAllSoundboard();
    expect(sources[0].stop).toHaveBeenCalled();
  });

  it('keeps the <audio> element everywhere else', () => {
    installFakeAudioContext();
    playCustomAudioClip(CLIP, 0.5);
    expect(audioCtor).toHaveBeenCalledWith(CLIP);
  });
});
