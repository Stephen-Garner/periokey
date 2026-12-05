import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeActions } from "../keymap.ts";
import {
  profilesSafe,
  profilesWith,
  settingsFrom,
  type KeyStatus,
  type Settings,
} from "./host.ts";
import { withVerifiedFlag } from "./onboarding.ts";
import {
  BAD_HOTKEY,
  MIC_UNPLUGGED_HINT,
  createMicList,
  micOptions,
  saveForm,
  showKeyStatus,
  type Field,
  type FieldId,
  type MicInput,
  type MicView,
  type SettingsForm,
} from "./save-form.ts";
import { PATIENT_TITLE_ERROR } from "./custom-profiles.ts";

function fakeForm(values: Record<FieldId, string>): {
  form: SettingsForm;
  fields: Record<FieldId, Field>;
} {
  const fields = Object.fromEntries(
    Object.entries(values).map(([id, value]) => [
      id,
      { value, placeholder: "" },
    ]),
  ) as Record<FieldId, Field>;
  return { fields, form: { field: (id) => fields[id], keyFields: () => [] } };
}

// why: a key that saved while settings.json did not must keep the user's unsaved choices for the retry.
test("a partial save failure keeps the edited form, and Save again writes the edited choice", async () => {
  const old = settingsFrom(
    '{"env":{"STT_PROVIDER":"deepgram","PERIOKEY_HOTKEY":"F9","PMS_PROFILE":"eaglesoft"}}',
  );
  const { form, fields } = fakeForm({
    provider: "openai",
    openaiKey: "sk-new",
    deepgramKey: "",
    hotkey: "F8",
    profile: "generic",
    mic: "",
  });
  const written: string[] = [];
  let failSave = true;
  const invoke = async <T>(
    command: string,
    args?: Record<string, unknown>,
  ): Promise<T> => {
    if (command === "save_settings") {
      if (failSave) throw new Error("disk full");
      written.push(String(args?.json));
    }
    return (
      command === "api_key_status" ? { openai: true, deepgram: true } : null
    ) as T;
  };
  let saved: KeyStatus = { openai: false, deepgram: true };
  let settings: Settings = old;
  let announced = 0;
  const deps = () => ({
    form,
    settings,
    invoke,
    keysSaved: (status: KeyStatus) => {
      saved = status;
    },
    refill: (next: Settings) => {
      settings = next;
      fields.provider.value = String(settings.env.STT_PROVIDER);
      fields.hotkey.value = String(settings.env.PERIOKEY_HOTKEY);
      fields.profile.value = String(settings.env.PMS_PROFILE);
      showKeyStatus(form, saved);
    },
    announce: async () => {
      announced += 1;
    },
  });

  const first = await saveForm(deps());
  assert.match(first, /Keys saved, but the other settings could not be saved/);
  assert.equal(fields.provider.value, "openai");
  assert.equal(fields.hotkey.value, "F8");
  assert.equal(fields.profile.value, "generic");
  assert.equal(fields.openaiKey.value, "");
  assert.equal(fields.openaiKey.placeholder, "saved (hidden)");
  assert.deepEqual(saved, { openai: true, deepgram: true });
  assert.equal(settings, old);
  assert.equal(announced, 1);

  failSave = false;
  assert.equal(await saveForm(deps()), "Saved.");
  const env = JSON.parse(written[0] ?? "{}").env;
  assert.equal(env.STT_PROVIDER, "openai");
  assert.equal(env.PERIOKEY_HOTKEY, "F8");
  assert.equal(env.PMS_PROFILE, "generic");
  assert.equal(announced, 2);
});

// why: the first key reached the password store, so the pill must reload it even though the second failed.
test("when the second key fails after the first saved, the pill is told and only the failed key stays typed", async () => {
  const { form, fields } = fakeForm({
    provider: "openai",
    openaiKey: "sk-new",
    deepgramKey: "dg-new",
    hotkey: "F9",
    profile: "eaglesoft",
    mic: "",
  });
  const commands: string[] = [];
  const invoke = async <T>(
    command: string,
    args?: Record<string, unknown>,
  ): Promise<T> => {
    commands.push(command);
    if (command === "set_api_key" && args?.name === "DEEPGRAM_API_KEY")
      throw new Error("store locked");
    return (
      command === "api_key_status" ? { openai: true, deepgram: false } : null
    ) as T;
  };
  let saved: KeyStatus = { openai: false, deepgram: false };
  let announced = 0;
  let refilled = 0;
  const note = await saveForm({
    form,
    settings: settingsFrom(""),
    invoke,
    keysSaved: (status) => {
      saved = status;
    },
    refill: () => {
      refilled += 1;
    },
    announce: async () => {
      announced += 1;
    },
  });
  assert.match(
    note,
    /Saved OPENAI_API_KEY, but could not save DEEPGRAM_API_KEY/,
  );
  assert.equal(announced, 1);
  assert.equal(refilled, 0);
  assert.deepEqual(saved, { openai: true, deepgram: false });
  assert.equal(fields.openaiKey.value, "");
  assert.equal(fields.openaiKey.placeholder, "saved (hidden)");
  assert.equal(fields.deepgramKey.value, "dg-new");
  assert.equal(commands.includes("save_settings"), false);
});

function keyForm(
  values: Record<string, string>,
  profile = "eaglesoft",
): SettingsForm {
  const { form } = fakeForm({
    provider: "deepgram",
    openaiKey: "",
    deepgramKey: "",
    hotkey: "F9",
    profile,
    mic: "",
  });
  return {
    ...form,
    keyFields: () =>
      Object.entries(values).map(([key, value]) => ({
        value,
        dataset: { key },
      })),
  };
}

async function saveEdit(
  settings: Settings,
  values: Record<string, string>,
  profile?: string,
): Promise<{ note: string; next: Settings | null }> {
  let next: Settings | null = null;
  const note = await saveForm({
    form: keyForm(values, profile),
    settings,
    invoke: async <T>() => null as T,
    keysSaved: () => {},
    refill: (saved) => {
      next = saved;
    },
    announce: async () => {},
  });
  return { note, next };
}

// why: the form has no field for checks or the 10 to 15 key list, so Save must not wipe them.
test("Save keeps a key's check and the 10 to 15 key list when the form leaves them alone", async () => {
  const keys = {
    "10": "f10",
    "11": "alt+1",
    "12": "alt+2",
    "13": "alt+3",
    "14": "alt+4",
    "15": "alt+5",
  };
  const settings = settingsFrom(
    JSON.stringify({
      profileEdits: {
        eaglesoft: {
          bleeding: "alt+g",
          ten_to_fifteen: "custom",
          ten_to_fifteen_keys: keys,
          verified: { bleeding: true, ten_to_fifteen: true },
        },
      },
    }),
  );
  const { note, next } = await saveEdit(settings, {
    bleeding: "alt+g",
    ten_to_fifteen: "custom",
    skip: "right",
  });
  assert.equal(note, "Saved.");
  const edit = next?.profileEdits.eaglesoft;
  assert.deepEqual(edit?.ten_to_fifteen_keys, keys);
  assert.deepEqual(edit?.verified, { ten_to_fifteen: true, bleeding: true });
});

test("Save drops a key's check when the form changes that key", async () => {
  const settings = settingsFrom(
    JSON.stringify({
      profileEdits: {
        eaglesoft: { bleeding: "alt+g", verified: { bleeding: true } },
      },
    }),
  );
  const { next } = await saveEdit(settings, { bleeding: "g" });
  const edit = next?.profileEdits.eaglesoft;
  assert.deepEqual(edit?.verified, {});
  assert.equal(
    profilesWith(next?.profileEdits ?? {}).get("eaglesoft")?.verified?.bleeding,
    false,
  );
});

// why: these are the 8 key fields desktop/settings.html shows; it has none for after_each_depth or stepping back.
const SETTINGS_PAGE_FIELDS = {
  window_match: "Perio Exam",
  program_match: "Eaglesoft.exe",
  bleeding: "b",
  undo: "backspace",
  skip: "right",
  prev_tooth: "left",
  ten_to_fifteen: "two_digits",
  inter_key_delay_ms: "40",
};

test("Save from the real Settings page keeps saved values and checks it has no field for", async () => {
  const settings = settingsFrom(
    JSON.stringify({
      profileEdits: {
        generic: {
          window_match: "Perio Exam",
          program_match: "Eaglesoft.exe",
          after_each_depth: "tab",
          bleeding_steps_back_first: true,
          verified: { after_each_depth: true, bleeding: true },
        },
      },
    }),
  );
  let next: Settings | null = null;
  const note = await saveForm({
    form: keyForm(SETTINGS_PAGE_FIELDS, "generic"),
    settings,
    invoke: async <T>() => null as T,
    keysSaved: () => {},
    refill: (saved) => {
      next = saved;
    },
    announce: async () => {},
  });
  assert.equal(note, "Saved.");
  const saved = (next as Settings | null)?.profileEdits.generic;
  assert.equal(saved?.after_each_depth, "tab");
  assert.equal(saved?.bleeding_steps_back_first, true);
  assert.equal(saved?.verified?.after_each_depth, true);
  const profile = profilesWith(
    (next as Settings | null)?.profileEdits ?? {},
  ).get("generic");
  assert.ok(profile);
  assert.equal(profile.verified?.after_each_depth, true);
  assert.deepEqual(
    encodeActions([{ type: "depth", value: 3 }, { type: "bleeding" }], profile),
    [
      { key: "3", mods: [] },
      { key: "tab", mods: [] },
      { key: "left", mods: [] },
      { key: "b", mods: [] },
      { key: "right", mods: [] },
    ],
  );
});

for (const verified of [null, [], "yes"]) {
  test(`Save repairs a settings file whose saved checks are ${JSON.stringify(verified)} instead of crashing`, async () => {
    const settings = settingsFrom(
      JSON.stringify({ profileEdits: { eaglesoft: { verified } } }),
    );
    const { note, next } = await saveEdit(settings, SETTINGS_PAGE_FIELDS);
    assert.equal(note, "Saved.");
    assert.equal(next?.profileEdits.eaglesoft?.verified, undefined);
    assert.ok(profilesWith(next?.profileEdits ?? {}).get("eaglesoft"));
  });
}

// why: Settings has no field for these, so an invalid saved value must not block every later Save; a check on a dropped value or companion goes too.
for (const [field, bad, check] of [
  ["after_each_depth", "invalid", "after_each_depth"],
  ["bleeding_steps_back_first", "yes", "bleeding"],
  ["ten_to_fifteen_keys", { "10": "not a key!" }, "ten_to_fifteen"],
  ["ten_to_fifteen_keys", null, "ten_to_fifteen"],
  ["bleeding_steps_back_first", null, "bleeding"],
] as const) {
  test(`Save drops an invalid hidden ${field} (${JSON.stringify(bad)}) and its check, and keeps the valid hidden values`, async () => {
    const settings = settingsFrom(
      JSON.stringify({
        profileEdits: {
          eaglesoft: {
            window_match: "Perio Exam",
            program_match: "Eaglesoft.exe",
            ten_to_fifteen: "two_digits",
            after_each_depth: "tab",
            bleeding_steps_back_first: true,
            [field]: bad,
            verified: {
              ten_to_fifteen: true,
              after_each_depth: true,
              bleeding: true,
            },
          },
        },
      }),
    );
    const { note, next } = await saveEdit(settings, SETTINGS_PAGE_FIELDS);
    assert.equal(note, "Saved.");
    const saved = next?.profileEdits.eaglesoft;
    assert.ok(saved);
    assert.equal(Object.hasOwn(saved, field), false);
    for (const [name, value] of [
      ["after_each_depth", "tab"],
      ["bleeding_steps_back_first", true],
    ] as const)
      if (name !== field) assert.equal(saved[name], value);
    const profile = profilesWith(next?.profileEdits ?? {}).get("eaglesoft");
    const shipped = profilesWith({}).get("eaglesoft");
    assert.ok(profile && shipped);
    assert.deepEqual(profile[field], shipped[field]);
    for (const key of [
      "ten_to_fifteen",
      "after_each_depth",
      "bleeding",
    ] as const) {
      assert.equal(saved.verified?.[key], key === check ? undefined : true);
      assert.equal(profile.verified?.[key], key !== check);
    }
  });
}

// why: an invalid saved edit makes Settings show shipped defaults; saving them must not move the office's check onto a value nobody checked.
for (const [field, checkedValue, extra] of [
  ["bleeding", "alt+g", {}],
  [
    "ten_to_fifteen",
    "custom",
    {
      ten_to_fifteen_keys: {
        "10": "f10",
        "11": "alt+1",
        "12": "alt+2",
        "13": "alt+3",
        "14": "alt+4",
        "15": "alt+5",
      },
    },
  ],
] as const) {
  test(`Save from shipped defaults shown after an invalid edit does not keep the ${field} check`, async () => {
    const settings = settingsFrom(
      JSON.stringify({
        profileEdits: {
          eaglesoft: {
            [field]: checkedValue,
            ...extra,
            after_each_depth: "invalid",
            verified: { [field]: true },
          },
        },
      }),
    );
    const shown = profilesSafe(settings.profileEdits).get("eaglesoft");
    const shipped = profilesWith({}).get("eaglesoft");
    assert.ok(shown && shipped);
    assert.equal(shown[field], shipped[field]);
    const values = Object.fromEntries(
      Object.keys(SETTINGS_PAGE_FIELDS).map((name) => [
        name,
        String((shown as Record<string, unknown>)[name] ?? ""),
      ]),
    );
    const { note, next } = await saveEdit(settings, values);
    assert.equal(note, "Saved.");
    const saved = next?.profileEdits.eaglesoft;
    assert.ok(saved);
    assert.equal(Object.hasOwn(saved, "after_each_depth"), false);
    assert.equal(saved[field], shipped[field]);
    assert.equal(saved.verified?.[field], undefined);
    assert.equal(
      profilesWith(next?.profileEdits ?? {}).get("eaglesoft")?.verified?.[
        field
      ],
      false,
    );
  });
}

// why: INV-7, the checkbox speaks for the chosen service only, and a form without one leaves the saved list alone.
test("INV-7: Save writes the BAA checkbox for the chosen service only", async () => {
  const old = settingsFrom(
    '{"env":{"STT_PROVIDER":"deepgram","PERIOKEY_BAA_ACK":"deepgram","PMS_PROFILE":"generic"}}',
  );
  const run = async (provider: string, baaAck?: () => boolean) => {
    const { form } = fakeForm({
      provider,
      openaiKey: "",
      deepgramKey: "",
      hotkey: "F9",
      profile: "generic",
      mic: "",
    });
    const written: string[] = [];
    const invoke = async <T>(
      command: string,
      args?: Record<string, unknown>,
    ): Promise<T> => {
      if (command === "save_settings") written.push(String(args?.json));
      return (
        command === "api_key_status" ? { openai: false, deepgram: false } : null
      ) as T;
    };
    const note = await saveForm({
      form: baaAck ? { ...form, baaAck } : form,
      settings: old,
      invoke,
      keysSaved: () => {},
      refill: () => {},
      announce: async () => {},
    });
    assert.equal(note, "Saved.");
    return settingsFrom(written[0] ?? "").env.PERIOKEY_BAA_ACK;
  };
  assert.equal(await run("openai", () => true), "deepgram,openai");
  assert.equal(await run("deepgram", () => false), "");
  assert.equal(await run("openai", () => false), "deepgram");
  assert.equal(await run("openai"), "deepgram");
});

for (const [what, move] of [
  ["program", { program_match: "b.exe" }],
  ["window", { window_match: "Other Exam" }],
] as const) {
  test(`Save drops saved key checks when the ${what} filter changes`, async () => {
    const onA = {
      window_match: "Perio Exam",
      program_match: "a.exe",
      bleeding: "b",
      undo: "backspace",
    };
    const settings = settingsFrom(
      JSON.stringify({
        profileEdits: {
          eaglesoft: { ...onA, verified: { bleeding: true, undo: true } },
        },
      }),
    );
    const same = await saveEdit(settings, onA);
    const kept = profilesWith(same.next?.profileEdits ?? {}).get("eaglesoft");
    assert.equal(kept?.verified?.bleeding, true);
    const { note, next } = await saveEdit(settings, { ...onA, ...move });
    assert.equal(note, "Saved.");
    const profile = profilesWith(next?.profileEdits ?? {}).get("eaglesoft");
    assert.equal(profile?.verified?.bleeding, false);
    assert.equal(profile?.verified?.undo, false);
  });
}

const clinic = {
  name: "clinic",
  label: "Clinic",
  window_match: "Chart",
  program_match: "chart.exe",
  ten_to_fifteen: "two_digits",
  after_each_depth: "none",
  bleeding: "b",
  undo: "backspace",
  skip: "right",
  prev_tooth: "left",
  inter_key_delay_ms: 40,
  bleeding_steps_back_first: false,
  verified: {
    window_match: true,
    program_match: true,
    bleeding: true,
    undo: true,
    skip: true,
  },
};

function customForm(keys: Record<string, string>): SettingsForm {
  const { form } = fakeForm({
    provider: "deepgram",
    openaiKey: "",
    deepgramKey: "",
    hotkey: "F9",
    profile: "clinic",
    mic: "",
  });
  return {
    ...form,
    keyFields: () =>
      Object.entries(keys).map(([key, value]) => ({
        value,
        dataset: { key },
      })),
  };
}

async function saveCustom(
  keys: Record<string, string>,
  clinicEdit?: Record<string, unknown>,
): Promise<Settings> {
  let written: Settings | null = null;
  const invoke = async <T>(
    command: string,
    args?: Record<string, unknown>,
  ): Promise<T> => {
    if (command === "save_settings") written = settingsFrom(String(args?.json));
    return (command === "api_key_status" ? {} : null) as T;
  };
  const note = await saveForm({
    form: customForm(keys),
    settings: settingsFrom(
      JSON.stringify({
        env: { PMS_PROFILE: "clinic" },
        profileEdits: {
          eaglesoft: { bleeding: "x" },
          ...(clinicEdit ? { clinic: clinicEdit } : {}),
        },
        customProfiles: { clinic },
      }),
    ),
    invoke,
    keysSaved: () => {},
    refill: () => {},
    announce: async () => {},
  });
  assert.equal(note, "Saved.");
  assert.ok(written);
  return written;
}

const onFormNow = {
  label: "Clinic",
  window_match: "Chart",
  program_match: "chart.exe",
  bleeding: "b",
  undo: "backspace",
  skip: "right",
};

test("Save on a custom profile stores the edit in the profile itself and keeps other edits", async () => {
  const saved = await saveCustom({ ...onFormNow, label: "Clinic Room 2" });
  const profile = saved.customProfiles?.clinic;
  assert.equal(profile?.label, "Clinic Room 2");
  assert.equal("clinic" in saved.profileEdits, false);
  assert.deepEqual(saved.profileEdits.eaglesoft, { bleeding: "x" });
  assert.equal(profile?.verified?.bleeding, true, "a label edit keeps checks");
  assert.equal(profile?.verified?.window_match, true);
});

test("Save on a custom profile drops only the check on a key that changed", async () => {
  const saved = await saveCustom({ ...onFormNow, bleeding: "n" });
  const verified = saved.customProfiles?.clinic?.verified;
  assert.equal(verified?.bleeding, false);
  assert.equal(verified?.undo, true);
});

for (const [what, move] of [
  ["window", { window_match: "Other Chart" }],
  ["program", { program_match: "other.exe" }],
] as const) {
  test(`Save on a custom profile after moving the ${what} drops every key check`, async () => {
    const saved = await saveCustom({ ...onFormNow, ...move });
    const verified = saved.customProfiles?.clinic?.verified ?? {};
    for (const field of ["bleeding", "undo", "skip"] as const)
      assert.equal(verified[field], false, field);
  });
}

// why: these keys stay on the form while a target is cleared or a hand edit is loaded.
const keyFieldsOnForm = new Set(Object.keys(onFormNow));

const clinicSettings = (clinicEdit?: Record<string, unknown>): Settings =>
  settingsFrom(
    JSON.stringify({
      env: { PMS_PROFILE: "clinic" },
      profileEdits: clinicEdit ? { clinic: clinicEdit } : {},
      customProfiles: { clinic },
    }),
  );

for (const target of ["window_match", "program_match"] as const) {
  test(`INV-4, INV-6: clearing ${target} on a verified custom profile saves it empty and drops every check`, async () => {
    const saved = await saveCustom({ ...onFormNow, [target]: "" });
    const profile = saved.customProfiles?.clinic;
    assert.equal(profile?.[target], "");
    const verified = profile?.verified ?? {};
    assert.equal(verified[target], false, target);
    for (const field of ["bleeding", "undo", "skip"] as const)
      assert.equal(verified[field], false, field);
  });

  test(`INV-4, INV-6: Mark verified after clearing ${target} on a custom profile keeps it cleared`, () => {
    const { [target]: _cleared, ...rest } = onFormNow;
    const next = withVerifiedFlag(
      clinicSettings(),
      "clinic",
      rest,
      keyFieldsOnForm,
      "undo",
      true,
    );
    assert.ok(typeof next !== "string", String(next));
    const profile = next.customProfiles?.clinic;
    assert.equal(profile?.[target], "");
    assert.equal(profile?.verified?.[target], false);
    assert.equal(profile?.verified?.bleeding, false);
    assert.equal(profile?.verified?.undo, true);
  });
}

for (const [what, edit, unproven] of [
  ["key", { bleeding: "x" }, ["bleeding"]],
  ["window", { window_match: "Other" }, ["window_match", "bleeding", "undo"]],
] as const) {
  test(`INV-6: Save does not re-mark a custom profile check a saved ${what} edit already moved`, async () => {
    const saved = await saveCustom(
      { ...onFormNow, ...edit },
      edit as Record<string, unknown>,
    );
    const verified = saved.customProfiles?.clinic?.verified ?? {};
    for (const field of unproven) assert.equal(verified[field], false, field);
  });

  test(`INV-6: Mark verified does not re-mark a custom profile check a saved ${what} edit already moved`, () => {
    const next = withVerifiedFlag(
      clinicSettings(edit as Record<string, unknown>),
      "clinic",
      { ...onFormNow, ...edit },
      keyFieldsOnForm,
      "skip",
      true,
    );
    assert.ok(typeof next !== "string", String(next));
    const verified = next.customProfiles?.clinic?.verified ?? {};
    for (const field of unproven) assert.equal(verified[field], false, field);
    assert.equal(verified.skip, true);
  });
}

async function saveHotkey(
  hotkey: string,
  mode?: string,
  mic = "",
): Promise<{
  note: string;
  commands: string[];
  env: Record<string, string>;
  mic: string;
}> {
  const { form } = fakeForm({
    provider: "deepgram",
    openaiKey: "",
    deepgramKey: "dg-new",
    hotkey,
    profile: "eaglesoft",
    mic,
  });
  const commands: string[] = [];
  let env: Record<string, string> = {};
  let savedMic = "";
  const note = await saveForm({
    form: mode === undefined ? form : { ...form, hotkeyMode: () => mode },
    settings: settingsFrom('{"env":{"PERIOKEY_HOTKEY_MODE":"hold"}}'),
    invoke: async <T>(
      command: string,
      args?: Record<string, unknown>,
    ): Promise<T> => {
      commands.push(command);
      if (command === "save_settings") {
        const json = JSON.parse(String(args?.json));
        env = json.env;
        savedMic = json.mic;
      }
      return (
        command === "api_key_status" ? { openai: false, deepgram: true } : null
      ) as T;
    },
    keysSaved: () => {},
    refill: () => {},
    announce: async () => {},
  });
  return { note, commands, env, mic: savedMic };
}

// why: a bare letter or Space would be typed into the chart all day, so Save refuses it before writing anything.
test("Save refuses a hotkey that cannot be used and writes nothing, not even a typed key", async () => {
  for (const bad of ["A", "Space", "7", "F25", "Ctrl+"]) {
    const { note, commands } = await saveHotkey(bad);
    assert.equal(note, BAD_HOTKEY, bad);
    assert.deepEqual(commands, [], bad);
  }
});

test("Save writes a hotkey in its one spelling and the chosen toggle or hold mode", async () => {
  const pedal = await saveHotkey("control + shift + f9", "hold");
  assert.equal(pedal.note, "Saved.");
  assert.equal(pedal.env.PERIOKEY_HOTKEY, "Ctrl+Shift+F9");
  assert.equal(pedal.env.PERIOKEY_HOTKEY_MODE, "hold");
  const toggle = await saveHotkey("pause", "toggle");
  assert.equal(toggle.env.PERIOKEY_HOTKEY, "Pause");
  assert.equal(toggle.env.PERIOKEY_HOTKEY_MODE, "toggle");
  const blank = await saveHotkey("", "anything else");
  assert.equal(blank.env.PERIOKEY_HOTKEY, "F9");
  assert.equal(blank.env.PERIOKEY_HOTKEY_MODE, "toggle");
});

test("a form without a mode control keeps the saved hotkey mode", async () => {
  const { env } = await saveHotkey("F8");
  assert.equal(env.PERIOKEY_HOTKEY_MODE, "hold");
});

// why: a USB mic unplugged while Settings is open must survive Save, so the pill switches back when it returns.
test("an unplugged saved mic stays a choice and Save keeps it", async () => {
  const inputs = [{ deviceId: "built-in", label: "MacBook Mic" }];
  const { options, unplugged } = micOptions(inputs, "usb-headset");
  assert.equal(unplugged, true);
  assert.deepEqual(options.at(-1), {
    value: "usb-headset",
    label: "Saved microphone (unplugged)",
  });
  assert.deepEqual(
    options.map((o) => o.value),
    ["", "built-in", "usb-headset"],
  );
  const { mic, note } = await saveHotkey("F9", undefined, "usb-headset");
  assert.equal(note, "Saved.");
  assert.equal(mic, "usb-headset");
});

test("a plugged-in saved mic is listed once, and hidden ids never claim it is unplugged", () => {
  const plugged = micOptions(
    [
      { deviceId: "built-in", label: "" },
      { deviceId: "usb-headset", label: "USB Headset" },
    ],
    "usb-headset",
  );
  assert.equal(plugged.unplugged, false);
  assert.deepEqual(
    plugged.options.map((o) => o.label),
    ["System default", "Microphone 1", "USB Headset"],
  );
  const hidden = micOptions([{ deviceId: "", label: "" }], "usb-headset");
  assert.equal(hidden.unplugged, false);
  assert.equal(hidden.options.at(-1)?.label, "Saved microphone");
  assert.equal(micOptions([], "").options.length, 1);
});

// why: a browser select keeps only a value it has an option for, like Settings' #mic.
const chosenValue = (view: MicView): string =>
  view.options.some((o) => o.value === view.value) ? view.value : "";

function pendingReads(): {
  read(): Promise<MicInput[]>;
  answer(i: number, inputs: MicInput[]): void;
} {
  const replies: ((inputs: MicInput[]) => void)[] = [];
  return {
    read: () => new Promise((resolve) => replies.push(resolve)),
    answer: (i, inputs) => replies[i]?.(inputs),
  };
}

test("Save while the mic list is still loading keeps the saved mic", async () => {
  const views: MicView[] = [];
  const reads = pendingReads();
  const refresh = createMicList({
    read: reads.read,
    savedMic: () => "usb-headset",
    show: (view) => views.push(view),
  });
  void refresh();
  assert.equal(views.length, 1);
  const shown = views[0];
  assert.ok(shown);
  assert.equal(shown.hint, "");
  const { mic } = await saveHotkey("F9", undefined, chosenValue(shown));
  assert.equal(mic, "usb-headset");
});

// why: R2.2: a failed first load shows "" as the mic; after settings recover, Save before the new list loads must keep the saved USB mic.
test("Save after a settings reload, while the mic list is still loading, keeps the recovered saved mic", async () => {
  let saved = "";
  const views: MicView[] = [];
  const reads = pendingReads();
  const list = createMicList({
    read: reads.read,
    savedMic: () => saved,
    show: (view) => views.push(view),
  });
  const first = list();
  reads.answer(0, [{ deviceId: "built-in", label: "MacBook Mic" }]);
  await first;
  const before = views.at(-1);
  assert.ok(before);
  assert.equal(chosenValue(before), "");
  saved = "usb-1";
  void list.reload();
  const shown = views.at(-1);
  assert.ok(shown);
  const { mic } = await saveHotkey("F9", undefined, chosenValue(shown));
  assert.equal(mic, "usb-1");
});

test("after Save picks another mic, a refresh drops the unplugged choice and hint", async () => {
  let saved = "usb-headset";
  const views: MicView[] = [];
  const reads = pendingReads();
  const refresh = createMicList({
    read: reads.read,
    savedMic: () => saved,
    show: (view) => views.push(view),
  });
  const inputs = [{ deviceId: "built-in", label: "MacBook Mic" }];
  const first = refresh();
  reads.answer(0, inputs);
  await first;
  assert.equal(views.at(-1)?.hint, MIC_UNPLUGGED_HINT);
  saved = "built-in";
  const second = refresh();
  reads.answer(1, inputs);
  await second;
  const last = views.at(-1);
  assert.equal(last?.hint, "");
  assert.deepEqual(
    last?.options.map((o) => o.value),
    ["", "built-in"],
  );
});

test("overlapping mic list refreshes show only the newest list", async () => {
  const views: MicView[] = [];
  const reads = pendingReads();
  const refresh = createMicList({
    read: reads.read,
    savedMic: () => "usb-headset",
    show: (view) => views.push(view),
  });
  const older = refresh();
  const newer = refresh();
  reads.answer(1, [{ deviceId: "usb-headset", label: "USB Headset" }]);
  await newer;
  reads.answer(0, [{ deviceId: "built-in", label: "MacBook Mic" }]);
  await older;
  const last = views.at(-1);
  assert.equal(last?.hint, "");
  assert.deepEqual(
    last?.options.map((o) => o.value),
    ["", "usb-headset"],
  );
});

const PATIENT_TITLES = [
  "New Perio Exam for - Jane Doe (12345)",
  "Chart for - John Smith",
  "Perio Exam - Smith, Jane (P-4821)",
  "Perio Chart for: Maria Lopez",
  "Perio Exam (#456)",
];

const GENERIC_TITLES = [
  "Perio Exam",
  "Patterson Eaglesoft",
  "Open Dental",
  "Dentrix - Perio Chart",
  "Curve Hero (Perio)",
  "tab32",
];

test("INV-3: Save refuses a window title that names a patient, writes nothing, and never repeats the title", async () => {
  for (const title of PATIENT_TITLES) {
    const commands: string[] = [];
    let refilled = false;
    const { form } = fakeForm({
      provider: "deepgram",
      openaiKey: "sk-typed",
      deepgramKey: "",
      hotkey: "F9",
      profile: "eaglesoft",
      mic: "",
    });
    const note = await saveForm({
      form: {
        ...form,
        keyFields: () => [{ value: title, dataset: { key: "window_match" } }],
      },
      settings: settingsFrom(""),
      invoke: async <T>(command: string) => {
        commands.push(command);
        return null as T;
      },
      keysSaved: () => {},
      refill: () => {
        refilled = true;
      },
      announce: async () => {},
    });
    assert.equal(note, PATIENT_TITLE_ERROR, title);
    assert.deepEqual(commands, [], title);
    assert.equal(refilled, false, title);
    for (const part of [
      "Jane",
      "John",
      "Smith",
      "Maria",
      "12345",
      "4821",
      "456",
    ])
      assert.equal(note.includes(part), false, `${title}: ${part}`);
  }
});

test("INV-3: Save accepts generic dental software window titles", async () => {
  for (const title of GENERIC_TITLES) {
    const { note, next } = await saveEdit(settingsFrom(""), {
      window_match: title,
    });
    assert.equal(note, "Saved.", title);
    assert.equal(next?.profileEdits.eaglesoft?.window_match, title);
  }
});
