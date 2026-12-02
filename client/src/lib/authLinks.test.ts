import { describe, expect, it } from 'vitest';
import {
  readPasswordResetCode,
  resolveAuthContinueUrl,
  stripAuthActionParams,
} from './authLinks';

describe('readPasswordResetCode', () => {
  it('reads the code from a Firebase reset link', () => {
    expect(
      readPasswordResetCode('?mode=resetPassword&oobCode=abc123&apiKey=k&lang=tr'),
    ).toBe('abc123');
  });

  it('ignores other links and links without a code', () => {
    expect(readPasswordResetCode('?mode=verifyEmail&oobCode=abc123')).toBeNull();
    expect(readPasswordResetCode('?mode=resetPassword')).toBeNull();
    expect(readPasswordResetCode('?davet=SQUAD-1')).toBeNull();
  });
});

describe('stripAuthActionParams', () => {
  it('removes the reset-link parameters and keeps the rest', () => {
    expect(
      stripAuthActionParams(
        'https://app.test/?mode=resetPassword&oobCode=x&apiKey=k&continueUrl=https%3A%2F%2Fapp.test%2F&lang=tr&davet=SQUAD-1#chat',
      ),
    ).toBe('/?davet=SQUAD-1#chat');
    expect(stripAuthActionParams('https://app.test/?mode=resetPassword&oobCode=x')).toBe('/');
  });
});

describe('resolveAuthContinueUrl', () => {
  const web = { protocol: 'https:', origin: 'https://squad.web.app', hostname: 'squad.web.app' };

  it('leads back to this site on the web', () => {
    expect(resolveAuthContinueUrl(web, 'squad.firebaseapp.com', false)).toBe(
      'https://squad.web.app/',
    );
  });

  it('keeps localhost for the dev server', () => {
    const dev = { protocol: 'http:', origin: 'http://localhost:5173', hostname: 'localhost' };
    expect(resolveAuthContinueUrl(dev, 'squad.firebaseapp.com', false)).toBe(
      'http://localhost:5173/',
    );
  });

  it('uses the hosted web app from the Android and desktop apps', () => {
    const android = { protocol: 'https:', origin: 'https://localhost', hostname: 'localhost' };
    const windows = {
      protocol: 'http:',
      origin: 'http://tauri.localhost',
      hostname: 'tauri.localhost',
    };
    const mac = { protocol: 'tauri:', origin: 'tauri://localhost', hostname: 'localhost' };
    for (const loc of [android, windows, mac]) {
      expect(resolveAuthContinueUrl(loc, 'squad.firebaseapp.com', true)).toBe(
        'https://squad.firebaseapp.com/',
      );
    }
  });

  it('gives no link when there is nowhere public to go', () => {
    const mac = { protocol: 'tauri:', origin: 'tauri://localhost', hostname: 'localhost' };
    expect(resolveAuthContinueUrl(mac, undefined, true)).toBeNull();
  });
});
