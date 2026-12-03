/**
 * A small in-memory log of what the voice connections did (built, offered, connected,
 * restarted, rebuilt…), so that a "the call has no sound" report comes with the facts
 * instead of guesses. Nothing leaves the device unless the user sends a report.
 */

export type CallEventType =
  | 'join'
  | 'leave'
  | 'peer_created'
  | 'peer_closed'
  | 'offer_sent'
  | 'offer_resent'
  | 'answer_sent'
  | 'answer_applied'
  | 'ice_state'
  | 'connection_state'
  | 'connected'
  | 'ice_restart'
  | 'rebuild'
  | 'stale_signal_ignored'
  | 'signal_failed'
  | 'mic'
  | 'note';

export interface CallEvent {
  /** ms since epoch */
  t: number;
  type: CallEventType;
  /** Remote user id the event is about, if any. */
  peer?: string;
  /** Short free text (state name, reason). Kept short so reports stay small. */
  detail?: string;
}

export interface PeerSummary {
  peer: string;
  iceState: string;
  rttMs: number | null;
  packetLossPct: number | null;
  usingRelay: boolean;
  hasAudioTrack: boolean;
}

export interface DiagnosticsReport {
  id: string;
  created_at: string;
  user_id: string;
  display_name: string;
  session_id: string;
  platform: string;
  note: string;
  /** Milliseconds each connection needed to carry media, most recent first. */
  connect_times_ms: number[];
  counts: Partial<Record<CallEventType, number>>;
  peers: PeerSummary[];
  events: CallEvent[];
}

export const MAX_EVENTS = 300;
export const REPORT_EVENTS = 200;
export const MAX_NOTE_LENGTH = 500;
const MAX_DETAIL_LENGTH = 80;
const MAX_CONNECT_TIMES = 20;

export class CallDiagnostics {
  private events: CallEvent[] = [];
  private connectTimes: number[] = [];
  private now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  record(type: CallEventType, detail?: string, peer?: string): void {
    const event: CallEvent = { t: this.now(), type };
    if (peer) event.peer = peer;
    if (detail) event.detail = detail.slice(0, MAX_DETAIL_LENGTH);
    this.events.push(event);
    if (this.events.length > MAX_EVENTS) {
      this.events.splice(0, this.events.length - MAX_EVENTS);
    }
  }

  /** A connection reached 'connected' this many ms after it was built. */
  recordConnectTime(ms: number, peer?: string): void {
    const rounded = Math.max(0, Math.round(ms));
    this.connectTimes.unshift(rounded);
    if (this.connectTimes.length > MAX_CONNECT_TIMES) this.connectTimes.length = MAX_CONNECT_TIMES;
    this.record('connected', `${rounded} ms`, peer);
  }

  getEvents(): CallEvent[] {
    return this.events.slice();
  }

  clear(): void {
    this.events = [];
    this.connectTimes = [];
  }

  buildReport(input: {
    id: string;
    userId: string;
    displayName: string;
    sessionId: string;
    platform: string;
    note: string;
    peers: PeerSummary[];
  }): DiagnosticsReport {
    const counts: Partial<Record<CallEventType, number>> = {};
    for (const e of this.events) counts[e.type] = (counts[e.type] ?? 0) + 1;
    return {
      id: input.id,
      created_at: new Date(this.now()).toISOString(),
      user_id: input.userId,
      display_name: input.displayName.slice(0, 32),
      session_id: input.sessionId,
      platform: input.platform.slice(0, 120),
      note: input.note.trim().slice(0, MAX_NOTE_LENGTH),
      connect_times_ms: this.connectTimes.slice(),
      counts,
      peers: input.peers.slice(0, 10),
      events: this.events.slice(-REPORT_EVENTS),
    };
  }
}

/** One-line description of where the app runs, for reports. */
export function describePlatform(info: {
  userAgent: string;
  isTauri: boolean;
  isAndroidApp: boolean;
}): string {
  const shell = info.isTauri ? 'Masaüstü' : info.isAndroidApp ? 'Android uygulaması' : 'Tarayıcı';
  const ua = info.userAgent;
  const browser =
    /Edg\/(\d+)/.exec(ua)?.[0] ??
    /Chrome\/(\d+)/.exec(ua)?.[0] ??
    /Firefox\/(\d+)/.exec(ua)?.[0] ??
    (/Safari\//.test(ua) ? /Version\/(\d+)/.exec(ua)?.[0] ?? 'Safari' : 'bilinmiyor');
  const os = /Windows NT/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad/.test(ua)
        ? 'iOS'
        : /Mac OS X/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'bilinmiyor';
  return `${shell} · ${os} · ${browser}`;
}

/** Plain-text rendering for the admin panel and "copy report". */
export function formatReport(report: DiagnosticsReport): string {
  const lines: string[] = [];
  lines.push(`${report.display_name} · ${new Date(report.created_at).toLocaleString('tr-TR')}`);
  lines.push(report.platform);
  if (report.note) lines.push(`Not: ${report.note}`);
  if (report.connect_times_ms.length > 0) {
    lines.push(`Bağlanma süreleri: ${report.connect_times_ms.map((ms) => `${ms} ms`).join(', ')}`);
  }
  const notable = (['rebuild', 'ice_restart', 'stale_signal_ignored', 'signal_failed', 'offer_resent'] as const)
    .filter((k) => report.counts[k])
    .map((k) => `${k}: ${report.counts[k]}`);
  if (notable.length > 0) lines.push(`Dikkat: ${notable.join(', ')}`);
  for (const p of report.peers) {
    lines.push(
      `- ${p.peer}: ${p.iceState}, ping ${p.rttMs ?? '—'} ms, kayıp ${p.packetLossPct ?? '—'} %, ${
        p.usingRelay ? 'TURN' : 'P2P'
      }${p.hasAudioTrack ? '' : ', SES YOK'}`,
    );
  }
  lines.push('');
  for (const e of report.events) {
    const time = new Date(e.t).toLocaleTimeString('tr-TR');
    lines.push(`${time} ${e.type}${e.peer ? ` [${e.peer}]` : ''}${e.detail ? ` ${e.detail}` : ''}`);
  }
  return lines.join('\n');
}
