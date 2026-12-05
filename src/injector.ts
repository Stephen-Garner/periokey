import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import type { Keystroke } from "./keymap.ts";
import { hotkeyToWinSpec } from "./hotkey.ts";
import {
  typeReplyLog,
  typeReplyProblem,
  type FocusStatus,
  type Injector,
} from "./focus.ts";

export {
  focusProblem,
  typeReplyLog,
  typeReplyProblem,
  type FocusStatus,
  type Injector,
} from "./focus.ts";

const SENDKEYS_NAMED: Record<string, string> = {
  backspace: "{BACKSPACE}",
  delete: "{DELETE}",
  left: "{LEFT}",
  right: "{RIGHT}",
  up: "{UP}",
  down: "{DOWN}",
  tab: "{TAB}",
  enter: "{ENTER}",
  space: " ",
  f1: "{F1}",
  f2: "{F2}",
  f3: "{F3}",
  f4: "{F4}",
  f5: "{F5}",
  f6: "{F6}",
  f7: "{F7}",
  f8: "{F8}",
  f9: "{F9}",
  f10: "{F10}",
  f11: "{F11}",
  f12: "{F12}",
};

const MODIFIERS = new Set(["ctrl", "alt", "shift"]);

// why: one bad key must type nothing (INV-1): only ctrl, alt, and shift, each once, on a named key or one printable character.
export function validKeystroke(stroke: Keystroke): boolean {
  const mods: readonly string[] = stroke.mods;
  if (!mods.every((mod) => MODIFIERS.has(mod))) return false;
  if (new Set(mods).size !== mods.length) return false;
  if (Object.hasOwn(SENDKEYS_NAMED, stroke.key)) return true;
  return stroke.key.length === 1 && !/\p{Cc}|\p{Cs}/u.test(stroke.key);
}

// why: a control character in a match is never a real title or program name, and a lone UTF-16 surrogate (\p{Cs}) reaches the helper as a replacement character, not the text asked for.
function validTarget(text: string): boolean {
  return !/\p{Cc}|\p{Cs}/u.test(text);
}

export function toSendKeys(stroke: Keystroke): string {
  if (!validKeystroke(stroke)) throw new Error("invalid key");
  const prefix = stroke.mods
    .map((mod) => ({ ctrl: "^", alt: "%", shift: "+" })[mod])
    .join("");
  const named = SENDKEYS_NAMED[stroke.key];
  const body =
    named ??
    (/^[+^%~(){}[\]]$/.test(stroke.key) ? `{${stroke.key}}` : stroke.key);
  return prefix + body;
}

const MAC_KEY_CODES: Record<string, number> = {
  backspace: 51,
  delete: 117,
  left: 123,
  right: 124,
  down: 125,
  up: 126,
  tab: 48,
  enter: 36,
  space: 49,
  f1: 122,
  f2: 120,
  f3: 99,
  f4: 118,
  f5: 96,
  f6: 97,
  f7: 98,
  f8: 100,
  f9: 101,
  f10: 109,
  f11: 103,
  f12: 111,
};

export function toAppleScript(stroke: Keystroke): string {
  const using =
    stroke.mods.length === 0
      ? ""
      : ` using {${stroke.mods.map((mod) => ({ ctrl: "control", alt: "option", shift: "shift" })[mod] + " down").join(", ")}}`;
  const code = MAC_KEY_CODES[stroke.key];
  if (code !== undefined) return `key code ${code}${using}`;
  const escaped = stroke.key.replace(/["\\]/g, (char) => `\\${char}`);
  return `keystroke "${escaped}"${using}`;
}

export function hotkeyToVirtualKey(hotkey: string): number | null {
  return hotkeyToWinSpec(hotkey)?.vk ?? null;
}

// why: an unsupported key sends 0, which tells the helper to stop watching the old key; modifiers ride along only when set.
export function hotkeyCommand(hotkey: string): string {
  const spec = hotkeyToWinSpec(hotkey);
  if (!spec) return "H\t0";
  return spec.mods ? `H\t${spec.vk}\t${spec.mods}` : `H\t${spec.vk}`;
}

function base64(text: string): string {
  return Buffer.from(text, "utf8").toString("base64");
}

export function typeCommand(
  keys: Keystroke[],
  delayMs: number,
  windowMatch = "",
  programMatch = "",
): string {
  return [
    "K",
    String(delayMs),
    base64(windowMatch),
    base64(programMatch),
    ...keys.map(toSendKeys),
  ].join("\t");
}

export function focusCommand(windowMatch: string, programMatch = ""): string {
  return `F\t${base64(windowMatch)}\t${base64(programMatch)}`;
}

export function parseFocusReply(reply: string): FocusStatus {
  if (reply === "F\tMATCH") return "match";
  if (reply === "F\tEMPTY") return "empty";
  return "mismatch";
}

export function desktopFromLine(line: string): string | null {
  return line.startsWith("DESKTOP\t") ? line.slice("DESKTOP\t".length) : null;
}

export type HelperLineHandlers = {
  desktop(name: string): void;
  hotkey(): void;
  // why: "HR" is the hotkey coming back up, which ends push-to-talk in hold mode.
  hotkeyRelease?(): void;
  // why: a click on the helper's pill is always a toggle, even in hold mode, which has no release for a click.
  click?(): void;
  reply(line: string): void;
};

export function routeHelperLine(
  line: string,
  hotkeyActive: boolean,
  handlers: HelperLineHandlers,
): void {
  const desktop = desktopFromLine(line);
  if (desktop !== null) handlers.desktop(desktop);
  else if (line === "HOTKEY") (handlers.click ?? handlers.hotkey)();
  else if (line === "H") {
    if (hotkeyActive) handlers.hotkey();
  } else if (line === "HR") {
    if (hotkeyActive) handlers.hotkeyRelease?.();
  } else handlers.reply(line);
}

export function isolatedDesktopWarning(desktop: string): string | null {
  if (desktop.toLowerCase() === "default") return null;
  return `Running on isolated Windows desktop "${desktop}" (not "Default"). Keystrokes and the floating pill will not reach the dental software. Start PerioKey by double-clicking start-periokey.bat on Windows.`;
}

export function statusCommand(status: string): string {
  return `P\t${status.replace(/[^\x20-\x7e]/g, "")}`;
}

export type HelperProcess = Pick<
  ChildProcessWithoutNullStreams,
  "stdin" | "stdout" | "on" | "kill"
>;

function windowsInjector(onDesktop?: (name: string) => void): Injector {
  const script = fileURLToPath(new URL("./win-helper.ps1", import.meta.url));
  const helper = spawn(
    "powershell.exe",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script],
    { stdio: "pipe" },
  );
  return windowsInjectorFromProcess(helper, onDesktop);
}

// why: takes the helper process as an argument so tests can drive it with a fake on any OS.
export function windowsInjectorFromProcess(
  helper: HelperProcess,
  onDesktop?: (name: string) => void,
): Injector {
  type Waiter = { resolve(line: string): void; reject(error: Error): void };
  const waiting: Waiter[] = [];
  let dead: Error | null = null;
  let onHotkey: (() => void) | null = null;
  let onRelease: (() => void) | null = null;
  let onClick: (() => void) | null = null;
  let hotkeyActive = false;
  createInterface({ input: helper.stdout }).on("line", (line) => {
    routeHelperLine(line, hotkeyActive, {
      desktop: (name) => onDesktop?.(name),
      hotkey: () => onHotkey?.(),
      hotkeyRelease: () => onRelease?.(),
      click: () => (onClick ?? onHotkey)?.(),
      reply: (reply) => waiting.shift()?.resolve(reply),
    });
  });
  function fail(error: Error): void {
    dead ??= error;
    hotkeyActive = false;
    for (const waiter of waiting.splice(0)) waiter.reject(dead);
  }
  helper.on("error", (error) =>
    fail(
      new Error(`The Windows typing helper could not run: ${error.message}`),
    ),
  );
  helper.on("exit", () =>
    fail(new Error("The Windows typing helper stopped.")),
  );
  helper.stdin.on("error", () =>
    fail(new Error("The Windows typing helper stopped.")),
  );
  function ask(command: string): Promise<string> {
    if (dead) return Promise.reject(dead);
    return new Promise((resolve, reject) => {
      waiting.push({ resolve, reject });
      helper.stdin.write(`${command}\n`);
    });
  }
  return {
    name: "windows",
    async type(keys, delayMs, windowMatch = "", programMatch = "") {
      if (keys.length === 0) return;
      // why: every key and both matches are checked before anything reaches the helper, so a bad one sends nothing.
      if (
        !keys.every(validKeystroke) ||
        !validTarget(windowMatch) ||
        !validTarget(programMatch)
      ) {
        const reply = "ERR invalid_key";
        console.warn(typeReplyLog(reply, keys.length));
        throw new Error(typeReplyProblem(reply, keys.length) ?? reply);
      }
      const reply = await ask(
        typeCommand(keys, delayMs, windowMatch, programMatch),
      );
      const problem = typeReplyProblem(reply, keys.length);
      if (problem) {
        console.warn(typeReplyLog(reply, keys.length));
        throw new Error(problem);
      }
    },
    async focusCheck(windowMatch, programMatch) {
      return parseFocusReply(
        await ask(focusCommand(windowMatch, programMatch)),
      );
    },
    watchHotkey(hotkey, onPress, release, click) {
      const vk = hotkeyToVirtualKey(hotkey);
      onHotkey = onPress;
      onRelease = release ?? null;
      onClick = click ?? null;
      hotkeyActive = !dead && vk !== null;
      if (!dead) helper.stdin.write(`${hotkeyCommand(hotkey)}\n`);
      return hotkeyActive;
    },
    // why: S gets no reply, so it never takes a waiting phrase's answer; the helper reads it mid-phrase.
    stop() {
      if (!dead) helper.stdin.write("S\n");
    },
    showStatus(status) {
      if (!dead) helper.stdin.write(`${statusCommand(status)}\n`);
    },
    close() {
      helper.kill();
    },
  };
}

export function createOsInjector(
  platform: NodeJS.Platform = process.platform,
  onDesktop?: (name: string) => void,
): Injector | null {
  if (platform === "win32") return windowsInjector(onDesktop);
  // why: AppleScript cannot bind a key to the checked app, so a focus change could send a reading elsewhere; macOS waits for native delivery (slice 009).
  return null;
}
