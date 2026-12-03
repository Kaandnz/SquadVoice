/**
 * "CS2 oynuyor": the desktop app lists running process names (Rust, list_process_names)
 * and we match them against known games here. Only the game's name ever leaves the
 * device, and only when "Oynadığım oyunu göster" is on.
 */

export interface GameEntry {
  name: string;
  /** Executable names, lowercase, without path; ".exe" optional. */
  exes: string[];
}

export const GAME_CATALOG: GameEntry[] = [
  { name: 'Counter-Strike 2', exes: ['cs2'] },
  { name: 'Valorant', exes: ['valorant-win64-shipping', 'valorant'] },
  { name: 'League of Legends', exes: ['league of legends'] },
  { name: 'Dota 2', exes: ['dota2'] },
  { name: 'Fortnite', exes: ['fortniteclient-win64-shipping'] },
  { name: 'Apex Legends', exes: ['r5apex', 'r5apex_dx12'] },
  { name: 'Rocket League', exes: ['rocketleague'] },
  { name: 'Overwatch 2', exes: ['overwatch'] },
  { name: 'PUBG', exes: ['tslgame'] },
  { name: 'Rainbow Six Siege', exes: ['rainbowsix', 'rainbowsix_vulkan', 'rainbowsix_be'] },
  { name: 'Call of Duty', exes: ['cod', 'cod24-cod', 'blackops6', 'modernwarfare'] },
  { name: 'Battlefield 2042', exes: ['bf2042'] },
  { name: 'Grand Theft Auto V', exes: ['gta5', 'gta5_enhanced'] },
  { name: 'Minecraft', exes: ['minecraft.windows', 'minecraftlauncher'] },
  { name: 'Roblox', exes: ['robloxplayerbeta'] },
  { name: 'Euro Truck Simulator 2', exes: ['eurotrucks2'] },
  { name: 'Rust', exes: ['rustclient'] },
  { name: 'Dead by Daylight', exes: ['deadbydaylight-win64-shipping'] },
  { name: 'Among Us', exes: ['among us'] },
  { name: 'Lethal Company', exes: ['lethal company'] },
  { name: 'Phasmophobia', exes: ['phasmophobia'] },
  { name: 'Elden Ring', exes: ['eldenring'] },
  { name: 'Helldivers 2', exes: ['helldivers2'] },
  { name: 'Marvel Rivals', exes: ['marvel-win64-shipping'] },
  { name: 'The Finals', exes: ['discovery'] },
  { name: 'Deadlock', exes: ['deadlock', 'project8'] },
  { name: 'Escape from Tarkov', exes: ['escapefromtarkov'] },
  { name: 'Valheim', exes: ['valheim'] },
  { name: 'Terraria', exes: ['terraria'] },
  { name: 'Stardew Valley', exes: ['stardew valley'] },
  { name: 'FC 25', exes: ['fc25'] },
  { name: 'eFootball', exes: ['efootball'] },
  { name: 'World of Warcraft', exes: ['wow', 'wowclassic'] },
  { name: 'Path of Exile 2', exes: ['pathofexile', 'pathofexile_x64steam', 'pathofexilesteam'] },
  { name: 'Hearthstone', exes: ['hearthstone'] },
  { name: 'Team Fortress 2', exes: ['tf_win64', 'hl2'] },
  { name: 'Metin2', exes: ['metin2client'] },
  { name: 'Knight Online', exes: ['knightonline'] },
];

/** "C:\\Games\\CS2.EXE" → "cs2" */
export function normalizeProcessName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? raw;
  return base.trim().toLowerCase().replace(/\.exe$/, '');
}

const EXE_TO_GAME = new Map<string, string>();
for (const g of GAME_CATALOG) {
  for (const exe of g.exes) EXE_TO_GAME.set(exe, g.name);
}

/** The first known game among running processes (catalog order breaks ties), or null. */
export function detectGame(processNames: string[]): string | null {
  const running = new Set(processNames.map(normalizeProcessName));
  for (const g of GAME_CATALOG) {
    if (g.exes.some((exe) => running.has(exe))) return g.name;
  }
  return null;
}

export const ACTIVITY_MAX_LENGTH = 48;

export function formatActivity(game: string): string {
  return `${game} oynuyor`.slice(0, ACTIVITY_MAX_LENGTH);
}

/** Lookup for tests and UI. */
export function gameForExe(exe: string): string | null {
  return EXE_TO_GAME.get(normalizeProcessName(exe)) ?? null;
}
