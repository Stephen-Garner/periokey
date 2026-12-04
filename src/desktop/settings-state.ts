import { settingsFrom, type Settings } from "./host.ts";

export const SETTINGS_READ_ERROR =
  "Could not read the saved settings, so nothing is saved until they load. Try again.";
export const SETTINGS_RELOADED =
  "Saved settings loaded again. Check them, then press Save.";
export const SETTINGS_BUSY =
  "Still saving the last change. Try again in a moment.";

export type SettingsState = {
  current(): Settings;
  unread(): boolean;
  // why: blank defaults from a failed read must never be written over the real file; read again first.
  beforeWrite(): Promise<{ settings: Settings; reloaded: boolean } | null>;
  set(next: Settings): void;
  busy(): boolean;
  // why: a write in flight may still reload or change the settings; a second write now would use stale ones.
  exclusive(work: () => Promise<string>): Promise<string>;
};

export async function createSettingsState(
  load: () => Promise<Settings>,
): Promise<SettingsState> {
  let settings = settingsFrom("");
  let unread = true;
  let busy = false;
  const read = async (): Promise<boolean> => {
    try {
      settings = await load();
      unread = false;
    } catch {
      // why: the error stays visible through unread(); the caller shows SETTINGS_READ_ERROR.
    }
    return !unread;
  };
  await read();
  return {
    current: () => settings,
    unread: () => unread,
    async beforeWrite() {
      if (!unread) return { settings, reloaded: false };
      return (await read()) ? { settings, reloaded: true } : null;
    },
    set(next) {
      settings = next;
      unread = false;
    },
    busy: () => busy,
    async exclusive(work) {
      if (busy) return SETTINGS_BUSY;
      busy = true;
      try {
        return await work();
      } finally {
        busy = false;
      }
    },
  };
}

// why: a mode switch changes one setting; everything else comes from the file as it is now.
export async function saveMode(
  state: SettingsState,
  mode: string,
  save: (settings: Settings) => Promise<void>,
): Promise<string> {
  const base = await state.beforeWrite();
  if (!base) return SETTINGS_READ_ERROR;
  const next = {
    ...base.settings,
    env: { ...base.settings.env, PERIOKEY_MODE: mode },
  };
  try {
    await save(next);
  } catch {
    return "Could not save the mode. Try again.";
  }
  state.set(next);
  return "";
}
