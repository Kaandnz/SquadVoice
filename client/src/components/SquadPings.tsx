import { FormEvent, useEffect, useState } from 'react';
import { Megaphone, Trash2, X } from 'lucide-react';
import {
  PING_TITLE_MAX,
  activePings,
  describePingTime,
  suggestPingTime,
  summarizePing,
  type PingAnswer,
  type SquadPing,
} from '../lib/pings';
import { useAppStore } from '../store/useAppStore';

const ANSWERS: Array<{ value: PingAnswer; label: string }> = [
  { value: 'yes', label: 'Geliyorum' },
  { value: 'maybe', label: 'Belki' },
  { value: 'no', label: 'Gelemem' },
];

/** Re-render every 30 s so "20 dk sonra" and expiry stay current. */
function useNow(intervalMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

function PingCard({ ping, now }: { ping: SquadPing; now: Date }) {
  const user = useAppStore((s) => s.user);
  const respondToPing = useAppStore((s) => s.respondToPing);
  const deletePing = useAppStore((s) => s.deletePing);
  const [error, setError] = useState<string | null>(null);
  const summary = summarizePing(ping);
  const mine = user ? ping.responses?.[user.id]?.answer : undefined;
  const canDelete = Boolean(user && (user.id === ping.created_by || user.role === 'admin'));

  const answer = (value: PingAnswer) => {
    setError(null);
    respondToPing(ping.id, value).catch((err: unknown) =>
      setError(err instanceof Error ? err.message : 'Cevap gönderilemedi.'),
    );
  };

  return (
    <li className="ping-card" aria-label={`Kim gelir: ${ping.title}`}>
      <div className="ping-card-head">
        <Megaphone size={15} aria-hidden="true" />
        <strong className="ping-title">{ping.title}</strong>
        <span className="ping-when">{describePingTime(ping.starts_at, now)}</span>
        <span className="ping-by">· {ping.created_by_name}</span>
        {canDelete && (
          <button
            type="button"
            className="icon-btn tiny"
            title="Çağrıyı kaldır"
            aria-label="Çağrıyı kaldır"
            onClick={() => {
              deletePing(ping.id).catch((err: unknown) =>
                setError(err instanceof Error ? err.message : 'Kaldırılamadı.'),
              );
            }}
          >
            <Trash2 size={13} />
          </button>
        )}
      </div>
      <div className="ping-answers" role="group" aria-label="Cevabın">
        {ANSWERS.map((a) => (
          <button
            key={a.value}
            type="button"
            className={`ping-answer ${a.value} ${mine === a.value ? 'active' : ''}`}
            aria-pressed={mine === a.value}
            onClick={() => answer(a.value)}
          >
            {a.label}
            <span className="ping-count">{summary[a.value].length}</span>
          </button>
        ))}
      </div>
      {(summary.yes.length > 0 || summary.maybe.length > 0) && (
        <div className="ping-names">
          {summary.yes.length > 0 && <span>✅ {summary.yes.join(', ')}</span>}
          {summary.maybe.length > 0 && <span>🤔 {summary.maybe.join(', ')}</span>}
        </div>
      )}
      {error && <div className="form-error">{error}</div>}
    </li>
  );
}

/** Active "Kim gelir?" pings of the room, with one-tap answers. Hidden when there are none. */
export function SquadPingsBar() {
  const pings = useAppStore((s) => s.pings);
  const now = useNow();
  const active = activePings(pings, now.getTime());
  if (active.length === 0) return null;
  return (
    <section className="ping-bar" aria-label="Kim gelir? çağrıları">
      <ul>
        {active.map((p) => (
          <PingCard key={p.id} ping={p} now={now} />
        ))}
      </ul>
    </section>
  );
}

/** Form to ask the room "who's in?" for a session at a given time. */
export function CreatePingModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const createPing = useAppStore((s) => s.createPing);
  const [title, setTitle] = useState('');
  const [time, setTime] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTitle('');
      setTime(suggestPingTime(new Date()));
      setError(null);
    }
  }, [open]);

  if (!open) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await createPing(title, time);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gönderilemedi.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-ping-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title">
            <Megaphone size={18} />
            <h3 id="create-ping-title">Kim gelir?</h3>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Kapat">
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <form className="auth-form" onSubmit={submit}>
            <label>
              <span>Ne oynuyoruz?</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={PING_TITLE_MAX}
                placeholder="Valorant, CS2, sohbet…"
                required
                autoFocus
              />
            </label>
            <label>
              <span>Saat (SS:DD, boş bırakırsan "şimdi")</span>
              <input
                type="text"
                inputMode="numeric"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                placeholder="21:30"
                maxLength={5}
              />
            </label>
            <p className="muted-text">
              Odadaki herkese bildirim gider; Geliyorum / Belki / Gelemem diye cevaplarlar.
            </p>
            {error && <div className="form-error">{error}</div>}
            <button type="submit" className="primary-btn" disabled={busy}>
              {busy ? 'Gönderiliyor…' : 'Herkese sor'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
