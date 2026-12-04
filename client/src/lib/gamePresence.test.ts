import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startGamePresence } from './gamePresence';

describe('startGamePresence', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('publishes the game once, then only changes, and clears it on stop', async () => {
    let procs = ['explorer.exe'];
    const publish = vi.fn();
    const presence = startGamePresence({
      listProcesses: async () => procs,
      publish,
      intervalMs: 1000,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(publish).toHaveBeenLastCalledWith(null); // first state is published too

    procs = ['explorer.exe', 'cs2.exe'];
    await vi.advanceTimersByTimeAsync(1000);
    expect(publish).toHaveBeenLastCalledWith('Counter-Strike 2 oynuyor');
    await vi.advanceTimersByTimeAsync(3000);
    expect(publish).toHaveBeenCalledTimes(2); // unchanged → no writes

    procs = ['explorer.exe'];
    await vi.advanceTimersByTimeAsync(1000);
    expect(publish).toHaveBeenLastCalledWith(null);

    procs = ['valorant-win64-shipping.exe'];
    await vi.advanceTimersByTimeAsync(1000);
    expect(publish).toHaveBeenLastCalledWith('Valorant oynuyor');

    presence.stop();
    expect(publish).toHaveBeenLastCalledWith(null);
    const calls = publish.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(publish).toHaveBeenCalledTimes(calls);
  });

  it('survives a failing process list', async () => {
    const publish = vi.fn();
    let fail = true;
    const presence = startGamePresence({
      listProcesses: async () => {
        if (fail) throw new Error('denied');
        return ['dota2.exe'];
      },
      publish,
      intervalMs: 1000,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(publish).not.toHaveBeenCalled();
    fail = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(publish).toHaveBeenLastCalledWith('Dota 2 oynuyor');
    presence.stop();
  });

  it('does not clear on stop when nothing was ever shown', async () => {
    const publish = vi.fn();
    const presence = startGamePresence({ listProcesses: async () => [], publish, intervalMs: 1000 });
    await vi.advanceTimersByTimeAsync(0);
    publish.mockClear();
    presence.stop();
    expect(publish).not.toHaveBeenCalled();
  });
});

describe('startGamePresence when things go wrong', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('retries a failed write instead of forgetting the change', async () => {
    let procs = ['cs2.exe'];
    let failWrites = false;
    const written: Array<string | null> = [];
    const presence = startGamePresence({
      listProcesses: async () => procs,
      publish: async (a) => {
        if (failWrites) throw new Error('offline');
        written.push(a);
      },
      intervalMs: 1000,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(written).toEqual(['Counter-Strike 2 oynuyor']);

    // The game closes while the connection is down: that clear must not be lost
    procs = [];
    failWrites = true;
    await vi.advanceTimersByTimeAsync(3000);
    expect(written).toEqual(['Counter-Strike 2 oynuyor']);
    failWrites = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(written).toEqual(['Counter-Strike 2 oynuyor', null]);
    presence.stop();
  });

  it('a hung process listing or write does not stop later checks', async () => {
    let hangList = true;
    let hangWrite = false;
    const written: Array<string | null> = [];
    const presence = startGamePresence({
      listProcesses: () => (hangList ? new Promise<string[]>(() => {}) : Promise.resolve(['dota2.exe'])),
      publish: (a) => (hangWrite ? new Promise<void>(() => {}) : void written.push(a)),
      intervalMs: 1000,
      stepTimeoutMs: 2000,
    });
    // Listings hang: each is given up after 2 s, nothing gets stuck
    await vi.advanceTimersByTimeAsync(5000);
    hangList = false;
    hangWrite = true;
    // Listing works now, but every write hangs and is given up
    await vi.advanceTimersByTimeAsync(5000);
    expect(written).toEqual([]);
    hangWrite = false;
    // Within a timeout plus a tick, the change goes out
    await vi.advanceTimersByTimeAsync(3000);
    expect(written).toEqual(['Dota 2 oynuyor']);
    await vi.advanceTimersByTimeAsync(5000);
    expect(written).toEqual(['Dota 2 oynuyor']); // and only once
    presence.stop();
  });
});
