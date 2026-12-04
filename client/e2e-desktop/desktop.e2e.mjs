/**
 * End-to-end test of the real desktop app (Tauri + WebView2) against the Firebase
 * emulators. Run by `npm run test:e2e:desktop -- <path to squadvoice-app.exe>` after
 * building the app with an emulator-mode frontend (see e2e-desktop/README.md).
 *
 * Checks: game activity from a running "cs2.exe", the click-through overlay window,
 * and that closing the main window really quits the app (the overlay must not keep it
 * alive).
 */
import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const exe = process.argv[2];
if (!exe) throw new Error('usage: node desktop.e2e.mjs <squadvoice-app.exe>');
const NS = 'demo-squadvoice-default-rtdb';
const CDP_PORT = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

async function waitFor(fn, timeoutMs, label) {
  const end = Date.now() + timeoutMs;
  let last;
  while (Date.now() < end) {
    try {
      last = await fn();
      if (last) return last;
    } catch (err) {
      last = err;
    }
    await sleep(500);
  }
  throw new Error(`timed out waiting for ${label} (last: ${String(last)})`);
}

async function presenceActivity() {
  const res = await fetch(`http://127.0.0.1:9000/presence.json?ns=${NS}`, {
    headers: { Authorization: 'Bearer owner' },
  });
  const all = (await res.json()) ?? {};
  return Object.values(all).map((p) => p?.activity ?? null);
}

// --- clean emulators
await fetch(`http://127.0.0.1:9000/.json?ns=${NS}`, {
  method: 'DELETE',
  headers: { Authorization: 'Bearer owner' },
});
await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-squadvoice/accounts', {
  method: 'DELETE',
});

// --- a harmless process that looks like CS2 (a renamed copy of ping.exe)
const fakeDir = join(tmpdir(), 'squadvoice-fake-game');
mkdirSync(fakeDir, { recursive: true });
const fakeGame = join(fakeDir, 'cs2.exe');
copyFileSync('C:\\Windows\\System32\\PING.EXE', fakeGame);
const game = spawn(fakeGame, ['-n', '600', '127.0.0.1'], { stdio: 'ignore', windowsHide: true });

// --- the app, with WebView2 remote debugging and a fake mic
const app = spawn(exe, [], {
  stdio: 'ignore',
  env: {
    ...process.env,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${CDP_PORT} --use-fake-device-for-media-stream --use-fake-ui-for-media-stream --autoplay-policy=no-user-gesture-required`,
  },
});
let appExited = false;
app.on('exit', () => {
  appExited = true;
});

let browser;
try {
  browser = await waitFor(
    () => chromium.connectOverCDP(`http://127.0.0.1:${CDP_PORT}`),
    30_000,
    'WebView2 debugging port',
  );
  const context = browser.contexts()[0];
  const main = await waitFor(
    () => context.pages().find((p) => !p.url().includes('overlay=1')),
    20_000,
    'main window',
  );
  await main.waitForLoadState('domcontentloaded');

  // The page may still navigate once while the app boots; retry until it has settled
  const inTauri = await waitFor(
    () => main.evaluate(() => document.readyState === 'complete' && '__TAURI_INTERNALS__' in window),
    20_000,
    'app page loaded',
  ).catch(() => false);
  check('runs inside Tauri', inTauri === true);
  // Safety: the bundle must be the emulator build, never the real project
  const bundleCheck = await waitFor(
    () =>
      main.evaluate(async () => {
        const srcs = Array.from(document.querySelectorAll('script[src]')).map((s) => s.src);
        if (srcs.length === 0) return null;
        const texts = await Promise.all(srcs.map((s) => fetch(s).then((r) => r.text())));
        const all = texts.join('\n');
        return { srcs, emulator: all.includes('demo-squadvoice') && all.includes('127.0.0.1:9099') };
      }),
    20_000,
    'app scripts',
  ).catch((e) => ({ srcs: [], emulator: false, error: String(e) }));
  const bundleIsEmulator = bundleCheck.emulator === true;
  check(
    'frontend talks only to the emulators',
    bundleIsEmulator,
    bundleIsEmulator ? '' : `${JSON.stringify(bundleCheck).slice(0, 300)} url=${main.url()}`,
  );
  if (!bundleIsEmulator) throw new Error('refusing to continue against a non-emulator build');

  // --- register (emulator-only account)
  await main.getByRole('button', { name: 'Kayıt Ol' }).click();
  await main.getByPlaceholder('ornek: kagan').fill('masaustu');
  await main.getByPlaceholder('ornek@gmail.com').fill('masaustu@e2e.test');
  await main.getByPlaceholder('Arkadaşlarının göreceği isim').fill('Masaüstü');
  await main.getByPlaceholder('En az 6 karakter').fill('emulator-only-123');
  await main.getByLabel(/Davet Kodu/).fill('SQUAD-E2E');
  await main.getByRole('button', { name: 'Hesap Oluştur' }).click();
  await main.getByRole('button', { name: 'Kim gelir?' }).waitFor({ timeout: 30_000 });
  check('signed up in the desktop app', true);

  // --- game activity
  const shown = await waitFor(
    async () => (await presenceActivity()).includes('Counter-Strike 2 oynuyor'),
    45_000,
    'activity in presence',
  ).catch((e) => e);
  check('running cs2.exe is published as "Counter-Strike 2 oynuyor"', shown === true, shown === true ? '' : String(shown));
  const listed = await main
    .locator('.member-activity', { hasText: 'Counter-Strike 2 oynuyor' })
    .waitFor({ timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  check('member list shows the game', listed);

  game.kill();
  const cleared = await waitFor(
    async () => !(await presenceActivity()).some(Boolean),
    45_000,
    'activity cleared',
  ).catch((e) => e);
  check('activity is cleared when the game closes', cleared === true, cleared === true ? '' : String(cleared));

  // --- overlay window
  await main.locator('.channel-btn', { hasText: 'Oyun Odası' }).click();
  await main.getByRole('button', { name: 'Sesten çık' }).waitFor({ timeout: 30_000 });
  check('joined voice in the desktop app', true);
  await main.getByRole('button', { name: 'Overlay' }).click();
  const overlay = await waitFor(
    () => context.pages().find((p) => p.url().includes('overlay=1')),
    20_000,
    'overlay window',
  );
  const overlayShowsMe = await overlay
    .locator('.overlay-member', { hasText: 'Masaüstü' })
    .waitFor({ timeout: 15_000 })
    .then(() => true)
    .catch(() => false);
  check('overlay window shows the call', overlayShowsMe);
  // Asked from the main window: the overlay itself only has event permissions
  const onTop = await main.evaluate(() =>
    window.__TAURI_INTERNALS__.invoke('plugin:window|is_always_on_top', { label: 'overlay' }),
  );
  check('overlay stays on top of the game', onTop === true);
  const transparentBg = await overlay.evaluate(
    () => getComputedStyle(document.body).backgroundColor,
  );
  check('overlay background is transparent', /rgba\(0, 0, 0, 0\)|transparent/.test(transparentBg), transparentBg);

  // --- closing the main window quits the app (overlay included)
  await main
    .evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:window|close', { label: 'main' }))
    .catch(() => {});
  const quit = await waitFor(async () => appExited, 15_000, 'app exit').catch(() => false);
  check('closing the main window quits the app', quit === true);
} catch (err) {
  check('desktop run', false, String(err?.stack ?? err));
} finally {
  await browser?.close().catch(() => {});
  if (!appExited) app.kill();
  game.kill();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} desktop checks passed`);
process.exit(failed.length ? 1 : 0);
