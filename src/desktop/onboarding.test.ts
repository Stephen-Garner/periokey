import { test } from "node:test";
import assert from "node:assert/strict";
import { isKeyVerified, type Profile } from "../keymap.ts";
import { parseBaaAck } from "../config.ts";
import { profilesWith, settingsFrom, type Settings } from "./host.ts";
import type { SettingsForm } from "./save-form.ts";
import {
  KEY_TEST_STEPS,
  UIPI_WARNING,
  buildKeyTestPlan,
  countdown,
  describeForeground,
  detectForeground,
  formProfile,
  keyTestRefusal,
  keyTestSignature,
  parseForegroundReport,
  runKeyTest,
  targetSignature,
  testerProfile,
  updateBaaAckEnv,
  withVerifiedFlag,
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
