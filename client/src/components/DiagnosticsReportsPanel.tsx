import { useEffect, useState } from 'react';
import { Bug, Copy, Trash2 } from 'lucide-react';
import { formatReport, type DiagnosticsReport } from '../lib/callDiagnostics';
import { firebaseBackend } from '../lib/firebaseBackend';
import { ConfirmButton } from './ConfirmButton';

/** Admin view of the call diagnostics reports members sent with "Sorun bildir". */
export function DiagnosticsReportsPanel() {
  const [reports, setReports] = useState<DiagnosticsReport[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(
    () =>
      firebaseBackend.subscribeDiagnosticsReports(
        (next) => {
          setReports(next);
          setLoaded(true);
        },
        (err) => {
          setError(err.message || 'Raporlar okunamadı.');
          setLoaded(true);
        },
      ),
    [],
  );

  if (error) return <div className="form-error">{error}</div>;
  if (!loaded) return <p className="muted-text">Yükleniyor…</p>;
  if (reports.length === 0) {
    return (
      <p className="muted-text">
        Henüz rapor yok. Ses odasındaki <Bug size={12} aria-label="Sorun bildir" /> düğmesiyle
        herkes bağlantı kaydını buraya gönderebilir.
      </p>
    );
  }

  return (
    <ul className="diag-report-list" aria-label="Sorun raporları">
      {reports.map((r) => {
        const isOpen = openId === r.id;
        const text = formatReport(r);
        const alarms =
          (r.counts?.rebuild ?? 0) + (r.counts?.signal_failed ?? 0) + (r.counts?.ice_restart ?? 0);
        return (
          <li key={r.id} className="diag-report">
            <button
              type="button"
              className="diag-report-head"
              aria-expanded={isOpen}
              onClick={() => setOpenId(isOpen ? null : r.id)}
            >
              <strong>{r.display_name}</strong>
              <span className="muted-text">
                {new Date(r.created_at).toLocaleString('tr-TR')} · {r.platform}
              </span>
              {alarms > 0 && <span className="diag-report-alarm">{alarms} sorun işareti</span>}
              {r.note && <span className="diag-report-note">{r.note}</span>}
            </button>
            {isOpen && (
              <div className="diag-report-body">
                <pre>{text}</pre>
                <div className="row-gap">
                  <button
                    type="button"
                    className="secondary-btn small"
                    onClick={() => {
                      navigator.clipboard?.writeText(text).catch(() => {});
                      setCopiedId(r.id);
                    }}
                  >
                    <Copy size={14} /> {copiedId === r.id ? 'Kopyalandı' : 'Kopyala'}
                  </button>
                  <ConfirmButton
                    className="secondary-btn small"
                    armedLabel="Silmek için tekrar tıkla"
                    onConfirm={() => {
                      firebaseBackend.deleteDiagnosticsReport(r.id).catch((err: unknown) => {
                        setError(err instanceof Error ? err.message : 'Silinemedi.');
                      });
                    }}
                  >
                    <Trash2 size={14} /> Sil
                  </ConfirmButton>
                </div>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
