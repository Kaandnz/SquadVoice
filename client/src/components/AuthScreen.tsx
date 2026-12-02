import { FormEvent, lazy, Suspense, useEffect, useState } from 'react';
import { Download, KeyRound, Server, ShieldCheck } from 'lucide-react';
import { readPasswordResetCode, stripAuthActionParams } from '../lib/authLinks';
import {
  extractInviteCode,
  peekPendingInvite,
  readInviteCode,
  savePendingInvite,
  stripInviteParam,
} from '../lib/invite';
import { isGoogleSignInAvailable, isNativeAppRuntime, isTauriRuntime } from '../lib/platform';
import { useAppStore } from '../store/useAppStore';
import { BrandLogo } from './BrandLogo';

const DownloadDesktopModal = lazy(() =>
  import('./DownloadDesktopModal').then((m) => ({ default: m.DownloadDesktopModal })),
);

type AuthMode = 'login' | 'register' | 'reset' | 'newPassword';

function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

export function AuthScreen() {
  const {
    firebaseMode,
    serverUrl,
    authError,
    authLoading,
    login,
    register,
    loginWithGoogle,
    resetPassword,
    checkPasswordResetLink,
    finishPasswordReset,
  } = useAppStore();

  // Opened from an invite link (?davet=CODE) or carried over via sessionStorage
  const [linkedInvite] = useState(
    () => readInviteCode(window.location.search) ?? peekPendingInvite(),
  );
  // Opened from a password-reset email whose link points at the app
  const [resetLinkCode] = useState(() =>
    firebaseMode ? readPasswordResetCode(window.location.search) : null,
  );
  const [mode, setMode] = useState<AuthMode>(
    resetLinkCode ? 'newPassword' : linkedInvite ? 'register' : 'login',
  );
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState(linkedInvite ?? '');
  const [resetLinkEmail, setResetLinkEmail] = useState<string | null>(null);
  const [customUrl, setCustomUrl] = useState(serverUrl);
  const [showServerField, setShowServerField] = useState(!firebaseMode && isTauriRuntime());
  const [localError, setLocalError] = useState<string | null>(null);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);
  const [resetBusy, setResetBusy] = useState(false);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const showDesktopDownload = !isNativeAppRuntime();
  const isAccountForm = mode === 'login' || mode === 'register';
  const googleAvailable = firebaseMode && isGoogleSignInAvailable();

  useEffect(() => {
    const fromUrl = readInviteCode(window.location.search);
    if (fromUrl) {
      savePendingInvite(fromUrl);
      window.history.replaceState(window.history.state, '', stripInviteParam(window.location.href));
    } else if (linkedInvite) {
      savePendingInvite(linkedInvite);
    }
  }, [linkedInvite]);

  useEffect(() => {
    if (!resetLinkCode) return;
    window.history.replaceState(
      window.history.state,
      '',
      stripAuthActionParams(window.location.href),
    );
    let cancelled = false;
    checkPasswordResetLink(resetLinkCode)
      .then((accountEmail) => {
        if (!cancelled) setResetLinkEmail(accountEmail);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLocalError(err instanceof Error ? err.message : 'Sıfırlama bağlantısı geçersiz.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [resetLinkCode, checkPasswordResetLink]);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setLocalError(null);
    setResetSuccess(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setResetSuccess(null);

    try {
      if (mode === 'login') {
        await login(username, password, showServerField ? customUrl : undefined);
      } else if (mode === 'register') {
        const cleanCode = extractInviteCode(inviteCode) ?? '';
        await register(
          username,
          displayName || username,
          email,
          password,
          cleanCode,
          showServerField ? customUrl : undefined,
        );
      } else if (mode === 'newPassword') {
        if (!resetLinkCode) return;
        setResetBusy(true);
        await finishPasswordReset(resetLinkCode, password);
        setMode('login');
        setUsername(resetLinkEmail ?? '');
        setPassword('');
        setResetSuccess('Şifren değişti. Yeni şifrenle giriş yapabilirsin.');
      } else {
        setResetBusy(true);
        await resetPassword(email);
        setResetSuccess(
          'Bu adresle kayıtlı bir hesap varsa sıfırlama bağlantısı gönderildi. Birkaç dakikada gelmezse Spam/Gereksiz klasörüne bak; mail oradaysa önce "Spam değil" olarak işaretle, yoksa içindeki bağlantı açılmayabilir.',
        );
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'İşlem başarısız');
    } finally {
      setResetBusy(false);
    }
  };

  const handleGoogle = () => {
    setLocalError(null);
    setResetSuccess(null);
    const code = mode === 'register' ? (extractInviteCode(inviteCode) ?? '') : '';
    // Failures land in the store's authError, which this screen shows.
    loginWithGoogle(code).catch(() => {});
  };

  const errText = localError || authError;

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <div className="auth-brand">
          <BrandLogo size={50} />
          <div>
            <h1>SquadVoice</h1>
            <p>10 kişilik özel odalar, düşük gecikmeli ses &amp; yayın</p>
          </div>
        </div>

        {isAccountForm ? (
          <div className="auth-tabs">
            <button
              type="button"
              className={mode === 'login' ? 'active' : ''}
              onClick={() => switchMode('login')}
            >
              Giriş Yap
            </button>
            <button
              type="button"
              className={mode === 'register' ? 'active' : ''}
              onClick={() => switchMode('register')}
            >
              Kayıt Ol
            </button>
          </div>
        ) : (
          <div className="reset-header">
            <KeyRound size={18} />
            <strong>{mode === 'newPassword' ? 'Yeni Şifre Belirle' : 'Şifre Sıfırlama'}</strong>
          </div>
        )}

        <form onSubmit={handleSubmit} className="auth-form">
          {linkedInvite && isAccountForm && (
            <div className="form-success" role="status">
              Davet linkiyle geldin — {mode === 'login' ? 'giriş yapınca' : 'hesap oluşturunca'} odaya otomatik katılacaksın.
            </div>
          )}

          {mode === 'newPassword' && (resetLinkEmail || !localError) && (
            <p className="auth-hint">
              {resetLinkEmail ? (
                <>
                  <strong>{resetLinkEmail}</strong> hesabı için yeni şifreni yaz.
                </>
              ) : (
                'Sıfırlama bağlantısı kontrol ediliyor...'
              )}
            </p>
          )}

          {isAccountForm && (
            <label>
              <span>{mode === 'login' ? 'E-posta veya Kullanıcı Adı' : 'Kullanıcı Adı'}</span>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={mode === 'login' ? 'ornek@gmail.com veya kagan' : 'ornek: kagan'}
                autoComplete="username"
                required
              />
            </label>
          )}

          {(mode === 'reset' || (mode === 'register' && firebaseMode)) && (
            <label>
              <span>
                {mode === 'reset' ? 'Kayıtlı E-posta Adresin' : 'E-posta (Şifremi Unuttum için)'}
              </span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ornek@gmail.com"
                autoComplete="email"
                required
              />
            </label>
          )}

          {mode === 'register' && (
            <label>
              <span>Görünen İsim</span>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Arkadaşlarının göreceği isim"
              />
            </label>
          )}

          {(isAccountForm || (mode === 'newPassword' && resetLinkEmail)) && (
            <label>
              <span>{mode === 'newPassword' ? 'Yeni Şifre' : 'Şifre'}</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="En az 6 karakter"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                minLength={mode === 'newPassword' ? 6 : undefined}
                required
              />
            </label>
          )}

          {mode === 'login' && firebaseMode && (
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                switchMode('reset');
                if (username.includes('@')) setEmail(username);
              }}
            >
              <KeyRound size={14} /> Şifremi Unuttum
            </button>
          )}

          {mode === 'register' && (
            <label>
              <span>
                {firebaseMode ? 'Davet Kodu veya Linki (Opsiyonel)' : 'Davet Kodu'}
              </span>
              <input
                type="text"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder={
                  firebaseMode
                    ? 'Boş bırakabilir veya davet linki yapıştırabilirsin'
                    : 'Arkadaşından aldığın davet kodu'
                }
                required={!firebaseMode}
              />
            </label>
          )}

          {!firebaseMode && showServerField ? (
            <label>
              <span>Sunucu Adresi</span>
              <input
                type="url"
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
                placeholder="https://senin-sunucun.trycloudflare.com"
                required
              />
            </label>
          ) : !firebaseMode && isAccountForm ? (
            <button
              type="button"
              className="link-btn"
              onClick={() => setShowServerField(true)}
            >
              <Server size={14} /> Farklı sunucu adresine bağlan
            </button>
          ) : null}

          {errText && <div className="form-error">{errText}</div>}
          {resetSuccess && <div className="form-success">{resetSuccess}</div>}

          {(mode !== 'newPassword' || resetLinkEmail) && (
            <button
              type="submit"
              className="primary-btn"
              disabled={authLoading || resetBusy}
            >
              {mode === 'reset'
                ? resetBusy
                  ? 'Gönderiliyor...'
                  : 'Sıfırlama Bağlantısı Gönder'
                : mode === 'newPassword'
                  ? resetBusy
                    ? 'Kaydediliyor...'
                    : 'Yeni Şifreyi Kaydet'
                  : authLoading
                    ? 'Bağlanılıyor...'
                    : mode === 'login'
                      ? 'Giriş Yap'
                      : 'Hesap Oluştur'}
            </button>
          )}

          {mode === 'newPassword' && localError && (
            <button type="button" className="secondary-btn" onClick={() => switchMode('reset')}>
              Yeni Bağlantı İste
            </button>
          )}

          {!isAccountForm && (
            <button type="button" className="secondary-btn" onClick={() => switchMode('login')}>
              Giriş Ekranına Dön
            </button>
          )}
        </form>

        {isAccountForm && googleAvailable && (
          <>
            <div className="auth-divider" role="separator">
              <span>veya</span>
            </div>
            <button
              type="button"
              className="google-btn"
              onClick={handleGoogle}
              disabled={authLoading}
            >
              <GoogleLogo />
              <span>Google ile devam et</span>
            </button>
          </>
        )}

        {mode === 'login' && firebaseMode && !googleAvailable && (
          <p className="auth-hint">
            Google ile giriş şimdilik sadece web sürümünde var. Web’de Google ile kayıt olduysan,
            burada “Şifremi Unuttum” ile Gmail adresine bir şifre belirleyip e-posta ve şifrenle
            girebilirsin.
          </p>
        )}

        <div className="auth-footnote">
          <ShieldCheck size={14} />
          <span>
            {firebaseMode
              ? 'Firebase 7/24 Serverless • Linkle Davet • Oda Başı 10 Kişi'
              : 'Ücretsiz • WebRTC P2P Mesh • Maksimum 10 Kişi'}
          </span>
        </div>

        {showDesktopDownload && (
          <button
            type="button"
            className="auth-download-btn"
            onClick={() => setDownloadOpen(true)}
          >
            <Download size={14} />
            <span>Uygulamayı İndir (Windows, macOS &amp; Android)</span>
          </button>
        )}
      </div>

      {downloadOpen && (
        <Suspense fallback={null}>
          <DownloadDesktopModal open onClose={() => setDownloadOpen(false)} />
        </Suspense>
      )}
    </div>
  );
}
