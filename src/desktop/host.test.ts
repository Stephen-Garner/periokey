import { test } from "node:test";
import assert from "node:assert/strict";
import { pickProvider } from "../config.ts";
import { fileURLToPath } from "node:url";
import {
  unverifiedKeysForActions,
  VERIFIABLE_KEYS,
  type Profile,
} from "../keymap.ts";
import { loadProfiles } from "../load-profiles.ts";
import { createEngine, type EngineMessage } from "../engine.ts";
import {
  BASE_PROFILE_NAMES,
  BASE_PROFILES,
  clearKeys,
  cleanKey,
  configOf,
  desktopInjector,
  desktopInjectorFor,
  focusFrom,
  loadKeyStatus,
  loadKeys,
  loadSettings,
  saveKey,
  saveSettings,
  sameChecked,
  profilesSafe,
  profilesWith,
  readSettings,
  settingsFrom,
  tenToFifteenChoices,
  activeProfile,
  foldCustomEdits,
  isShippedProfile,
  PLAINTEXT_KEY_NOTE,
} from "./host.ts";

test("the desktop app ships exactly the profiles in profiles/, in the same order and with the same values", () => {
  const fromDisk = loadProfiles(
    fileURLToPath(new URL("../../profiles", import.meta.url)),
  );
  const shipped = profilesWith({});
  assert.deepEqual([...shipped.keys()].toSorted(), [...fromDisk.keys()]);
  for (const [name, profile] of fromDisk)
    assert.deepEqual(shipped.get(name), profile, name);
  assert.deepEqual(
    (BASE_PROFILES as { name: string }[]).map((p) => p.name),
    [
      "eaglesoft",
      "open_dental",
      "dentrix",
      "dentrix_ascend",
      "curve_hero",
      "denticon",
      "softdent",
      "practiceworks",
      "patterson_fuse",
      "tab32",
      "generic",
    ],
  );
  assert.deepEqual([...BASE_PROFILE_NAMES].toSorted(), [...fromDisk.keys()]);
});

test("profile edits override the shipped keys but never the name", () => {
  const profiles = profilesWith({
    eaglesoft: { prev_tooth: "up", name: "other" },
  });
  assert.equal(profiles.get("eaglesoft")?.prev_tooth, "up");
  assert.equal(profiles.has("other"), false);
});

test("an edit that changes a checked key makes it unchecked unless the edit says it was checked", () => {
  const edited = profilesWith({
    eaglesoft: {
      window_match: "Perio Chart",
      bleeding: "alt+g",
      undo: "backspace",
      verified: { bleeding: true },
    },
  }).get("eaglesoft");
  assert.equal(edited?.verified?.window_match, false);
  assert.equal(edited?.verified?.bleeding, true);
  assert.equal(edited?.verified?.undo, false);
  assert.equal(edited?.verified?.skip, false);

  const same = profilesWith({
    eaglesoft: { window_match: "Perio Exam" },
  }).get("eaglesoft");
  assert.equal(same?.verified?.window_match, true);

  const generic = profilesWith(
    { office_generic: { skip: "tab" } },
    checkedGeneric(),
  ).get("office_generic");
  assert.equal(generic?.verified?.skip, false);
  assert.equal(generic?.verified?.undo, true);
  assert.equal(generic?.verified?.bleeding, true);
});

// why: shipped Generic has no checked keys, so these tests use an office copy with every key checked.
function checkedGeneric(): Record<string, Profile> {
  const generic = profilesWith({}).get("generic");
  assert.ok(generic);
  return {
    office_generic: {
      ...generic,
      name: "office_generic",
      verified: Object.fromEntries(VERIFIABLE_KEYS.map((key) => [key, true])),
    },
  };
}

test("a new 10 to 15 key list makes the 10 to 15 setting unchecked even when the style stays the same", () => {
  const keys = {
    "10": "f10",
    "11": "alt+1",
    "12": "alt+2",
    "13": "alt+3",
    "14": "alt+4",
    "15": "alt+5",
  };
  const checked = profilesWith({
    generic: { ten_to_fifteen: "two_digits", ten_to_fifteen_keys: keys },
  }).get("generic");
  assert.equal(checked?.verified?.ten_to_fifteen, false);
  const custom = profilesWith({
    generic: {
      ten_to_fifteen: "custom",
      ten_to_fifteen_keys: keys,
      verified: { ten_to_fifteen: true },
    },
  }).get("generic");
  assert.equal(custom?.verified?.ten_to_fifteen, true);
});

// why: a null companion is invalid and Save drops it; treating null like missing kept the check on a value nobody tested.
test("a check compares its companion strictly: null is not missing, key order does not matter", () => {
  const keys = { "10": "f10", "11": "alt+1" };
  const reordered = { "11": "alt+1", "10": "f10" };
  const custom = { ten_to_fifteen: "custom" };
  assert.equal(
    sameChecked(
      { ...custom, ten_to_fifteen_keys: null },
      { ...custom },
      "ten_to_fifteen",
    ),
    false,
  );
  assert.equal(
    sameChecked(
      { bleeding: "b", bleeding_steps_back_first: null },
      { bleeding: "b" },
      "bleeding",
    ),
    false,
  );
  assert.equal(
    sameChecked(
      { ...custom, ten_to_fifteen_keys: keys },
      { ...custom, ten_to_fifteen_keys: reordered },
      "ten_to_fifteen",
    ),
    true,
  );
  assert.equal(
    sameChecked(
      { ...custom, ten_to_fifteen_keys: keys },
      { ...custom, ten_to_fifteen_keys: { ...keys, "11": "alt+2" } },
      "ten_to_fifteen",
    ),
    false,
  );
  assert.equal(
    sameChecked({ bleeding: "b" }, { bleeding: "b" }, "bleeding"),
    true,
  );
});

test("stepping back before bleeding changes what bleeding types, so bleeding needs a new check", () => {
  const bleed = [{ type: "bleeding" as const }];
  const shipped = profilesWith({}, checkedGeneric()).get("office_generic");
  assert.ok(shipped);
  assert.equal(shipped.verified?.bleeding, true);
  assert.deepEqual(unverifiedKeysForActions(bleed, shipped), []);
  const stepped = profilesWith(
    { office_generic: { bleeding_steps_back_first: true } },
    checkedGeneric(),
  ).get("office_generic");
  assert.ok(stepped);
  assert.equal(stepped.verified?.bleeding, false);
  assert.deepEqual(unverifiedKeysForActions(bleed, stepped), ["bleeding"]);
  const rechecked = profilesWith(
    {
      office_generic: {
        bleeding_steps_back_first: true,
        verified: { bleeding: true },
      },
    },
    checkedGeneric(),
  ).get("office_generic");
  assert.equal(rechecked?.verified?.bleeding, true);
});

test("a check that is not true or false is refused even when the edit also changes that key", () => {
  assert.throws(
    () =>
      profilesWith({
        eaglesoft: {
          window_match: "Perio Chart",
          verified: { window_match: "yes" } as unknown as Record<
            string,
            boolean
          >,
        },
      }),
    /verified/,
  );
});

test("a verified edit that is not an object is refused, not merged", () => {
  assert.throws(
    () =>
      profilesWith({
        eaglesoft: { verified: "yes" as unknown as Record<string, boolean> },
      }),
    /verified/,
  );
});

test("the custom 10 to 15 style is offered only on a profile with a 10 to 15 key list", () => {
  const plain = profilesWith({}).get("eaglesoft");
  assert.ok(plain);
  assert.equal(tenToFifteenChoices(plain).includes("custom"), false);
  assert.ok(tenToFifteenChoices(plain).includes("ctrl_digit"));
  const withKeys = profilesWith({
    eaglesoft: {
      ten_to_fifteen_keys: {
        "10": "f10",
        "11": "f11",
        "12": "f12",
        "13": "alt+3",
        "14": "alt+4",
        "15": "alt+5",
      },
    },
  }).get("eaglesoft");
  assert.ok(withKeys);
  assert.ok(tenToFifteenChoices(withKeys).includes("custom"));
});

test("a bad profile edit is rejected, not saved quietly", () => {
  assert.throws(() => profilesWith({ eaglesoft: { skip: "nope" } }), /skip/);
});

test("settings read from an empty or partial file fall back to defaults", () => {
  assert.deepEqual(settingsFrom(""), { env: {}, mic: "", profileEdits: {} });
  assert.equal(settingsFrom('{"mic":"abc","env":null}').mic, "abc");
});

test("focus replies map to statuses; anything unknown is treated as empty", () => {
  assert.equal(focusFrom("MATCH"), "match");
  assert.equal(focusFrom("MISMATCH"), "mismatch");
  assert.equal(focusFrom("ERR boom"), "empty");
});

test("a corrupt settings file falls back to defaults instead of crashing", () => {
  assert.deepEqual(settingsFrom("{not json"), {
    env: {},
    mic: "",
    profileEdits: {},
  });
});

test("a bad saved profile edit falls back to the shipped profiles", () => {
  const profiles = profilesSafe({ eaglesoft: { skip: "nope" } });
  assert.equal(profiles.get("eaglesoft")?.skip, "right");
});

test("pasted keys lose a Bearer prefix; keys with spaces or symbols are refused", () => {
  assert.equal(cleanKey("Bearer sk-abc_1.2"), "sk-abc_1.2");
  assert.equal(cleanKey("sk-abc"), "sk-abc");
  assert.equal(cleanKey("sk abc"), null);
  assert.equal(cleanKey("  sk-abc\n"), "sk-abc");
  assert.equal(cleanKey('sk-a"bc'), null);
});

test("a settings file with a number where text belongs keeps only the text values", () => {
  const settings = settingsFrom(
    '{"env":{"STT_PROVIDER":42,"PERIOKEY_HOTKEY":"F8"}}',
  );
  assert.deepEqual(settings.env, { PERIOKEY_HOTKEY: "F8" });
  assert.doesNotThrow(() => configOf(settings));
});

test("Stop tells Rust to drop the phrase being typed, and the pause says how many keys went out", async () => {
  const calls: [string, Record<string, unknown> | undefined][] = [];
  let reply: ((value: string) => void) | undefined;
  const invoke = <T>(
    command: string,
    args?: Record<string, unknown>,
  ): Promise<T> => {
    calls.push([command, args]);
    if (command !== "send_keys") return Promise.resolve(undefined as T);
    return new Promise<T>((resolve) => {
      reply = (value) => resolve(value as T);
    });
  };
  const injector = desktopInjector(invoke);
  const keys = [
    { key: "3", mods: [] },
    { key: "2", mods: [] },
    { key: "3", mods: [] },
  ];
  const typing = injector.type(keys, 0, "Perio Exam", "Eaglesoft.exe");
  injector.stop?.();
  reply?.("STOPPED 1");
  await assert.rejects(typing, /stopped after 1 of 3 keys/);
  const sent = calls.find(([command]) => command === "send_keys")?.[1];
  assert.equal(sent?.programMatch, "Eaglesoft.exe");
  assert.deepEqual(calls.find(([command]) => command === "stop_typing")?.[1], {
    upTo: sent?.token,
  });
});

type Call = { command: string; args?: Record<string, unknown> };

function fakeInvoke(replies: Record<string, unknown>): {
  calls: Call[];
  invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T>;
} {
  const calls: Call[] = [];
  return {
    calls,
    invoke: async <T>(command: string, args?: Record<string, unknown>) => {
      calls.push({ command, args });
      return replies[command] as T;
    },
  };
}

test("saved settings never carry an API key, even if one slipped into env", async () => {
  const fake = fakeInvoke({});
  await saveSettings(
    {
      env: {
        OPENAI_API_KEY: "sk-1",
        DEEPGRAM_API_KEY: "dg-1",
        PMS_PROFILE: "eaglesoft",
      },
      mic: "",
      profileEdits: {},
    },
    fake.invoke,
  );
  const json = String(fake.calls[0]?.args?.json);
  assert.equal(fake.calls[0]?.command, "save_settings");
  assert.equal(json.includes("sk-1") || json.includes("dg-1"), false);
  assert.equal(JSON.parse(json).env.PMS_PROFILE, "eaglesoft");
});

test("keys left in an old settings file are ignored", async () => {
  const old = '{"env":{"OPENAI_API_KEY":"sk-old","STT_PROVIDER":"openai"}}';
  const settings = await loadSettings(
    fakeInvoke({ load_settings: old }).invoke,
  );
  assert.deepEqual(settings.env, { STT_PROVIDER: "openai" });
  assert.equal(configOf(settings).openAiKey, "");
});

test("Settings sees only saved or unset, never a key value", async () => {
  const status = await loadKeyStatus(
    fakeInvoke({ api_key_status: { openai: "sk-leak", deepgram: true } })
      .invoke,
  );
  assert.deepEqual(status, { openai: false, deepgram: true });
  assert.equal(JSON.stringify(status).includes("sk-leak"), false);
});

test("the pill's keys come from the credential store and feed the config", async () => {
  const keys = await loadKeys(
    fakeInvoke({
      read_api_keys: {
        DEEPGRAM_API_KEY: "dg-1",
        PATH: "/bin",
        OPENAI_API_KEY: 7,
      },
    }).invoke,
  );
  assert.deepEqual(keys, { DEEPGRAM_API_KEY: "dg-1" });
  const config = configOf(
    settingsFrom('{"env":{"STT_PROVIDER":"deepgram"}}'),
    keys,
  );
  assert.equal(config.provider, "deepgram");
  assert.equal(config.deepgramKey, "dg-1");
});

test("setting and clearing keys go to the credential store commands", async () => {
  const fake = fakeInvoke({});
  await saveKey("OPENAI_API_KEY", "sk-2", fake.invoke);
  await clearKeys(fake.invoke);
  assert.deepEqual(fake.calls, [
    { command: "set_api_key", args: { name: "OPENAI_API_KEY", value: "sk-2" } },
    { command: "clear_api_keys", args: undefined },
  ]);
});

test("the chosen service in Settings is the one the pill uses, never the other one", () => {
  const cases = [
    ["deepgram", { OPENAI_API_KEY: "oa" }],
    ["openai", { DEEPGRAM_API_KEY: "dg" }],
    ["", { DEEPGRAM_API_KEY: "dg", OPENAI_API_KEY: "oa" }],
    ["", { OPENAI_API_KEY: "oa" }],
  ] as const;
  for (const [choice, keys] of cases) {
    const settings = settingsFrom(
      JSON.stringify({ env: choice ? { STT_PROVIDER: choice } : {} }),
    );
    const saved = {
      deepgram: "DEEPGRAM_API_KEY" in keys,
      openai: "OPENAI_API_KEY" in keys,
    };
    const config = configOf(settings, keys);
    assert.equal(
      pickProvider(settings.env.STT_PROVIDER, saved),
      config.provider,
    );
    if (choice) assert.equal(config.provider, choice);
  }
  const deepgramOnlyOpenAiKey = configOf(
    settingsFrom('{"env":{"STT_PROVIDER":"deepgram"}}'),
    { OPENAI_API_KEY: "oa" },
  );
  assert.equal(deepgramOnlyOpenAiKey.keyMissing, true);
  assert.equal(deepgramOnlyOpenAiKey.aiFilter, false);
});

// why: one turn of the event loop runs every queued promise job, so async work started by the last call has had its chance.
const settled = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

const failing = async <T>(): Promise<T> => {
  throw new Error("disk busy");
};

// why: a failed settings read must not look like a first launch and pick the other speech service.
test("unreadable settings block Start with both keys saved until a clean read", async () => {
  const sent: EngineMessage[] = [];
  const connections: string[] = [];
  const asked: string[] = [];
  const realSocket = globalThis.WebSocket;
  Reflect.set(globalThis, "WebSocket", function FakeSocket(url: string) {
    connections.push(url);
    throw new Error("no socket in tests");
  });
  const keys = { OPENAI_API_KEY: "sk-1", DEEPGRAM_API_KEY: "dg-1" };
  const first = await readSettings(settingsFrom(""), failing);
  const engine = createEngine({
    config: configOf(first.settings, keys),
    profiles: profilesSafe(first.settings.profileEdits),
    emit: (message) => sent.push(message),
    makeInjector: () => null,
    openAiConnect: (url) => {
      connections.push(url);
      throw new Error("no socket in tests");
    },
    filter: async (_key, _model, text) => {
      asked.push(text);
      return { status: "ignore", reason: "conversation" };
    },
  });
  const lastNote = (): string =>
    String(sent.filter((m) => m.type === "state").at(-1)?.note);
  try {
    engine.setConfigBlock(first.block);
    engine.toggle();
    assert.equal(engine.isListening(), false);
    assert.match(lastNote(), /could not read saved settings/);
    engine.handle({ type: "simulate", text: "to" });
    await settled();
    assert.deepEqual(connections, []);
    assert.deepEqual(asked, []);

    const good = '{"env":{"STT_PROVIDER":"openai"}}';
    const next = await readSettings(
      first.settings,
      fakeInvoke({ load_settings: good }).invoke,
    );
    engine.reconfigure(
      configOf(next.settings, keys),
      profilesSafe(next.settings.profileEdits),
    );
    engine.setConfigBlock(next.block);
    assert.equal(lastNote(), "");
    engine.toggle();
    assert.equal(engine.isListening(), true);
    assert.equal(connections.length, 1);
    assert.match(String(connections[0]), /openai/);
    engine.toggle();

    const again = await readSettings(next.settings, failing);
    engine.reconfigure(
      configOf(again.settings, keys),
      profilesSafe(again.settings.profileEdits),
    );
    engine.setConfigBlock(again.block);
    engine.toggle();
    engine.handle({ type: "simulate", text: "to" });
    await settled();
    assert.equal(engine.isListening(), false);
    assert.match(lastNote(), /could not read saved settings/);
    assert.equal(connections.length, 1);
    assert.deepEqual(asked, []);
  } finally {
    engine.close();
    Reflect.set(globalThis, "WebSocket", realSocket);
  }
});

function startFailure(
  env: Record<string, string>,
  notes: { micBlockedNote?: string; noTargetNote?: string },
  message?: unknown,
): string {
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: configOf(settingsFrom(JSON.stringify({ env })), {
      OPENAI_API_KEY: "sk-1",
    }),
    profiles: profilesSafe({}),
    emit: (m) => sent.push(m),
    makeInjector: () => desktopInjector(fakeInvoke({}).invoke),
    openAiConnect: () => {
      throw new Error("no socket in tests");
    },
    ...notes,
  });
  try {
    engine.toggle();
    if (message) engine.handle(message);
    return String(sent.filter((m) => m.type === "state").at(-1)?.note);
  } finally {
    engine.close();
  }
}

test("desktop: Live with no window title shows the Settings hint; the web page keeps its .env hint", () => {
  const env = { PERIOKEY_MODE: "live", PMS_PROFILE: "generic" };
  assert.equal(
    startFailure(env, { noTargetNote: "Set it in Settings." }),
    "Set it in Settings.",
  );
  assert.match(startFailure(env, {}), /Set TARGET_WINDOW in \.env/);
});

test("desktop: a blocked mic shows the Settings hint; the web page keeps its tab hint", () => {
  const env = { STT_PROVIDER: "openai" };
  const blocked = { type: "micBlocked" };
  assert.equal(
    startFailure(env, { micBlockedNote: "Pick a mic in Settings." }, blocked),
    "Pick a mic in Settings.",
  );
  assert.match(
    startFailure(env, {}, blocked),
    /Click Start listening once in this tab/,
  );
});

// why: only the Windows and macOS helpers type keys; on Linux Live must refuse before any speech connection opens.
test("desktop: Live on Linux with a saved program name and key makes no speech connection", async () => {
  for (const platform of [
    "Linux x86_64",
    "Mozilla/5.0 (X11; Linux x86_64)",
    "",
  ]) {
    const sent: EngineMessage[] = [];
    const connections: string[] = [];
    const fake = fakeInvoke({});
    const settings = settingsFrom(
      JSON.stringify({
        env: { PERIOKEY_MODE: "live", STT_PROVIDER: "openai" },
        profileEdits: { eaglesoft: { program_match: "Eaglesoft.exe" } },
      }),
    );
    const engine = createEngine({
      config: configOf(settings, { OPENAI_API_KEY: "sk-dummy" }),
      profiles: profilesSafe(settings.profileEdits),
      emit: (m) => sent.push(m),
      makeInjector: desktopInjectorFor(platform, fake.invoke),
      openAiConnect: (url) => {
        connections.push(url);
        throw new Error("no socket in tests");
      },
      noProgramNote: "Set the program file name.",
    });
    try {
      engine.toggle();
      await settled();
      assert.equal(engine.isListening(), false, platform);
      assert.deepEqual(connections, [], platform);
      assert.deepEqual(fake.calls, [], platform);
      assert.match(
        String(sent.filter((m) => m.type === "state").at(-1)?.note),
        /Live mode needs Windows/,
      );
    } finally {
      engine.close();
    }
  }
});

test("desktop: on Windows the Live typing helper is made", () => {
  for (const platform of ["Win32", "Mozilla/5.0 (Windows NT 10.0; Win64)"])
    assert.equal(
      desktopInjectorFor(platform, fakeInvoke({}).invoke)()?.name,
      "desktop",
    );
});

test("desktop: on macOS the Live typing helper is made, and not on Linux or an unknown OS", () => {
  for (const platform of [
    "MacIntel",
    "darwin",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  ])
    assert.equal(
      desktopInjectorFor(platform, fakeInvoke({}).invoke)()?.name,
      "desktop",
      platform,
    );
  for (const platform of ["Linux x86_64", "FreeBSD amd64", "", "iPhone"])
    assert.equal(
      desktopInjectorFor(platform, fakeInvoke({}).invoke)(),
      null,
      platform,
    );
});

test("INV-7 desktop: the saved BAA choice reaches the engine config for the chosen service only", () => {
  const keys = { OPENAI_API_KEY: "sk-1", DEEPGRAM_API_KEY: "dg-1" };
  const saved = (env: Record<string, string>) =>
    configOf(settingsFrom(JSON.stringify({ env })), keys);
  assert.deepEqual(saved({ PERIOKEY_BAA_ACK: "openai" }).baaAcknowledged, [
    "openai",
  ]);
  assert.deepEqual(saved({}).baaAcknowledged, []);
  assert.deepEqual(
    saved({ STT_PROVIDER: "deepgram", PERIOKEY_BAA_ACK: "openai" })
      .baaAcknowledged,
    ["openai"],
  );
  assert.deepEqual(saved({ PERIOKEY_BAA_ACK: "true" }).baaAcknowledged, []);
});

const SECRET = "sk-live-SECRETVALUE123";

const customRaw = {
  name: "clinic",
  label: "Clinic",
  window_match: "Chart",
  ten_to_fifteen: "two_digits",
  after_each_depth: "none",
  bleeding: "b",
  undo: "backspace",
  skip: "right",
  inter_key_delay_ms: 40,
  bleeding_steps_back_first: false,
  verified: { bleeding: true },
};

test("custom profiles load sanitized: no secrets, no shipped or bad names, no broken entries", () => {
  const settings = settingsFrom(
    JSON.stringify({
      env: {},
      profileEdits: {},
      customProfiles: {
        clinic: { ...customRaw, name: "other", OPENAI_API_KEY: SECRET },
        eaglesoft: { ...customRaw, label: "Fake Eaglesoft" },
        Bad_Name: customRaw,
        constructor: customRaw,
        broken: { ...customRaw, bleeding: "" },
        texty: "not a profile",
      },
    }),
  );
  assert.deepEqual(Object.keys(settings.customProfiles ?? {}), ["clinic"]);
  assert.equal(settings.customProfiles?.clinic?.name, "clinic");
  assert.equal(JSON.stringify(settings).includes(SECRET), false);
  assert.equal(
    profilesSafe(settings.profileEdits, settings.customProfiles).get(
      "eaglesoft",
    )?.label,
    "Patterson Eaglesoft",
  );
  assert.deepEqual(
    settingsFrom(JSON.stringify({ customProfiles: { eaglesoft: customRaw } })),
    { env: {}, mic: "", profileEdits: {} },
  );
});

test("INV-5: saving writes custom profiles with profile fields only, and leaves the field out when empty", async () => {
  let json = "";
  const invoke = async <T>(
    _command: string,
    args?: Record<string, unknown>,
  ): Promise<T> => {
    json = String(args?.json);
    return null as T;
  };
  await saveSettings(
    {
      env: { OPENAI_API_KEY: SECRET },
      mic: "",
      profileEdits: {},
      customProfiles: {
        clinic: { ...customRaw, apiKey: SECRET } as never,
        eaglesoft: { ...customRaw, name: "eaglesoft" } as never,
      },
    },
    invoke,
  );
  assert.equal(json.includes(SECRET), false);
  const saved = JSON.parse(json) as Record<string, Record<string, unknown>>;
  assert.deepEqual(Object.keys(saved.customProfiles ?? {}), ["clinic"]);
  await saveSettings({ env: {}, mic: "", profileEdits: {} }, invoke);
  assert.equal("customProfiles" in JSON.parse(json), false);
});

test("a broken custom profile is skipped; shipped edits and other custom profiles stay", () => {
  const profiles = profilesSafe({ eaglesoft: { bleeding: "x" } }, {
    clinic: customRaw,
    broken: { ...customRaw, name: "broken", undo: "" },
  } as never);
  assert.equal(profiles.get("eaglesoft")?.bleeding, "x");
  assert.equal(profiles.get("clinic")?.label, "Clinic");
  assert.equal(profiles.has("broken"), false);
  const badEdit = profilesSafe({ clinic: { undo: "" } }, {
    clinic: customRaw,
  } as never);
  assert.equal(badEdit.get("clinic")?.undo, "backspace");
});

test("a custom profile can never replace a shipped one", () => {
  const profiles = profilesWith({}, {
    eaglesoft: { ...customRaw, name: "eaglesoft", label: "Fake" },
  } as never);
  assert.equal(profiles.get("eaglesoft")?.label, "Patterson Eaglesoft");
  assert.equal(isShippedProfile("eaglesoft"), true);
  assert.equal(isShippedProfile("clinic"), false);
});

test("a missing profile name falls back to eaglesoft", () => {
  const profiles = profilesWith({}, { clinic: customRaw } as never);
  assert.equal(activeProfile("clinic", profiles), "clinic");
  assert.equal(activeProfile("deleted_one", profiles), "eaglesoft");
});

test("folding moves a custom profile's edit into the profile and clears the edit", () => {
  const folded = foldCustomEdits({
    env: {},
    mic: "",
    profileEdits: { clinic: { bleeding: "x" }, eaglesoft: { undo: "delete" } },
    customProfiles: { clinic: customRaw } as never,
  });
  assert.deepEqual(Object.keys(folded.profileEdits), ["eaglesoft"]);
  assert.equal(folded.customProfiles?.clinic?.bleeding, "x");
  assert.equal(folded.customProfiles?.clinic?.verified?.bleeding, false);
});

const PLANTED = "sk-made-up-PLACEHOLDER-0000";

test("INV-5: profileEdits load with profile fields only; a pasted API key, a bad name, or a __proto__ entry is dropped", () => {
  const raw = `{"profileEdits":{"eaglesoft":{"bleeding":"x","OPENAI_API_KEY":"${PLANTED}","DEEPGRAM_API_KEY":"${PLANTED}","verified":{"bleeding":true,"OPENAI_API_KEY":"${PLANTED}"},"ten_to_fifteen_keys":{"10":"0","OPENAI_API_KEY":"${PLANTED}"}},"clinic":{"window_match":"Chart"},"__proto__":{"bleeding":"z"},"Bad Name":{"bleeding":"y"},"open_dental":"${PLANTED}"}}`;
  const settings = settingsFrom(raw);
  assert.equal(JSON.stringify(settings).includes(PLANTED), false);
  assert.deepEqual(Object.keys(settings.profileEdits), ["eaglesoft", "clinic"]);
  assert.deepEqual(settings.profileEdits.eaglesoft, {
    bleeding: "x",
    ten_to_fifteen_keys: { 10: "0" },
    verified: { bleeding: true },
  });
  assert.deepEqual(settings.profileEdits.clinic, { window_match: "Chart" });
  assert.equal(Object.getPrototypeOf(settings.profileEdits), Object.prototype);
  assert.equal(
    profilesSafe(settings.profileEdits).get("eaglesoft")?.bleeding,
    "x",
  );
});

test("INV-5: saving strips a pasted API key from profileEdits before the JSON is written", async () => {
  const fake = fakeInvoke({});
  await saveSettings(
    {
      env: {},
      mic: "",
      profileEdits: {
        eaglesoft: {
          bleeding: "x",
          OPENAI_API_KEY: PLANTED,
          DEEPGRAM_API_KEY: PLANTED,
        } as Partial<Profile>,
      },
    },
    fake.invoke,
  );
  const json = String(fake.calls[0]?.args?.json);
  assert.equal(json.includes(PLANTED), false);
  assert.deepEqual(JSON.parse(json).profileEdits, {
    eaglesoft: { bleeding: "x" },
  });
});

const MIGRATION_FLAGGED =
  '{"env":{"STT_PROVIDER":"openai"},"plaintextKeyRemaining":true,"migrationError":"Could not finish moving an older API key out of settings.json."}';

test("INV-5: a key left in plain text by a failed migration blocks the pill until a reread no longer reports it", async () => {
  const flagged = await readSettings(
    settingsFrom(""),
    fakeInvoke({ load_settings: MIGRATION_FLAGGED }).invoke,
  );
  assert.equal(flagged.block, PLAINTEXT_KEY_NOTE);
  assert.equal(flagged.settings.plaintextKeyRemaining, true);
  assert.equal(flagged.settings.env.STT_PROVIDER, "openai");

  const clean = await readSettings(
    flagged.settings,
    fakeInvoke({ load_settings: '{"env":{"STT_PROVIDER":"openai"}}' }).invoke,
  );
  assert.equal(clean.block, "");
  assert.equal(clean.settings.plaintextKeyRemaining, undefined);
  for (const odd of [
    '{"plaintextKeyRemaining":"true"}',
    '{"plaintextKeyRemaining":false}',
  ])
    assert.equal(
      (
        await readSettings(
          settingsFrom(""),
          fakeInvoke({ load_settings: odd }).invoke,
        )
      ).block,
      "",
    );
});

test("INV-5: the migration flags are never saved back into settings.json", async () => {
  const fake = fakeInvoke({});
  await saveSettings(settingsFrom(MIGRATION_FLAGGED), fake.invoke);
  const json = String(fake.calls[0]?.args?.json);
  assert.equal(json.includes("plaintextKeyRemaining"), false);
  assert.equal(json.includes("migrationError"), false);
  assert.equal(JSON.parse(json).env.STT_PROVIDER, "openai");
});

const checkedClinic = {
  ...customRaw,
  program_match: "clinic.exe",
  verified: {
    window_match: true,
    program_match: true,
    bleeding: true,
    undo: true,
  },
} as unknown as Profile;

test("INV-6: an edit that moves the window title or program clears every check the base profile had, on load", () => {
  for (const edit of [
    { window_match: "Other Chart" },
    { program_match: "other.exe" },
  ]) {
    const loaded = profilesWith(
      { clinic: edit },
      { clinic: checkedClinic },
    ).get("clinic");
    assert.ok(loaded);
    for (const field of VERIFIABLE_KEYS)
      assert.equal(
        loaded.verified?.[field],
        false,
        `${JSON.stringify(edit)} ${field}`,
      );
  }
});

test("INV-6: a moved target still keeps a check the edit itself marks, and an unmoved target keeps the base checks", () => {
  const marked = profilesWith(
    {
      clinic: {
        window_match: "Other Chart",
        verified: { window_match: true, bleeding: true },
      },
    },
    { clinic: checkedClinic },
  ).get("clinic");
  assert.equal(marked?.verified?.window_match, true);
  assert.equal(marked?.verified?.bleeding, true);
  assert.equal(marked?.verified?.program_match, false);
  assert.equal(marked?.verified?.undo, false);

  const same = profilesWith(
    { clinic: { skip: "tab" } },
    { clinic: checkedClinic },
  ).get("clinic");
  assert.equal(same?.verified?.window_match, true);
  assert.equal(same?.verified?.program_match, true);
  assert.equal(same?.verified?.bleeding, true);
  assert.equal(same?.verified?.undo, true);
  assert.equal(same?.verified?.skip, false);
});

test("INV-6: a shipped profile's window check does not carry over to a new program", () => {
  const moved = profilesWith({
    eaglesoft: { program_match: "chrome.exe" },
  }).get("eaglesoft");
  assert.equal(moved?.verified?.window_match, false);
  const kept = profilesWith({ eaglesoft: { bleeding: "x" } }).get("eaglesoft");
  assert.equal(kept?.verified?.window_match, true);
});
