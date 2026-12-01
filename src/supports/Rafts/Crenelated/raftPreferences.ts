import type { RaftSettings } from './RaftTypes';

/** localStorage key holding the raft settings a new session starts from. */
export const RAFT_SETTINGS_STORAGE_KEY = 'raft-settings';

/**
 * Remember a raft setting the user just changed, so the next session starts
 * with it.
 *
 * Only the keys in `partial` are written, merged over whatever is stored. The
 * live settings are not: a scene that carries its own raft settings sets them
 * for that scene, and writing the whole live object on the next edit would turn
 * the scene's choices into the user's defaults.
 */
export function rememberRaftSettingsChange(partial: Partial<RaftSettings>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    let stored: unknown = null;
    try {
      stored = JSON.parse(localStorage.getItem(RAFT_SETTINGS_STORAGE_KEY) ?? 'null');
    } catch {
      // An unreadable value holds nothing worth keeping; this write replaces it.
    }
    const base = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
    localStorage.setItem(RAFT_SETTINGS_STORAGE_KEY, JSON.stringify({ ...base, ...partial }));
  } catch (err) {
    console.error('[RaftPreferences] Failed to remember raft settings:', err);
  }
}
