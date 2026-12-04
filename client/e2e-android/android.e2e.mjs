/**
 * End-to-end test of the Android app on an emulator against the Firebase emulators.
 * Run inside `firebase emulators:exec` with the e2e-build-type APK built from an emulator-mode
 * frontend (see e2e-android/README.md):
 *   ADB=<path to adb> node e2e-android/android.e2e.mjs <app-e2e.apk>
 *
 * Checks the opt-in "Telefon araması gibi davran" mode: the call is registered with
 * Telecom, a real (emulated) GSM call puts SquadVoice on hold and the app says so, and
 * leaving the room ends the Telecom call. The WebView is driven over the DevTools
 * protocol directly (Android WebView lacks what Playwright's connectOverCDP needs).
 */
import { execFileSync } from 'node:child_process';

const apk = process.argv[2];
if (!apk) throw new Error('usage: node android.e2e.mjs <app-e2e.apk>');
const ADB = process.env.ADB ?? 'adb';
const PKG = 'com.squadvoice.app';
const NS = 'demo-squadvoice-default-rtdb';
const CDP_PORT = 9444;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = (...args) => execFileSync(ADB, args, { encoding: 'utf8' });
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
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
  throw new Error(`timed out waiting for ${label} (last: ${String(last).slice(0, 200)})`);
}

/** Page-side helpers: find controls the way a user (or a screen reader) would. */
function installHelpers() {
  if (window.__e2e) return;
  const visible = (el) => Boolean(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  const nameOf = (el) => (el.getAttribute('aria-label') || el.textContent || '').trim();
  window.__e2e = {
    button(text) {
      return Array.from(document.querySelectorAll('button')).find(
        (b) => visible(b) && (nameOf(b) === text || b.title === text),
      );
    },
    click(text) {
      const b = window.__e2e.button(text);
      if (!b) throw new Error(`no visible button "${text}"`);
      b.click();
      return true;
    },
    fill(placeholderOrLabel, value) {
      const inputs = Array.from(document.querySelectorAll('input'));
      let el = inputs.find((i) => i.placeholder === placeholderOrLabel);
      if (!el) {
        const label = Array.from(document.querySelectorAll('label')).find((l) =>
          l.textContent.includes(placeholderOrLabel),
        );
        el = label?.querySelector('input');
      }
      if (!el) throw new Error(`no input "${placeholderOrLabel}"`);
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    },
    hasText(text) {
      return document.body.innerText.includes(text);
    },
  };
}

/** Minimal DevTools Protocol client for the app's WebView. */
async function connectCdp(port) {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const target = targets.find((t) => t.type === 'page' && /localhost/.test(t.url));
  if (!target) throw new Error(`no app page among ${JSON.stringify(targets.map((t) => t.url))}`);
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let nextId = 0;
  const pending = new Map();
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  };
  const send = (method, params) =>
    new Promise((resolve) => {
      nextId += 1;
      pending.set(nextId, resolve);
      ws.send(JSON.stringify({ id: nextId, method, params }));
    });
  /** Runs fn(...args) in the page with the helpers installed; returns its JSON value. */
  const evaluate = async (fn, ...args) => {
    const expression = `(${installHelpers.toString()})(); (${fn.toString()})(...${JSON.stringify(args)})`;
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) {
      throw new Error(r.result.exceptionDetails.exception?.description ?? 'page error');
    }
    return r.result?.result?.value;
  };
  return { evaluate, url: target.url, close: () => ws.close() };
}

/**
 * State of our latest self-managed call as Telecom logs it: ACTIVE, DIALING, ON_HOLD,
 * DISCONNECTED (or DESTROYED), or null if Telecom has never seen one.
 */
function ourCallState() {
  const dump = adb('shell', 'dumpsys', 'telecom');
  const blocks = dump
    .split(/\n(?=\s*(?:SelfMgd )?CallTC@)/)
    .filter((b) => /^\s*SelfMgd CallTC@/.test(b) && b.includes('com.squadvoice.app'));
  const last = blocks.at(-1);
  if (!last) return null;
  const states = [
    ...last.matchAll(/ - (SET_ACTIVE|SET_DIALING|SET_HOLD|SET_DISCONNECTED|DESTROYED)\b/g),
  ].map((m) => m[1]);
  const final = states.at(-1);
  if (!final) return 'NEW';
  if (final === 'DESTROYED') return 'DISCONNECTED';
  if (final === 'SET_HOLD') return 'ON_HOLD';
  return final.replace('SET_', '');
}

await fetch(`http://127.0.0.1:9000/.json?ns=${NS}`, {
  method: 'DELETE',
  headers: { Authorization: 'Bearer owner' },
});
await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-squadvoice/accounts', {
  method: 'DELETE',
});

// The app reaches the emulators on the device's 127.0.0.1 → forward to this machine
adb('reverse', 'tcp:9000', 'tcp:9000');
adb('reverse', 'tcp:9099', 'tcp:9099');
adb('install', '-r', '-g', apk);
adb('shell', 'pm', 'clear', PKG);
for (const perm of ['RECORD_AUDIO', 'POST_NOTIFICATIONS']) {
  adb('shell', 'pm', 'grant', PKG, `android.permission.${perm}`);
}
adb('shell', 'am', 'start', '-W', '-n', `${PKG}/.MainActivity`);

let page;
try {
  const socket = await waitFor(
    () => {
      const pid = adb('shell', 'pidof', PKG).trim();
      const unix = adb('shell', 'cat', '/proc/net/unix');
      return new RegExp(`@(webview_devtools_remote_${pid})`).exec(unix)?.[1];
    },
    30_000,
    'WebView debugging socket',
  );
  adb('forward', `tcp:${CDP_PORT}`, `localabstract:${socket}`);
  page = await waitFor(() => connectCdp(CDP_PORT), 20_000, 'app page');

  const bundleIsEmulator = await waitFor(
    () =>
      page.evaluate(async () => {
        const srcs = Array.from(document.querySelectorAll('script[src]')).map((s) => s.src);
        if (!srcs.length) return null;
        const all = (await Promise.all(srcs.map((s) => fetch(s).then((r) => r.text())))).join('\n');
        return all.includes('demo-squadvoice') && all.includes('127.0.0.1:9099');
      }),
    20_000,
    'bundle check',
  ).catch(() => false);
  check('Android app talks only to the emulators', bundleIsEmulator === true);
  if (bundleIsEmulator !== true) throw new Error('refusing to continue against a non-emulator build');

  await waitFor(() => page.evaluate(() => Boolean(window.__e2e.button('Kayıt Ol'))), 20_000, 'auth screen');
  await page.evaluate(() => window.__e2e.click('Kayıt Ol'));
  await sleep(300);
  await page.evaluate(() => {
    const f = window.__e2e.fill;
    f('ornek: kagan', 'telefon');
    f('ornek@gmail.com', 'telefon@e2e.test');
    f('Arkadaşlarının göreceği isim', 'Telefon');
    f('En az 6 karakter', 'emulator-only-123');
    f('Davet Kodu', 'SQUAD-E2E');
    return true;
  });
  await page.evaluate(() => window.__e2e.click('Hesap Oluştur'));
  await waitFor(
    () => page.evaluate(() => Boolean(document.querySelector('[aria-label="Kim gelir?"]'))),
    30_000,
    'signed in',
  );
  check('signed up in the Android app', true);

  // Default (setting off): joining must not touch Telecom, so other media keeps playing
  const joinVoice = () =>
    page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('.channel-btn')).find((b) =>
        b.textContent.includes('Oyun Odası'),
      );
      if (!btn) throw new Error('no voice channel button');
      btn.click();
      return true;
    });
  const inVoice = () =>
    page.evaluate(() => Boolean(document.querySelector('[aria-label="Sesten çık"], [title="Sesten çık"]')));
  const leaveVoice = () =>
    page.evaluate(() => {
      document.querySelector('[aria-label="Sesten çık"], [title="Sesten çık"]').click();
      return true;
    });
  const telecomBefore = ourCallState();
  await joinVoice();
  await waitFor(inVoice, 30_000, 'in voice (default)');
  await sleep(4000);
  const telecomDefault = ourCallState();
  check(
    'with the setting off (default) joining does not register a Telecom call',
    telecomDefault === telecomBefore,
    `before=${telecomBefore} after=${telecomDefault}`,
  );
  await leaveVoice();
  await waitFor(async () => !(await inVoice()), 15_000, 'left voice (default)');

  // Settings → Sesler & Bildirim → "Telefon araması gibi davran"
  const toggled = await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const settings = Array.from(document.querySelectorAll('button')).find(
      (b) => b.title === 'Ayarlar' || (b.getAttribute('aria-label') || '') === 'Ayarlar',
    );
    if (!settings) throw new Error('no settings button');
    settings.click();
    await wait(400);
    const tab = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Sesler & Bildirim'),
    );
    if (!tab) throw new Error('no "Sesler & Bildirim" tab');
    tab.click();
    await wait(300);
    const row = Array.from(document.querySelectorAll('label.toggle-row')).find((l) =>
      l.textContent.includes('Telefon araması gibi davran'),
    );
    if (!row) return 'missing';
    const input = row.querySelector('input');
    if (!input.checked) input.click();
    await wait(200);
    const checked = input.checked;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    document.querySelector('.modal-backdrop')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await wait(300);
    const stored = JSON.parse(localStorage.getItem('squadvoice_audio_settings') || '{}');
    return { checked, stored: stored.androidCallIntegration };
  });
  check(
    '"Telefon araması gibi davran" is offered and turned on',
    toggled?.checked === true,
    JSON.stringify(toggled),
  );

  const before = ourCallState();
  check('no live Telecom call before joining', before === null || before === 'DISCONNECTED', `state=${before}`);
  await page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('.channel-btn')).find((b) =>
      b.textContent.includes('Oyun Odası'),
    );
    if (!btn) throw new Error('no voice channel button');
    btn.click();
    return true;
  });
  await waitFor(
    () => page.evaluate(() => Boolean(document.querySelector('[aria-label="Sesten çık"], [title="Sesten çık"]'))),
    30_000,
    'in voice',
  );
  check('joined voice in the Android app', true);

  const active = await waitFor(() => ourCallState() === 'ACTIVE', 15_000, 'Telecom ACTIVE').catch((e) => e);
  check('the call is registered with Telecom and ACTIVE', active === true, active === true ? '' : String(active));

  // A real (emulated) GSM call comes in and is answered → Android holds SquadVoice
  adb('emu', 'gsm', 'call', '5551234');
  await sleep(3000);
  // Answer on the phone like a user would (goes through Telecom, which holds other calls)
  adb('shell', 'input', 'keyevent', 'KEYCODE_CALL');
  const held = await waitFor(() => ourCallState() === 'ON_HOLD', 20_000, 'Telecom ON_HOLD').catch(() => false);
  check('an answered phone call puts SquadVoice on hold', held === true, `state=${ourCallState()}`);
  const told = await waitFor(
    () => page.evaluate(() => window.__e2e.hasText('Telefon görüşmesi nedeniyle SquadVoice beklemede')),
    15_000,
    'hold banner',
  ).catch(() => false);
  check('the app shows it is on hold, with "Görüşmeye dön"', told === true);

  adb('emu', 'gsm', 'cancel', '5551234');
  await sleep(4000);
  // Telecom does not give the line back to another app's held call; nor do we on our own
  check('nothing grabs the line back by itself', ourCallState() === 'ON_HOLD', `state=${ourCallState()}`);

  await page.evaluate(() => window.__e2e.click('Görüşmeye dön'));
  const resumed = await waitFor(() => ourCallState() === 'ACTIVE', 10_000, 'resumed').catch(() => false);
  check('"Görüşmeye dön" makes the SquadVoice call active again', resumed === true, `state=${ourCallState()}`);
  const bannerGone = await waitFor(
    () => page.evaluate(() => !window.__e2e.hasText('Telefon görüşmesi nedeniyle SquadVoice beklemede')),
    10_000,
    'banner gone',
  ).catch(() => false);
  check('the hold banner goes away', bannerGone === true);
  const stillInRoom = await page.evaluate(() =>
    Boolean(document.querySelector('[aria-label="Sesten çık"], [title="Sesten çık"]')),
  );
  check('the user is still in the voice room', stillInRoom === true);

  // Leaving the room ends the Telecom call
  await page.evaluate(() => {
    const b = document.querySelector('[aria-label="Sesten çık"], [title="Sesten çık"]');
    b.click();
    return true;
  });
  const ended = await waitFor(
    () => {
      const s = ourCallState();
      return s === null || s === 'DISCONNECTED';
    },
    15_000,
    'Telecom call ended',
  ).catch(() => false);
  check('leaving the room ends the Telecom call', ended === true, `state=${ourCallState()}`);
} catch (err) {
  const screen = await page
    ?.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 400))
    .catch(() => '');
  check('android run', false, `${String(err?.message ?? err).slice(0, 300)} | screen: ${screen}`);
} finally {
  page?.close();
  try {
    adb('emu', 'gsm', 'cancel', '5551234');
  } catch {
    // no call in progress
  }
  adb('shell', 'am', 'force-stop', PKG);
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} Android checks passed`);
process.exit(failed.length ? 1 : 0);
