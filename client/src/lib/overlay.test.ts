import { describe, expect, it } from 'vitest';
import { buildOverlayState, overlayStatesEqual } from './overlay';
import type { Channel, VoiceMemberState } from '../types/protocol';

function vm(id: string, over: Partial<VoiceMemberState> = {}): VoiceMemberState {
  return {
    user_id: id,
    username: id,
    display_name: id[0].toUpperCase() + id.slice(1),
    avatar_color: '#123456',
    channel_id: 'c1',
    muted: false,
    deafened: false,
    screen_sharing: false,
    screen_stream_id: null,
    speaking: false,
    ...over,
  };
}

const channels: Channel[] = [
  { id: 'c1', name: 'Oyun Odası', kind: 'voice', position: 0, created_at: '' } as Channel,
];

describe('buildOverlayState', () => {
  it('lists the call members, talkers first, then by name', () => {
    const state = buildOverlayState({
      voiceMembers: [
        vm('zeynep'),
        vm('ali', { speaking: true }),
        vm('can'),
        vm('other', { channel_id: 'c2' }),
        vm('kicked', { kicked_by_admin: true }),
      ],
      activeVoiceChannelId: 'c1',
      channels,
      selfId: 'can',
      selfSpeaking: true,
    });
    expect(state.channelName).toBe('Oyun Odası');
    expect(state.members.map((m) => [m.name, m.speaking])).toEqual([
      ['Ali', true],
      ['Can', true], // own speaking comes from the local detector
      ['Zeynep', false],
    ]);
  });

  it('never shows a muted member as speaking', () => {
    const state = buildOverlayState({
      voiceMembers: [vm('ali', { speaking: true, force_muted: true }), vm('me', { muted: true })],
      activeVoiceChannelId: 'c1',
      channels,
      selfId: 'me',
      selfSpeaking: true,
    });
    expect(state.members.every((m) => !m.speaking && m.muted)).toBe(true);
  });

  it('is empty outside a call', () => {
    expect(
      buildOverlayState({
        voiceMembers: [vm('ali')],
        activeVoiceChannelId: null,
        channels,
        selfId: 'me',
        selfSpeaking: false,
      }),
    ).toEqual({ channelName: null, members: [] });
  });
});

describe('overlayStatesEqual', () => {
  it('detects changes so unchanged states are not re-sent', () => {
    const a = { channelName: 'x', members: [] };
    expect(overlayStatesEqual(null, a)).toBe(false);
    expect(overlayStatesEqual(a, { channelName: 'x', members: [] })).toBe(true);
    expect(overlayStatesEqual(a, { channelName: 'y', members: [] })).toBe(false);
  });
});
