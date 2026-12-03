import { FormEvent, useState } from 'react';
import { Bug, X } from 'lucide-react';
import { MAX_NOTE_LENGTH } from '../lib/callDiagnostics';
import { useAppStore } from '../store/useAppStore';

interface ProblemReportModalProps {
  open: boolean;
  onClose: () => void;
}

/** "Sorun bildir": sends the call log of this device, plus a note, to the room's admins. */
export function ProblemReportModal({ open, onClose }: ProblemReportModalProps) {
  const sendProblemReport = useAppStore((s) => s.sendProblemReport);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const close = () => {
    setNote('');
    setSent(false);
    setError(null);
    onClose();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await sendProblemReport(note);
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rapor gönderilemedi.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={close}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="problem-report-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title">
            <Bug size={18} />
            <h3 id="problem-report-title">Sorun bildir</h3>
          </div>
          <button type="button" className="icon-btn" onClick={close} aria-label="Kapat">
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          {sent ? (
            <>
              <div className="form-success">
                Rapor gönderildi. Yöneticiler bağlantı kaydını Ayarlar → Admin Paneli → Sorun Raporları'nda
                görebilir.
              </div>
              <button type="button" className="primary-btn" onClick={close}>
                Tamam
              </button>
            </>
          ) : (
            <form className="auth-form" onSubmit={submit}>
              <p className="muted-text">
                Bu cihazın son ses bağlantısı kaydı (bağlanma süreleri, yeniden bağlanmalar,
                ping/kayıp) yöneticilere gönderilir. Ses kaydı veya mesaj içeriği gönderilmez.
              </p>
              <label>
                <span>Ne oldu? (isteğe bağlı)</span>
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={MAX_NOTE_LENGTH}
                  rows={4}
                  placeholder="Örn. girdim ama Ahmet'i duyamadım, çık-gir yapınca düzeldi"
                />
              </label>
              {error && <div className="form-error">{error}</div>}
              <button type="submit" className="primary-btn" disabled={busy}>
                {busy ? 'Gönderiliyor…' : 'Raporu gönder'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
