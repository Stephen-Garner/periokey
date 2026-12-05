import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Keystroke } from "./keymap.ts";
import { stoppedCount } from "./focus.ts";
import {
  toSendKeys,
  toAppleScript,
  hotkeyToVirtualKey,
  hotkeyCommand,
  typeReplyProblem,
  typeCommand,
  statusCommand,
  focusCommand,
  parseFocusReply,
  focusProblem,
  desktopFromLine,
  isolatedDesktopWarning,
  typeReplyLog,
  routeHelperLine,
  windowsInjectorFromProcess,
  createOsInjector,
  type HelperProcess,
} from "./injector.ts";

test("Windows SendKeys strings for digits, chords, and named keys", () => {
  assert.equal(toSendKeys({ key: "3", mods: [] }), "3");
  assert.equal(toSendKeys({ key: "2", mods: ["ctrl"] }), "^2");
  assert.equal(toSendKeys({ key: "=", mods: ["alt"] }), "%=");
  assert.equal(toSendKeys({ key: "1", mods: ["shift"] }), "+1");
  assert.equal(toSendKeys({ key: "right", mods: [] }), "{RIGHT}");
  assert.equal(toSendKeys({ key: "backspace", mods: [] }), "{BACKSPACE}");
  assert.equal(toSendKeys({ key: "/", mods: [] }), "/");
  assert.equal(toSendKeys({ key: "-", mods: [] }), "-");
});

test("SendKeys special characters are wrapped in braces so they type literally", () => {
  assert.equal(toSendKeys({ key: "+", mods: [] }), "{+}");
  assert.equal(toSendKeys({ key: "%", mods: [] }), "{%}");
  assert.equal(toSendKeys({ key: "(", mods: [] }), "{(}");
});

test("macOS AppleScript lines for digits, chords, and named keys", () => {
  assert.equal(toAppleScript({ key: "3", mods: [] }), 'keystroke "3"');
  assert.equal(
    toAppleScript({ key: "2", mods: ["ctrl"] }),
    'keystroke "2" using {control down}',
  );
  assert.equal(
    toAppleScript({ key: "=", mods: ["alt"] }),
    'keystroke "=" using {option down}',
  );
  assert.equal(toAppleScript({ key: "right", mods: [] }), "key code 124");
  assert.equal(toAppleScript({ key: "backspace", mods: [] }), "key code 51");
  assert.equal(toAppleScript({ key: '"', mods: [] }), 'keystroke "\\""');
});

test("hotkeys F1 to F24 map to Windows virtual key codes; others are refused", () => {
  assert.equal(hotkeyToVirtualKey("F1"), 0x70);
  assert.equal(hotkeyToVirtualKey("F9"), 0x78);
  assert.equal(hotkeyToVirtualKey("F24"), 0x87);
  assert.equal(hotkeyToVirtualKey("F25"), null);
  assert.equal(hotkeyToVirtualKey("Space"), null);
});

test("the hotkey command names the key, and an unsupported key sends 0 to clear the old one", () => {
  assert.equal(hotkeyCommand("F9"), "H\t120");
  assert.equal(hotkeyCommand("F25"), "H\t0");
  assert.equal(hotkeyCommand("Space"), "H\t0");
});

test("the Windows helper's typing reply becomes a clear pause message", () => {
  assert.equal(typeReplyProblem("OK", 3), null);
  assert.match(
    typeReplyProblem("LOST_FOCUS 2", 3) ?? "",
    /lost focus after 2 of 3 keys/,
  );
  assert.equal(
    typeReplyProblem("ERR Access is denied.", 3),
    "Paused: typing failed (the typing helper reported an error). Check the chart.",
  );
  assert.equal(
    typeReplyProblem("ERR Windows blocked the keystroke", 3),
    "Paused: typing failed (Windows blocked the keystroke). Check the chart.",
  );
});

test("the Windows typing command carries the window match as base64 so spaces are safe", () => {
  const keys: Keystroke[] = [
    { key: "3", mods: [] },
    { key: "b", mods: ["shift"] },
  ];
  const [cmd, delay, match, program, ...sent] = typeCommand(
    keys,
    40,
    "Perio Exam",
    "chrome.exe, msedge.exe",
  ).split("\t");
  assert.deepEqual([cmd, delay, sent], ["K", "40", ["3", "+b"]]);
  assert.equal(
    Buffer.from(match ?? "", "base64").toString("utf8"),
    "Perio Exam",
  );
  assert.equal(
    Buffer.from(program ?? "", "base64").toString("utf8"),
    "chrome.exe, msedge.exe",
  );
  assert.deepEqual(typeCommand(keys, 40).split("\t").slice(2, 4), ["", ""]);
});

test("the Windows pill status command is plain ASCII on one line", () => {
  assert.equal(statusCommand("Listening"), "P\tListening");
  assert.equal(statusCommand("Connecting…"), "P\tConnecting");
});

test("the Windows focus check sends the window match as base64 and reads back a status only", () => {
  const [cmd, match, program] = focusCommand(
    "Perio Exam",
    "chrome.exe, msedge.exe",
  ).split("\t");
  assert.equal(cmd, "F");
  assert.equal(
    Buffer.from(match ?? "", "base64").toString("utf8"),
    "Perio Exam",
  );
  assert.equal(
    Buffer.from(program ?? "", "base64").toString("utf8"),
    "chrome.exe, msedge.exe",
  );
  assert.equal(parseFocusReply("F\tMATCH"), "match");
  assert.equal(parseFocusReply("F\tEMPTY"), "empty");
  assert.equal(parseFocusReply("F\tMISMATCH"), "mismatch");
  assert.equal(parseFocusReply("something else"), "mismatch");
});

test("a failed focus check says whether no window or the wrong window is in front", () => {
  assert.match(focusProblem("empty"), /no active window/);
  assert.equal(
    focusProblem("mismatch"),
    "Paused: Dental software window is not focused.",
  );
});

test("the not-focused note names the profile's software, or says dental software when it has no label", () => {
  assert.equal(
    focusProblem("mismatch", "Patterson Eaglesoft"),
    "Paused: Patterson Eaglesoft window is not focused.",
  );
  assert.equal(
    focusProblem("mismatch", "Dentrix"),
    "Paused: Dentrix window is not focused.",
  );
  for (const label of [undefined, "", "   "])
    assert.equal(
      focusProblem("mismatch", label),
      "Paused: Dental software window is not focused.",
    );
  assert.doesNotMatch(focusProblem("mismatch"), /Eaglesoft/);
});

test("F1 to F12 become SendKeys {F1}..{F12} and macOS key codes, with modifiers", () => {
  const codes = [122, 120, 99, 118, 96, 97, 98, 100, 101, 109, 103, 111];
  for (let n = 1; n <= 12; n += 1) {
    assert.equal(toSendKeys({ key: `f${n}`, mods: [] }), `{F${n}}`);
    assert.equal(
      toAppleScript({ key: `f${n}`, mods: [] }),
      `key code ${codes[n - 1]}`,
    );
  }
  assert.equal(toSendKeys({ key: "f10", mods: ["ctrl", "shift"] }), "^+{F10}");
  assert.equal(
    toAppleScript({ key: "f3", mods: ["alt"] }),
    "key code 99 using {option down}",
  );
  assert.equal(toSendKeys({ key: "+", mods: ["shift"] }), "+{+}");
  assert.equal(toSendKeys({ key: "g", mods: ["alt"] }), "%g");
});

test("the helper's DESKTOP line is read, and only a non-Default desktop warns", () => {
  assert.equal(desktopFromLine("DESKTOP\tDefault"), "Default");
  assert.equal(desktopFromLine("DESKTOP\texebox-12"), "exebox-12");
  assert.equal(desktopFromLine("F\tMATCH"), null);
  assert.equal(isolatedDesktopWarning("Default"), null);
  assert.equal(isolatedDesktopWarning("default"), null);
  assert.match(
    isolatedDesktopWarning("exebox-12") ?? "",
    /isolated Windows desktop "exebox-12".*start-periokey\.bat/,
  );
  assert.match(
    isolatedDesktopWarning("exebox-12") ?? "",
    /will not reach the dental software\./,
  );
  assert.doesNotMatch(isolatedDesktopWarning("exebox-12") ?? "", /Eaglesoft/);
});

function feedHelperLines(lines: string[], hotkeyActive: boolean) {
  const waiting: ((line: string) => void)[] = [];
  const replies: string[] = [];
  let presses = 0;
  waiting.push((line) => replies.push(line));
  for (const line of lines) {
    routeHelperLine(line, hotkeyActive, {
      desktop: () => {},
      hotkey: () => presses++,
      reply: (reply) => waiting.shift()?.(reply),
    });
  }
  return { presses, replies };
}

test("a keyboard H line never answers a waiting command, and counts as a press only while a key is active", () => {
  const late = feedHelperLines(["H", "F\tMATCH"], false);
  assert.equal(late.presses, 0);
  assert.deepEqual(late.replies, ["F\tMATCH"]);
  assert.equal(parseFocusReply(late.replies[0] ?? ""), "match");
  const live = feedHelperLines(["H", "F\tMATCH"], true);
  assert.equal(live.presses, 1);
  assert.deepEqual(live.replies, ["F\tMATCH"]);
  assert.equal(feedHelperLines(["HOTKEY"], false).presses, 1);
  assert.equal(feedHelperLines(["HOTKEY"], true).presses, 1);
});

test("typing problems become short console lines with counts only", () => {
  assert.equal(typeReplyLog("OK", 3), null);
  assert.equal(
    typeReplyLog("LOST_FOCUS 2", 3),
    "[live] typing stopped: LOST_FOCUS (2/3)",
  );
  assert.equal(
    typeReplyLog("ERR Access is denied.", 3),
    "[live] typing error: the typing helper reported an error",
  );
});

test("private text in a helper error reaches neither the console line nor the thrown message", () => {
  const marker = "PRIVATE-Doe-Jane-1957";
  for (const reply of [
    `ERR ${marker}`,
    `ERR Exception calling SendWait with "1" argument(s): ${marker}`,
    marker,
    `LOST_FOCUS ${marker}`,
    `MODIFIER_HELD 2 ${marker}`,
  ]) {
    assert.doesNotMatch(typeReplyLog(reply, 3) ?? "", /PRIVATE/, reply);
    assert.doesNotMatch(typeReplyProblem(reply, 3) ?? "", /PRIVATE/, reply);
  }
  assert.match(
    typeReplyProblem(
      "ERR Ctrl, Alt, Shift, or Windows key held down after 2 keys",
      5,
    ) ?? "",
    /held down after 2 keys/,
  );
  assert.match(
    typeReplyLog("MODIFIER_HELD 1", 5) ?? "",
    /held down after 1 keys/,
  );
});

test("a Stop during typing reads back its key count, and only a Stop message gives one", () => {
  assert.equal(
    typeReplyProblem("STOPPED 2", 5),
    "Paused: stopped after 2 of 5 keys. Check the chart.",
  );
  assert.equal(
    typeReplyLog("STOPPED 2", 5),
    "[live] typing stopped: STOPPED (2/5)",
  );
  assert.equal(
    stoppedCount(new Error(typeReplyProblem("STOPPED 0", 5) ?? "")),
    0,
  );
  assert.equal(
    stoppedCount(new Error(typeReplyProblem("LOST_FOCUS 2", 5) ?? "")),
    null,
  );
  assert.equal(stoppedCount("Paused: stopped after 2 of 5 keys."), null);
});

function fakeHelper() {
  const proc = new EventEmitter() as EventEmitter & {
    stdin: PassThrough;
    stdout: PassThrough;
    kill(): boolean;
  };
  proc.stdin = new PassThrough();
  proc.stdout = new PassThrough();
  proc.kill = () => true;
  const written: string[] = [];
  proc.stdin.on("data", (chunk: Buffer) => written.push(chunk.toString()));
  return { proc, helper: proc as unknown as HelperProcess, written };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test("a live helper watches a supported hotkey and a keyboard H line counts as a press", async () => {
  const { proc, helper, written } = fakeHelper();
  const injector = windowsInjectorFromProcess(helper);
  let presses = 0;
  assert.equal(
    injector.watchHotkey("F9", () => presses++),
    true,
  );
  await settle();
  assert.deepEqual(written, ["H\t120\n"]);
  proc.stdout.write("H\n");
  await settle();
  assert.equal(presses, 1);
});

for (const [how, kill] of [
  ["exited", (proc: EventEmitter) => proc.emit("exit", 1, null)],
  [
    "failed to start",
    (proc: EventEmitter) => proc.emit("error", new Error("spawn ENOENT")),
  ],
] as const) {
  test(`watchHotkey on a helper that ${how} reports no hotkey, writes nothing, and ignores late H lines`, async () => {
    const { proc, helper, written } = fakeHelper();
    const injector = windowsInjectorFromProcess(helper);
    kill(proc);
    let presses = 0;
    assert.equal(
      injector.watchHotkey("F9", () => presses++),
      false,
    );
    proc.stdout.write("H\n");
    await settle();
    assert.deepEqual(written, []);
    assert.equal(presses, 0);
  });
}

test("a hotkey that was active stops counting presses once the helper exits", async () => {
  const { proc, helper } = fakeHelper();
  const injector = windowsInjectorFromProcess(helper);
  let presses = 0;
  assert.equal(
    injector.watchHotkey("F9", () => presses++),
    true,
  );
  proc.emit("exit", 1, null);
  proc.stdout.write("H\n");
  await settle();
  assert.equal(presses, 0);
});

// why: AppleScript cannot bind a key to the checked app, so Live typing on macOS is refused until native delivery lands.
test("macOS and Linux get no typing injector, so Live mode is refused there", () => {
  assert.equal(createOsInjector("darwin"), null);
  assert.equal(createOsInjector("linux"), null);
});

const decode = (b64: string | undefined): string =>
  Buffer.from(b64 ?? "", "base64").toString("utf8");

test("the Windows helper gets the program file name on every focus check and typed phrase", async () => {
  const { proc, helper, written } = fakeHelper();
  const injector = windowsInjectorFromProcess(helper);
  const focus = injector.focusCheck("Perio Exam", "Eaglesoft.exe");
  await settle();
  proc.stdout.write("F\tMISMATCH\n");
  assert.equal(await focus, "mismatch");
  const typing = injector.type(
    [{ key: "3", mods: [] }],
    10,
    "Perio Exam",
    "Eaglesoft.exe",
  );
  await settle();
  proc.stdout.write("LOST_FOCUS 0\n");
  await assert.rejects(typing, /lost focus after 0 of 1 keys/);
  const [f, k] = written.map((line) => line.trimEnd().split("\t"));
  assert.deepEqual(
    [f?.[0], decode(f?.[1]), decode(f?.[2])],
    ["F", "Perio Exam", "Eaglesoft.exe"],
  );
  assert.deepEqual(
    [k?.[0], decode(k?.[2]), decode(k?.[3]), k?.[4]],
    ["K", "Perio Exam", "Eaglesoft.exe", "3"],
  );
});

test("the Windows helper reports a focus or program switch between keys with the keys already sent", async () => {
  const { proc, helper, written } = fakeHelper();
  const injector = windowsInjectorFromProcess(helper);
  const typing = injector.type(
    [
      { key: "3", mods: [] },
      { key: "2", mods: [] },
      { key: "4", mods: [] },
    ],
    10,
    "Perio Exam",
    "Eaglesoft.exe",
  );
  await settle();
  proc.stdout.write("LOST_FOCUS 1\n");
  await assert.rejects(typing, /lost focus after 1 of 3 keys/);
  const k = written[0]?.trimEnd().split("\t");
  assert.deepEqual(k?.slice(4), ["3", "2", "4"]);
  assert.equal(decode(k?.[3]), "Eaglesoft.exe");
});

const HELPER = fileURLToPath(new URL("./win-helper.ps1", import.meta.url));
const helperText = readFileSync(HELPER, "utf8");
const block = (text: string, start: RegExp, end: RegExp): string => {
  const from = text.search(start);
  assert.notEqual(from, -1, `missing ${start}`);
  const rest = text.slice(from);
  const to = rest.slice(1).search(end);
  return to === -1 ? rest : rest.slice(0, to + 1);
};

// why: a fake helper cannot prove the real one checks the program, so the guards are read from the real script on every OS.
test("the real Windows helper checks the window title and the program before the first key and before every key", () => {
  const cs = (name: string) =>
    block(helperText, new RegExp(`public static \\w+ ${name}\\(`), /\n  \S/);
  assert.match(
    cs("ProgramMatches"),
    /return ProgramMatchesPath\(ProgramPath\(h\), programMatch\)/,
  );
  assert.match(
    cs("WindowMatches"),
    /if \(string\.IsNullOrEmpty\(needle\)\) return false;/,
  );
  assert.match(
    cs("TargetMatches"),
    /return ProgramMatches\(h, programMatch\) && WindowMatches\(h, windowMatch\);/,
  );
  assert.match(cs("Focus"), /TargetMatches\(h, needle, programMatch\)/);
  const run = cs("RunKeys");
  assert.match(run, /if \(!beforeFirst\(\)\) return "LOST_FOCUS 0";/);
  assert.match(
    run,
    /for \(int i = start; i < keys\.Length; i\+\+\) \{\s*if \(!beforeEach\(\)\) return "LOST_FOCUS " \+ sent;\s*send\(keys\[i\]\);/,
  );
  const f = block(helperText, /elseif \(\$line -eq "F"/, /\n {4}\}/);
  assert.match(f, /\$program = .*FromBase64String\(\$fparts\[2\]\)/);
  assert.match(f, /\[PkWin\]::Focus\(\$match, \$program\)/);
  const k = block(helperText, /if \(\$line\.StartsWith\("K`t"\)\)/, /\n {4}\}/);
  assert.match(k, /\$program = .*FromBase64String\(\$parts\[3\]\)/);
  assert.match(
    k,
    /\[PkWin\]::RunKeys\(\$parts, 4,\s*\[Func\[bool\]\]\{ \[PkWin\]::TargetMatches\(\$window, \$match, \$program\) \},\s*\[Func\[bool\]\]\{ \$front = \[PkWin\]::GetForegroundWindow\(\); \(\$front -eq \$window\) -and \[PkWin\]::TargetMatches\(\$front, \$match, \$program\) \},\s*\[Action\[string\]\]\{ param\(\$key\) \[System\.Windows\.Forms\.SendKeys\]::SendWait\(\$key\)/,
  );
  assert.equal(helperText.match(/SendWait\(/g)?.length, 1);
});

// why: only Windows can compile and run the helper's C#; windows-latest CI runs this live.
test("the real Windows helper passes its self-test of program names and typing guards", () => {
  if (process.platform !== "win32") return;
  const run = spawnSync(
    "powershell.exe",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", HELPER, "-SelfTest"],
    { encoding: "utf8", timeout: 120_000 },
  );
  assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
  assert.match(run.stdout, /SELFTEST OK/);
});

test("a hotkey with modifiers sends its bitmask; plain keys keep the old two-field command", () => {
  assert.equal(hotkeyCommand("Ctrl+Shift+F9"), "H\t120\t5");
  assert.equal(hotkeyCommand("Pause"), "H\t19");
  assert.equal(hotkeyCommand("Alt+A"), "H\t65\t2");
  assert.equal(hotkeyCommand("A"), "H\t0");
  assert.equal(hotkeyToVirtualKey("ScrollLock"), 0x91);
});

test("HR is a hotkey release only while a key is active, and a pill click uses the click handler", () => {
  const seen: string[] = [];
  const route = (line: string, active: boolean, withClick: boolean) =>
    routeHelperLine(line, active, {
      desktop: () => seen.push("desktop"),
      hotkey: () => seen.push("press"),
      hotkeyRelease: () => seen.push("release"),
      ...(withClick ? { click: () => seen.push("click") } : {}),
      reply: (reply) => seen.push(`reply ${reply}`),
    });
  route("HR", true, true);
  route("HR", false, true);
  route("HOTKEY", true, true);
  route("HOTKEY", true, false);
  assert.deepEqual(seen, ["release", "click", "press"]);
});

test("a live helper reports a pedal release, and the pill click toggles instead of pressing", async () => {
  const { proc, helper, written } = fakeHelper();
  const injector = windowsInjectorFromProcess(helper);
  const seen: string[] = [];
  assert.equal(
    injector.watchHotkey(
      "Ctrl+F9",
      () => seen.push("press"),
      () => seen.push("release"),
      () => seen.push("click"),
    ),
    true,
  );
  await settle();
  assert.deepEqual(written, ["H\t120\t1\n"]);
  proc.stdout.write("H\nHR\nHOTKEY\n");
  await settle();
  assert.deepEqual(seen, ["press", "release", "click"]);
});
