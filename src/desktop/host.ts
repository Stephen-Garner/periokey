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
  TEN_TO_FIFTEEN_DEPTHS,
  TEN_TO_FIFTEEN_STYLES,
  VERIFIABLE_KEYS,
  isProfileName,
  profilesFrom,
  validateProfile,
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
  customProfiles?: Record<string, Profile>;
  // why: set only by load_settings when an older plain-text key could not leave settings.json; never saved back.
  plaintextKeyRemaining?: true;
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

export const isShippedProfile = (name: string): boolean =>
  BASE_PROFILE_NAMES.has(name);

export const PROFILE_FIELDS = [
  "name",
  "label",
  "window_match",
  "program_match",
  "ten_to_fifteen",
  "ten_to_fifteen_keys",
  "after_each_depth",
  "bleeding",
  "undo",
  "skip",
  "prev_tooth",
  "inter_key_delay_ms",
  "bleeding_steps_back_first",
  "verified",
] as const satisfies readonly (keyof Profile)[];

function pick(
  from: Record<string, unknown>,
  names: readonly string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const name of names)
    if (Object.hasOwn(from, name) && from[name] !== undefined)
      out[name] = Array.isArray(from[name]) ? [...from[name]] : from[name];
  return out;
}

// why: a profile can come from a file a person picked, which may hold API keys or other secrets; only known profile fields are ever copied (INV-5).
export function sanitizeProfile(raw: unknown): Record<string, unknown> {
  if (!isPlainObject(raw)) return {};
  const out = pick(raw, PROFILE_FIELDS);
  if (isPlainObject(out.ten_to_fifteen_keys))
    out.ten_to_fifteen_keys = pick(
      out.ten_to_fifteen_keys,
      TEN_TO_FIFTEEN_DEPTHS,
    );
  if (isPlainObject(out.verified))
    out.verified = pick(out.verified, VERIFIABLE_KEYS);
  return out;
}

// why: an edit comes from a file a person can hand-edit; only known profile fields under a real profile name are kept, so a pasted API key or a "__proto__" entry never loads or saves (INV-5).
export function sanitizeEdits(value: unknown): ProfileEdits {
  if (!isPlainObject(value)) return {};
  return Object.fromEntries(
    Object.entries(value)
      .filter(
        (entry): entry is [string, Record<string, unknown>] =>
          isProfileName(entry[0]) && isPlainObject(entry[1]),
      )
      .map(([name, edit]) => [name, sanitizeProfile(edit) as Partial<Profile>]),
  );
}

// why: the map key names the profile; a shipped name, a bad name, or an entry that fails the rules is dropped so one broken entry cannot block startup or Save.
function customProfilesFrom(value: unknown): Record<string, Profile> {
  const out: Record<string, Profile> = {};
  if (!isPlainObject(value)) return out;
  for (const [name, raw] of Object.entries(value)) {
    if (!isProfileName(name) || isShippedProfile(name)) continue;
    try {
      out[name] = validateProfile({ ...sanitizeProfile(raw), name });
    } catch {
      // why: a hand-edited entry that breaks the rules is left out, never quoted (INV-3).
    }
  }
  return out;
}

const withCustom = (
  settings: Omit<Settings, "customProfiles">,
  custom: Record<string, Profile>,
): Settings =>
  Object.keys(custom).length > 0
    ? { ...settings, customProfiles: custom }
    : settings;

// why: keys live in the OS credential store (decision 001), never in settings.json.
export const KEY_NAMES = ["OPENAI_API_KEY", "DEEPGRAM_API_KEY"] as const;
export type KeyName = (typeof KEY_NAMES)[number];
export type Keys = Partial<Record<KeyName, string>>;
export type KeyStatus = { openai: boolean; deepgram: boolean };

const isKeyName = (name: string): boolean =>
  (KEY_NAMES as readonly string[]).includes(name);

const withoutKeyNames = (env: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(env).filter(([name]) => !isKeyName(name)));

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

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
  const settings = withCustom(
    {
      env: withoutKeyNames(textOnly(p.env)),
      mic: typeof p.mic === "string" ? p.mic : "",
      profileEdits: sanitizeEdits(p.profileEdits),
    },
    customProfilesFrom(p.customProfiles),
  );
  return (parsed as Record<string, unknown>)?.plaintextKeyRemaining === true
    ? { ...settings, plaintextKeyRemaining: true }
    : settings;
}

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
  // why: a key check holds only for the program and window it was tested in; a new target clears every inherited check (INV-6).
  const targetMoved =
    !sameValue(base.window_match, merged.window_match) ||
    !sameValue(base.program_match, merged.program_match);
  for (const field of VERIFIABLE_KEYS) {
    // why: a non-boolean value is kept so validateProfile rejects it, not silently replaced.
    if (Object.hasOwn(editVerified, field) && editVerified[field] !== undefined)
      continue;
    if (targetMoved || !sameChecked(base, merged, field))
      verified[field] = false;
  }
  return verified;
}

function withEdit(
  base: Record<string, unknown>,
  name: string,
  edits: ProfileEdits,
): Record<string, unknown> {
  const edit = (
    Object.hasOwn(edits, name) ? (edits[name] ?? {}) : {}
  ) as Record<string, unknown>;
  const merged = { ...base, ...edit, name };
  return { ...merged, verified: mergeVerified(base, edit, merged) };
}

// why: a custom profile may never take a shipped name, so a shipped profile cannot be overwritten.
const customEntries = (
  custom: Record<string, Profile> | undefined,
): [string, Record<string, unknown>][] =>
  Object.entries((custom ?? {}) as Record<string, unknown>).filter(
    (entry): entry is [string, Record<string, unknown>] =>
      isProfileName(entry[0]) &&
      !isShippedProfile(entry[0]) &&
      isPlainObject(entry[1]),
  );

export function profilesWith(
  edits: ProfileEdits,
  customProfiles?: Record<string, Profile>,
): Map<string, Profile> {
  return profilesFrom([
    ...BASE_PROFILES.map((raw) => {
      const base = raw as Record<string, unknown>;
      return withEdit(base, base.name as string, edits);
    }),
    ...customEntries(customProfiles).map(([name, base]) =>
      withEdit(base, name, edits),
    ),
  ]);
}

// why: the form keeps a custom profile's edit in profileEdits while it works; saved, the edit is folded into the custom profile itself.
export function foldCustomEdits(settings: Settings): Settings {
  const custom = settings.customProfiles;
  if (!custom) return settings;
  const names = Object.keys(settings.profileEdits).filter((name) =>
    Object.hasOwn(custom, name),
  );
  if (names.length === 0) return settings;
  const merged = profilesWith(settings.profileEdits, custom);
  const customProfiles = { ...custom };
  const profileEdits = { ...settings.profileEdits };
  for (const name of names) {
    customProfiles[name] = sanitizeProfile(merged.get(name)) as Profile;
    delete profileEdits[name];
  }
  return { ...settings, profileEdits, customProfiles };
}

// why: "custom" needs a 10 to 15 key list, so it is offered only on a profile that has one.
export function tenToFifteenChoices(profile: Profile): string[] {
  const custom =
    profile.ten_to_fifteen_keys !== undefined ||
    profile.ten_to_fifteen === "custom";
  return TEN_TO_FIFTEEN_STYLES.filter((style) => style !== "custom" || custom);
}

function shippedSafe(edits: ProfileEdits): Map<string, Profile> {
  try {
    return profilesWith(edits);
  } catch {
    return profilesWith({});
  }
}

// why: one broken custom profile is skipped; the shipped and the other custom profiles still load.
export function profilesSafe(
  edits: ProfileEdits,
  customProfiles?: Record<string, Profile>,
): Map<string, Profile> {
  try {
    return profilesWith(edits, customProfiles);
  } catch {
    const profiles = shippedSafe(edits);
    for (const [name, base] of customEntries(customProfiles)) {
      for (const tryEdits of [edits, {}]) {
        try {
          profiles.set(name, validateProfile(withEdit(base, name, tryEdits)));
          break;
        } catch {
          // why: try the saved profile without its edit, then skip it.
        }
      }
    }
    return profiles;
  }
}

// why: a deleted or broken custom profile must not leave the engine or the dropdown on a name that no longer exists.
export const activeProfile = (
  name: string,
  profiles: Map<string, Profile>,
): string => (profiles.has(name) ? name : "eaglesoft");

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
    json: JSON.stringify(
      withCustom(
        {
          env: withoutKeyNames(settings.env),
          mic: settings.mic,
          profileEdits: sanitizeEdits(settings.profileEdits),
        },
        Object.fromEntries(
          customEntries(settings.customProfiles).map(([name, raw]) => [
            name,
            { ...sanitizeProfile(raw), name } as Profile,
          ]),
        ),
      ),
    ),
  });

export const SETTINGS_UNREAD_NOTE =
  "Paused: could not read saved settings, so the mic stays off until settings load.";

export const PLAINTEXT_KEY_NOTE =
  "Paused: an older API key is still saved in plain text in settings.json, so the mic and Live mode stay off until it is moved. Open Settings for help.";

export const PLAINTEXT_KEY_WARNING =
  "An older copy of an API key is still saved in plain text in settings.json, so Live mode stays paused. Check that PerioKey can write to its settings folder and the computer's password store, then press Save or restart PerioKey. Once the key has moved, Live mode can start again.";

// why: a failed read is not a first launch; blank settings could pick the other speech service.
// why: a key still in plain text on disk blocks the mic until a later read no longer reports it (INV-5).
export async function readSettings(
  current: Settings,
  invoke: Invoke = hostInvoke,
): Promise<{ settings: Settings; block: string }> {
  try {
    const settings = await loadSettings(invoke);
    return {
      settings,
      block: settings.plaintextKeyRemaining ? PLAINTEXT_KEY_NOTE : "",
    };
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

// why: keys go out only through a native helper, which exists for Windows and macOS; Linux and unknown platforms get none, so Live stays refused there.
export function desktopInjectorFor(
  platform: string,
  invoke: Invoke = hostInvoke,
): () => Injector | null {
  return /^win|windows/i.test(platform) ||
    /^mac|macintosh|darwin/i.test(platform)
    ? () => desktopInjector(invoke)
    : () => null;
}
