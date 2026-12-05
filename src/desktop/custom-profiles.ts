import {
  VERIFIABLE_KEYS,
  isProfileName,
  validateProfile,
  type Profile,
  type VerifiedMap,
} from "../keymap.ts";
import {
  BASE_PROFILES,
  BASE_PROFILE_NAMES,
  PROFILE_FIELDS,
  isShippedProfile,
  profilesSafe,
  profilesWith,
  sanitizeProfile,
  type Settings,
} from "./host.ts";

export { sanitizeProfile } from "./host.ts";

export const IMPORT_MAX_BYTES = 65536;
export const LABEL_MAX = 80;

export const PATIENT_TITLE_ERROR =
  'That window title looks like it names a patient. Use only the part every exam window shares, such as "Perio Exam", never a patient\'s name or chart number.';

const PATIENT_TITLE_PATTERNS: readonly RegExp[] = [
  // why: "New Perio Exam for - Jane Doe", "Chart for: John Smith".
  /\bfor\s*[-:\u2013\u2014]\s*\p{L}/iu,
  // why: chart numbers like "(12345)", "(P-4821)", "(#456)".
  /\(\s*(?:#\s*\d+|[a-z]{1,3}\s*-\s*\d{2,}|\d{3,})\s*\)/iu,
  // why: "Smith, Jane" after a dash, the way dental software shows the open patient.
  /[-:\u2013\u2014]\s*\p{Lu}[\p{L}'\u2019-]+,\s*\p{Lu}[\p{L}'\u2019-]+/u,
];

// why: window_match is saved, exported, and emailed between offices, so a title copied from an open chart must never hold a patient's name or chart number (INV-3).
export function looksLikePatientWindowTitle(title: string): boolean {
  return PATIENT_TITLE_PATTERNS.some((pattern) => pattern.test(title));
}

const hasPatientTitle = (profile: Record<string, unknown>): boolean =>
  typeof profile.window_match === "string" &&
  looksLikePatientWindowTitle(profile.window_match);

// why: a new, copied, imported, or exported profile has never been checked in this office's dental software (INV-6).
export function unverifiedMap(): Required<VerifiedMap> {
  return Object.fromEntries(
    VERIFIABLE_KEYS.map((field) => [field, false]),
  ) as Required<VerifiedMap>;
}

// why: a name becomes an object key and a file name, so it is kept to the profile name rules and never repeats one in use.
export function slugifyProfileName(
  label: string,
  taken: Iterable<string> = [],
): string {
  const used = new Set([...taken, ...BASE_PROFILE_NAMES]);
  let stem = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!/^[a-z]/.test(stem)) stem = stem ? `custom_${stem}` : "custom";
  stem = stem.slice(0, 56).replace(/_+$/, "");
  const free = (name: string): boolean =>
    isProfileName(name) && !used.has(name);
  if (free(stem)) return stem;
  for (let n = 2; ; n += 1) {
    const name = `${stem}_${n}`;
    if (free(name)) return name;
  }
}

const customNames = (settings: Settings): string[] =>
  Object.keys(settings.customProfiles ?? {});

const cleanLabel = (label: string): string | null => {
  const text = label.trim();
  return text && text.length <= LABEL_MAX ? text : null;
};

const LABEL_PROBLEM = `Type a profile name, up to ${LABEL_MAX} characters.`;

function addCustom(settings: Settings, raw: Record<string, unknown>): Settings {
  const profile = validateProfile({
    ...sanitizeProfile(raw),
    verified: unverifiedMap(),
  });
  return {
    ...settings,
    env: { ...settings.env, PMS_PROFILE: profile.name },
    customProfiles: {
      ...settings.customProfiles,
      [profile.name]: profile,
    },
  };
}

const GENERIC = BASE_PROFILES.find(
  (raw) => (raw as { name: string }).name === "generic",
) as Record<string, unknown>;

export function createCustomProfile(
  settings: Settings,
  label: string,
): Settings | string {
  const text = cleanLabel(label);
  if (!text) return LABEL_PROBLEM;
  return addCustom(settings, {
    ...GENERIC,
    name: slugifyProfileName(text, customNames(settings)),
    label: text,
  });
}

// why: a copy starts from what the profile is now, saved edits included, and its checks start over.
export function duplicateProfile(
  settings: Settings,
  sourceName: string,
  newLabel?: string,
): Settings | string {
  const source = profilesSafe(
    settings.profileEdits,
    settings.customProfiles,
  ).get(sourceName);
  if (!source) return "That profile no longer exists.";
  // why: a long label still fits once " copy" is added.
  const text = cleanLabel(
    newLabel ??
      `${source.label.slice(0, LABEL_MAX - " copy".length).trimEnd()} copy`,
  );
  if (!text) return LABEL_PROBLEM;
  return addCustom(settings, {
    ...source,
    name: slugifyProfileName(text, customNames(settings)),
    label: text,
  });
}

export function deleteCustomProfile(
  settings: Settings,
  name: string,
): Settings | string {
  if (isShippedProfile(name))
    return "A profile that ships with PerioKey cannot be deleted.";
  const custom = settings.customProfiles ?? {};
  if (!Object.hasOwn(custom, name)) return "That profile no longer exists.";
  const customProfiles = Object.fromEntries(
    Object.entries(custom).filter(([key]) => key !== name),
  );
  const profileEdits = Object.fromEntries(
    Object.entries(settings.profileEdits).filter(([key]) => key !== name),
  );
  const env =
    settings.env.PMS_PROFILE === name
      ? { ...settings.env, PMS_PROFILE: "eaglesoft" }
      : settings.env;
  const next: Settings = { env, mic: settings.mic, profileEdits };
  return Object.keys(customProfiles).length > 0
    ? { ...next, customProfiles }
    : next;
}

// why: an exported file may be emailed to another office, so it holds only profile fields and no checks (INV-5, INV-6).
// why: throws PATIENT_TITLE_ERROR instead of writing a file that names a patient (INV-3).
export function exportProfileJson(profile: Profile): string {
  if (hasPatientTitle(profile)) throw new Error(PATIENT_TITLE_ERROR);
  const clean = validateProfile({
    ...sanitizeProfile(profile),
    verified: unverifiedMap(),
  });
  return `${JSON.stringify(clean, null, 2)}\n`;
}

const IMPORT_FAILED =
  "That file is not a PerioKey profile, so nothing was imported.";

// why: the error names only fields from the allowlist, never a value from the file, which may be a .env with keys (INV-3, INV-5).
function badFields(candidate: Record<string, unknown>): string[] {
  const good = profilesWith({}).get("generic") as Record<string, unknown>;
  const pairs: Record<string, string[]> = {
    ten_to_fifteen: ["ten_to_fifteen", "ten_to_fifteen_keys"],
    ten_to_fifteen_keys: ["ten_to_fifteen", "ten_to_fifteen_keys"],
  };
  return PROFILE_FIELDS.filter((field) => {
    if (field === "name" || field === "verified") return false;
    const swap: Record<string, unknown> = { ...good };
    for (const name of pairs[field] ?? [field]) swap[name] = candidate[name];
    try {
      validateProfile(swap);
      return false;
    } catch {
      return true;
    }
  });
}

export function importProfileJson(
  settings: Settings,
  rawText: string,
): Settings | string {
  if (new TextEncoder().encode(rawText).length > IMPORT_MAX_BYTES)
    return `That file is larger than ${IMPORT_MAX_BYTES / 1024} KB, so nothing was imported.`;
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return IMPORT_FAILED;
  }
  const clean = sanitizeProfile(parsed);
  if (Object.keys(clean).length === 0) return IMPORT_FAILED;
  const wanted =
    typeof clean.name === "string"
      ? clean.name
      : typeof clean.label === "string"
        ? clean.label
        : "imported";
  const candidate: Record<string, unknown> = {
    ...clean,
    name: slugifyProfileName(wanted, customNames(settings)),
    verified: unverifiedMap(),
  };
  const bad = badFields(candidate);
  if (
    !bad.includes("label") &&
    typeof candidate.label === "string" &&
    !cleanLabel(candidate.label)
  )
    bad.unshift("label");
  if (bad.length > 0) return `${IMPORT_FAILED} Check: ${bad.join(", ")}.`;
  if (hasPatientTitle(candidate))
    return `${IMPORT_FAILED} ${PATIENT_TITLE_ERROR}`;
  try {
    return addCustom(settings, candidate);
  } catch {
    return IMPORT_FAILED;
  }
}
