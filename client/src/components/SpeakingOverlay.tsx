import { useEffect, useState } from 'react';
import { HeadphoneOff, MicOff } from 'lucide-react';
import { subscribeOverlayState, type OverlayState } from '../lib/overlay';

/** The overlay window's whole UI: who is in the call, talkers highlighted. */
export function SpeakingOverlay({ initial = null }: { initial?: OverlayState | null }) {
  const [state, setState] = useState<OverlayState | null>(initial);

  useEffect(() => {
    document.documentElement.classList.add('overlay-page');
    let unsub: (() => void) | null = null;
    let cancelled = false;
    void subscribeOverlayState(setState).then((u) => {
      if (cancelled) u();
      else unsub = u;
    });
    return () => {
      cancelled = true;
      unsub?.();
      document.documentElement.classList.remove('overlay-page');
    };
  }, []);

  if (!state || state.members.length === 0) {
    return (
      <div className="overlay-root">
        <div className="overlay-empty">{state ? 'Ses odasında değilsin' : 'SquadVoice bekleniyor…'}</div>
      </div>
    );
  }

  return (
    <div className="overlay-root" aria-live="polite">
      {state.channelName && <div className="overlay-channel">{state.channelName}</div>}
      <ul className="overlay-list">
        {state.members.map((m) => (
          <li key={m.id} className={`overlay-member ${m.speaking ? 'speaking' : ''}`}>
            <span className="overlay-avatar" style={{ backgroundColor: m.color }}>
              {m.avatarUrl ? <img src={m.avatarUrl} alt="" /> : m.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="overlay-name">{m.name}</span>
            {m.muted && <MicOff size={12} aria-label="susturulmuş" />}
            {m.deafened && <HeadphoneOff size={12} aria-label="sağırlaştırılmış" />}
          </li>
        ))}
      </ul>
    </div>
  );
}
