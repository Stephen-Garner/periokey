import type { Action } from "./parser.ts";

export type Modifier = "ctrl" | "alt" | "shift";
export type Keystroke = { key: string; mods: Modifier[] };

export const TEN_TO_FIFTEEN_STYLES = [
  "two_digits",
  "ctrl_digit",
  "slash_then_digit",
  "minus_then_digit",
  "alt_equals_digit",
  "shift_one_digit",
  "plus_then_digit",
  "shift_digit",
  "alt_digit",
  "custom",
  "not_set",
] as const;
export type TenToFifteenStyle = (typeof TEN_TO_FIFTEEN_STYLES)[number];

export const SEPARATORS = ["none", "tab", "enter", "space"] as const;
export type Separator = (typeof SEPARATORS)[number];

export const NAMED_KEYS = [
  "backspace",
  "delete",
  "left",
  "right",
  "up",
  "down",
  "tab",
  "enter",
  "space",
  "f1",
  "f2",
  "f3",
  "f4",
  "f5",
  "f6",
  "f7",
  "f8",
  "f9",
  "f10",
  "f11",
  "f12",
] as const;

export const MODIFIERS = ["ctrl", "alt", "shift"] as const;

export const TEN_TO_FIFTEEN_DEPTHS = [
  "10",
  "11",
  "12",
  "13",
  "14",
  "15",
] as const;
export type TenToFifteenDepth = (typeof TEN_TO_FIFTEEN_DEPTHS)[number];

export const VERIFIABLE_KEYS = [
  "window_match",
  "program_match",
  "ten_to_fifteen",
  "after_each_depth",
  "bleeding",
  "undo",
  "skip",
  "prev_tooth",
] as const;
export type VerifiableKey = (typeof VERIFIABLE_KEYS)[number];
export type VerifiedMap = Partial<Record<VerifiableKey, boolean>>;

export type Profile = {
  name: string;
  label: string;
  window_match: string;
  program_match?: string;
  ten_to_fifteen: TenToFifteenStyle;
  ten_to_fifteen_keys?: Partial<Record<TenToFifteenDepth, string | string[]>>;
  after_each_depth: Separator;
  bleeding: string;
  undo: string;
  skip: string;
  prev_tooth?: string;
  inter_key_delay_ms: number;
  bleeding_steps_back_first: boolean;
  verified?: VerifiedMap;
};

// why: profile names become object keys, so built-in JS property names are refused.
const RESERVED_PROFILE_NAMES = new Set([
  "constructor",
  "prototype",
  "toString",
  "valueOf",
  "__proto__",
]);

export function isProfileName(name: unknown): name is string {
  return (
    typeof name === "string" &&
    /^[a-z][a-z0-9_]{0,63}$/.test(name) &&
    !RESERVED_PROFILE_NAMES.has(name)
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasControlChar(text: string): boolean {
  return [...text].some((ch) => {
    const code = ch.charCodeAt(0);
    return code <= 0x1f || code === 0x7f;
  });
}

function parseBaseKey(base: string): string | null {
  const lower = base.toLowerCase();
  if ((NAMED_KEYS as readonly string[]).includes(lower)) return lower;
  if (base.length === 1 && !hasControlChar(base)) return base;
  return null;
}

export function parseKeySpec(spec: string): Keystroke | null {
  if (typeof spec !== "string" || spec.length === 0) return null;
  const mods: Modifier[] = [];
  let rest = spec;
  for (;;) {
    const plus = rest.indexOf("+");
    if (plus <= 0 || plus === rest.length - 1) break;
    const mod = rest.slice(0, plus).toLowerCase();
    if (!(MODIFIERS as readonly string[]).includes(mod)) break;
    if (mods.includes(mod as Modifier)) return null;
    mods.push(mod as Modifier);
    rest = rest.slice(plus + 1);
  }
  const base = parseBaseKey(rest);
  return base === null ? null : { key: base, mods };
}

export function parseProgramMatch(programMatch?: string): string[] {
  if (typeof programMatch !== "string") return [];
  return programMatch
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function isKeySpecList(value: unknown): boolean {
  if (typeof value === "string") return parseKeySpec(value) !== null;
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((v) => typeof v === "string" && parseKeySpec(v) !== null)
  );
}

function tenToFifteenKeyProblems(p: Record<string, unknown>): string[] {
  const map = p.ten_to_fifteen_keys;
  if (map === undefined) {
    return p.ten_to_fifteen === "custom"
      ? ["ten_to_fifteen_keys must set 10 to 15 when ten_to_fifteen is custom"]
      : [];
  }
  if (!isPlainObject(map))
    return ["ten_to_fifteen_keys must be an object with keys 10 to 15"];
  const problems: string[] = [];
  for (const [depth, value] of Object.entries(map)) {
    if (!(TEN_TO_FIFTEEN_DEPTHS as readonly string[]).includes(depth))
      problems.push(`ten_to_fifteen_keys has unknown depth ${depth}`);
    else if (!isKeySpecList(value))
      problems.push(
        `ten_to_fifteen_keys.${depth} must be a key or a list of keys`,
      );
  }
  if (p.ten_to_fifteen === "custom") {
    const missing = TEN_TO_FIFTEEN_DEPTHS.filter((d) => !(d in map));
    if (missing.length > 0)
      problems.push(`ten_to_fifteen_keys is missing ${missing.join(", ")}`);
  }
  return problems;
}

function programMatchProblems(value: unknown): string[] {
  if (value === undefined) return [];
  if (typeof value !== "string") return ["program_match must be text"];
  if (hasControlChar(value))
    return ["program_match entries must be file names, not paths"];
  if (value.trim().length === 0) return [];
  const entries = parseProgramMatch(value);
  if (entries.length === 0)
    return ["program_match must list at least one program file name"];
  if (entries.some((e) => /[\\/]/.test(e) || hasControlChar(e)))
    return ["program_match entries must be file names, not paths"];
  return [];
}

function verifiedProblems(value: unknown): string[] {
  if (value === undefined) return [];
  if (!isPlainObject(value))
    return ["verified must be an object of true or false flags"];
  const problems: string[] = [];
  for (const [field, flag] of Object.entries(value)) {
    if (!(VERIFIABLE_KEYS as readonly string[]).includes(field))
      problems.push(`verified has unknown key ${field}`);
    else if (typeof flag !== "boolean")
      problems.push(`verified.${field} must be true or false`);
  }
  return problems;
}

export function validateProfile(raw: unknown): Profile {
  if (typeof raw !== "object" || raw === null)
    throw new Error("profile must be a JSON object");
  const p = raw as Record<string, unknown>;
  const problems: string[] = [];
  if (!isProfileName(p.name))
    problems.push(
      "name must start with a lowercase letter, use only lowercase letters, digits, and _, be at most 64 characters, and not be a reserved word",
    );
  if (typeof p.label !== "string" || p.label.trim().length === 0)
    problems.push("label must be non-empty text");
  if (typeof p.window_match !== "string")
    problems.push("window_match must be text");
  else if (hasControlChar(p.window_match))
    problems.push("window_match must not hold control characters");
  // why: a blank-looking match would match any window, so it must be truly empty or real text (INV-4).
  else if (p.window_match.length > 0 && p.window_match.trim().length === 0)
    problems.push("window_match must be empty or hold visible text");
  problems.push(...programMatchProblems(p.program_match));
  if (
    !(TEN_TO_FIFTEEN_STYLES as readonly unknown[]).includes(p.ten_to_fifteen)
  ) {
    problems.push(
      `ten_to_fifteen must be one of ${TEN_TO_FIFTEEN_STYLES.join(", ")}`,
    );
  }
  if (!(SEPARATORS as readonly unknown[]).includes(p.after_each_depth)) {
    problems.push(`after_each_depth must be one of ${SEPARATORS.join(", ")}`);
  }
  problems.push(...tenToFifteenKeyProblems(p));
  for (const field of ["bleeding", "undo", "skip", "prev_tooth"]) {
    // why: profiles made before prev_tooth existed stay valid; the key is just not set.
    if (field === "prev_tooth" && p[field] === undefined) continue;
    const spec = p[field];
    if (typeof spec !== "string" || parseKeySpec(spec) === null)
      problems.push(
        `${field} must be one character or one of ${NAMED_KEYS.join(", ")}, with optional ctrl+, alt+, or shift+`,
      );
  }
  const delay = p.inter_key_delay_ms;
  if (
    typeof delay !== "number" ||
    !Number.isInteger(delay) ||
    delay < 0 ||
    delay > 1000
  ) {
    problems.push("inter_key_delay_ms must be a whole number from 0 to 1000");
  }
  if (typeof p.bleeding_steps_back_first !== "boolean")
    problems.push("bleeding_steps_back_first must be true or false");
  problems.push(...verifiedProblems(p.verified));
  if (problems.length > 0)
    throw new Error(`bad profile ${String(p.name)}: ${problems.join("; ")}`);
  return p as Profile;
}

export function profilesFrom(raws: unknown[]): Map<string, Profile> {
  const profiles = new Map<string, Profile>();
  for (const raw of raws) {
    const profile = validateProfile(raw);
    profiles.set(profile.name, profile);
  }
  return profiles;
}

function key(name: string, mods: Modifier[] = []): Keystroke {
  return { key: name, mods };
}

function specKeys(value: string | string[] | undefined): Keystroke[] | null {
  if (value === undefined) return null;
  const keys: Keystroke[] = [];
  for (const spec of typeof value === "string" ? [value] : value) {
    const stroke = parseKeySpec(spec);
    if (stroke === null) return null;
    keys.push(stroke);
  }
  return keys.length > 0 ? keys : null;
}

function specKey(spec: string): Keystroke[] | null {
  const stroke = parseKeySpec(spec);
  return stroke === null ? null : [stroke];
}

function encodeDepth(value: number, profile: Profile): Keystroke[] | null {
  if (!Number.isInteger(value) || value < 1 || value > 15) return null;
  if (value < 10) return [key(String(value))];
  const digit = String(value - 10);
  switch (profile.ten_to_fifteen) {
    case "two_digits":
      return [key("1"), key(digit)];
    case "ctrl_digit":
      return [key(digit, ["ctrl"])];
    case "slash_then_digit":
      return [key("/"), key(digit)];
    case "minus_then_digit":
      return [key("-"), key(digit)];
    case "alt_equals_digit":
      return [key("=", ["alt"]), key(digit)];
    case "shift_one_digit":
      return [key("1", ["shift"]), key(digit)];
    case "plus_then_digit":
      return [key("+"), key(digit)];
    case "shift_digit":
      return [key(digit, ["shift"])];
    case "alt_digit":
      return [key(digit, ["alt"])];
    case "custom":
      return specKeys(
        profile.ten_to_fifteen_keys?.[String(value) as TenToFifteenDepth],
      );
    case "not_set":
      return null;
  }
}

export function encodeActions(
  actions: Action[],
  profile: Profile,
): Keystroke[] | null {
  const keys: Keystroke[] = [];
  for (const action of actions) {
    if (action.type === "depth") {
      const depthKeys = encodeDepth(action.value, profile);
      if (depthKeys === null) return null;
      keys.push(...depthKeys);
      if (profile.after_each_depth !== "none")
        keys.push(key(profile.after_each_depth));
    } else if (action.type === "bleeding") {
      const mark = specKey(profile.bleeding);
      if (mark === null) return null;
      if (profile.bleeding_steps_back_first)
        keys.push(key("left"), ...mark, key("right"));
      else keys.push(...mark);
    } else if (
      action.type === "back" ||
      action.type === "skip" ||
      action.type === "prev_tooth"
    ) {
      const spec =
        action.type === "back"
          ? profile.undo
          : action.type === "skip"
            ? profile.skip
            : profile.prev_tooth;
      const stroke = spec === undefined ? null : specKey(spec);
      if (stroke === null) return null;
      keys.push(...stroke);
    } else if (action.type !== "pause") {
      // why: no profile has a checked tooth-jump key yet, and an unknown action has no key, so refuse the whole phrase.
      return null;
    }
  }
  return keys;
}

export function describeKey(stroke: Keystroke): string {
  const names: Record<string, string> = {
    left: "←",
    right: "→",
    up: "↑",
    down: "↓",
    backspace: "⌫",
  };
  const label =
    names[stroke.key] ??
    (stroke.key.length === 1 || /^f\d{1,2}$/.test(stroke.key)
      ? stroke.key.toUpperCase()
      : stroke.key);
  return [
    ...stroke.mods.map((mod) => mod[0]?.toUpperCase() + mod.slice(1)),
    label,
  ].join("+");
}

export function isKeyVerified(profile: Profile, field: VerifiableKey): boolean {
  return profile.verified?.[field] === true;
}

export function unverifiedKeysForActions(
  actions: Action[],
  profile: Profile,
): VerifiableKey[] {
  const used = new Set<VerifiableKey>();
  for (const action of actions) {
    if (action.type === "depth") {
      if (action.value >= 10) used.add("ten_to_fifteen");
      // why: only Eaglesoft's on-site check showed digits 1 to 9 need no key after them; every other profile must check it.
      if (profile.after_each_depth !== "none" || profile.name !== "eaglesoft")
        used.add("after_each_depth");
    } else if (action.type === "bleeding") used.add("bleeding");
    else if (action.type === "back") used.add("undo");
    else if (action.type === "skip") used.add("skip");
    else if (action.type === "prev_tooth") used.add("prev_tooth");
  }
  return [...used].filter((field) => !isKeyVerified(profile, field));
}
