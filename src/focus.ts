import type { Keystroke } from "./keymap.ts";

export type FocusStatus = "match" | "empty" | "mismatch";

export type Injector = {
  name: string;
  type(
    keys: Keystroke[],
    delayMs: number,
    windowMatch?: string,
    programMatch?: string,
  ): Promise<void>;
  // why: returns a status, never a title; dental software titles hold patient names.
  focusCheck(windowMatch: string, programMatch?: string): Promise<FocusStatus>;
  // why: Stop must reach keys that are already being typed, not only the next phrase.
  stop?(): void;
  // why: onRelease ends push-to-talk in hold mode; onClick is the helper pill's own click, always a toggle.
  watchHotkey(
    hotkey: string,
    onPress: () => void,
    onRelease?: () => void,
    onClick?: () => void,
  ): boolean;
  showStatus(status: string): void;
  close(): void;
};

// why: names only the software label, never the window match, which could be a pasted patient title (INV-3).
export function focusProblem(
  status: FocusStatus,
  profileLabel?: string,
): string {
  const software = profileLabel?.trim() || "Dental software";
  return status === "empty"
    ? "Paused: no active window detected on this desktop (check you didn't start PerioKey from a sandboxed terminal)."
    : `Paused: ${software} window is not focused.`;
}

export const HELPER_ERROR = "the typing helper reported an error";

// why: helper error text can carry exception details or typed keys, so only these fixed texts pass through; anything else becomes HELPER_ERROR (INV-3).
const KNOWN_HELPER_ERRORS = new Set([
  "Windows blocked the keystroke",
  "macOS refused to make the keystroke",
  "Accessibility permission is off. Allow PerioKey in System Settings > Privacy & Security > Accessibility.",
  "live typing needs Windows or macOS",
  "typing thread stopped",
  "key not on a US keyboard",
]);
// why: fixed error codes from the helpers become plain words for the office.
const HELPER_ERROR_CODES = new Map([
  ["invalid_key", "a key in the phrase is not allowed"],
  ["send_failed", "Windows blocked the keystroke"],
  ["typing_busy", "another typing run was still going"],
]);
const MODIFIER_HELD =
  /^(?:MODIFIER_HELD (\d+)|ERR Ctrl, Alt, Shift, or (?:Windows|Command) key held down after (\d+) keys)$/;

function safeHelperError(reply: string): string {
  const held = MODIFIER_HELD.exec(reply);
  if (held)
    return `a Ctrl, Alt, Shift, Windows, or Command key was held down after ${held[1] ?? held[2]} keys`;
  const text = reply.startsWith("ERR ") ? reply.slice(4) : "";
  return (
    HELPER_ERROR_CODES.get(text) ??
    (KNOWN_HELPER_ERRORS.has(text) ? text : HELPER_ERROR)
  );
}

// why: console lines carry only counts and fixed helper error text, never titles or words.
export function typeReplyLog(reply: string, total: number): string | null {
  if (reply === "OK") return null;
  const lost = /^LOST_FOCUS (\d+)$/.exec(reply);
  if (lost) return `[live] typing stopped: LOST_FOCUS (${lost[1]}/${total})`;
  const stopped = /^STOPPED (\d+)$/.exec(reply);
  if (stopped) return `[live] typing stopped: STOPPED (${stopped[1]}/${total})`;
  return `[live] typing error: ${safeHelperError(reply)}`;
}

export function typeReplyProblem(reply: string, total: number): string | null {
  if (reply === "OK") return null;
  const lost = /^LOST_FOCUS (\d+)$/.exec(reply);
  if (lost)
    return `Paused: the dental software lost focus after ${lost[1]} of ${total} keys. Check the chart.`;
  const stopped = /^STOPPED (\d+)$/.exec(reply);
  if (stopped)
    return `Paused: stopped after ${stopped[1]} of ${total} keys. Check the chart.`;
  return `Paused: typing failed (${safeHelperError(reply)}). Check the chart.`;
}

// why: reads the count back from typeReplyProblem's Stop message, so a stale Stop can be told apart.
export function stoppedCount(error: unknown): number | null {
  const found =
    error instanceof Error
      ? /^Paused: stopped after (\d+) of /.exec(error.message)
      : null;
  return found ? Number(found[1]) : null;
}
