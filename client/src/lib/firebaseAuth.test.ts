// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Write = { op: 'set' | 'remove'; path: string; value?: unknown };

const db = vi.hoisted(() => ({
  values: new Map<string, unknown>(),
  deniedReads: new Set<string>(),
  writes: [] as Write[],
  pushCount: 0,
}));

const authMock = vi.hoisted(() => ({
  instance: { languageCode: null as string | null },
  createUserWithEmailAndPassword: vi.fn(),
  deleteUser: vi.fn(async () => {}),
  sendPasswordResetEmail: vi.fn(),
  signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(),
  getRedirectResult: vi.fn(),
  signOut: vi.fn(async () => {}),
  verifyPasswordResetCode: vi.fn(),
  confirmPasswordReset: vi.fn(),
  providerParams: [] as Array<Record<string, string>>,
}));

vi.mock('firebase/database', () => ({
  ref: (_db: unknown, path = '') => ({ path }),
  get: async (r: { path: string }) => {
    if (db.deniedReads.has(r.path)) throw new Error('Permission denied');
    const value = db.values.get(r.path) ?? null;
    return { exists: () => value !== null, val: () => value };
  },
  set: async (r: { path: string }, value: unknown) => {
    db.writes.push({ op: 'set', path: r.path, value });
  },
  remove: async (r: { path: string }) => {
    db.writes.push({ op: 'remove', path: r.path });
  },
  update: vi.fn(),
  onValue: vi.fn(),
  onChildAdded: vi.fn(),
  onDisconnect: vi.fn(),
  goOnline: vi.fn(),
  push: (r: { path: string }) => {
    db.pushCount += 1;
    return { path: `${r.path}/pushed-${db.pushCount}`, key: `pushed-${db.pushCount}` };
  },
  query: vi.fn(),
  orderByChild: vi.fn(),
  limitToLast: vi.fn(),
}));

vi.mock('firebase/auth', () => ({
  createUserWithEmailAndPassword: authMock.createUserWithEmailAndPassword,
  deleteUser: authMock.deleteUser,
  sendPasswordResetEmail: authMock.sendPasswordResetEmail,
  signInWithPopup: authMock.signInWithPopup,
  signInWithRedirect: authMock.signInWithRedirect,
  getRedirectResult: authMock.getRedirectResult,
  signOut: authMock.signOut,
  verifyPasswordResetCode: authMock.verifyPasswordResetCode,
  confirmPasswordReset: authMock.confirmPasswordReset,
  GoogleAuthProvider: class {
    setCustomParameters(params: Record<string, string>) {
      authMock.providerParams.push(params);
    }
  },
  EmailAuthProvider: { credential: vi.fn() },
  onAuthStateChanged: vi.fn(),
  reauthenticateWithCredential: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  updatePassword: vi.fn(),
}));

vi.mock('./firebase', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./firebase')>()),
  getFirebaseServices: () => ({ app: {}, auth: authMock.instance, rtdb: {} }),
}));

vi.mock('./platform', () => ({ isNativeAppRuntime: () => false }));

const { firebaseBackend } = await import('./firebaseBackend');

function authError(code: string): Error {
  return Object.assign(new Error(code), { code });
}

const GOOGLE_USER = {
  uid: 'g-uid-1',
  email: 'Kaan.Deniz@gmail.com',
  displayName: 'Kaan Deniz',
};

const usersWrite = (uid: string) =>
  db.writes.find((w) => w.op === 'set' && w.path === `users/${uid}`)?.value as
    | Record<string, unknown>
    | undefined;

beforeEach(() => {
  db.values.clear();
  db.deniedReads.clear();
  db.writes.length = 0;
  authMock.instance.languageCode = null;
  authMock.providerParams.length = 0;
  sessionStorage.clear();
  // Another member already holds slot 1, so a new account is a plain member.
  db.values.set('slots', { '1': 'someone-else' });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('password reset email', () => {
  it('sends it in Turkish with a link back to the app', async () => {
    authMock.sendPasswordResetEmail.mockResolvedValue(undefined);

    await firebaseBackend.resetPassword('  Kaan@Example.com ');

    expect(authMock.instance.languageCode).toBe('tr');
    expect(authMock.sendPasswordResetEmail).toHaveBeenCalledTimes(1);
    expect(authMock.sendPasswordResetEmail).toHaveBeenCalledWith(
      authMock.instance,
      'kaan@example.com',
      { url: `${window.location.origin}/`, handleCodeInApp: false },
    );
  });

  it('still sends the mail, without the link back, when this domain is not authorized', async () => {
    authMock.sendPasswordResetEmail
      .mockRejectedValueOnce(authError('auth/unauthorized-continue-uri'))
      .mockResolvedValueOnce(undefined);

    await firebaseBackend.resetPassword('kaan@example.com');

    expect(authMock.sendPasswordResetEmail).toHaveBeenCalledTimes(2);
    expect(authMock.sendPasswordResetEmail).toHaveBeenLastCalledWith(
      authMock.instance,
      'kaan@example.com',
      undefined,
    );
  });

  it('refuses username-only accounts, whose address receives no mail', async () => {
    await expect(firebaseBackend.resetPassword('kagan@squadvoice.app')).rejects.toThrow(
      /sadece kullanıcı adıyla/,
    );
    expect(authMock.sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  it('says when no account has that address', async () => {
    authMock.sendPasswordResetEmail.mockRejectedValue(authError('auth/user-not-found'));
    await expect(firebaseBackend.resetPassword('nobody@example.com')).rejects.toThrow(
      'Bu e-posta adresiyle kayıtlı bir hesap bulunamadı.',
    );
  });

  it('explains an expired link opened in the app', async () => {
    authMock.confirmPasswordReset.mockRejectedValue(authError('auth/expired-action-code'));
    await expect(firebaseBackend.finishPasswordReset('code-1', 'yenisifre')).rejects.toThrow(
      /süresi dolmuş/,
    );
  });
});

describe('Google sign-in', () => {
  it('creates the same kind of profile as an email sign-up on first sign-in', async () => {
    authMock.signInWithPopup.mockResolvedValue({ user: GOOGLE_USER });
    // The rules hide users/ until the account's own record exists.
    db.deniedReads.add(`users/${GOOGLE_USER.uid}`);
    sessionStorage.setItem('squadvoice_pending_invite', 'SQUAD-7KQ2M9XA');

    const result = await firebaseBackend.signInWithGoogle();

    expect(authMock.instance.languageCode).toBe('tr');
    expect(authMock.providerParams).toEqual([{ prompt: 'select_account' }]);
    expect(result).toMatchObject({ kind: 'signed-in', created: true });
    const record = usersWrite(GOOGLE_USER.uid);
    expect(record).toMatchObject({
      id: GOOGLE_USER.uid,
      username: 'kaan.deniz',
      display_name: 'Kaan Deniz',
      email: 'kaan.deniz@gmail.com',
      role: 'member',
      slot: '',
      status: 'online',
      invite_code: 'SQUAD-7KQ2M9XA',
    });
    expect(typeof record?.avatar_color).toBe('string');
    expect(typeof record?.created_at).toBe('string');
    if (result.kind === 'signed-in') {
      expect(result.user).not.toHaveProperty('invite_code');
    }
  });

  it('writes the same profile fields for an email sign-up', async () => {
    authMock.createUserWithEmailAndPassword.mockResolvedValue({ user: { uid: 'e-uid-1' } });

    await firebaseBackend.register('kagan', 'Kağan', 'kagan@example.com', 'secret1', '');

    const emailRecord = usersWrite('e-uid-1');
    expect(Object.keys(emailRecord ?? {}).sort()).toEqual(
      ['avatar_color', 'created_at', 'display_name', 'email', 'id', 'role', 'slot', 'status', 'username'],
    );
    expect(emailRecord).toMatchObject({ username: 'kagan', display_name: 'Kağan', role: 'member' });
  });

  it('makes the very first account the admin, like email sign-up does', async () => {
    authMock.signInWithPopup.mockResolvedValue({ user: GOOGLE_USER });
    db.deniedReads.add(`users/${GOOGLE_USER.uid}`);
    db.values.delete('slots');

    await firebaseBackend.signInWithGoogle();

    expect(usersWrite(GOOGLE_USER.uid)).toMatchObject({ role: 'admin', slot: '1' });
    expect(db.writes).toContainEqual({ op: 'set', path: 'slots/1', value: GOOGLE_USER.uid });
  });

  it('signs an existing account straight in without touching its profile', async () => {
    const existing = { id: GOOGLE_USER.uid, username: 'eski', display_name: 'Eski İsim' };
    authMock.signInWithPopup.mockResolvedValue({ user: GOOGLE_USER });
    db.values.set(`users/${GOOGLE_USER.uid}`, existing);

    const result = await firebaseBackend.signInWithGoogle();

    expect(result).toEqual({ kind: 'signed-in', user: existing, created: false });
    expect(db.writes).toEqual([]);
  });

  it('signs out again if the profile cannot be written', async () => {
    authMock.signInWithPopup.mockResolvedValue({ user: GOOGLE_USER });
    db.deniedReads.add(`users/${GOOGLE_USER.uid}`);
    db.deniedReads.add('slots');

    await expect(firebaseBackend.signInWithGoogle()).rejects.toThrow();
    expect(authMock.signOut).toHaveBeenCalledWith(authMock.instance);
    expect(authMock.deleteUser).not.toHaveBeenCalled();
  });

  it('treats a closed popup as cancelled, not as an error', async () => {
    authMock.signInWithPopup.mockRejectedValue(authError('auth/popup-closed-by-user'));
    await expect(firebaseBackend.signInWithGoogle()).resolves.toEqual({ kind: 'cancelled' });
  });

  it('falls back to a redirect when the popup is blocked, and finishes it on return', async () => {
    authMock.signInWithPopup.mockRejectedValue(authError('auth/popup-blocked'));
    authMock.signInWithRedirect.mockResolvedValue(undefined);

    await firebaseBackend.signInWithGoogle();
    expect(authMock.signInWithRedirect).toHaveBeenCalledTimes(1);

    // Back from Google on a fresh page load
    db.deniedReads.add(`users/${GOOGLE_USER.uid}`);
    authMock.getRedirectResult.mockResolvedValue({ user: GOOGLE_USER });
    const result = await firebaseBackend.completeGoogleRedirect();

    expect(result).toMatchObject({ kind: 'signed-in', created: true });
    expect(usersWrite(GOOGLE_USER.uid)).toMatchObject({ username: 'kaan.deniz' });
    // Only once: a later page load doesn't look for a redirect result again
    await expect(firebaseBackend.completeGoogleRedirect()).resolves.toBeNull();
  });

  it('does not look for a redirect result when no redirect was started', async () => {
    await expect(firebaseBackend.completeGoogleRedirect()).resolves.toBeNull();
    expect(authMock.getRedirectResult).not.toHaveBeenCalled();
  });

  it('explains a disabled Google provider', async () => {
    authMock.signInWithPopup.mockRejectedValue(authError('auth/operation-not-allowed'));
    await expect(firebaseBackend.signInWithGoogle()).rejects.toThrow(/henüz açılmamış/);
  });
});
