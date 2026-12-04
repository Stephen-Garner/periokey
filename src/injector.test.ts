import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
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
  macInjectorFromRunner,
  macKeyScript,
  runOsascript,
  type HelperProcess,
  type MacRunner,
  type MacSchedule,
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
  assert.match(
    typeReplyProblem("ERR Access is denied.", 3) ?? "",
    /typing failed \(Access is denied\.\)/,
  );
});

test("the Windows typing command carries the window match as base64 so spaces are safe", () => {
  const keys: Keystroke[] = [
    { key: "3", mods: [] },
    { key: "b", mods: ["shift"] },
  ];
  const [cmd, delay, match, ...sent] = typeCommand(
    keys,
    40,
    "Perio Exam",
  ).split("\t");
  assert.deepEqual([cmd, delay, sent], ["K", "40", ["3", "+b"]]);
  assert.equal(
    Buffer.from(match ?? "", "base64").toString("utf8"),
    "Perio Exam",
  );
  assert.equal(typeCommand(keys, 40).split("\t")[2], "");
});

test("the Windows pill status command is plain ASCII on one line", () => {
  assert.equal(statusCommand("Listening"), "P\tListening");
  assert.equal(statusCommand("Connecting…"), "P\tConnecting");
});

test("the Windows focus check sends the window match as base64 and reads back a status only", () => {
  const [cmd, match] = focusCommand("Perio Exam").split("\t");
  assert.equal(cmd, "F");
  assert.equal(
    Buffer.from(match ?? "", "base64").toString("utf8"),
    "Perio Exam",
  );
  assert.equal(parseFocusReply("F\tMATCH"), "match");
  assert.equal(parseFocusReply("F\tEMPTY"), "empty");
  assert.equal(parseFocusReply("F\tMISMATCH"), "mismatch");
  assert.equal(parseFocusReply("something else"), "mismatch");
});

test("a failed focus check says whether no window or the wrong window is in front", () => {
  assert.match(focusProblem("empty", "Perio Exam"), /no active window/);
  assert.match(
    focusProblem("mismatch", "Perio Exam"),
    /not focused \(looking for "Perio Exam"\)/,
  );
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
    "[live] typing error: Access is denied.",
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

// why: a fake osascript runner. A script that sends a key goes to whatever app is in front when it runs; it is held back only if that same script checks the front app, as the real one-script key check does.
function fakeMac(
  front: (check: number, kind: "check" | "key") => Promise<string> = async () =>
    "Eaglesoft",
  onKey: (key: number) => Promise<void> = async () => {},
) {
  const keys: string[] = [];
  const sentTo: string[] = [];
  const calls: { script: string; args: readonly string[] }[] = [];
  let checks = 0;
  const run: MacRunner = async (script, args = []) => {
    calls.push({ script, args });
    const sendsKey = /keystroke|key code/.test(script);
    const app = await front(checks++, sendsKey ? "key" : "check");
    if (!sendsKey) return app;
    const needle = (args[0] ?? "").toLowerCase();
    if (
      script.includes("does not contain needle") &&
      (!app || !app.toLowerCase().includes(needle))
    )
      return "LOST_FOCUS";
    await onKey(keys.length);
    keys.push(script);
    sentTo.push(app);
    return "OK";
  };
  const delays: { ms: number; cancelled: boolean }[] = [];
  const schedule: MacSchedule = (_wake, ms) => {
    const delay = { ms, cancelled: false };
    delays.push(delay);
    return () => {
      delay.cancelled = true;
    };
  };
  const instant: MacSchedule = (wake, ms) => {
    delays.push({ ms, cancelled: false });
    wake();
    return () => {};
  };
  return { keys, sentTo, calls, delays, run, schedule, instant };
}

const THREE: Keystroke[] = [
  { key: "3", mods: [] },
  { key: "2", mods: [] },
  { key: "3", mods: [] },
];

async function untilTrue(check: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !check(); i += 1) await settle();
  assert.ok(check(), "condition never became true");
}

async function untilSettled(promise: Promise<unknown>): Promise<void> {
  let settled = false;
  promise.then(
    () => (settled = true),
    () => (settled = true),
  );
  await untilTrue(() => settled);
}

const noop = (): void => {};

function held(): { promise: Promise<void>; release(): void } {
  let release = noop;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

test("macOS types one key per script, each checking the front app itself, with the delay between keys", async () => {
  const mac = fakeMac();
  const injector = macInjectorFromRunner(mac.run, mac.instant);
  await injector.type(THREE, 40, "Eaglesoft");
  assert.deepEqual(
    mac.calls,
    THREE.map((key) => ({ script: macKeyScript(key), args: ["Eaglesoft"] })),
  );
  assert.deepEqual(mac.sentTo, ["Eaglesoft", "Eaglesoft", "Eaglesoft"]);
  assert.deepEqual(
    mac.delays.map((d) => d.ms),
    [40, 40],
  );
});

test("the macOS key script checks the front app and sends the key in one System Events block", () => {
  assert.equal(
    macKeyScript({ key: "3", mods: [] }),
    [
      "on run argv",
      "set needle to item 1 of argv",
      'tell application "System Events"',
      "set frontApp to name of first application process whose frontmost is true",
      'if frontApp is "" or frontApp does not contain needle then return "LOST_FOCUS"',
      'keystroke "3"',
      "end tell",
      'return "OK"',
      "end run",
    ].join("\n"),
  );
});

test("macOS Stop during the delay between keys wakes it at once and sends no further key", async () => {
  const mac = fakeMac();
  const injector = macInjectorFromRunner(mac.run, mac.schedule);
  const typing = injector.type(THREE, 10_000, "Eaglesoft");
  await untilTrue(() => mac.delays.length === 1);
  injector.stop?.();
  // why: the fake delay never ends by itself, so only Stop waking it lets typing settle.
  await untilSettled(typing);
  await assert.rejects(typing, (error: Error) => {
    assert.equal(
      error.message,
      "Paused: stopped after 1 of 3 keys. Check the chart.",
    );
    assert.equal(stoppedCount(error), 1);
    return true;
  });
  assert.equal(mac.keys.length, 1);
  assert.equal(mac.delays[0]?.cancelled, true);
});

test("macOS Stop while a key is being sent ends the phrase after that key", async () => {
  const gate = held();
  let reached = false;
  const mac = fakeMac(undefined, async (key) => {
    if (key !== 0) return;
    reached = true;
    await gate.promise;
  });
  const injector = macInjectorFromRunner(mac.run, mac.schedule);
  const typing = injector.type(THREE, 10_000, "Eaglesoft");
  await untilTrue(() => reached);
  injector.stop?.();
  gate.release();
  // why: the fake delay never ends by itself, so typing settles only if Stop is seen right after the key.
  await untilSettled(typing);
  await assert.rejects(typing, (error: Error) => {
    assert.equal(
      error.message,
      "Paused: stopped after 1 of 3 keys. Check the chart.",
    );
    return true;
  });
  assert.equal(mac.keys.length, 1);
});

test("macOS close stops a phrase waiting between keys", async () => {
  const mac = fakeMac();
  const injector = macInjectorFromRunner(mac.run, mac.schedule);
  const typing = injector.type(THREE, 10_000, "Eaglesoft");
  await untilTrue(() => mac.delays.length === 1);
  injector.close();
  await untilSettled(typing);
  await assert.rejects(typing, /stopped after 1 of 3 keys/);
  assert.equal(mac.keys.length, 1);
});

for (const [how, front] of [
  ["another app is in front", async () => "Finder"],
  ["no app is in front", async () => ""],
] as const) {
  test(`macOS focus loss between keys (${how}) sends no further key and reports the count`, async () => {
    const mac = fakeMac(async (check) => (check < 2 ? "Eaglesoft" : front()));
    const injector = macInjectorFromRunner(mac.run, mac.instant);
    await assert.rejects(
      injector.type(THREE, 0, "Eaglesoft"),
      (error: Error) => {
        assert.equal(
          error.message,
          "Paused: the dental software lost focus after 2 of 3 keys. Check the chart.",
        );
        assert.equal(stoppedCount(error), null);
        return true;
      },
    );
    assert.equal(mac.keys.length, 2);
  });
}

// why: here Eaglesoft is in front for every separate focus check, but Notes is in front by the time a key goes, as when the user switches apps just after a check.
test("macOS: Notes coming to the front right after a passed focus check gets no key", async () => {
  const mac = fakeMac(async (_check, kind) =>
    kind === "check" ? "Eaglesoft" : "Notes",
  );
  const injector = macInjectorFromRunner(mac.run, mac.instant);
  assert.equal(await injector.focusCheck("Eaglesoft"), "match");
  await assert.rejects(injector.type(THREE, 0, "Eaglesoft"), (error: Error) => {
    assert.equal(
      error.message,
      "Paused: the dental software lost focus after 0 of 3 keys. Check the chart.",
    );
    return true;
  });
  assert.deepEqual(mac.sentTo, []);
});

test("macOS: Notes coming to the front between key 1 and key 2 gets no key", async () => {
  const mac = fakeMac(async (_check, kind) =>
    kind === "check" || mac.keys.length === 0 ? "Eaglesoft" : "Notes",
  );
  const injector = macInjectorFromRunner(mac.run, mac.instant);
  await assert.rejects(injector.type(THREE, 0, "Eaglesoft"), (error: Error) => {
    assert.equal(
      error.message,
      "Paused: the dental software lost focus after 1 of 3 keys. Check the chart.",
    );
    return true;
  });
  assert.deepEqual(mac.sentTo, ["Eaglesoft"]);
});

for (const blank of ["", "   "]) {
  test(`macOS typing with a blank window name (${JSON.stringify(blank)}) sends nothing`, async () => {
    const mac = fakeMac();
    const injector = macInjectorFromRunner(mac.run, mac.instant);
    await assert.rejects(injector.type(THREE, 0, blank), (error: Error) => {
      assert.equal(
        error.message,
        "Paused: the dental software lost focus after 0 of 3 keys. Check the chart.",
      );
      return true;
    });
    assert.equal(mac.calls.length, 0);
  });
}

test("an unexpected macOS key reply fails with a count only and does not count the key", async () => {
  const replies = ["OK", "7 6 5"];
  const injector = macInjectorFromRunner(
    async () => replies.shift() ?? "OK",
    (wake) => {
      wake();
      return () => {};
    },
  );
  await assert.rejects(injector.type(THREE, 0, "Eaglesoft"), (error: Error) => {
    assert.equal(
      error.message,
      "The macOS typing command failed after 1 of 3 keys.",
    );
    return true;
  });
});

test("the window name reaches osascript as an argument, never as script text", async () => {
  const mac = fakeMac();
  const injector = macInjectorFromRunner(mac.run, mac.instant);
  const name = 'Eagle" & (do shell script "x") & "soft';
  await assert.rejects(injector.type(THREE, 0, name));
  for (const call of mac.calls) {
    assert.doesNotMatch(call.script, /do shell script/);
    assert.deepEqual(call.args, [name]);
  }
});

test("a Stop before one phrase does not stop the next phrase", async () => {
  const mac = fakeMac();
  const injector = macInjectorFromRunner(mac.run, mac.instant);
  injector.stop?.();
  await injector.type(THREE, 0, "Eaglesoft");
  assert.equal(mac.keys.length, 3);
});

// why: synthetic reading digits stand in for live chart readings that an error could echo.
const READING = 'tell application "System Events" to keystroke "7" 7 6 5';

test("a failed macOS key reports a count only, never the script or keys", async () => {
  const mac = fakeMac(undefined, async (key) => {
    if (key === 1) throw new Error(`execution error: ${READING}`);
  });
  const injector = macInjectorFromRunner(mac.run, mac.instant);
  await assert.rejects(injector.type(THREE, 0, "Eaglesoft"), (error: Error) => {
    assert.equal(
      error.message,
      "The macOS typing command failed after 1 of 3 keys.",
    );
    assert.doesNotMatch(error.message, /keystroke|7 6 5/);
    return true;
  });
});

test("an osascript failure never repeats the script or its arguments in its error", async () => {
  let seen: string[] = [];
  const failing = runOsascript(
    READING,
    ["Perio 7 6 5"],
    (_file, args, done) => {
      seen = args;
      done(new Error(`Command failed: osascript ${args.join(" ")}`), "");
    },
  );
  await assert.rejects(failing, (error: Error) => {
    assert.equal(error.message, "The macOS typing command failed.");
    return true;
  });
  assert.deepEqual(seen, ["-e", READING, "--", "Perio 7 6 5"]);
  assert.equal(
    await runOsascript("x", [], (_file, args, done) => {
      seen = args;
      done(null, " Eaglesoft\n");
    }),
    "Eaglesoft",
  );
  assert.deepEqual(seen, ["-e", "x"]);
});
