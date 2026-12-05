import { test } from "node:test";
import assert from "node:assert/strict";
import { isKeyVerified, type Profile } from "../keymap.ts";
import { parseBaaAck } from "../config.ts";
import { profilesWith, settingsFrom, type Settings } from "./host.ts";
import type { SettingsForm } from "./save-form.ts";
import { PATIENT_TITLE_ERROR } from "./custom-profiles.ts";
import {
  ACCESSIBILITY_WARNING,
  KEY_TEST_STEPS,
  MARKED,
  UIPI_WARNING,
  buildKeyTestPlan,
  canMarkTarget,
  countdown,
  createOnboarding,
  describeForeground,
  detectForeground,
  formProfile,
  keyTestRefusal,
  keyTestSignature,
  parseForegroundReport,
  runKeyTest,
  targetSignature,
  testerPreview,
  testerProfile,
  updateBaaAckEnv,
  withVerifiedFlag,
  type KeyTestStep,
  type OnboardingView,
  type Wait,
} from "./onboarding.ts";

const generic = (): Profile => {
  const profile = profilesWith({}).get("generic");
  if (!profile) throw new Error("no generic profile");
  return profile;
};

const withKeys = (edit: Partial<Profile>): Profile => ({
  ...generic(),
  window_match: "Eaglesoft",
  program_match: "Eaglesoft.exe",
  ...edit,
});

const blocked = {
  supported: true,
  hasWindow: true,
  programName: "Eaglesoft.exe",
  titleMatches: true,
  programMatches: true,
  selfElevated: false,
  targetElevation: "elevated",
  uipiStatus: "blocked",
};

test("INV-3: a program name that is a path or holds control characters is dropped", () => {
  for (const programName of [
    "C:\\Users\\Jane Doe\\Eaglesoft.exe",
    "/home/jane/eaglesoft",
    "Eagle\nsoft.exe",
    "Eagle\u007fsoft.exe",
    "",
    42,
  ])
    assert.equal(
      parseForegroundReport({ ...blocked, programName }).programName,
      null,
      String(programName),
    );
  assert.equal(parseForegroundReport(blocked).programName, "Eaglesoft.exe");
});

test("a report with no window or no Windows support says nothing about a program", () => {
  const none = parseForegroundReport({ ...blocked, hasWindow: false });
  assert.equal(none.programName, null);
  assert.equal(none.titleMatches, false);
  assert.equal(none.uipiStatus, "unknown");
  const off = parseForegroundReport({ ...blocked, supported: false });
  assert.equal(off.hasWindow, false);
  assert.equal(off.programMatches, false);
  const junk = parseForegroundReport({ ...blocked, uipiStatus: "maybe" });
  assert.equal(junk.uipiStatus, "unknown");
  assert.equal(parseForegroundReport(null).supported, false);
});

test("an admin-only dental program gets an explicit Windows admin warning", () => {
  const text = describeForeground(parseForegroundReport(blocked), "Eaglesoft");
  assert.ok(text.includes(UIPI_WARNING));
  assert.match(text, /administrator/);
  const fine = describeForeground(
    parseForegroundReport({ ...blocked, uipiStatus: "ok" }),
    "Eaglesoft",
  );
  assert.ok(!fine.includes("administrator"));
  assert.match(fine, /In front: Eaglesoft\.exe/);
  assert.match(
    describeForeground(parseForegroundReport({ supported: false }), "X"),
    /needs Windows/,
  );
});

test("detectForeground passes the filters and parses the reply", async () => {
  const calls: [string, unknown][] = [];
  const report = await detectForeground("Eaglesoft", "Eaglesoft.exe", (async (
    command: string,
    args?: Record<string, unknown>,
  ) => {
    calls.push([command, args]);
    return { ...blocked, programName: "C:\\x\\Eaglesoft.exe" };
  }) as never);
  assert.deepEqual(calls, [
    [
      "detect_foreground",
      { windowMatch: "Eaglesoft", programMatch: "Eaglesoft.exe" },
    ],
  ]);
  assert.equal(report.programName, null);
});

test("each key test step encodes the profile's keys", () => {
  const profile = withKeys({
    after_each_depth: "tab",
    ten_to_fifteen: "two_digits",
    bleeding: "b",
    bleeding_steps_back_first: false,
    undo: "backspace",
    skip: "right",
    prev_tooth: "alt+p",
  });
  const previews = Object.fromEntries(
    KEY_TEST_STEPS.map((step) => {
      const plan = buildKeyTestPlan(step.id, profile);
      assert.ok(plan.ok, step.id);
      return [step.id, plan.ok ? plan.preview : ""];
    }),
  );
  assert.deepEqual(previews, {
    digits: "3 tab 2 tab 3 tab",
    ten_to_fifteen: "1 2 tab",
    bleeding: "B",
    undo: "⌫",
    skip: "→",
    prev_tooth: "Alt+P",
  });
  const unset = buildKeyTestPlan(
    "prev_tooth",
    withKeys({ prev_tooth: undefined }),
  );
  assert.equal(unset.ok, false);
  const noTen = buildKeyTestPlan(
    "ten_to_fifteen",
    withKeys({ ten_to_fifteen: "not_set" }),
  );
  assert.equal(noTen.ok, false);
});

test("INV-4: a key test with no window or program filter types nothing", async () => {
  let called = 0;
  const invoke = (async () => {
    called += 1;
    return "OK";
  }) as never;
  for (const edit of [
    { window_match: "  " },
    { program_match: "" },
    { program_match: " , " },
  ]) {
    const result = await runKeyTest("undo", withKeys(edit), invoke);
    assert.equal(result.ok, false);
  }
  assert.equal(called, 0);
});

test("a key test sends the planned keys with the profile's filters and delay", async () => {
  const calls: [string, Record<string, unknown> | undefined][] = [];
  let reply = "OK";
  const invoke = (async (command: string, args?: Record<string, unknown>) => {
    calls.push([command, args]);
    return reply;
  }) as never;
  const profile = withKeys({
    undo: "backspace",
    inter_key_delay_ms: 40,
    program_match: " Eaglesoft.exe , ES.exe ",
  });
  const ok = await runKeyTest("undo", profile, invoke);
  assert.deepEqual(ok, {
    ok: true,
    note: "Sent ⌫. If the chart shows it right, press Mark verified.",
  });
  assert.deepEqual(calls, [
    [
      "test_send_keys",
      {
        keys: [{ key: "backspace", mods: [] }],
        delayMs: 40,
        windowMatch: "Eaglesoft",
        programMatch: "Eaglesoft.exe,ES.exe",
      },
    ],
  ]);
  reply = "LOST_FOCUS 0";
  const lost = await runKeyTest("undo", profile, invoke);
  assert.equal(lost.ok, false);
  assert.match(lost.note, /not in front/);
  const failing = (async () => {
    throw new Error("ipc");
  }) as never;
  assert.equal((await runKeyTest("undo", profile, failing)).ok, false);
});

test("a key test signature changes when the keys or the target change", () => {
  const profile = withKeys({ undo: "backspace" });
  const same = keyTestSignature("undo", profile);
  assert.ok(same);
  assert.equal(keyTestSignature("undo", { ...profile }), same);
  assert.notEqual(
    keyTestSignature("undo", { ...profile, undo: "delete" }),
    same,
  );
  assert.notEqual(
    keyTestSignature("undo", { ...profile, window_match: "Other" }),
    same,
  );
  assert.notEqual(
    targetSignature({ ...profile, program_match: "other.exe" }),
    targetSignature(profile),
  );
});

test("INV-7: the BAA checkbox changes only the chosen service", () => {
  assert.equal(updateBaaAckEnv("", "openai", true), "openai");
  assert.equal(updateBaaAckEnv("deepgram", "openai", true), "deepgram,openai");
  assert.equal(updateBaaAckEnv("deepgram,openai", "openai", false), "deepgram");
  assert.equal(updateBaaAckEnv("true, yes,all", "deepgram", false), "");
  assert.deepEqual(
    parseBaaAck(updateBaaAckEnv(" OpenAI ,openai", "deepgram", true)),
    ["openai", "deepgram"],
  );
});

const savedWith = (edit: Record<string, unknown>): Settings =>
  settingsFrom(JSON.stringify({ env: {}, profileEdits: { generic: edit } }));

test("marking a key verified keeps hidden fields and other checks", () => {
  const settings = savedWith({
    ten_to_fifteen_keys: { "10": "x" },
    verified: { skip: true, bleeding: true },
    skip: "right",
    bleeding: "b",
  });
  const onForm = new Set(["undo", "skip", "bleeding"]);
  const next = withVerifiedFlag(
    settings,
    "generic",
    { undo: "backspace", skip: "right", bleeding: "b" },
    onForm,
    "undo",
    true,
  );
  assert.ok(typeof next !== "string");
  const edit = next.profileEdits.generic as Record<string, unknown>;
  assert.deepEqual(edit.ten_to_fifteen_keys, { "10": "x" });
  assert.equal(edit.undo, "backspace");
  const profile = profilesWith(next.profileEdits).get("generic");
  assert.ok(profile);
  assert.equal(isKeyVerified(profile, "undo"), true);
  assert.equal(isKeyVerified(profile, "skip"), true);
  assert.equal(isKeyVerified(profile, "bleeding"), true);
});

test("marking one key drops the check on a key the form changed", () => {
  const settings = savedWith({ skip: "right", verified: { skip: true } });
  const next = withVerifiedFlag(
    settings,
    "generic",
    { undo: "backspace", skip: "tab" },
    new Set(["undo", "skip"]),
    "undo",
    true,
  );
  assert.ok(typeof next !== "string");
  const profile = profilesWith(next.profileEdits).get("generic");
  assert.ok(profile);
  assert.equal(isKeyVerified(profile, "skip"), false);
  assert.equal(isKeyVerified(profile, "undo"), true);
});

test("unmarking clears one check; window and program mark together", () => {
  const settings = savedWith({ verified: { undo: true, skip: true } });
  const off = withVerifiedFlag(
    settings,
    "generic",
    {},
    new Set(),
    "undo",
    false,
  );
  assert.ok(typeof off !== "string");
  const offProfile = profilesWith(off.profileEdits).get("generic");
  assert.ok(offProfile);
  assert.equal(isKeyVerified(offProfile, "undo"), false);
  assert.equal(isKeyVerified(offProfile, "skip"), true);
  const both = withVerifiedFlag(
    settings,
    "generic",
    { window_match: "Eaglesoft", program_match: "Eaglesoft.exe" },
    new Set(["window_match", "program_match"]),
    ["window_match", "program_match"],
    true,
  );
  assert.ok(typeof both !== "string");
  const bothProfile = profilesWith(both.profileEdits).get("generic");
  assert.ok(bothProfile);
  assert.equal(isKeyVerified(bothProfile, "window_match"), true);
  assert.equal(isKeyVerified(bothProfile, "program_match"), true);
});

test("an invalid form value is refused, not saved with a check", () => {
  const result = withVerifiedFlag(
    savedWith({}),
    "generic",
    { undo: "ctrl+ctrl+x" },
    new Set(["undo"]),
    "undo",
    true,
  );
  assert.equal(typeof result, "string");
  assert.equal(
    typeof formProfile(
      savedWith({}),
      "generic",
      { undo: "ctrl+ctrl+x" },
      new Set(["undo"]),
    ),
    "string",
  );
  const fine = formProfile(
    savedWith({}),
    "generic",
    { undo: "delete" },
    new Set(["undo"]),
  );
  assert.ok(typeof fine !== "string");
  assert.equal(fine.undo, "delete");
});

test("countdown ticks each second and stops on cancel", async () => {
  const ticks: number[] = [];
  const done = await countdown(
    3,
    (left) => ticks.push(left),
    () => false,
    async () => {},
  );
  assert.equal(done, true);
  assert.deepEqual(ticks, [3, 2, 1]);
  let cancel = false;
  const seen: number[] = [];
  const stopped = await countdown(
    3,
    (left) => {
      seen.push(left);
      if (left === 2) cancel = true;
    },
    () => cancel,
    async () => {},
  );
  assert.equal(stopped, false);
  assert.deepEqual(seen, [3, 2]);
});

test("INV-3: a control character at either end of a program name drops it, not just trims it", () => {
  for (const programName of [
    "\ndental.exe",
    "dental.exe\n",
    "dental.exe\r",
    "\tdental.exe",
    "dental.exe\u007f",
  ])
    assert.equal(
      parseForegroundReport({ ...blocked, programName }).programName,
      null,
      JSON.stringify(programName),
    );
  assert.equal(
    parseForegroundReport({ ...blocked, programName: " dental.exe " })
      .programName,
    "dental.exe",
  );
});

const testerForm = (values: Record<string, string>): SettingsForm => ({
  field: () => ({ value: "", placeholder: "" }),
  keyFields: () =>
    Object.entries(values).map(([key, value]) => ({ value, dataset: { key } })),
});

const countingInvoke = (): { calls: string[]; invoke: never } => {
  const calls: string[] = [];
  const invoke = (async (command: string) => {
    calls.push(command);
    return "OK";
  }) as never;
  return { calls, invoke };
};

// why: Eaglesoft ships "Perio Exam"; a cleared field on the form must not quietly test into that window.
test("INV-4: a cleared window or program filter on the form types nothing, even with a shipped default", async () => {
  const settings = settingsFrom(JSON.stringify({ env: {}, profileEdits: {} }));
  for (const values of [
    { window_match: "", program_match: "office.exe", bleeding: "b" },
    { window_match: "Perio Exam", program_match: "  ", bleeding: "b" },
  ]) {
    const profile = testerProfile(settings, "eaglesoft", testerForm(values));
    assert.ok(typeof profile !== "string", String(profile));
    assert.ok(keyTestRefusal("bleeding", profile));
    const { calls, invoke } = countingInvoke();
    const result = await runKeyTest("bleeding", profile, invoke);
    assert.equal(result.ok, false);
    assert.deepEqual(calls, [], JSON.stringify(values));
  }
  const full = testerProfile(
    settings,
    "eaglesoft",
    testerForm({
      window_match: "Perio Exam",
      program_match: "office.exe",
      bleeding: "b",
    }),
  );
  assert.ok(typeof full !== "string");
  assert.equal(keyTestRefusal("bleeding", full), null);
  const { calls, invoke } = countingInvoke();
  assert.equal((await runKeyTest("bleeding", full, invoke)).ok, true);
  assert.deepEqual(calls, ["test_send_keys"]);
});

const onA = {
  window_match: "Perio Exam",
  program_match: "a.exe",
  bleeding: "b",
  undo: "backspace",
};

for (const [what, move] of [
  ["program", { program_match: "b.exe" }],
  ["window", { window_match: "Other Exam" }],
] as const) {
  test(`marking the window and program after moving the ${what} drops the saved key checks`, () => {
    const settings = settingsFrom(
      JSON.stringify({
        env: {},
        profileEdits: {
          eaglesoft: { ...onA, verified: { bleeding: true, undo: true } },
        },
      }),
    );
    const formValues = { ...onA, ...move };
    const next = withVerifiedFlag(
      settings,
      "eaglesoft",
      formValues,
      new Set(Object.keys(formValues)),
      ["window_match", "program_match"],
      true,
    );
    assert.ok(typeof next !== "string");
    const profile = profilesWith(next.profileEdits).get("eaglesoft");
    assert.ok(profile);
    assert.equal(isKeyVerified(profile, "program_match"), true);
    assert.equal(isKeyVerified(profile, "bleeding"), false);
    assert.equal(isKeyVerified(profile, "undo"), false);
    const one = withVerifiedFlag(
      settings,
      "eaglesoft",
      formValues,
      new Set(Object.keys(formValues)),
      "skip",
      true,
    );
    assert.ok(typeof one !== "string");
    const oneProfile = profilesWith(one.profileEdits).get("eaglesoft");
    assert.ok(oneProfile);
    assert.equal(isKeyVerified(oneProfile, "bleeding"), false);
    assert.equal(isKeyVerified(oneProfile, "skip"), true);
  });
}

const customKeys = {
  "10": "f10",
  "11": "alt+1",
  "12": "alt+2",
  "13": "alt+3",
  "14": "alt+4",
  "15": "alt+5",
};

// why: six custom keys cannot be checked by one 12 mm test, so none of them may be unlocked by it.
test("a custom 10 to 15 list cannot be tested or marked verified, only unmarked", async () => {
  const profile = withKeys({
    ten_to_fifteen: "custom",
    ten_to_fifteen_keys: customKeys,
  } as Partial<Profile>);
  const plan = buildKeyTestPlan("ten_to_fifteen", profile);
  assert.equal(plan.ok, false);
  assert.match(plan.ok ? "" : plan.error, /six/);
  assert.equal(keyTestSignature("ten_to_fifteen", profile), null);
  const { calls, invoke } = countingInvoke();
  assert.equal((await runKeyTest("ten_to_fifteen", profile, invoke)).ok, false);
  assert.deepEqual(calls, []);
  const settings = savedWith({
    window_match: "Eaglesoft",
    program_match: "Eaglesoft.exe",
    ten_to_fifteen: "custom",
    ten_to_fifteen_keys: customKeys,
    verified: { ten_to_fifteen: true },
  });
  const onForm = new Set(["window_match", "program_match", "ten_to_fifteen"]);
  const formValues = {
    window_match: "Eaglesoft",
    program_match: "Eaglesoft.exe",
    ten_to_fifteen: "custom",
  } as Partial<Profile>;
  const mark = withVerifiedFlag(
    settings,
    "generic",
    formValues,
    onForm,
    "ten_to_fifteen",
    true,
  );
  assert.equal(typeof mark, "string");
  const unmark = withVerifiedFlag(
    settings,
    "generic",
    formValues,
    onForm,
    "ten_to_fifteen",
    false,
  );
  assert.ok(typeof unmark !== "string");
  const after = profilesWith(unmark.profileEdits).get("generic");
  assert.ok(after);
  assert.equal(isKeyVerified(after, "ten_to_fifteen"), false);
});

type Gate = {
  wait: Wait;
  next: () => Promise<() => void>;
  count: () => number;
};

// why: a wait that holds until the test releases it, so no real timer runs.
function gate(): Gate {
  const held: Array<() => void> = [];
  let calls = 0;
  let wake: (() => void) | null = null;
  return {
    wait: () =>
      new Promise<void>((done) => {
        calls += 1;
        held.push(done);
        wake?.();
      }),
    next: async () => {
      while (held.length === 0)
        await new Promise<void>((woke) => {
          wake = woke;
        });
      wake = null;
      const release = held.shift();
      if (!release) throw new Error("no wait held");
      return release;
    },
    count: () => calls,
  };
}

type Pending = {
  command: string;
  answer: (value: unknown) => void;
  fail: () => void;
};

function slowInvoke() {
  const pending: Pending[] = [];
  const commands: string[] = [];
  let wake: (() => void) | null = null;
  const invoke = ((command: string) =>
    new Promise((answer, fail) => {
      commands.push(command);
      pending.push({ command, answer, fail: () => fail(new Error("x")) });
      wake?.();
    })) as never;
  const next = async (): Promise<Pending> => {
    while (pending.length === 0)
      await new Promise<void>((woke) => {
        wake = woke;
      });
    wake = null;
    const call = pending.shift();
    if (!call) throw new Error("no call pending");
    return call;
  };
  return { invoke, next, commands };
}

function fakeView() {
  const state = {
    testStatus: "",
    detectStatus: "",
    tone: "" as "" | "warn",
    cancelShown: false,
    useProgramShown: false,
    programMatch: "",
    tones: [] as string[],
    testNotes: [] as string[],
  };
  const view: OnboardingView = {
    testStatus: (text) => {
      state.testStatus = text;
      state.testNotes.push(text);
    },
    detectStatus: (text) => {
      state.detectStatus = text;
    },
    detectTone: (tone) => {
      state.tone = tone;
      state.tones.push(tone);
    },
    showDetectCancel: (shown) => {
      state.cancelShown = shown;
    },
    showUseProgram: (shown) => {
      state.useProgramShown = shown;
    },
    setProgramMatch: (name) => {
      state.programMatch = name;
    },
    render: () => {},
  };
  return { view, state };
}

function setup(profile: () => Profile | string = () => withKeys({})) {
  const g = gate();
  const calls = slowInvoke();
  const { view, state } = fakeView();
  const onboarding = createOnboarding({
    view,
    invoke: calls.invoke,
    profile,
    filters: () => ({
      windowMatch: "Eaglesoft",
      programMatch: "Eaglesoft.exe",
    }),
    wait: g.wait,
  });
  return { g, calls, state, onboarding };
}

const stepFor = (pick: (step: KeyTestStep) => boolean): KeyTestStep => {
  const step = KEY_TEST_STEPS.find(pick);
  if (!step) throw new Error("no such key test step");
  return step;
};
const undoStep = stepFor((step) => step.id === "undo");
const tensStep = stepFor((step) => step.field === "ten_to_fifteen");

async function finishCountdown(g: Gate): Promise<void> {
  for (let i = 0; i < 3; i += 1) (await g.next())();
}

const wrongProgram = {
  ...blocked,
  programName: "Other.exe",
  programMatches: false,
  titleMatches: false,
  uipiStatus: "ok",
};

async function warnedDetect(s: ReturnType<typeof setup>): Promise<void> {
  const run = s.onboarding.detect();
  await finishCountdown(s.g);
  (await s.calls.next()).answer(wrongProgram);
  await run;
  assert.equal(s.state.tone, "warn");
  assert.equal(s.state.useProgramShown, true);
}

test("R1.5: a profile switch during a test countdown types nothing and shows nothing", async () => {
  const s = setup();
  const run = s.onboarding.sendTest(undoStep);
  const release = await s.g.next();
  s.onboarding.switchProfile();
  release();
  await run;
  assert.deepEqual(s.calls.commands, []);
  assert.equal(s.state.testStatus, "");
  assert.equal(s.onboarding.testing, false);
});

test("R1.5: a test reply arriving after a profile switch marks and shows nothing", async () => {
  const s = setup();
  const run = s.onboarding.sendTest(undoStep);
  await finishCountdown(s.g);
  const call = await s.calls.next();
  assert.equal(call.command, "test_send_keys");
  s.onboarding.switchProfile();
  call.answer("OK");
  await run;
  assert.equal(s.onboarding.testedSignature("undo"), undefined);
  assert.equal(s.state.testStatus, "");
});

test("R1.5: a window check reply arriving after a profile switch changes nothing", async () => {
  const s = setup();
  const run = s.onboarding.detect();
  await finishCountdown(s.g);
  const call = await s.calls.next();
  s.onboarding.switchProfile();
  call.answer(wrongProgram);
  await run;
  assert.equal(s.state.detectStatus, "");
  assert.equal(s.state.tone, "");
  assert.equal(s.state.useProgramShown, false);
  assert.equal(s.state.cancelShown, false);
  assert.equal(s.onboarding.detected, null);
});

test("R1.5: a profile switch during the window check countdown never reads the window", async () => {
  const s = setup();
  const run = s.onboarding.detect();
  const release = await s.g.next();
  s.onboarding.switchProfile();
  release();
  await run;
  assert.deepEqual(s.calls.commands, []);
  assert.equal(s.state.detectStatus, "");
});

test("R1.6: an invalid test refuses at once, before any countdown, and types nothing", async () => {
  for (const edit of [
    { window_match: " " },
    { program_match: "" },
    { ten_to_fifteen: "custom" as const },
  ]) {
    const s = setup(() => withKeys(edit));
    const run = s.onboarding.sendTest(
      edit.ten_to_fifteen ? tensStep : undoStep,
    );
    assert.equal(s.g.count(), 0);
    await run;
    assert.deepEqual(s.calls.commands, []);
    assert.notEqual(s.state.testStatus, "");
    assert.equal(s.onboarding.testing, false);
  }
  const unset = setup(() => withKeys({ undo: "" }));
  const run = unset.onboarding.sendTest(undoStep);
  assert.equal(unset.g.count(), 0);
  await run;
  assert.deepEqual(unset.calls.commands, []);
  assert.match(unset.state.testStatus, /No key is set/);
});

test("R1.7: the warning tone clears on a new check, cancel, use program, a mark, and a profile switch", async () => {
  const clears: Array<[string, (s: ReturnType<typeof setup>) => void]> = [
    ["new check", (s) => void s.onboarding.detect()],
    ["cancel", (s) => s.onboarding.cancelDetect()],
    ["use program", (s) => s.onboarding.useProgram()],
    ["mark", (s) => s.onboarding.targetMarked(MARKED)],
    ["profile switch", (s) => s.onboarding.switchProfile()],
  ];
  for (const [name, clear] of clears) {
    const s = setup();
    await warnedDetect(s);
    clear(s);
    assert.equal(s.state.tone, "", name);
  }
  const failed = setup();
  await warnedDetect(failed);
  failed.onboarding.targetMarked("Could not save the check. Try again.");
  assert.equal(failed.state.tone, "warn");
});

test("use program fills in the detected program name", async () => {
  const s = setup();
  await warnedDetect(s);
  s.onboarding.useProgram();
  assert.equal(s.state.programMatch, "Other.exe");
  assert.equal(s.state.useProgramShown, false);
});

test("R2.2: cancel while the window check waits for a reply says Cancelled and drops the reply", async () => {
  const s = setup();
  const run = s.onboarding.detect();
  await finishCountdown(s.g);
  const call = await s.calls.next();
  assert.match(s.state.detectStatus, /Checking in 1/);
  assert.equal(s.state.cancelShown, true);
  s.onboarding.cancelDetect();
  assert.equal(s.state.detectStatus, "Cancelled.");
  assert.equal(s.state.cancelShown, false);
  call.answer(wrongProgram);
  await run;
  assert.equal(s.state.detectStatus, "Cancelled.");
  assert.equal(s.state.tone, "");
  assert.equal(s.state.useProgramShown, false);
  assert.equal(s.onboarding.detected, null);
});

test("R2.3: a custom 10 to 15 list previews as custom, not as not set", () => {
  assert.equal(
    testerPreview(tensStep.id, withKeys({ ten_to_fifteen: "custom" })),
    "custom (not testable here)",
  );
  assert.equal(testerPreview(tensStep.id, "bad keys"), "fix the keys above");
  assert.equal(
    testerPreview("undo", withKeys({})),
    (buildKeyTestPlan("undo", withKeys({})) as { preview: string }).preview,
  );
  assert.equal(testerPreview("undo", withKeys({ undo: "" })), "not set");
});

const clinicProfile = {
  name: "clinic",
  label: "Clinic",
  window_match: "Chart",
  program_match: "chart.exe",
  ten_to_fifteen: "two_digits",
  after_each_depth: "none",
  bleeding: "b",
  undo: "backspace",
  skip: "right",
  inter_key_delay_ms: 40,
  bleeding_steps_back_first: false,
  verified: { window_match: true, program_match: true, bleeding: true },
};

const clinicSettings = (): Settings =>
  settingsFrom(
    JSON.stringify({ env: {}, customProfiles: { clinic: clinicProfile } }),
  );

test("the key tester reads a custom profile with the form's values", () => {
  const form: SettingsForm = {
    field: () => ({ value: "", placeholder: "" }),
    keyFields: () => [
      { value: "n", dataset: { key: "bleeding" } },
      { value: "", dataset: { key: "window_match" } },
    ],
  };
  const profile = testerProfile(clinicSettings(), "clinic", form);
  assert.ok(typeof profile !== "string", String(profile));
  assert.equal(profile.bleeding, "n");
  assert.equal(profile.window_match, "", "a cleared filter is never filled in");
  assert.equal(profile.program_match, "chart.exe");
});

test("marking a custom profile's key saves the check in the profile itself", () => {
  const values = { bleeding: "b", undo: "backspace" };
  const next = withVerifiedFlag(
    clinicSettings(),
    "clinic",
    values,
    new Set(Object.keys(values)),
    "undo",
    true,
  );
  assert.ok(typeof next !== "string", String(next));
  assert.equal("clinic" in next.profileEdits, false);
  const verified = next.customProfiles?.clinic?.verified;
  assert.equal(verified?.undo, true);
  assert.equal(verified?.bleeding, true);
  assert.equal(verified?.window_match, true);
});

for (const [what, move] of [
  ["program", { program_match: "other.exe" }],
  ["window", { window_match: "Other Chart" }],
] as const) {
  test(`marking a custom profile's window and program after moving the ${what} drops its key checks`, () => {
    const values = {
      window_match: "Chart",
      program_match: "chart.exe",
      bleeding: "b",
      ...move,
    };
    const next = withVerifiedFlag(
      clinicSettings(),
      "clinic",
      values,
      new Set(Object.keys(values)),
      ["window_match", "program_match"],
      true,
    );
    assert.ok(typeof next !== "string", String(next));
    const profile = profilesWith(next.profileEdits, next.customProfiles).get(
      "clinic",
    );
    assert.ok(profile);
    assert.equal(isKeyVerified(profile, "program_match"), true);
    assert.equal(isKeyVerified(profile, "window_match"), true);
    assert.equal(isKeyVerified(profile, "bleeding"), false);
  });
}

const macChrome = {
  supported: true,
  hasWindow: true,
  programName: "Google Chrome",
  titleMatches: true,
  programMatches: true,
  selfElevated: null,
  targetElevation: "unknown",
  uipiStatus: "unknown",
  accessibilityGranted: true,
};

const accessibilityOff = {
  supported: true,
  hasWindow: false,
  accessibilityGranted: false,
};

test("the Accessibility answer is read only as a yes or no from a supported OS", () => {
  assert.equal(parseForegroundReport(macChrome).accessibilityGranted, true);
  assert.equal(
    parseForegroundReport(accessibilityOff).accessibilityGranted,
    false,
  );
  assert.equal(parseForegroundReport(blocked).accessibilityGranted, null);
  assert.equal(
    parseForegroundReport({ ...macChrome, accessibilityGranted: "yes" })
      .accessibilityGranted,
    null,
  );
  assert.equal(
    parseForegroundReport({ ...accessibilityOff, supported: false })
      .accessibilityGranted,
    null,
  );
});

test("macOS with Accessibility off says how to turn it on, and nothing about Windows", () => {
  const text = describeForeground(
    parseForegroundReport(accessibilityOff),
    "Eaglesoft",
  );
  assert.equal(text, ACCESSIBILITY_WARNING);
  assert.match(text, /Privacy & Security > Accessibility/);
  assert.doesNotMatch(text, /administrator|Windows/);
});

test("macOS with Accessibility on shows the match without Windows admin notes", () => {
  const text = describeForeground(parseForegroundReport(macChrome), "Chrome");
  assert.match(text, /In front: Google Chrome\./);
  assert.match(text, /title matches/);
  assert.doesNotMatch(text, /Windows|administrator/);
  const windows = describeForeground(
    parseForegroundReport({ ...blocked, uipiStatus: "unknown" }),
    "Eaglesoft",
  );
  assert.match(windows, /could not tell whether Windows/);
  assert.match(
    describeForeground(parseForegroundReport({ supported: false }), "X"),
    /needs Windows or macOS/,
  );
});

test("a window can be marked only when every check passed for the profile on screen", () => {
  const profile = withKeys({});
  const target = targetSignature(profile);
  const at = (raw: Record<string, unknown>) => ({
    report: parseForegroundReport(raw),
    target,
  });
  assert.equal(canMarkTarget(at(macChrome), profile), true);
  assert.equal(
    canMarkTarget(at({ ...blocked, uipiStatus: "ok" }), profile),
    true,
  );
  assert.equal(canMarkTarget(null, profile), false);
  assert.equal(canMarkTarget(at(macChrome), "bad keys"), false);
  assert.equal(canMarkTarget(at(blocked), profile), false);
  assert.equal(
    canMarkTarget(at({ ...macChrome, titleMatches: false }), profile),
    false,
  );
  assert.equal(
    canMarkTarget(at({ ...macChrome, programMatches: false }), profile),
    false,
  );
  assert.equal(
    canMarkTarget(
      {
        report: {
          ...parseForegroundReport(macChrome),
          accessibilityGranted: false,
        },
        target,
      },
      profile,
    ),
    false,
  );
  assert.equal(
    canMarkTarget(at(macChrome), withKeys({ program_match: "Other.exe" })),
    false,
  );
});

test("a window check with Accessibility off warns and cannot be marked", async () => {
  const s = setup();
  const run = s.onboarding.detect();
  await finishCountdown(s.g);
  (await s.calls.next()).answer(accessibilityOff);
  await run;
  assert.equal(s.state.detectStatus, ACCESSIBILITY_WARNING);
  assert.equal(s.state.tone, "warn");
  assert.equal(s.state.useProgramShown, false);
  assert.equal(canMarkTarget(s.onboarding.detected, withKeys({})), false);
});

test("a passing macOS window check shows no warning tone", async () => {
  const s = setup();
  const run = s.onboarding.detect();
  await finishCountdown(s.g);
  (await s.calls.next()).answer(macChrome);
  await run;
  assert.equal(s.state.tone, "");
  assert.equal(canMarkTarget(s.onboarding.detected, withKeys({})), true);
});

test("INV-4: Cancel while the tester is typing tells Rust to stop at once, and the run ends cancelled, never passed", async () => {
  for (const reply of ["STOPPED 1", "OK"]) {
    const s = setup();
    const run = s.onboarding.sendTest(undoStep);
    await finishCountdown(s.g);
    const call = await s.calls.next();
    assert.equal(call.command, "test_send_keys");
    s.onboarding.cancelTest();
    // why: checked before the test call answers, so a Stop that only waits for the reply is caught.
    assert.deepEqual(s.calls.commands, ["test_send_keys", "stop_test_typing"]);
    const stop = await s.calls.next();
    assert.equal(stop.command, "stop_test_typing");
    stop.answer(undefined);
    call.answer(reply);
    await run;
    assert.equal(s.onboarding.testing, false, reply);
    assert.equal(s.onboarding.testedSignature("undo"), undefined, reply);
    assert.match(s.state.testStatus, /^Cancelled/, reply);
    assert.doesNotMatch(s.state.testStatus, /Mark verified/, reply);
  }
});

test("INV-4: a cancelled run's STOPPED reply shows how many keys went out", async () => {
  const s = setup();
  const run = s.onboarding.sendTest(undoStep);
  await finishCountdown(s.g);
  const call = await s.calls.next();
  s.onboarding.cancelTest();
  call.answer("STOPPED 0");
  await run;
  assert.match(s.state.testStatus, /Stopped after 0 of 1 keys/);
});

test("INV-4: a failed stop_test_typing call does not break Cancel", async () => {
  const s = setup();
  const run = s.onboarding.sendTest(undoStep);
  await finishCountdown(s.g);
  const call = await s.calls.next();
  s.onboarding.cancelTest();
  assert.deepEqual(s.calls.commands, ["test_send_keys", "stop_test_typing"]);
  (await s.calls.next()).fail();
  call.answer("STOPPED 0");
  await run;
  assert.equal(s.onboarding.testing, false);
  assert.match(s.state.testStatus, /^Cancelled/);
});

test("INV-4: a profile switch while the tester is typing tells Rust to stop", async () => {
  const s = setup();
  const run = s.onboarding.sendTest(undoStep);
  await finishCountdown(s.g);
  const call = await s.calls.next();
  s.onboarding.switchProfile();
  assert.deepEqual(s.calls.commands, ["test_send_keys", "stop_test_typing"]);
  call.answer("STOPPED 0");
  await run;
  assert.equal(s.state.testStatus, "");
});

test("INV-4: Cancel during the countdown sends no stop call, since nothing is typing", async () => {
  const s = setup();
  const run = s.onboarding.sendTest(undoStep);
  const release = await s.g.next();
  s.onboarding.cancelTest();
  release();
  await run;
  assert.deepEqual(s.calls.commands, []);
  assert.equal(s.state.testStatus, "Cancelled. Nothing was typed.");
});

test("INV-3: Mark verified refuses to save a window title that names a patient", () => {
  const next = withVerifiedFlag(
    settingsFrom(""),
    "eaglesoft",
    { window_match: "Perio Exam for - Jane Doe (12345)" },
    new Set(["window_match"]),
    "window_match",
    true,
  );
  assert.equal(next, PATIENT_TITLE_ERROR);
  const ok = withVerifiedFlag(
    settingsFrom(""),
    "eaglesoft",
    { window_match: "Perio Exam" },
    new Set(["window_match"]),
    "window_match",
    true,
  );
  assert.equal(typeof ok, "object");
});
