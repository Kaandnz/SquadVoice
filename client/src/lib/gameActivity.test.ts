import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_MAX_LENGTH,
  GAME_CATALOG,
  detectGame,
  formatActivity,
  gameForExe,
  normalizeProcessName,
} from './gameActivity';

describe('normalizeProcessName', () => {
  it('drops path, case and .exe', () => {
    expect(normalizeProcessName('C:\\Games\\CS2.EXE')).toBe('cs2');
    expect(normalizeProcessName('/usr/bin/dota2')).toBe('dota2');
    expect(normalizeProcessName('  League of Legends.exe ')).toBe('league of legends');
  });
});

describe('detectGame', () => {
  it('finds a known game among ordinary processes', () => {
    expect(detectGame(['explorer.exe', 'chrome.exe', 'cs2.exe', 'discord.exe'])).toBe(
      'Counter-Strike 2',
    );
    expect(detectGame(['VALORANT-Win64-Shipping.exe'])).toBe('Valorant');
    expect(detectGame(['RobloxPlayerBeta.exe'])).toBe('Roblox');
  });

  it('returns null when nothing is a game', () => {
    expect(detectGame([])).toBeNull();
    expect(detectGame(['svchost.exe', 'steam.exe', 'squadvoice.exe', 'code.exe'])).toBeNull();
  });

  it('is deterministic when two games run (catalog order wins)', () => {
    expect(detectGame(['rocketleague.exe', 'cs2.exe'])).toBe('Counter-Strike 2');
  });
});

describe('catalog', () => {
  it('has no duplicate executables and only normalized names', () => {
    const all = GAME_CATALOG.flatMap((g) => g.exes);
    expect(new Set(all).size).toBe(all.length);
    for (const exe of all) expect(normalizeProcessName(exe)).toBe(exe);
    expect(gameForExe('Dota2.exe')).toBe('Dota 2');
  });

  it('every label fits the presence field', () => {
    for (const g of GAME_CATALOG) {
      expect(formatActivity(g.name).length).toBeLessThanOrEqual(ACTIVITY_MAX_LENGTH);
      expect(formatActivity(g.name)).toBe(`${g.name} oynuyor`);
    }
  });
});
