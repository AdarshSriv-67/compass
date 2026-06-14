/* Local persistence — user settings. No network. */

const SETTINGS_KEY = 'ocl.settings.v1';
const VISITED_KEY = 'ocl.visited.v1';

export interface Settings {
  northRef: 'magnetic' | 'true';
  coordFormat: 'dd' | 'dms';
  showQibla: boolean;
  showSun: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  northRef: 'true',
  coordFormat: 'dd',
  showQibla: false,
  showSun: true,
};

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...(JSON.parse(raw) as object) } as T;
  } catch {
    return fallback;
  }
}

export function loadSettings(): Settings {
  return read(SETTINGS_KEY, DEFAULT_SETTINGS);
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    /* private mode / quota — ignore */
  }
}

export function isFirstVisit(): boolean {
  try {
    return !localStorage.getItem(VISITED_KEY);
  } catch {
    return false;
  }
}

export function markVisited(): void {
  try {
    localStorage.setItem(VISITED_KEY, String(Date.now()));
  } catch {
    /* ignore */
  }
}
