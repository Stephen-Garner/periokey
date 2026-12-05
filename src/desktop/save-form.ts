import { updateBaaAckEnv } from "../config.ts";
import { normalizeHotkey, parseHotkeyMode } from "../hotkey.ts";
import { VERIFIABLE_KEYS, type Profile } from "../keymap.ts";
import {
  cleanKey,
  foldCustomEdits,
  isShippedProfile,
  loadKeyStatus,
  profilesSafe,
  profilesWith,
  sameChecked,
  saveKey,
  saveSettings,
  type Invoke,
  type KeyName,
  type KeyStatus,
  type ProfileEdits,
  type Settings,
} from "./host.ts";
import { createLatestRunner } from "./mic-sync.ts";
import {
  PATIENT_TITLE_ERROR,
  looksLikePatientWindowTitle,
} from "./custom-profiles.ts";

export type Field = { value: string; placeholder: string };
export type FieldId =
  "provider" | "openaiKey" | "deepgramKey" | "hotkey" | "profile" | "mic";
export type SettingsForm = {
  field(id: FieldId): Field;
  keyFields(): { value: string; dataset: { key?: string } }[];
  // why: the HIPAA BAA checkbox speaks for the chosen service only (INV-7).
  baaAck?: () => boolean;
  hotkeyMode?: () => string;
};

export const BAD_HOTKEY =
  "That hotkey cannot be used. Pick an F-key (F1 to F24), Pause, Scroll Lock, Insert, a media key, or a letter or number with Ctrl, Alt, or Shift.";

export type MicInput = { deviceId: string; label: string };
export type MicOption = { value: string; label: string };

// why: a saved USB mic that is unplugged right now stays a choice, so Save never quietly swaps it for the system default.
export function micOptions(
  inputs: MicInput[],
  savedMic: string,
): { options: MicOption[]; unplugged: boolean } {
  const options: MicOption[] = [
    { value: "", label: "System default" },
    ...inputs.map((d, i) => ({
      value: d.deviceId,
      label: d.label || `Microphone ${i + 1}`,
    })),
  ];
  if (!savedMic || inputs.some((d) => d.deviceId === savedMic))
    return { options, unplugged: false };
  // why: before the mic is allowed once, every id is hidden, so an absent id does not prove the mic is unplugged.
  const idsKnown = inputs.every((d) => d.deviceId !== "");
  options.push({
    value: savedMic,
    label: idsKnown ? "Saved microphone (unplugged)" : "Saved microphone",
  });
  return { options, unplugged: idsKnown };
}

export const MIC_UNPLUGGED_HINT =
  "The saved microphone is unplugged. Plug it back in, or pick another one and press save.";

export type MicView = { options: MicOption[]; value: string; hint: string };

// why: null inputs means the list has not loaded yet; the saved mic is still the choice, so Save before the list arrives keeps it.
export function micView(inputs: MicInput[] | null, savedMic: string): MicView {
  if (!inputs)
    return {
      options: [
        { value: "", label: "System default" },
        ...(savedMic ? [{ value: savedMic, label: "Saved microphone" }] : []),
      ],
      value: savedMic,
      hint: "",
    };
  const { options, unplugged } = micOptions(inputs, savedMic);
  return {
    options,
    value: savedMic,
    hint: unplugged ? MIC_UNPLUGGED_HINT : "",
  };
}

// why: shows the saved mic at once, then the real list; refreshes that overlap (devicechange, focus, Save) show only the newest list.
export function createMicList(deps: {
  read(): Promise<MicInput[]>;
  savedMic(): string;
  show(view: MicView): void;
}): (() => Promise<void>) & { reload(): Promise<void> } {
  const seed = (): void => deps.show(micView(null, deps.savedMic()));
  seed();
  const refresh = createLatestRunner(deps.read, (inputs) =>
    deps.show(micView(inputs, deps.savedMic())),
  );
  // why: after settings reload, show the recovered saved mic at once, so a Save before the list loads keeps it instead of saving "".
  return Object.assign(refresh, {
    reload: (): Promise<void> => {
      seed();
      return refresh();
    },
  });
}

export const UNKNOWN_KEYS: KeyStatus = { openai: false, deepgram: false };

type KeyFieldId = "openaiKey" | "deepgramKey";

export function showKeyStatus(
  form: SettingsForm,
  saved: KeyStatus,
  keep: KeyFieldId[] = [],
): void {
  for (const [id, isSaved] of [
    ["openaiKey", saved.openai],
    ["deepgramKey", saved.deepgram],
  ] as const) {
    const field = form.field(id);
    if (!keep.includes(id)) field.value = "";
    field.placeholder = isSaved ? "saved (hidden)" : "not set";
  }
}

export function formEdits(form: SettingsForm): Partial<Profile> {
  const out: Record<string, string | number> = {};
  for (const field of form.keyFields()) {
    const name = field.dataset.key ?? "";
    if (field.value.trim() === "") continue;
    out[name] =
      name === "inter_key_delay_ms" ? Number(field.value) : field.value.trim();
  }
  return out as Partial<Profile>;
}

const TARGET_KEYS: readonly string[] = ["window_match", "program_match"];

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const passes = (
  candidate: ProfileEdits,
  custom: Record<string, Profile> | undefined,
): boolean => {
  try {
    profilesWith(candidate, custom);
    return true;
  } catch {
    return false;
  }
};

// why: Save keeps saved values the form cannot show; a check stays only if the saved value it covers, with its companion fields, is unchanged.
// why: a hidden value the form cannot fix is dropped when invalid, so Save falls back to the shipped default instead of failing forever.
export function keptFromEdit(
  profile: string,
  previous: Partial<Profile> | undefined,
  fresh: Partial<Profile>,
  onForm: Set<string>,
  custom?: Record<string, Profile>,
): Partial<Profile> {
  const old: Record<string, unknown> = isPlainObject(previous) ? previous : {};
  const hidden = Object.entries(old).filter(
    ([name]) => name !== "verified" && !onForm.has(name),
  );
  const kept: Record<string, unknown> = passes(
    { [profile]: { ...Object.fromEntries(hidden), ...fresh } },
    custom,
  )
    ? Object.fromEntries(hidden)
    : Object.fromEntries(
        hidden.filter(([name, value]) =>
          passes({ [profile]: { ...fresh, [name]: value } }, custom),
        ),
      );
  // why: compare against the shipped or saved custom profile, not the fallback Settings shows when the saved edit is invalid.
  const base = profilesSafe({}, custom).get(profile) as
    Record<string, unknown> | undefined;
  // why: a custom profile keeps its checks in itself, not in an edit, so a target change must clear those too.
  const isCustom =
    !!custom && Object.hasOwn(custom, profile) && !isShippedProfile(profile);
  // why: a blank target on a custom profile means "type anywhere", not "keep the old target", so it is saved empty and its checks go (INV-4, INV-6).
  if (isCustom)
    for (const field of TARGET_KEYS)
      if (onForm.has(field) && !Object.hasOwn(fresh, field)) kept[field] = "";
  const before = { ...base, ...old };
  // why: a saved edit that already moved a key or target leaves the profile's own check for it unproven (INV-6).
  const editMovedTarget =
    !sameChecked(base ?? {}, before, "program_match") ||
    !sameChecked(base ?? {}, before, "window_match");
  const ownChecks =
    isCustom && base && isPlainObject(base.verified)
      ? Object.fromEntries(
          VERIFIABLE_KEYS.filter(
            (field) =>
              Object.hasOwn(base.verified as object, field) &&
              sameChecked(base, before, field),
          ).map((field) => [
            field,
            editMovedTarget && !TARGET_KEYS.includes(field)
              ? false
              : (base.verified as Record<string, unknown>)[field],
          ]),
        )
      : {};
  // why: a hand-edited "verified": null or [] reads as no checks, so Save can still repair the file.
  const verified = isPlainObject(old.verified)
    ? { ...ownChecks, ...old.verified }
    : isCustom
      ? ownChecks
      : old.verified;
  if (!isPlainObject(verified) || !base) return kept as Partial<Profile>;
  const after = { ...base, ...kept, ...fresh };
  // why: a key check says the key typed right into one program and window; a new target needs every key tested again.
  const targetMoved =
    !sameChecked(before, after, "program_match") ||
    !sameChecked(before, after, "window_match");
  kept.verified = Object.fromEntries(
    VERIFIABLE_KEYS.filter(
      (field) =>
        typeof verified[field] === "boolean" &&
        sameChecked(before, after, field),
    ).map((field) => [
      field,
      targetMoved && !TARGET_KEYS.includes(field) ? false : verified[field],
    ]),
  );
  return kept as Partial<Profile>;
}

export const onFormFields = (form: SettingsForm): Set<string> =>
  new Set(form.keyFields().map((field) => field.dataset.key ?? ""));

export type SaveDeps = {
  form: SettingsForm;
  settings: Settings;
  keysSaved(saved: KeyStatus): void;
  refill(settings: Settings): void;
  announce(): Promise<void>;
  invoke?: Invoke;
};

export async function saveForm(deps: SaveDeps): Promise<string> {
  const { form, settings, invoke } = deps;
  const env = { ...settings.env };
  env.STT_PROVIDER = form.field("provider").value;
  if (
    form.baaAck &&
    (env.STT_PROVIDER === "deepgram" || env.STT_PROVIDER === "openai")
  )
    env.PERIOKEY_BAA_ACK = updateBaaAckEnv(
      env.PERIOKEY_BAA_ACK,
      env.STT_PROVIDER,
      form.baaAck(),
    );
  const typedKeys: [KeyFieldId, KeyName, string][] = [];
  for (const [id, name] of [
    ["openaiKey", "OPENAI_API_KEY"],
    ["deepgramKey", "DEEPGRAM_API_KEY"],
  ] as const) {
    const typed = form.field(id).value.trim();
    if (!typed) continue;
    const key = cleanKey(typed);
    if (!key)
      return "That key has spaces or symbols a key cannot have. Paste it again.";
    typedKeys.push([id, name, key]);
  }
  const hotkey = normalizeHotkey(form.field("hotkey").value.trim() || "F9");
  if (!hotkey) return BAD_HOTKEY;
  env.PERIOKEY_HOTKEY = hotkey;
  if (form.hotkeyMode)
    env.PERIOKEY_HOTKEY_MODE = parseHotkeyMode(form.hotkeyMode());
  const profile = form.field("profile").value;
  env.PMS_PROFILE = profile;
  const fresh = formEdits(form);
  const edited: Settings = {
    env,
    mic: form.field("mic").value,
    profileEdits: {
      ...settings.profileEdits,
      [profile]: {
        ...fresh,
        ...keptFromEdit(
          profile,
          settings.profileEdits[profile],
          fresh,
          onFormFields(form),
          settings.customProfiles,
        ),
      },
    },
    ...(settings.customProfiles
      ? { customProfiles: settings.customProfiles }
      : {}),
  };
  let next: Settings;
  try {
    const saved = profilesWith(edited.profileEdits, edited.customProfiles);
    // why: checked before any key or setting is written, so a title copied from an open chart is never saved (INV-3).
    if (looksLikePatientWindowTitle(saved.get(profile)?.window_match ?? ""))
      return PATIENT_TITLE_ERROR;
    next = foldCustomEdits(edited);
  } catch (error) {
    return error instanceof Error ? error.message : "";
  }
  let keysDone = 0;
  try {
    for (const [, name, key] of typedKeys) {
      await saveKey(name, key, invoke);
      keysDone += 1;
    }
  } catch {
    const note =
      "Could not save the key in the computer's password store. Try again.";
    if (!keysDone) return note;
    // why: an earlier key did save, so the pill must hear of it; only the failed key stays typed for the retry.
    const saved = await loadKeyStatus(invoke).catch(() => UNKNOWN_KEYS);
    deps.keysSaved(saved);
    showKeyStatus(
      form,
      saved,
      typedKeys.slice(keysDone).map(([id]) => id),
    );
    await deps.announce();
    return `Saved ${typedKeys
      .slice(0, keysDone)
      .map(([, name]) => name)
      .join(
        ", ",
      )}, but could not save ${typedKeys[keysDone]?.[1]} or the other settings. Try again.`;
  }
  try {
    await saveSettings(next, invoke);
  } catch {
    if (!typedKeys.length) return "Could not save the settings. Try again.";
    // why: refill would put the old settings back over the user's unsaved choices, so only key fields change.
    const saved = await loadKeyStatus(invoke).catch(() => UNKNOWN_KEYS);
    deps.keysSaved(saved);
    showKeyStatus(form, saved);
    await deps.announce();
    return "Keys saved, but the other settings could not be saved. Try again.";
  }
  deps.keysSaved(await loadKeyStatus(invoke).catch(() => UNKNOWN_KEYS));
  deps.refill(next);
  await deps.announce();
  return "Saved.";
}
