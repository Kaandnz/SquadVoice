import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * The new features in the real UI, two people, against the Firebase emulators only.
 * Test accounts exist only in the emulator and are wiped before each run.
 */

const NS = 'demo-squadvoice-default-rtdb';
const INVITE = 'SQUAD-E2E';

async function wipeEmulators() {
  const db = await fetch(`http://127.0.0.1:9000/.json?ns=${NS}`, {
    method: 'DELETE',
    headers: { Authorization: 'Bearer owner' },
  });
  expect(db.ok, 'database emulator must be running on 9000').toBe(true);
  const auth = await fetch(
    'http://127.0.0.1:9099/emulator/v1/projects/demo-squadvoice/accounts',
    { method: 'DELETE' },
  );
  expect(auth.ok, 'auth emulator must be running on 9099').toBe(true);
}

/** Refuses to continue unless the page's Firebase app is the emulator demo project. */
async function assertEmulator(page: Page) {
  const projectId = await page.evaluate(async () => {
    // Loaded through the page's Vite server, so the path is only known at run time
    const modulePath = '/src/lib/firebase.ts';
    const m = (await import(/* @vite-ignore */ modulePath)) as {
      getFirebaseServices: () => { app: { options: { projectId?: string } } };
    };
    return m.getFirebaseServices().app.options.projectId;
  });
  expect(projectId, 'must never run against the real Firebase project').toBe('demo-squadvoice');
}

async function register(browser: Browser, username: string, displayName: string) {
  const context = await browser.newContext({ permissions: ['microphone'] });
  const page = await context.newPage();
  await page.goto('/');
  await assertEmulator(page);
  await page.getByRole('button', { name: 'Kayıt Ol' }).click();
  await page.getByPlaceholder('ornek: kagan').fill(username);
  await page.getByPlaceholder('ornek@gmail.com').fill(`${username}@e2e.test`);
  await page.getByPlaceholder('Arkadaşlarının göreceği isim').fill(displayName);
  await page.getByPlaceholder('En az 6 karakter').fill('emulator-only-123');
  await page.getByLabel(/Davet Kodu/).fill(INVITE);
  await page.getByRole('button', { name: 'Hesap Oluştur' }).click();
  await expect(page.getByRole('button', { name: 'Kim gelir?' })).toBeVisible();
  return { context, page };
}

test.beforeEach(async () => {
  await wipeEmulators();
});

test('Kim gelir? — ask the room, others answer, everyone sees the tally', async ({ browser }) => {
  const a = await register(browser, 'kaptan', 'Kaptan');
  const b = await register(browser, 'yoldas', 'Yoldaş');

  await a.page.getByRole('button', { name: 'Kim gelir?' }).click();
  const dialog = a.page.getByRole('dialog', { name: 'Kim gelir?' });
  await dialog.getByPlaceholder('Valorant, CS2, sohbet…').fill('Valorant');
  await dialog.getByPlaceholder('21:30').fill('');
  await dialog.getByRole('button', { name: 'Herkese sor' }).click();
  await expect(dialog).toBeHidden();

  // B was already in: gets told, and sees the card
  await expect(b.page.getByText(/Kaptan soruyor: Valorant/)).toBeVisible();
  const cardB = b.page.getByRole('listitem', { name: 'Kim gelir: Valorant' });
  await expect(cardB).toBeVisible();
  await cardB.getByRole('button', { name: /Belki/ }).click();
  await expect(cardB.getByRole('button', { name: /Belki/ })).toHaveAttribute('aria-pressed', 'true');

  // A sees B's answer next to their own automatic "Geliyorum"
  const cardA = a.page.getByRole('listitem', { name: 'Kim gelir: Valorant' });
  await expect(cardA.getByRole('button', { name: /Geliyorum\s*1/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(cardA.getByRole('button', { name: /Belki\s*1/ })).toBeVisible();
  await expect(cardA.getByText('🤔 Yoldaş')).toBeVisible();

  // Only the creator (or an admin) may remove it; B is neither
  await expect(cardB.getByRole('button', { name: 'Çağrıyı kaldır' })).toHaveCount(0);
  await cardA.getByRole('button', { name: 'Çağrıyı kaldır' }).click();
  await expect(cardB).toBeHidden();

  await a.context.close();
  await b.context.close();
});

/** Decodes an <audio> data: URL in the page and reports its length and loudness. */
async function analyseAudio(page: Page, src: string) {
  return page.evaluate(async (url) => {
    const bytes = await (await fetch(url)).arrayBuffer();
    const ctx = new AudioContext();
    const buf = await ctx.decodeAudioData(bytes);
    const data = buf.getChannelData(0);
    let sum = 0;
    for (const s of data) sum += s * s;
    await ctx.close();
    return { seconds: buf.duration, rms: Math.sqrt(sum / data.length) };
  }, src);
}

test('voice message: record, preview, send, and the other side can play it', async ({ browser }) => {
  const a = await register(browser, 'kaptan', 'Kaptan');
  const b = await register(browser, 'yoldas', 'Yoldaş');

  await a.page.getByRole('button', { name: 'Sesli mesaj kaydet' }).click();
  await expect(a.page.getByRole('status').filter({ hasText: 'Kaydediliyor' })).toBeVisible();
  await a.page.waitForTimeout(2500);
  await a.page.getByRole('button', { name: 'Kaydı bitir' }).first().click();
  await expect(a.page.getByLabel(/Sesli mesaj \(0:0[23]\)/)).toBeVisible();
  await a.page.locator('.chat-composer button[type="submit"]').click();

  const audio = b.page.locator('audio.message-audio').last();
  await expect(audio).toBeVisible();
  const src = await audio.getAttribute('src');
  expect(src).toMatch(/^data:audio\/(webm|ogg|mp4)/);
  const info = await analyseAudio(b.page, src!);
  expect(info.seconds).toBeGreaterThan(1.5);
  expect(info.rms, 'the fake mic beep must be in the clip').toBeGreaterThan(0.005);

  await a.context.close();
  await b.context.close();
});

test('in a call: clips, overlay and "Sorun bildir" all work', async ({ browser }) => {
  const a = await register(browser, 'kaptan', 'Kaptan');
  const b = await register(browser, 'yoldas', 'Yoldaş');
  for (const p of [a.page, b.page]) {
    await p.locator('.channel-btn', { hasText: 'Oyun Odası' }).click();
    await expect(p.getByRole('button', { name: 'Sesten çık' })).toBeVisible();
  }
  // Both see each other in the call
  await expect(a.page.locator('.participant-name', { hasText: 'Yoldaş' })).toBeVisible();
  await expect(b.page.locator('.participant-name', { hasText: 'Kaptan' })).toBeVisible();

  // --- Clip: B sees that A keeps a buffer; A posts the last seconds to the room chat
  await a.page.getByRole('button', { name: 'Klip' }).click();
  await expect(a.page.getByRole('button', { name: 'Klip' })).toHaveAttribute('aria-pressed', 'true');
  await expect(b.page.getByLabel('Klip kaydı açık')).toBeVisible();
  await a.page.waitForTimeout(5000); // let audio from B (fake mic) fill the buffer
  // 'Kaydet' downloads the last 30 s as a WAV file
  const [download] = await Promise.all([
    a.page.waitForEvent('download'),
    a.page.getByTitle('Son 30 saniyeyi WAV dosyası olarak indir').click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^squadvoice-klip-\d{4}-\d{2}-\d{2}-\d{6}\.wav$/);
  const wavBytes = readFileSync((await download.path())!);
  expect(wavBytes.subarray(0, 4).toString('ascii')).toBe('RIFF');
  expect(wavBytes.subarray(8, 12).toString('ascii')).toBe('WAVE');
  expect(wavBytes.readUInt32LE(24), 'sample rate').toBe(24_000);
  const wavSeconds = wavBytes.readUInt32LE(40) / 2 / 24_000;
  expect(wavSeconds).toBeGreaterThan(3);
  const wavInfo = await analyseAudio(a.page, `data:audio/wav;base64,${wavBytes.toString('base64')}`);
  expect(wavInfo.rms, 'the downloaded clip must contain the call audio').toBeGreaterThan(0.005);
  await a.page.getByRole('button', { name: 'Sohbete at' }).click();
  await expect(a.page.getByText('Klip oda sohbetine gönderildi.')).toBeVisible();
  await b.page.getByRole('button', { name: /Oda Sohbeti/ }).click();
  const clip = b.page.locator('audio.message-audio').last();
  await expect(clip).toBeVisible();
  const clipSrc = await clip.getAttribute('src');
  expect(clipSrc).toMatch(/^data:audio\/wav;base64,/);
  const clipInfo = await analyseAudio(b.page, clipSrc!);
  expect(clipInfo.seconds).toBeGreaterThan(3);
  expect(clipInfo.rms, 'the clip must contain the call audio').toBeGreaterThan(0.005);
  // Turning it off is visible to the others too
  await a.page.getByRole('button', { name: 'Klip' }).click();
  await expect(b.page.getByLabel('Klip kaydı açık')).toHaveCount(0);

  // --- Overlay (browser version is a pop-up window fed over BroadcastChannel)
  const [popup] = await Promise.all([
    a.page.waitForEvent('popup'),
    a.page.getByRole('button', { name: 'Overlay' }).click(),
  ]);
  await expect(popup.locator('.overlay-member', { hasText: 'Kaptan' })).toBeVisible();
  await expect(popup.locator('.overlay-member', { hasText: 'Yoldaş' })).toBeVisible();
  await expect(popup.locator('.overlay-channel')).toHaveText('Oyun Odası');
  // B leaves: the overlay follows
  await b.page.getByRole('button', { name: 'Sesten çık' }).click();
  await expect(popup.locator('.overlay-member', { hasText: 'Yoldaş' })).toHaveCount(0, {
    timeout: 30_000,
  });
  await a.page.getByRole('button', { name: 'Overlay' }).click();
  await expect.poll(() => popup.isClosed()).toBe(true);

  // --- Sorun bildir: A sends the call log, then as admin reads it back
  await a.page.getByRole('button', { name: 'Sorun bildir' }).click();
  const dialog = a.page.getByRole('dialog', { name: 'Sorun bildir' });
  await dialog.getByRole('textbox').fill('Yoldaş çıkınca ses gitti');
  await dialog.getByRole('button', { name: 'Raporu gönder' }).click();
  await expect(dialog.getByText('Rapor gönderildi.', { exact: false })).toBeVisible();
  await dialog.getByRole('button', { name: 'Tamam' }).click();

  await a.page.getByTitle('Admin Paneli (Ayarlar → Yönetim)').click();
  await a.page.getByRole('button', { name: 'Sorun Raporları' }).click();
  const report = a.page.getByRole('list', { name: 'Sorun raporları' }).getByRole('listitem').first();
  await expect(report).toContainText('Kaptan');
  await expect(report).toContainText('Yoldaş çıkınca ses gitti');
  await report.getByRole('button', { expanded: false }).click();
  const text = await report.locator('pre').innerText();
  expect(text).toMatch(/Bağlanma süreleri: \d+ ms/);
  expect(text).toMatch(/peer_created/);
  expect(text).toMatch(/connected/);

  // B (not an admin) has no way to read reports
  await expect(b.page.getByTitle('Admin Paneli (Ayarlar → Yönetim)')).toHaveCount(0);

  await a.context.close();
  await b.context.close();
});

test('signing up without an invite does not get you into the server', async ({ browser }) => {
  const a = await register(browser, 'kaptan', 'Kaptan');
  await a.page.getByRole('textbox').last().fill('sadece ekip görmeli');
  await a.page.locator('.chat-composer button[type="submit"]').click();
  await expect(a.page.getByText('sadece ekip görmeli')).toBeVisible();

  // A stranger with no invite: allowed to have an account, not to see the squad
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/');
  await assertEmulator(page);
  await page.getByRole('button', { name: 'Kayıt Ol' }).click();
  await page.getByPlaceholder('ornek: kagan').fill('yabanci');
  await page.getByPlaceholder('ornek@gmail.com').fill('yabanci@e2e.test');
  await page.getByPlaceholder('Arkadaşlarının göreceği isim').fill('Yabancı');
  await page.getByPlaceholder('En az 6 karakter').fill('emulator-only-123');
  await page.getByRole('button', { name: 'Hesap Oluştur' }).click();
  await expect(page.getByRole('button', { name: /Davet Linkiyle Katıl/ })).toBeVisible();
  await expect(page.getByText('sadece ekip görmeli')).toHaveCount(0);

  // Even going straight to the database with their own session is refused
  const attempts = await page.evaluate(async () => {
    const fbPath = '/src/lib/firebase.ts';
    const dbPath = '/node_modules/.vite/deps/firebase_database.js';
    const fb = (await import(/* @vite-ignore */ fbPath)) as {
      getFirebaseServices: () => {
        auth: { authStateReady: () => Promise<void>; currentUser: { uid: string } | null };
        rtdb: unknown;
      };
    };
    const dbm = (await import(/* @vite-ignore */ dbPath)) as {
      get: (r: unknown) => Promise<unknown>;
      set: (r: unknown, v: unknown) => Promise<void>;
      ref: (db: unknown, p: string) => unknown;
    };
    const { auth, rtdb } = fb.getFirebaseServices();
    await auth.authStateReady();
    const tryIt = async (fn: () => Promise<unknown>) => {
      try {
        await fn();
        return 'allowed';
      } catch (err) {
        return String((err as Error).message).includes('ermission') ? 'denied' : String(err);
      }
    };
    return {
      messages: await tryIt(() => dbm.get(dbm.ref(rtdb, 'messages'))),
      users: await tryIt(() => dbm.get(dbm.ref(rtdb, 'users'))),
      // their own uid in a free seat: the real way in, if the rules let it
      seat: await tryIt(() => dbm.set(dbm.ref(rtdb, 'slots/9'), auth.currentUser?.uid)),
    };
  });
  expect(attempts).toEqual({ messages: 'denied', users: 'denied', seat: 'denied' });

  await context.close();
  await a.context.close();
});
