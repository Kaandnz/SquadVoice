import { describe, expect, it } from 'vitest';
import {
  PING_VISIBLE_AFTER_START_MS,
  activePings,
  describePingTime,
  newPingsToNotify,
  parsePingTime,
  suggestPingTime,
  summarizePing,
  type SquadPing,
} from './pings';

const NOW = new Date(2026, 11, 3, 20, 10, 0); // 3 Dec 2026 20:10 local

function ping(over: Partial<SquadPing> = {}): SquadPing {
  return {
    id: 'p1',
    created_by: 'alice',
    created_by_name: 'Alice',
    title: 'Valorant?',
    starts_at: new Date(2026, 11, 3, 21, 0).getTime(),
    created_at: NOW.getTime(),
    ...over,
  };
}

describe('parsePingTime', () => {
  it('reads HH:MM as the next such time', () => {
    expect(parsePingTime('21:30', NOW)).toBe(new Date(2026, 11, 3, 21, 30).getTime());
    expect(parsePingTime('9.05', NOW)).toBe(new Date(2026, 11, 4, 9, 5).getTime());
    // Just passed (within 30 min) means "now-ish", not tomorrow
    expect(parsePingTime('20:00', NOW)).toBe(new Date(2026, 11, 3, 20, 0).getTime());
    expect(parsePingTime('19:00', NOW)).toBe(new Date(2026, 11, 4, 19, 0).getTime());
  });

  it('rejects anything else', () => {
    for (const bad of ['', '2130', '24:00', '21:60', 'yarın', '21:3']) {
      expect(parsePingTime(bad, NOW)).toBeNull();
    }
  });
});

describe('suggestPingTime', () => {
  it('suggests half an hour ahead, rounded up to a quarter', () => {
    expect(suggestPingTime(NOW)).toBe('20:45');
    expect(suggestPingTime(new Date(2026, 11, 3, 23, 50))).toBe('00:30');
  });
});

describe('activePings', () => {
  it('drops pings long past their start and sorts the rest by start time', () => {
    const late = ping({ id: 'late', starts_at: new Date(2026, 11, 3, 23, 0).getTime() });
    const soon = ping({ id: 'soon', starts_at: new Date(2026, 11, 3, 20, 30).getTime() });
    const old = ping({ id: 'old', starts_at: NOW.getTime() - PING_VISIBLE_AFTER_START_MS - 1 });
    expect(activePings([late, old, soon], NOW.getTime()).map((p) => p.id)).toEqual(['soon', 'late']);
  });
});

describe('summarizePing', () => {
  it('groups names by answer in answer order and ignores junk', () => {
    const p = ping({
      responses: {
        b: { answer: 'yes', name: 'Bob', at: 2 },
        a: { answer: 'yes', name: 'Alice', at: 1 },
        c: { answer: 'maybe', name: 'Can', at: 3 },
        d: { answer: 'no', name: 'Deniz', at: 4 },
        e: { answer: 'banana' as never, name: 'Eve', at: 5 },
      },
    });
    expect(summarizePing(p)).toEqual({ yes: ['Alice', 'Bob'], maybe: ['Can'], no: ['Deniz'] });
    expect(summarizePing(ping())).toEqual({ yes: [], maybe: [], no: [] });
  });
});

describe('describePingTime', () => {
  it('reads naturally in Turkish', () => {
    expect(describePingTime(NOW.getTime(), NOW)).toBe('şimdi');
    expect(describePingTime(NOW.getTime() + 20 * 60000, NOW)).toMatch(/^20 dk sonra \(20:30\)$/);
    expect(describePingTime(new Date(2026, 11, 3, 22, 0).getTime(), NOW)).toBe('bugün 22:00');
    expect(describePingTime(new Date(2026, 11, 4, 1, 0).getTime(), NOW)).toBe('yarın 01:00');
    expect(describePingTime(NOW.getTime() - 15 * 60000, NOW)).toBe('başladı (15 dk önce)');
  });
});

describe('newPingsToNotify', () => {
  it('announces only fresh pings from others that we have not seen', () => {
    const now = NOW.getTime();
    const mine = ping({ id: 'mine', created_by: 'me' });
    const seen = ping({ id: 'seen' });
    const stale = ping({ id: 'stale', created_at: now - 10 * 60000 });
    const fresh = ping({ id: 'fresh' });
    expect(
      newPingsToNotify([mine, seen, stale, fresh], new Set(['seen']), 'me', now).map((p) => p.id),
    ).toEqual(['fresh']);
  });
});
