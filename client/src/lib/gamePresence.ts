import { detectGame, formatActivity } from './gameActivity';

export const GAME_POLL_MS = 30_000;
/** A process listing or a write that takes longer than this is abandoned for the tick. */
export const GAME_STEP_TIMEOUT_MS = 10_000;

export interface GamePresenceDeps {
  /** Running process names (desktop app: the list_process_names Tauri command). */
  listProcesses: () => Promise<string[]>;
  /** Writes the activity text ("CS2 oynuyor") or null when no game runs. */
  publish: (activity: string | null) => Promise<void> | void;
  intervalMs?: number;
  stepTimeoutMs?: number;
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out')), ms);
    work.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/**
 * Polls for a running game and publishes only changes. stop() clears the activity, so
 * nobody keeps showing "oynuyor" after the app or the setting is turned off.
 *
 * A change counts as published only once the write succeeded: a failed or hung write is
 * retried on the next tick (otherwise "oynuyor" could stay up long after the game closed),
 * and a hung step never blocks later ticks.
 */
export function startGamePresence(deps: GamePresenceDeps): {
  stop: () => void;
  check: () => Promise<void>;
} {
  const stepMs = deps.stepTimeoutMs ?? GAME_STEP_TIMEOUT_MS;
  let published: string | null | undefined;
  let stopped = false;
  let running = false;

  const check = async () => {
    if (stopped || running) return;
    running = true;
    try {
      const names = await withTimeout(deps.listProcesses(), stepMs);
      if (stopped) return;
      const game = detectGame(names);
      const activity = game ? formatActivity(game) : null;
      if (activity !== published) {
        await withTimeout(Promise.resolve(deps.publish(activity)), stepMs);
        published = activity;
      }
    } catch {
      // Listing or writing failed or hung; the next tick tries again
    } finally {
      running = false;
    }
  };

  void check();
  const timer = setInterval(() => void check(), deps.intervalMs ?? GAME_POLL_MS);

  return {
    check,
    stop: () => {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      if (published) void Promise.resolve(deps.publish(null)).catch(() => {});
    },
  };
}
