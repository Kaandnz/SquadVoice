// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../store/useAppStore';
import { AuthScreen } from './AuthScreen';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const initialStore = useAppStore.getState();

function inputFor(labelText: string): HTMLInputElement | null {
  const label = Array.from(container.querySelectorAll('label')).find((l) =>
    l.textContent?.includes(labelText),
  );
  return label?.querySelector('input') ?? null;
}

function inviteInput(): HTMLInputElement | null {
  return inputFor('Davet Kodu');
}

function button(text: string): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll('button')).find((b) =>
    b.textContent?.includes(text),
  );
}

/** Types into a React-controlled input. */
function typeInto(input: HTMLInputElement | null, value: string) {
  if (!input) throw new Error('input not found');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function submitForm() {
  const form = container.querySelector('form');
  await act(async () => {
    form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.history.replaceState(null, '', '/');
  window.sessionStorage.clear();
  useAppStore.setState(initialStore, true);
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
});

describe('AuthScreen invite links', () => {
  it('opens sign-up with the code from the link and removes it from the address', () => {
    window.history.replaceState(null, '', '/?davet=SQUAD-7KQ2M9XA');
    act(() => root.render(<AuthScreen />));

    expect(inviteInput()?.value).toBe('SQUAD-7KQ2M9XA');
    expect(container.textContent).toContain('Davet linkiyle geldin');
    expect(window.location.search).toBe('');
  });

  it('starts on login with an empty code when opened normally', () => {
    act(() => root.render(<AuthScreen />));

    expect(inviteInput()).toBeNull();
    const signUpTab = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'Kayıt Ol',
    );
    act(() => signUpTab?.click());
    expect(inviteInput()?.value).toBe('');
  });
});

describe('AuthScreen Google sign-in', () => {
  it('offers Google on the web and signs in without an invite from the login tab', () => {
    const loginWithGoogle = vi.fn(async () => {});
    useAppStore.setState({ firebaseMode: true, loginWithGoogle });
    act(() => root.render(<AuthScreen />));

    act(() => button('Google ile devam et')?.click());
    expect(loginWithGoogle).toHaveBeenCalledWith('');
  });

  it('passes the invite code typed on the sign-up tab', () => {
    const loginWithGoogle = vi.fn(async () => {});
    useAppStore.setState({ firebaseMode: true, loginWithGoogle });
    act(() => root.render(<AuthScreen />));

    act(() => button('Kayıt Ol')?.click());
    typeInto(inviteInput(), 'https://squad.web.app/?davet=SQUAD-7KQ2M9XA');
    act(() => button('Google ile devam et')?.click());
    expect(loginWithGoogle).toHaveBeenCalledWith('SQUAD-7KQ2M9XA');
  });

  it('hides Google in the desktop app and says how to get in instead', () => {
    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    useAppStore.setState({ firebaseMode: true });
    act(() => root.render(<AuthScreen />));

    expect(button('Google ile devam et')).toBeUndefined();
    expect(container.textContent).toContain('sadece web sürümünde');
  });

  it('is not offered without Firebase', () => {
    act(() => root.render(<AuthScreen />));
    expect(button('Google ile devam et')).toBeUndefined();
  });
});

describe('AuthScreen password reset', () => {
  it('sends the reset mail to the address from the login field', async () => {
    const resetPassword = vi.fn(async () => {});
    useAppStore.setState({ firebaseMode: true, resetPassword });
    act(() => root.render(<AuthScreen />));

    typeInto(inputFor('E-posta veya Kullanıcı Adı'), 'kaan@example.com');
    act(() => button('Şifremi Unuttum')?.click());
    expect(inputFor('Kayıtlı E-posta')?.value).toBe('kaan@example.com');

    await submitForm();
    expect(resetPassword).toHaveBeenCalledWith('kaan@example.com');
    expect(container.textContent).toContain('Spam değil');
  });

  it('shows why the mail could not be sent', async () => {
    const resetPassword = vi.fn(async () => {
      throw new Error('Bu e-posta adresiyle kayıtlı bir hesap bulunamadı.');
    });
    useAppStore.setState({ firebaseMode: true, resetPassword });
    act(() => root.render(<AuthScreen />));

    act(() => button('Şifremi Unuttum')?.click());
    typeInto(inputFor('Kayıtlı E-posta'), 'nobody@example.com');
    await submitForm();
    expect(container.querySelector('.form-error')?.textContent).toBe(
      'Bu e-posta adresiyle kayıtlı bir hesap bulunamadı.',
    );
  });

  it('lets a reset link that opens the app set the new password', async () => {
    const checkPasswordResetLink = vi.fn(async () => 'kaan@example.com');
    const finishPasswordReset = vi.fn(async () => {});
    useAppStore.setState({ firebaseMode: true, checkPasswordResetLink, finishPasswordReset });
    window.history.replaceState(null, '', '/?mode=resetPassword&oobCode=code-1&lang=tr');

    await act(async () => root.render(<AuthScreen />));

    expect(window.location.search).toBe('');
    expect(checkPasswordResetLink).toHaveBeenCalledWith('code-1');
    expect(container.textContent).toContain('kaan@example.com hesabı için yeni şifreni yaz');

    typeInto(inputFor('Yeni Şifre'), 'yenisifre1');
    await submitForm();

    expect(finishPasswordReset).toHaveBeenCalledWith('code-1', 'yenisifre1');
    expect(container.textContent).toContain('Şifren değişti');
    expect(inputFor('E-posta veya Kullanıcı Adı')?.value).toBe('kaan@example.com');
  });

  it('offers a new link when the one in the mail is expired', async () => {
    const checkPasswordResetLink = vi.fn(async () => {
      throw new Error('Bu sıfırlama bağlantısının süresi dolmuş.');
    });
    useAppStore.setState({ firebaseMode: true, checkPasswordResetLink });
    window.history.replaceState(null, '', '/?mode=resetPassword&oobCode=old');

    await act(async () => root.render(<AuthScreen />));

    expect(container.textContent).toContain('süresi dolmuş');
    expect(inputFor('Yeni Şifre')).toBeNull();
    act(() => button('Yeni Bağlantı İste')?.click());
    expect(inputFor('Kayıtlı E-posta')).not.toBeNull();
  });
});
