import { test } from "node:test";
import assert from "node:assert/strict";
import {
  captureHotkeyFromEvent,
  formatTauriShortcut,
  hotkeyToWinSpec,
  matchesBrowserHotkey,
  normalizeHotkey,
  parseHotkeyMode,
  type KeyEventLike,
} from "./hotkey.ts";

test("F-keys, pedal keys, and media keys work alone, in one spelling", () => {
  assert.equal(normalizeHotkey("F9"), "F9");
  assert.equal(normalizeHotkey(" f24 "), "F24");
  assert.equal(normalizeHotkey("F1"), "F1");
  assert.equal(normalizeHotkey("pause"), "Pause");
  assert.equal(normalizeHotkey("Scroll Lock"), "ScrollLock");
  assert.equal(normalizeHotkey("insert"), "Insert");
  assert.equal(normalizeHotkey("MediaPlayPause"), "MediaPlayPause");
  assert.equal(normalizeHotkey("mediastop"), "MediaStop");
  assert.equal(normalizeHotkey("MediaTrackNext"), "MediaTrackNext");
  assert.equal(normalizeHotkey("MediaTrackPrevious"), "MediaTrackPrevious");
});

test("modifier combos come out as Ctrl, Alt, Shift then the key", () => {
  assert.equal(normalizeHotkey("shift+ctrl+f9"), "Ctrl+Shift+F9");
  assert.equal(normalizeHotkey("Control + Alt + a"), "Ctrl+Alt+A");
  assert.equal(normalizeHotkey("Alt+7"), "Alt+7");
  assert.equal(normalizeHotkey("Ctrl+Space"), "Ctrl+Space");
  assert.equal(normalizeHotkey("Shift+Pause"), "Shift+Pause");
});

test("a bare letter, digit, or Space is refused, so charting keys are never hijacked", () => {
  for (const bad of ["A", "z", "5", "0", "Space", " "])
    assert.equal(normalizeHotkey(bad), null, bad);
});

test("junk, two main keys, a key before its modifier, or out-of-range F-keys are refused", () => {
  for (const bad of [
    "",
    "F25",
    "F0",
    "Ctrl",
    "Ctrl+",
    "Ctrl+F9+F8",
    "F9+Ctrl",
    "Meta+F9",
    "Enter",
    "Ctrl+Tab",
  ])
    assert.equal(normalizeHotkey(bad), null, bad);
});

test("hotkey mode is hold only when asked; anything else toggles", () => {
  assert.equal(parseHotkeyMode("hold"), "hold");
  assert.equal(parseHotkeyMode(" HOLD "), "hold");
  assert.equal(parseHotkeyMode("toggle"), "toggle");
  assert.equal(parseHotkeyMode(undefined), "toggle");
  assert.equal(parseHotkeyMode("push"), "toggle");
});

test("Tauri shortcuts spell Ctrl as Control and letters and digits as KeyA and Digit1", () => {
  assert.equal(formatTauriShortcut("F9"), "F9");
  assert.equal(formatTauriShortcut("Ctrl+Shift+F9"), "Control+Shift+F9");
  assert.equal(formatTauriShortcut("Ctrl+Alt+A"), "Control+Alt+KeyA");
  assert.equal(formatTauriShortcut("Alt+7"), "Alt+Digit7");
  assert.equal(formatTauriShortcut("ScrollLock"), "ScrollLock");
  assert.equal(formatTauriShortcut("MediaPlayPause"), "MediaPlayPause");
  assert.equal(formatTauriShortcut("Ctrl+Space"), "Control+Space");
  assert.equal(formatTauriShortcut("A"), null);
  assert.equal(formatTauriShortcut("F25"), null);
});

test("the Windows helper gets the virtual key and a Ctrl=1 Alt=2 Shift=4 bitmask", () => {
  assert.deepEqual(hotkeyToWinSpec("F9"), { vk: 0x78, mods: 0 });
  assert.deepEqual(hotkeyToWinSpec("F24"), { vk: 0x87, mods: 0 });
  assert.deepEqual(hotkeyToWinSpec("Pause"), { vk: 0x13, mods: 0 });
  assert.deepEqual(hotkeyToWinSpec("ScrollLock"), { vk: 0x91, mods: 0 });
  assert.deepEqual(hotkeyToWinSpec("Insert"), { vk: 0x2d, mods: 0 });
  assert.deepEqual(hotkeyToWinSpec("MediaPlayPause"), { vk: 0xb3, mods: 0 });
  assert.deepEqual(hotkeyToWinSpec("MediaStop"), { vk: 0xb2, mods: 0 });
  assert.deepEqual(hotkeyToWinSpec("MediaTrackNext"), { vk: 0xb0, mods: 0 });
  assert.deepEqual(hotkeyToWinSpec("MediaTrackPrevious"), {
    vk: 0xb1,
    mods: 0,
  });
  assert.deepEqual(hotkeyToWinSpec("Ctrl+Shift+F9"), { vk: 0x78, mods: 5 });
  assert.deepEqual(hotkeyToWinSpec("Ctrl+Alt+A"), { vk: 0x41, mods: 3 });
  assert.deepEqual(hotkeyToWinSpec("Alt+7"), { vk: 0x37, mods: 2 });
  assert.deepEqual(hotkeyToWinSpec("Shift+Space"), { vk: 0x20, mods: 4 });
  assert.equal(hotkeyToWinSpec("Space"), null);
  assert.equal(hotkeyToWinSpec("F25"), null);
});

const press = (over: Partial<KeyEventLike>): KeyEventLike => ({
  key: "",
  code: "",
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...over,
});

test("capture turns a key press or pedal press into a hotkey, and waits past a lone modifier", () => {
  assert.equal(captureHotkeyFromEvent(press({ key: "F9", code: "F9" })), "F9");
  assert.equal(
    captureHotkeyFromEvent(
      press({ key: "!", code: "Digit1", shiftKey: true, ctrlKey: true }),
    ),
    "Ctrl+Shift+1",
  );
  assert.equal(
    captureHotkeyFromEvent(press({ key: "a", code: "KeyA", altKey: true })),
    "Alt+A",
  );
  assert.equal(
    captureHotkeyFromEvent(press({ key: "Pause", code: "Pause" })),
    "Pause",
  );
  assert.equal(
    captureHotkeyFromEvent(
      press({ key: "MediaPlayPause", code: "MediaPlayPause" }),
    ),
    "MediaPlayPause",
  );
  assert.equal(
    captureHotkeyFromEvent(
      press({ key: "Control", code: "ControlLeft", ctrlKey: true }),
    ),
    null,
  );
  assert.equal(captureHotkeyFromEvent(press({ key: "a", code: "KeyA" })), null);
  assert.equal(
    captureHotkeyFromEvent(press({ key: " ", code: "Space" })),
    null,
  );
  assert.equal(
    captureHotkeyFromEvent(press({ key: "F9", code: "F9", metaKey: true })),
    null,
  );
});

test("a browser key press matches the hotkey only with the exact modifiers", () => {
  assert.equal(
    matchesBrowserHotkey(press({ key: "F9", code: "F9" }), "F9"),
    true,
  );
  assert.equal(
    matchesBrowserHotkey(press({ key: "F9", code: "F9", ctrlKey: true }), "F9"),
    false,
  );
  assert.equal(
    matchesBrowserHotkey(press({ key: "F9", code: "F9" }), "Ctrl+F9"),
    false,
  );
  assert.equal(
    matchesBrowserHotkey(
      press({ key: "F9", code: "F9", ctrlKey: true, shiftKey: true }),
      "shift+ctrl+f9",
    ),
    true,
  );
  assert.equal(
    matchesBrowserHotkey(press({ key: "a", code: "KeyA" }), "A"),
    false,
  );
});

test("Object.prototype names like constructor or __proto__ are never a modifier or key", () => {
  assert.equal(hotkeyToWinSpec("constructor+A"), null);
  assert.equal(normalizeHotkey("constructor+Space"), null);
  assert.equal(normalizeHotkey("__proto__+1"), null);
  assert.equal(normalizeHotkey("Ctrl+constructor"), null);
  assert.equal(normalizeHotkey("Ctrl+toString"), null);
  assert.equal(formatTauriShortcut("hasOwnProperty+F9"), null);
  // why: a strange code must not hide the real key behind a prototype entry.
  assert.equal(
    captureHotkeyFromEvent(press({ key: "F9", code: "constructor" })),
    "F9",
  );
});
