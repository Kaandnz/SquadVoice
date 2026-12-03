/**
 * "Kim gelir?" — one tap asks the squad who is in for a session at a given time; everyone
 * answers Geliyorum / Belki / Gelemem. Pure helpers here; storage is in firebaseBackend.
 */

export type PingAnswer = 'yes' | 'maybe' | 'no';

export interface PingResponse {
  answer: PingAnswer;
  name: string;
  at: number;
}

export interface SquadPing {
  id: string;
  created_by: string;
  created_by_name: string;
  title: string;
  /** When the session starts (ms since epoch). */
  starts_at: number;
  created_at: number;
  responses?: Record<string, PingResponse>;
}

export const PING_TITLE_MAX = 80;
/** A ping stays on screen until this long after its start time. */
export const PING_VISIBLE_AFTER_START_MS = 2 * 60 * 60 * 1000;
/** Pings this new count as "just arrived" (notify), older ones were already there. */
export const PING_FRESH_MS = 2 * 60 * 1000;

export function isPingActive(ping: SquadPing, now: number): boolean {
  return now < ping.starts_at + PING_VISIBLE_AFTER_START_MS;
}

/** Active pings, soonest first. */
export function activePings(pings: SquadPing[], now: number): SquadPing[] {
  return pings
    .filter((p) => isPingActive(p, now))
    .sort((a, b) => a.starts_at - b.starts_at || a.created_at - b.created_at);
}

export interface PingSummary {
  yes: string[];
  maybe: string[];
  no: string[];
}

export function summarizePing(ping: SquadPing): PingSummary {
  const out: PingSummary = { yes: [], maybe: [], no: [] };
  const entries = Object.values(ping.responses ?? {}).sort((a, b) => a.at - b.at);
  for (const r of entries) {
    if (r && (r.answer === 'yes' || r.answer === 'maybe' || r.answer === 'no')) {
      out[r.answer].push(r.name);
    }
  }
  return out;
}

/**
 * "21:30" → the next time it is 21:30 (today, or tomorrow if that already passed more than
 * 30 minutes ago). Returns null for anything that isn't HH:MM.
 */
export function parsePingTime(input: string, now: Date): number | null {
  const m = /^\s*(\d{1,2})[:.](\d{2})\s*$/.exec(input);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  const d = new Date(now);
  d.setHours(h, min, 0, 0);
  if (d.getTime() < now.getTime() - 30 * 60 * 1000) d.setDate(d.getDate() + 1);
  return d.getTime();
}

/** Default suggestion for the time field: now + 30 min, rounded up to a quarter hour. */
export function suggestPingTime(now: Date): string {
  const d = new Date(now.getTime() + 30 * 60 * 1000);
  const rounded = Math.ceil(d.getMinutes() / 15) * 15;
  d.setMinutes(rounded, 0, 0);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** "şimdi", "20 dk sonra", "bugün 21:30", "yarın 01:00", "başladı (15 dk önce)". */
export function describePingTime(startsAt: number, now: Date): string {
  const diffMin = Math.round((startsAt - now.getTime()) / 60000);
  const clock = new Date(startsAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  if (diffMin <= 0) {
    return diffMin > -2 ? 'şimdi' : `başladı (${-diffMin} dk önce)`;
  }
  if (diffMin < 60) return `${diffMin} dk sonra (${clock})`;
  const start = new Date(startsAt);
  const sameDay = start.toDateString() === now.toDateString();
  return `${sameDay ? 'bugün' : 'yarın'} ${clock}`;
}

/** Pings to announce: new since we last looked, not ours, and created just now. */
export function newPingsToNotify(
  pings: SquadPing[],
  seenIds: Set<string>,
  myUserId: string,
  now: number,
): SquadPing[] {
  return pings.filter(
    (p) => !seenIds.has(p.id) && p.created_by !== myUserId && now - p.created_at < PING_FRESH_MS,
  );
}
