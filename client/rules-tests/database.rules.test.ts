import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { get, ref, remove, set, update } from 'firebase/database';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

/**
 * Runs database.rules.json in the Realtime Database emulator. Every path is tested both in
 * the original single-server layout (root) and inside a room (rooms/{roomId}/…).
 */

let env: RulesTestEnvironment;

const ADMIN = 'u-admin';
const ALICE = 'u-alice';
const BOB = 'u-bob';
const OUTSIDER = 'u-outsider';
const ROOM = 'r1';

function member(id: string, role: 'admin' | 'member') {
  return {
    id,
    username: id,
    display_name: id,
    avatar_color: '#5865F2',
    role,
    slot: '1',
    created_at: '2026-01-01T00:00:00.000Z',
  };
}

beforeAll(async () => {
  const [host, port] = (process.env.FIREBASE_DATABASE_EMULATOR_HOST ?? '127.0.0.1:9000').split(':');
  env = await initializeTestEnvironment({
    projectId: 'demo-squadvoice',
    database: {
      rules: readFileSync(fileURLToPath(new URL('../../database.rules.json', import.meta.url)), 'utf8'),
      host,
      port: Number(port),
    },
  });
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.database();
    await set(ref(db), {
      users: {
        [ADMIN]: member(ADMIN, 'admin'),
        [ALICE]: member(ALICE, 'member'),
        [BOB]: member(BOB, 'member'),
      },
      rooms: {
        [ROOM]: {
          members: {
            [ADMIN]: member(ADMIN, 'admin'),
            [ALICE]: member(ALICE, 'member'),
            [BOB]: member(BOB, 'member'),
          },
        },
      },
    });
  });
});

const db = (uid: string | null) =>
  (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).database();

const layouts = [
  { name: 'single server', path: (sub: string) => sub },
  { name: 'room', path: (sub: string) => `rooms/${ROOM}/${sub}` },
];

const offer = (from: string, sdpLength = 2000) => ({
  kind: 'offer',
  from_user_id: from,
  session_id: 's1',
  sdp: { type: 'offer', sdp: 'v=0\r\n'.padEnd(sdpLength, 'a') },
});

for (const { name, path } of layouts) {
  describe(`signals (${name})`, () => {
    it('lets a member signal another member even when neither voice entry exists', async () => {
      // A voice entry blinks out on every Firebase reconnect; signals written then were
      // rejected and lost, which left calls stuck without audio.
      await assertSucceeds(set(ref(db(ALICE), path(`signals/${BOB}/sig1`)), offer(ALICE)));
      await assertSucceeds(
        set(ref(db(ALICE), path(`signals/${BOB}/sig2`)), {
          kind: 'ice',
          from_user_id: ALICE,
          candidate: { candidate: 'candidate:1 1 udp 1 1.2.3.4 5 typ host', sdpMid: '0' },
        }),
      );
    });

    it('rejects signals from outsiders, to outsiders, or with a forged sender', async () => {
      await assertFails(set(ref(db(OUTSIDER), path(`signals/${BOB}/sig1`)), offer(OUTSIDER)));
      await assertFails(set(ref(db(ALICE), path(`signals/${OUTSIDER}/sig1`)), offer(ALICE)));
      await assertFails(set(ref(db(ALICE), path(`signals/${BOB}/sig1`)), offer(BOB)));
      await assertFails(set(ref(db(null), path(`signals/${BOB}/sig1`)), offer(ALICE)));
    });

    it('rejects unknown kinds and oversized SDP', async () => {
      await assertFails(
        set(ref(db(ALICE), path(`signals/${BOB}/sig1`)), { ...offer(ALICE), kind: 'spam' }),
      );
      await assertFails(set(ref(db(ALICE), path(`signals/${BOB}/sig1`)), offer(ALICE, 70_000)));
    });

    it('only the target reads and clears its signals', async () => {
      await assertSucceeds(set(ref(db(ALICE), path(`signals/${BOB}/sig1`)), offer(ALICE)));
      await assertFails(get(ref(db(ALICE), path(`signals/${BOB}`))));
      await assertSucceeds(get(ref(db(BOB), path(`signals/${BOB}`))));
      await assertFails(remove(ref(db(ALICE), path(`signals/${BOB}/sig1`))));
      await assertSucceeds(remove(ref(db(BOB), path(`signals/${BOB}/sig1`))));
    });
  });

  describe(`diagnostics reports (${name})`, () => {
    const report = (uid: string, id = 'rep1', note = 'ses gelmedi') => ({
      id,
      created_at: '2026-12-03T20:00:00.000Z',
      user_id: uid,
      display_name: uid,
      session_id: 's1',
      platform: 'Tarayıcı · Windows · Chrome/140',
      note,
      connect_times_ms: [850],
      counts: { rebuild: 1 },
      peers: [],
      events: [{ t: 1, type: 'join', detail: 'ch1' }],
    });

    it('members send their own reports; only admins read and delete them', async () => {
      await assertSucceeds(set(ref(db(ALICE), path('diagnostics/rep1')), report(ALICE)));
      await assertFails(get(ref(db(ALICE), path('diagnostics'))));
      await assertFails(get(ref(db(BOB), path('diagnostics/rep1'))));
      await assertSucceeds(get(ref(db(ADMIN), path('diagnostics'))));
      await assertFails(remove(ref(db(ALICE), path('diagnostics/rep1'))));
      await assertSucceeds(remove(ref(db(ADMIN), path('diagnostics/rep1'))));
    });

    it('rejects reports in someone else’s name, overwrites, outsiders and huge notes', async () => {
      await assertFails(set(ref(db(ALICE), path('diagnostics/rep1')), report(BOB)));
      await assertFails(set(ref(db(OUTSIDER), path('diagnostics/rep1')), report(OUTSIDER)));
      await assertSucceeds(set(ref(db(ALICE), path('diagnostics/rep1')), report(ALICE)));
      await assertFails(set(ref(db(ALICE), path('diagnostics/rep1')), report(ALICE, 'rep1', 'x')));
      await assertFails(
        set(ref(db(ALICE), path('diagnostics/rep2')), report(ALICE, 'rep2', 'x'.repeat(501))),
      );
      await assertFails(set(ref(db(ALICE), path('diagnostics/rep3')), report(ALICE, 'other-id')));
    });
  });

  describe(`"Kim gelir?" pings (${name})`, () => {
    const ping = (uid: string, title = 'Valorant 21:00?') => ({
      id: 'p1',
      created_by: uid,
      created_by_name: uid,
      title,
      starts_at: 1_800_000_000_000,
      created_at: 1_799_990_000_000,
    });
    const answer = (value: string, name = 'alice') => ({ answer: value, name, at: 1 });

    it('a member creates a ping and everyone answers for themselves', async () => {
      await assertSucceeds(set(ref(db(ALICE), path('pings/p1')), ping(ALICE)));
      await assertSucceeds(get(ref(db(BOB), path('pings'))));
      await assertSucceeds(set(ref(db(BOB), path(`pings/p1/responses/${BOB}`)), answer('yes', 'bob')));
      await assertSucceeds(set(ref(db(ALICE), path(`pings/p1/responses/${ALICE}`)), answer('maybe')));
      await assertSucceeds(update(ref(db(BOB), path(`pings/p1/responses/${BOB}`)), { answer: 'no' }));
    });

    it('rejects answers for others, bad answers, answers to missing pings and outsiders', async () => {
      await assertSucceeds(set(ref(db(ALICE), path('pings/p1')), ping(ALICE)));
      await assertFails(set(ref(db(BOB), path(`pings/p1/responses/${ALICE}`)), answer('yes')));
      await assertFails(set(ref(db(BOB), path(`pings/p1/responses/${BOB}`)), answer('belki')));
      await assertFails(set(ref(db(BOB), path(`pings/nope/responses/${BOB}`)), answer('yes')));
      await assertFails(get(ref(db(OUTSIDER), path('pings'))));
      await assertFails(set(ref(db(OUTSIDER), path(`pings/p1/responses/${OUTSIDER}`)), answer('yes')));
    });

    it('only the creator or an admin removes a ping; nobody edits it', async () => {
      await assertSucceeds(set(ref(db(ALICE), path('pings/p1')), ping(ALICE)));
      await assertFails(set(ref(db(ALICE), path('pings/p1/title')), 'başka'));
      await assertFails(remove(ref(db(BOB), path('pings/p1'))));
      await assertSucceeds(remove(ref(db(ALICE), path('pings/p1'))));
      await assertSucceeds(set(ref(db(ALICE), path('pings/p1')), ping(ALICE)));
      await assertSucceeds(remove(ref(db(ADMIN), path('pings/p1'))));
    });

    it('rejects pings in someone else’s name or with a bad title', async () => {
      await assertFails(set(ref(db(ALICE), path('pings/p1')), ping(BOB)));
      await assertFails(set(ref(db(ALICE), path('pings/p1')), ping(ALICE, '')));
      await assertFails(set(ref(db(ALICE), path('pings/p1')), ping(ALICE, 'x'.repeat(81))));
    });
  });
}

describe('voice entries (unchanged)', () => {
  it('members write only their own voice entry', async () => {
    const entry = { user_id: ALICE, channel_id: 'c1', muted: false };
    await assertSucceeds(set(ref(db(ALICE), `voice/${ALICE}`), entry));
    await assertFails(set(ref(db(ALICE), `voice/${BOB}`), { ...entry, user_id: BOB }));
    await assertSucceeds(set(ref(db(ALICE), `rooms/${ROOM}/voice/${ALICE}`), entry));
    await assertFails(set(ref(db(OUTSIDER), `rooms/${ROOM}/voice/${OUTSIDER}`), entry));
  });
});
