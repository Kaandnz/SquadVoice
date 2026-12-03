import { detectGame, formatActivity } from './gameActivity';

export const GAME_POLL_MS = 30_000;

export interface GamePresenceDeps {
  /** Running process names (desktop app: the list_process_names Tauri command). */
  listProcesses: () => Promise<string[]>;
  /** Writes the activity text ("CS2 oynuyor") or null when no game runs. */
  publish: (activity: string | null) => Promise<void> | void;
  intervalMs?: number;
}

/**
 * Polls for a running game and publishes only changes. stop() clears the activity, so
 * nobody keeps showing "oynuyor" after the app or the setting is turned off.
 */
export function startGamePresence(deps: GamePresenceDeps): { stop: () => void; check: () => Promise<void> } {
  let last: string | null | undefined;
  let stopped = false;
  let running = false;

  const check = async () => {
    if (stopped || running) return;
    running = true;
    try {
      const names = await deps.listProcesses();
      if (stopped) return;
      const game = detectGame(names);
      const activity = game ? formatActivity(game) : null;
      if (activity !== last) {
        last = activity;
        await deps.publish(activity);
      }
    } catch {
      // Listing can fail transiently; try again next tick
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
      if (last) void Promise.resolve(deps.publish(null)).catch(() => {});
    },
  };
}
