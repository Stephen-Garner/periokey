import eaglesoft from "../../profiles/eaglesoft.json" with { type: "json" };
import openDental from "../../profiles/open_dental.json" with { type: "json" };
import dentrix from "../../profiles/dentrix.json" with { type: "json" };
import dentrixAscend from "../../profiles/dentrix_ascend.json" with { type: "json" };
import curveHero from "../../profiles/curve_hero.json" with { type: "json" };
import denticon from "../../profiles/denticon.json" with { type: "json" };
import softdent from "../../profiles/softdent.json" with { type: "json" };
import practiceworks from "../../profiles/practiceworks.json" with { type: "json" };
import pattersonFuse from "../../profiles/patterson_fuse.json" with { type: "json" };
import tab32 from "../../profiles/tab32.json" with { type: "json" };
import generic from "../../profiles/generic.json" with { type: "json" };
import {
  TEN_TO_FIFTEEN_STYLES,
  VERIFIABLE_KEYS,
  profilesFrom,
  type Keystroke,
  type Profile,
  type VerifiableKey,
} from "../keymap.ts";
import { readConfig, type Config } from "../config.ts";
import {
  typeReplyLog,
  typeReplyProblem,
  type FocusStatus,
  type Injector,
} from "../focus.ts";

type Tauri = {
  core: {
    invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
  };
  event: {
    listen<T>(
      name: string,
      handler: (event: { payload: T }) => void,
    ): Promise<() => void>;
    emit(name: string, payload?: unknown): Promise<void>;
  };
};

export const tauri = Reflect.get(globalThis, "__TAURI__") as Tauri;

export type ProfileEdits = Record<string, Partial<Profile>>;

export type Settings = {
  env: Record<string, string>;
  mic: string;
  profileEdits: ProfileEdits;
};

export const BASE_PROFILES: unknown[] = [
  eaglesoft,
  openDental,
  dentrix,
  dentrixAscend,
  curveHero,
  denticon,
  softdent,
  practiceworks,
  pattersonFuse,
  tab32,
  generic,
];

export const BASE_PROFILE_NAMES: ReadonlySet<string> = new Set(
  BASE_PROFILES.map((raw) => (raw as { name: string }).name),
);

// why: keys live in the OS credential store (decision 001), never in settings.json.
export const KEY_NAMES = ["OPENAI_API_KEY", "DEEPGRAM_API_KEY"] as const;
export type KeyName = (typeof KEY_NAMES)[number];
export type Keys = Partial<Record<KeyName, string>>;
export type KeyStatus = { openai: boolean; deepgram: boolean };

const isKeyName = (name: string): boolean =>
  (KEY_NAMES as readonly string[]).includes(name);

const withoutKeyNames = (env: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(env).filter(([name]) => !isKeyName(name)));

const record = (value: unknown): Record<string, never> =>
  typeof value === "object" && value !== null
    ? (value as Record<string, never>)
    : {};

// why: a hand-edited file may hold {"STT_PROVIDER": 42}; reading it must not crash startup.
const textOnly = (value: unknown): Record<string, string> =>
  Object.fromEntries(
    Object.entries(record(value) as Record<string, unknown>).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );

function parseOrEmpty(raw: string): unknown {
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

// why: a broken settings file must not stop the windows from opening; it reads as blank.
export function settingsFrom(raw: string): Settings {
  const parsed = parseOrEmpty(raw);
  const p = (typeof parsed === "object" && parsed ? parsed : {}) as Partial<
    Record<keyof Settings, unknown>
  >;
  return {
    env: withoutKeyNames(textOnly(p.env)),
    mic: typeof p.mic === "string" ? p.mic : "",
    profileEdits: record(p.profileEdits),
  };
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// why: JSON.stringify turns undefined into null inside arrays, so a dropped null value looked unchanged and kept its check.
function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length)
      return false;
    return a.every((item, i) => sameValue(item, b[i]));
  }
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every(
    (key) => Object.hasOwn(b, key) && sameValue(a[key], b[key]),
  );
}

// why: the 10 to 15 key list and stepping back before bleeding change what those keys type, so they need a new check.
const COMPANIONS: Partial<Record<VerifiableKey, string>> = {
  ten_to_fifteen: "ten_to_fifteen_keys",
  bleeding: "bleeding_steps_back_first",
};

export function sameChecked(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
  field: VerifiableKey,
): boolean {
  const companion = COMPANIONS[field];
  return (
    sameValue(a[field], b[field]) &&
    (companion === undefined || sameValue(a[companion], b[companion]))
  );
}

// why: a check holds only for the tested value; an edit that changes it is unchecked unless the edit says otherwise.
function mergeVerified(
  base: Record<string, unknown>,
  edit: Record<string, unknown>,
  merged: Record<string, unknown>,
): unknown {
  if (edit.verified !== undefined && !isPlainObject(edit.verified))
    return edit.verified;
  const editVerified = (edit.verified ?? {}) as Record<string, unknown>;
  const verified: Record<string, unknown> = {
    ...(isPlainObject(base.verified) ? base.verified : {}),
    ...editVerified,
  };
  for (const field of VERIFIABLE_KEYS) {
    // why: a non-boolean value is kept so validateProfile rejects it, not silently replaced.
    if (Object.hasOwn(editVerified, field) && editVerified[field] !== undefined)
      continue;
    if (!sameChecked(base, merged, field)) verified[field] = false;
  }
  return verified;
}

export function profilesWith(edits: ProfileEdits): Map<string, Profile> {
  return profilesFrom(
    BASE_PROFILES.map((raw) => {
      const base = raw as Record<string, unknown>;
      const name = base.name as string;
      const edit = (edits[name] ?? {}) as Record<string, unknown>;
      const merged = { ...base, ...edit, name };
      return { ...merged, verified: mergeVerified(base, edit, merged) };
    }),
  );
}

// why: "custom" needs a 10 to 15 key list, so it is offered only on a profile that has one.
export function tenToFifteenChoices(profile: Profile): string[] {
  const custom =
    profile.ten_to_fifteen_keys !== undefined ||
    profile.ten_to_fifteen === "custom";
  return TEN_TO_FIFTEEN_STYLES.filter((style) => style !== "custom" || custom);
}

export function profilesSafe(edits: ProfileEdits): Map<string, Profile> {
  try {
    return profilesWith(edits);
  } catch {
    return profilesWith({});
  }
}

// why: people paste "Bearer sk-..." or stray spaces; a key is only these characters.
export function cleanKey(typed: string): string | null {
  const key = typed.trim().replace(/^bearer\s+/i, "");
  return /^[A-Za-z0-9_.-]+$/.test(key) ? key : null;
}

export const configOf = (settings: Settings, keys: Keys = {}): Config =>
  readConfig({ ...withoutKeyNames(settings.env), ...keys });

export type Invoke = Tauri["core"]["invoke"];
const hostInvoke: Invoke = (command, args) => tauri.core.invoke(command, args);

export const loadSettings = async (
  invoke: Invoke = hostInvoke,
): Promise<Settings> => settingsFrom(await invoke<string>("load_settings"));

export const saveSettings = (
  settings: Settings,
  invoke: Invoke = hostInvoke,
): Promise<void> =>
  invoke("save_settings", {
    json: JSON.stringify({ ...settings, env: withoutKeyNames(settings.env) }),
  });

export const SETTINGS_UNREAD_NOTE =
  "Paused: could not read saved settings, so the mic stays off until settings load.";

// why: a failed read is not a first launch; blank settings could pick the other speech service.
export async function readSettings(
  current: Settings,
  invoke: Invoke = hostInvoke,
): Promise<{ settings: Settings; block: string }> {
  try {
    return { settings: await loadSettings(invoke), block: "" };
  } catch {
    return { settings: current, block: SETTINGS_UNREAD_NOTE };
  }
}

// why: Rust hands raw keys only to the pill window; any other window gets an error.
export async function loadKeys(invoke: Invoke = hostInvoke): Promise<Keys> {
  const reply = textOnly(await invoke<unknown>("read_api_keys"));
  return Object.fromEntries(
    Object.entries(reply).filter(([name]) => isKeyName(name)),
  ) as Keys;
}

// why: Settings learns only saved or unset, so a key value can never reach its page.
export async function loadKeyStatus(
  invoke: Invoke = hostInvoke,
): Promise<KeyStatus> {
  const reply = record(await invoke<unknown>("api_key_status")) as Record<
    string,
    unknown
  >;
  return { openai: reply.openai === true, deepgram: reply.deepgram === true };
}

export const saveKey = (
  name: KeyName,
  value: string,
  invoke: Invoke = hostInvoke,
): Promise<void> => invoke("set_api_key", { name, value });

export const clearKeys = (invoke: Invoke = hostInvoke): Promise<void> =>
  invoke("clear_api_keys");

export function focusFrom(reply: string): FocusStatus {
  if (reply === "MATCH") return "match";
  if (reply === "MISMATCH") return "mismatch";
  return "empty";
}

// why: each phrase gets a number; Stop tells Rust to drop every phrase up to the newest one.
export function desktopInjector(invoke: Invoke = hostInvoke): Injector {
  let token = 0;
  return {
    name: "desktop",
    async type(
      keys: Keystroke[],
      delayMs: number,
      windowMatch = "",
      programMatch = "",
    ) {
      token += 1;
      const reply = await invoke<string>("send_keys", {
        keys,
        delayMs,
        windowMatch,
        programMatch,
        token,
      });
      const line = typeReplyLog(reply, keys.length);
      if (line) console.warn(line);
      const problem = typeReplyProblem(reply, keys.length);
      if (problem) throw new Error(problem);
    },
    focusCheck: async (windowMatch, programMatch = "") =>
      focusFrom(
        await invoke<string>("focus_check", { windowMatch, programMatch }),
      ),
    stop() {
      void invoke("stop_typing", { upTo: token }).catch(() => {});
    },
    watchHotkey: () => false,
    showStatus: () => {},
    close: () => {},
  };
}

// why: keys go out only through the Windows helper; macOS reports "MacIntel" or "darwin" (which holds "win"), so Live stays refused there.
export function desktopInjectorFor(
  platform: string,
  invoke: Invoke = hostInvoke,
): () => Injector | null {
  return /^win|windows/i.test(platform)
    ? () => desktopInjector(invoke)
    : () => null;
}
