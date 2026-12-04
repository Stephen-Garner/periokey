// why: one spelling for every hotkey (modifiers in Ctrl, Alt, Shift order, then one key) lets Tauri, the Windows helper, and the page agree.

export type HotkeyMode = "toggle" | "hold";

const MODS = ["Ctrl", "Alt", "Shift"] as const;
type Mod = (typeof MODS)[number];

// why: a plain lookup also finds Object.prototype names like "constructor", which would pass as a modifier or key.
const own = <T>(table: Record<string, T>, key: string): T | undefined =>
  Object.hasOwn(table, key) ? table[key] : undefined;

const MOD_ALIASES: Record<string, Mod> = {
  ctrl: "Ctrl",
  control: "Ctrl",
  alt: "Alt",
  option: "Alt",
  shift: "Shift",
};

// why: keys a USB foot pedal or a spare keyboard key can send without ever being typed into a chart.
const NAMED: Record<string, string> = {
  pause: "Pause",
  break: "Pause",
  pausebreak: "Pause",
  scrolllock: "ScrollLock",
  scroll: "ScrollLock",
  insert: "Insert",
  ins: "Insert",
  mediaplaypause: "MediaPlayPause",
  mediastop: "MediaStop",
  mediatracknext: "MediaTrackNext",
  medianexttrack: "MediaTrackNext",
  mediatrackprevious: "MediaTrackPrevious",
  mediatrackprev: "MediaTrackPrevious",
  mediaprevioustrack: "MediaTrackPrevious",
};

const WIN_VK: Record<string, number> = {
  Pause: 0x13,
  ScrollLock: 0x91,
  Insert: 0x2d,
  MediaPlayPause: 0xb3,
  MediaStop: 0xb2,
  MediaTrackNext: 0xb0,
  MediaTrackPrevious: 0xb1,
  Space: 0x20,
};

export const WIN_MOD_BITS: Record<Mod, number> = { Ctrl: 1, Alt: 2, Shift: 4 };

type Parsed = { mods: Mod[]; key: string };

function parseKey(token: string): string | null {
  const lower = token.toLowerCase().replace(/\s+/g, "");
  const f = /^f([1-9]|1[0-9]|2[0-4])$/.exec(lower);
  if (f) return `F${f[1]}`;
  const named = own(NAMED, lower);
  if (named) return named;
  if (lower === "space" || token === " ") return "Space";
  if (/^[a-z0-9]$/.test(lower)) return lower.toUpperCase();
  return null;
}

// why: a bare letter, digit, or Space is typed into the chart all day, so it can never be the global hotkey.
const needsModifier = (key: string): boolean =>
  key === "Space" || /^[A-Z0-9]$/.test(key);

function parse(raw: string): Parsed | null {
  const text = raw.trim();
  if (!text) return null;
  // why: "Ctrl++" or "Shift+ " would leave an empty token; only real names count.
  const tokens = text.split("+").map((t) => t.trim());
  if (tokens.some((t) => t === "")) return null;
  const mods = new Set<Mod>();
  let key: string | null = null;
  for (const token of tokens) {
    const mod = own(MOD_ALIASES, token.toLowerCase());
    if (mod) {
      if (key !== null) return null;
      mods.add(mod);
      continue;
    }
    if (key !== null) return null;
    key = parseKey(token);
    if (key === null) return null;
  }
  if (key === null) return null;
  if (mods.size === 0 && needsModifier(key)) return null;
  return { mods: MODS.filter((m) => mods.has(m)), key };
}

export function normalizeHotkey(raw: string): string | null {
  const parsed = parse(raw);
  return parsed ? [...parsed.mods, parsed.key].join("+") : null;
}

export function parseHotkeyMode(raw: string | undefined): HotkeyMode {
  return raw?.trim().toLowerCase() === "hold" ? "hold" : "toggle";
}

// why: the Tauri global-shortcut parser spells Ctrl as Control and letters and digits as KeyA and Digit1.
export function formatTauriShortcut(hotkey: string): string | null {
  const parsed = parse(hotkey);
  if (!parsed) return null;
  const key = /^[A-Z]$/.test(parsed.key)
    ? `Key${parsed.key}`
    : /^[0-9]$/.test(parsed.key)
      ? `Digit${parsed.key}`
      : parsed.key;
  return [...parsed.mods.map((m) => (m === "Ctrl" ? "Control" : m)), key].join(
    "+",
  );
}

export type WinHotkey = { vk: number; mods: number };

export function hotkeyToWinSpec(hotkey: string): WinHotkey | null {
  const parsed = parse(hotkey);
  if (!parsed) return null;
  const f = /^F(\d+)$/.exec(parsed.key);
  const vk = f
    ? 0x6f + Number(f[1])
    : /^[A-Z0-9]$/.test(parsed.key)
      ? parsed.key.charCodeAt(0)
      : own(WIN_VK, parsed.key);
  if (vk === undefined) return null;
  const mods = parsed.mods.reduce((bits, m) => bits | WIN_MOD_BITS[m], 0);
  return { vk, mods };
}

export type KeyEventLike = {
  key: string;
  code?: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey?: boolean;
};

const CODE_NAMES: Record<string, string> = {
  Pause: "Pause",
  ScrollLock: "ScrollLock",
  Insert: "Insert",
  MediaPlayPause: "MediaPlayPause",
  MediaStop: "MediaStop",
  MediaTrackNext: "MediaTrackNext",
  MediaTrackPrevious: "MediaTrackPrevious",
  Space: "Space",
};

function eventKey(event: KeyEventLike): string | null {
  const code = event.code ?? "";
  // why: Shift+1 reports "!" as key, so letters and digits come from the physical code.
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter) return letter[1];
  const digit = /^Digit([0-9])$/.exec(code);
  if (digit) return digit[1];
  const named = own(CODE_NAMES, code);
  if (named) return named;
  return parseKey(event.key === " " ? "Space" : event.key);
}

// why: a pressed modifier alone (Ctrl down, nothing else yet) is not a hotkey; capture waits for the real key.
export function captureHotkeyFromEvent(event: KeyEventLike): string | null {
  if (event.metaKey) return null;
  const key = eventKey(event);
  if (!key) return null;
  const mods = [
    event.ctrlKey ? "Ctrl" : "",
    event.altKey ? "Alt" : "",
    event.shiftKey ? "Shift" : "",
  ].filter(Boolean);
  return normalizeHotkey([...mods, key].join("+"));
}

// why: modifiers must match exactly, so Ctrl+F9 never fires a plain F9 hotkey and the reverse.
export function matchesBrowserHotkey(
  event: KeyEventLike,
  hotkey: string,
): boolean {
  const wanted = normalizeHotkey(hotkey);
  return wanted !== null && captureHotkeyFromEvent(event) === wanted;
}
