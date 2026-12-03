import { describe, expect, it } from 'vitest';
import {
  CallDiagnostics,
  MAX_EVENTS,
  MAX_NOTE_LENGTH,
  REPORT_EVENTS,
  describePlatform,
  formatReport,
} from './callDiagnostics';

function clock(start = 1_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

const reportInput = {
  id: 'r1',
  userId: 'u1',
  displayName: 'Kaan',
  sessionId: 's1',
  platform: 'Tarayıcı · Windows · Chrome/140',
  note: '  girdim ses yok  ',
  peers: [
    {
      peer: 'Ahmet',
      iceState: 'connected',
      rttMs: 42,
      packetLossPct: 0,
      usingRelay: false,
      hasAudioTrack: false,
    },
  ],
};

describe('CallDiagnostics', () => {
  it('records events with time, peer and a shortened detail', () => {
    const c = clock();
    const d = new CallDiagnostics(c.now);
    d.record('peer_created', 'initiator', 'bob');
    c.advance(5);
    d.record('ice_state', 'x'.repeat(200));
    const events = d.getEvents();
    expect(events).toEqual([
      { t: 1_000, type: 'peer_created', peer: 'bob', detail: 'initiator' },
      { t: 1_005, type: 'ice_state', detail: 'x'.repeat(80) },
    ]);
  });

  it('keeps only the most recent events', () => {
    const d = new CallDiagnostics();
    for (let i = 0; i < MAX_EVENTS + 50; i += 1) d.record('note', String(i));
    const events = d.getEvents();
    expect(events).toHaveLength(MAX_EVENTS);
    expect(events[0].detail).toBe('50');
    expect(events.at(-1)?.detail).toBe(String(MAX_EVENTS + 49));
  });

  it('builds a report with counts, connect times (newest first) and a trimmed note', () => {
    const d = new CallDiagnostics(clock(Date.UTC(2026, 11, 3, 20)).now);
    d.recordConnectTime(1234.4, 'bob');
    d.recordConnectTime(800, 'eve');
    d.record('rebuild', 'not connected', 'bob');
    d.record('rebuild', 'remote rebuilt (offer)', 'bob');
    d.record('signal_failed', 'ice', 'bob');
    const report = d.buildReport(reportInput);

    expect(report.connect_times_ms).toEqual([800, 1234]);
    expect(report.counts).toMatchObject({ connected: 2, rebuild: 2, signal_failed: 1 });
    expect(report.note).toBe('girdim ses yok');
    expect(report.created_at).toBe('2026-12-03T20:00:00.000Z');
    expect(report.events).toHaveLength(5);
  });

  it('caps what goes into a report so it stays small', () => {
    const d = new CallDiagnostics();
    for (let i = 0; i < MAX_EVENTS; i += 1) d.record('ice_state', 'checking');
    const report = d.buildReport({ ...reportInput, note: 'n'.repeat(MAX_NOTE_LENGTH + 100) });
    expect(report.events).toHaveLength(REPORT_EVENTS);
    expect(report.note).toHaveLength(MAX_NOTE_LENGTH);
    expect(JSON.stringify(report).length).toBeLessThan(40_000);
  });

  it('clear() forgets everything', () => {
    const d = new CallDiagnostics();
    d.recordConnectTime(10);
    d.clear();
    expect(d.getEvents()).toEqual([]);
    expect(d.buildReport(reportInput).connect_times_ms).toEqual([]);
  });
});

describe('describePlatform', () => {
  it('names the shell, OS and browser', () => {
    const chromeWin =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
    expect(describePlatform({ userAgent: chromeWin, isTauri: false, isAndroidApp: false })).toBe(
      'Tarayıcı · Windows · Chrome/140',
    );
    const edge = `${chromeWin} Edg/140.0.0.0`;
    expect(describePlatform({ userAgent: edge, isTauri: true, isAndroidApp: false })).toBe(
      'Masaüstü · Windows · Edg/140',
    );
    const android =
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/139.0.0.0 Mobile Safari/537.36';
    expect(describePlatform({ userAgent: android, isTauri: false, isAndroidApp: true })).toBe(
      'Android uygulaması · Android · Chrome/139',
    );
    const iphone =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
    expect(describePlatform({ userAgent: iphone, isTauri: false, isAndroidApp: false })).toBe(
      'Tarayıcı · iOS · Version/18',
    );
  });
});

describe('formatReport', () => {
  it('puts the facts an admin needs first', () => {
    const d = new CallDiagnostics(clock(Date.UTC(2026, 11, 3, 20)).now);
    d.recordConnectTime(950, 'Ahmet');
    d.record('rebuild', 'not connected', 'Ahmet');
    const text = formatReport(d.buildReport(reportInput));
    expect(text).toContain('Kaan');
    expect(text).toContain('Not: girdim ses yok');
    expect(text).toContain('Bağlanma süreleri: 950 ms');
    expect(text).toContain('Dikkat: rebuild: 1');
    expect(text).toContain('- Ahmet: connected, ping 42 ms, kayıp 0 %, P2P, SES YOK');
    expect(text).toMatch(/rebuild \[Ahmet\] not connected/);
  });
});
