// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine } from './audioEngine';

function makeFakeStream(trackId: string): MediaStream {
  const track = { id: trackId, kind: 'audio', readyState: 'live' } as unknown as MediaStreamTrack;
  return {
    id: `stream-${trackId}`,
    getAudioTracks: () => [track],
    getTracks: () => [track],
  } as unknown as MediaStream;
}

describe('AudioEngine screen audio routing', () => {
  let origPlay: typeof HTMLMediaElement.prototype.play;
  let origPause: typeof HTMLMediaElement.prototype.pause;

  beforeEach(() => {
    document.body.innerHTML = '';
    origPlay = HTMLMediaElement.prototype.play;
    origPause = HTMLMediaElement.prototype.pause;
    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
    HTMLMediaElement.prototype.pause = vi.fn();
  });

  afterEach(() => {
    HTMLMediaElement.prototype.play = origPlay;
    HTMLMediaElement.prototype.pause = origPause;
    document.body.innerHTML = '';
  });

  function createEngine() {
    const blockedStates: boolean[] = [];
    const engine = new AudioEngine({
      onSpeakingChange: () => {},
      onMicLevel: () => {},
      onAutoplayBlocked: (blocked) => blockedStates.push(blocked),
    });
    return { engine, blockedStates };
  }

  it('mounts screen audio in #squadvoice-audio-host and only unmutes the active stream user', () => {
    const { engine } = createEngine();

    engine.setScreenAudioStream('alice', makeFakeStream('track-a'));
    engine.setScreenAudioStream('bob', makeFakeStream('track-b'));

    const host = document.getElementById('squadvoice-audio-host');
    expect(host).not.toBeNull();
    const audios = Array.from(host!.querySelectorAll('audio'));
    expect(audios).toHaveLength(2);
    expect(audios[0].muted).toBe(true);
    expect(audios[1].muted).toBe(true);

    engine.setActiveScreenAudio('alice', 0.75, false);
    expect(audios[0].muted).toBe(false);
    expect(audios[0].volume).toBeCloseTo(0.75);
    expect(audios[1].muted).toBe(true);
    expect(audios[1].volume).toBe(0);

    engine.setActiveScreenAudio('bob', 0.5, false);
    expect(audios[0].muted).toBe(true);
    expect(audios[0].volume).toBe(0);
    expect(audios[1].muted).toBe(false);
    expect(audios[1].volume).toBeCloseTo(0.5);
  });

  it('respects deafened state on screen audio and restores volume on undeafen', () => {
    const { engine } = createEngine();

    engine.setScreenAudioStream('alice', makeFakeStream('track-a'));
    engine.setActiveScreenAudio('alice', 0.65, false);

    const audio = document.querySelector('#squadvoice-audio-host audio') as HTMLAudioElement;
    expect(audio.muted).toBe(false);
    expect(audio.volume).toBeCloseTo(0.65);

    engine.setDeafened(true);
    expect(audio.muted).toBe(true);
    expect(audio.volume).toBe(0);

    engine.setDeafened(false);
    expect(audio.muted).toBe(false);
    expect(audio.volume).toBeCloseTo(0.65);
  });

  it('applies setOutputDevice via setSinkId to screen audio elements', async () => {
    const { engine } = createEngine();

    engine.setScreenAudioStream('alice', makeFakeStream('track-a'));
    const audio = document.querySelector('#squadvoice-audio-host audio') as HTMLAudioElement & {
      setSinkId?: (id: string) => Promise<void>;
    };
    const setSinkId = vi.fn().mockResolvedValue(undefined);
    audio.setSinkId = setSinkId;

    await engine.setOutputDevice('airpods-sink-1');
    expect(setSinkId).toHaveBeenCalledWith('airpods-sink-1');

    await engine.setOutputDevice('default');
    expect(setSinkId).toHaveBeenCalledWith('');
  });

  it('guards removeScreenAudio by trackId and cleans up on removePeer / destroyAll', () => {
    const { engine } = createEngine();

    engine.setScreenAudioStream('alice', makeFakeStream('track-old'));
    engine.setScreenAudioStream('alice', makeFakeStream('track-new'));
    expect(document.querySelectorAll('#squadvoice-audio-host audio')).toHaveLength(1);

    // Stale trackId from an old track ending must not remove the newer screen audio
    engine.removeScreenAudio('alice', 'track-old');
    expect(document.querySelectorAll('#squadvoice-audio-host audio')).toHaveLength(1);

    // Matching trackId removes it
    engine.removeScreenAudio('alice', 'track-new');
    expect(document.querySelectorAll('#squadvoice-audio-host audio')).toHaveLength(0);

    // removePeer also cleans up screen audio
    engine.setScreenAudioStream('alice', makeFakeStream('track-a'));
    engine.setScreenAudioStream('bob', makeFakeStream('track-b'));
    expect(document.querySelectorAll('#squadvoice-audio-host audio')).toHaveLength(2);

    engine.removePeer('alice');
    expect(document.querySelectorAll('#squadvoice-audio-host audio')).toHaveLength(1);

    engine.destroyAll();
    expect(document.querySelectorAll('#squadvoice-audio-host audio')).toHaveLength(0);
  });
});

describe('AudioEngine focus-free playback (Android)', () => {
  type FakeNode = {
    connected: unknown[];
    connect: (to: unknown) => void;
    disconnect: () => void;
    gain?: { value: number };
  };

  let ctxState: 'running' | 'suspended';
  let destination: object;
  let origPlay: typeof HTMLMediaElement.prototype.play;
  let origPause: typeof HTMLMediaElement.prototype.pause;
  const origAudioContext = (window as unknown as { AudioContext?: unknown }).AudioContext;

  function node(extra: Record<string, unknown> = {}): FakeNode {
    const n: FakeNode = {
      connected: [],
      connect: (to) => n.connected.push(to),
      disconnect: () => {
        n.connected = [];
      },
      ...extra,
    };
    return n;
  }

  beforeEach(() => {
    document.body.innerHTML = '';
    ctxState = 'running';
    destination = { kind: 'destination' };
    origPlay = HTMLMediaElement.prototype.play;
    origPause = HTMLMediaElement.prototype.pause;
    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
    HTMLMediaElement.prototype.pause = vi.fn();
    class FakeAudioContext {
      get state() {
        return ctxState;
      }
      destination = destination;
      addEventListener() {}
      resume() {
        return Promise.resolve();
      }
      createMediaStreamSource() {
        return node();
      }
      createGain() {
        return node({ gain: { value: 1 } });
      }
      createDynamicsCompressor() {
        const v = () => ({ value: 0 });
        return node({ threshold: v(), knee: v(), ratio: v(), attack: v(), release: v() });
      }
    }
    (window as unknown as { AudioContext: unknown }).AudioContext = FakeAudioContext;
  });

  afterEach(() => {
    HTMLMediaElement.prototype.play = origPlay;
    HTMLMediaElement.prototype.pause = origPause;
    (window as unknown as { AudioContext: unknown }).AudioContext = origAudioContext;
    document.body.innerHTML = '';
  });

  function createEngine(focuslessPlayback: boolean) {
    const blocked: boolean[] = [];
    const engine = new AudioEngine({
      onSpeakingChange: () => {},
      onMicLevel: () => {},
      onAutoplayBlocked: (b) => blocked.push(b),
      focuslessPlayback,
    });
    return { engine, blocked };
  }

  function peerGain(engine: AudioEngine, userId: string): FakeNode {
    const peers = (engine as unknown as { remotePeers: Map<string, { gainNode: FakeNode }> })
      .remotePeers;
    return peers.get(userId)!.gainNode;
  }

  it('plays voice through Web Audio with the element muted, so it never takes audio focus', () => {
    const { engine } = createEngine(true);
    engine.setPeerStream('alice', makeFakeStream('voice-a'));

    const el = document.querySelector('#squadvoice-audio-host audio') as HTMLAudioElement;
    expect(el.muted).toBe(true); // muted elements don't take Android audio focus
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled(); // still flowing into the graph

    const gain = peerGain(engine, 'alice');
    expect(gain).toBeTruthy();
    // 100 % plays at unity: the limiter's makeup gain is compensated
    expect(gain.gain!.value * 1.2178).toBeCloseTo(1, 2);

    engine.setPeerVolume('alice', 0.4);
    expect(gain.gain!.value * 1.2178).toBeCloseTo(0.4, 2);

    engine.setDeafened(true);
    expect(gain.gain!.value).toBe(0);
    expect(el.muted).toBe(true);
  });

  it('plays the active stream\'s audio through Web Audio too, elements always muted', () => {
    const { engine } = createEngine(true);
    engine.setScreenAudioStream('alice', makeFakeStream('screen-a'));
    engine.setScreenAudioStream('bob', makeFakeStream('screen-b'));
    engine.setActiveScreenAudio('alice', 0.6, false);

    const audios = Array.from(document.querySelectorAll<HTMLAudioElement>('#squadvoice-audio-host audio'));
    expect(audios.every((a) => a.muted)).toBe(true);
    const screens = (engine as unknown as {
      screenAudioPeers: Map<string, { gainNode: FakeNode }>;
    }).screenAudioPeers;
    expect(screens.get('alice')!.gainNode.gain!.value).toBeCloseTo(0.6);
    expect(screens.get('bob')!.gainNode.gain!.value).toBe(0);

    engine.removeScreenAudio('alice');
    expect(screens.has('alice')).toBe(false);
  });

  it('asks for the unlock tap when the Web Audio context is suspended', () => {
    ctxState = 'suspended';
    const { engine, blocked } = createEngine(true);
    engine.setPeerStream('alice', makeFakeStream('voice-a'));
    engine.setDeafened(false); // re-evaluates the autoplay state synchronously
    expect(blocked.at(-1)).toBe(true);
  });

  it('keeps desktop on audible elements below 100 % and compensates the boost limiter above', () => {
    const { engine } = createEngine(false);
    engine.setPeerStream('alice', makeFakeStream('voice-a'));
    const el = document.querySelector('#squadvoice-audio-host audio') as HTMLAudioElement;
    expect(el.muted).toBe(false);

    engine.setPeerVolume('alice', 1.5);
    expect(el.muted).toBe(true);
    // Regression: the gain was multiplied by the makeup gain (~3.4 dB too loud)
    expect(peerGain(engine, 'alice').gain!.value * 1.2178).toBeCloseTo(1.5, 2);
  });
});
