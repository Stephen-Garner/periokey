import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import {
  encodeActions,
  validateProfile,
  describeKey,
  parseKeySpec,
  parseProgramMatch,
  isKeyVerified,
  unverifiedKeysForActions,
  NAMED_KEYS,
  VERIFIABLE_KEYS,
  type Keystroke,
  type Profile,
  type TenToFifteenStyle,
} from "./keymap.ts";
import { parsePhrase, type Action } from "./parser.ts";
import { loadProfiles } from "./load-profiles.ts";

const profiles = loadProfiles(
  fileURLToPath(new URL("../profiles", import.meta.url)),
);

function profile(name: string): Profile {
  const found = profiles.get(name);
  assert.ok(found, `profile ${name} should exist`);
  return found;
}

function keysFor(text: string, name: string): string[] {
  const result = parsePhrase(text);
  assert.equal(result.status, "accept");
  const keys =
    result.status === "accept"
      ? encodeActions(result.actions, profile(name))
      : null;
  assert.ok(keys, `"${text}" should encode for ${name}`);
  return keys.map(describeKey);
}

const NEW_PMS_PROFILES = [
  "open_dental",
  "dentrix",
  "dentrix_ascend",
  "curve_hero",
  "denticon",
  "softdent",
  "practiceworks",
  "patterson_fuse",
  "tab32",
];

test("Eaglesoft, generic, and the 9 other dental programs ship, and all pass validation", () => {
  assert.deepEqual(
    [...profiles.keys()].toSorted(),
    ["eaglesoft", "generic", ...NEW_PMS_PROFILES].toSorted(),
  );
  for (const p of profiles.values()) assert.equal(p.inter_key_delay_ms, 40);
});

test("profiles load in file-name order, so the list is the same on every computer", () => {
  // why: macOS lists files already sorted, so feed an unsorted list to prove loadProfiles sorts.
  const dir = fileURLToPath(new URL("../profiles", import.meta.url));
  const loaded = loadProfiles(dir, () => [
    "tab32.json",
    "curve_hero.json",
    "eaglesoft.json",
  ]);
  assert.deepEqual([...loaded.keys()], ["curve_hero", "eaglesoft", "tab32"]);
});

test("every new dental program profile starts unchecked, with no program name and no 10 to 15 keys", () => {
  for (const name of NEW_PMS_PROFILES) {
    const p = profile(name);
    assert.equal(p.program_match, undefined, name);
    assert.equal(p.ten_to_fifteen, "not_set", name);
    assert.equal(p.after_each_depth, "none", name);
    assert.equal(p.bleeding, "b", name);
    assert.equal(p.undo, "backspace", name);
    assert.equal(p.skip, "right", name);
    assert.equal(p.prev_tooth, "left", name);
    assert.equal(p.bleeding_steps_back_first, false, name);
    assert.ok(p.label.trim().length > 0, name);
    assert.ok(p.window_match.trim().length > 0, name);
    assert.deepEqual(
      p.verified,
      Object.fromEntries(VERIFIABLE_KEYS.map((k) => [k, false])),
      name,
    );
    for (const field of VERIFIABLE_KEYS)
      assert.equal(isKeyVerified(p, field), false, `${name} ${field}`);
    // why: with ten_to_fifteen not set, a 10 to 15 depth must refuse the whole phrase.
    assert.equal(encodeActions([{ type: "depth", value: 12 }], p), null, name);
  }
});

test("profile names may hold digits after a first letter, but not reserved words or odd characters", () => {
  const base = profile("generic");
  for (const name of ["tab32", "custom_2", "a", "x".repeat(64)])
    assert.equal(validateProfile({ ...base, name }).name, name);
  for (const name of [
    "constructor",
    "prototype",
    "toString",
    "valueOf",
    "__proto__",
    "32tab",
    "_hidden",
    "Tab32",
    "tab-32",
    "tab 32",
    "",
    "x".repeat(65),
    7,
    undefined,
  ])
    assert.throws(
      () => validateProfile({ ...base, name }),
      /name must start with a lowercase letter/,
      String(name),
    );
});

test("a profile label must hold visible text", () => {
  const base = profile("generic");
  for (const label of ["", "   ", undefined, 5])
    assert.throws(
      () => validateProfile({ ...base, label }),
      /label must be non-empty text/,
      String(label),
    );
  assert.equal(validateProfile({ ...base, label: " Mine " }).label, " Mine ");
});

test("single digits are the same key in every profile", () => {
  for (const name of profiles.keys())
    assert.deepEqual(keysFor("three two four", name), ["3", "2", "4"]);
});

function depthKeys(value: number, style: TenToFifteenStyle): string[] {
  const p = { ...profile("generic"), ten_to_fifteen: style };
  return (encodeActions([{ type: "depth", value }], p) ?? []).map(describeKey);
}

test("ten to fifteen use each encoding style, so a profile needs one line to switch", () => {
  assert.deepEqual(keysFor("twelve", "generic"), ["1", "2"]);
  assert.deepEqual(depthKeys(12, "ctrl_digit"), ["Ctrl+2"]);
  assert.deepEqual(depthKeys(10, "ctrl_digit"), ["Ctrl+0"]);
  assert.deepEqual(depthKeys(15, "slash_then_digit"), ["/", "5"]);
  assert.deepEqual(depthKeys(11, "minus_then_digit"), ["-", "1"]);
  assert.deepEqual(depthKeys(13, "alt_equals_digit"), ["Alt+=", "3"]);
  assert.deepEqual(depthKeys(14, "shift_one_digit"), ["Shift+1", "4"]);
});

test("commands map to the profile's bleeding, undo, and skip keys", () => {
  assert.deepEqual(keysFor("three bleeding", "generic"), ["3", "B"]);
  assert.deepEqual(keysFor("back", "eaglesoft"), ["⌫"]);
  assert.deepEqual(keysFor("skip", "eaglesoft"), ["→"]);
  const g = { ...profile("eaglesoft"), bleeding: "g" };
  assert.deepEqual(encodeActions([{ type: "bleeding" }], g)?.map(describeKey), [
    "G",
  ]);
});

test("pause types nothing", () => {
  assert.deepEqual(keysFor("pause", "generic"), []);
});

test("bleeding_steps_back_first steps left, marks, and steps right", () => {
  const p = { ...profile("eaglesoft"), bleeding_steps_back_first: true };
  const keys: Keystroke[] | null = encodeActions(
    [{ type: "depth", value: 4 }, { type: "bleeding" }],
    p,
  );
  assert.deepEqual(keys?.map(describeKey), ["4", "←", "B", "→"]);
});

test("after_each_depth adds a separator after every depth only", () => {
  const p = { ...profile("generic"), after_each_depth: "tab" as const };
  const keys = encodeActions(
    [
      { type: "depth", value: 3 },
      { type: "bleeding" },
      { type: "depth", value: 12 },
    ],
    p,
  );
  assert.deepEqual(keys?.map(describeKey), ["3", "tab", "B", "1", "2", "tab"]);
});

test("Eaglesoft types single digits and bleeding, and refuses 10 to 15 until its key is verified", () => {
  assert.deepEqual(keysFor("three two bleeding four", "eaglesoft"), [
    "3",
    "2",
    "B",
    "4",
  ]);
  const result = parsePhrase("three twelve");
  assert.equal(result.status, "accept");
  if (result.status === "accept")
    assert.equal(encodeActions(result.actions, profile("eaglesoft")), null);
  assert.equal(profile("eaglesoft").window_match, "Perio Exam");
  assert.ok(
    "New Perio Exam for - Test Patient (123)"
      .toLowerCase()
      .includes(profile("eaglesoft").window_match.toLowerCase()),
  );
});

test("a bad profile is refused with a clear reason", () => {
  assert.throws(
    () =>
      validateProfile({
        ...profile("generic"),
        ten_to_fifteen: "ctrl_shift_magic",
      }),
    /ten_to_fifteen must be one of/,
  );
  assert.throws(
    () => validateProfile({ ...profile("generic"), inter_key_delay_ms: -5 }),
    /inter_key_delay_ms/,
  );
  assert.throws(
    () => validateProfile({ ...profile("generic"), undo: "banana" }),
    /undo must be/,
  );
});

test("tooth edits and jumps have no keys yet, so the whole phrase is refused", () => {
  const edit: Action = {
    type: "set_tooth",
    tooth: 16,
    surface: "buccal",
    depths: [3, 3, 2],
  };
  const jump: Action = { type: "goto_tooth", tooth: 5, surface: "lingual" };
  for (const name of profiles.keys()) {
    assert.equal(encodeActions([edit], profile(name)), null, name);
    assert.equal(encodeActions([jump], profile(name)), null, name);
    assert.equal(
      encodeActions([{ type: "depth", value: 3 }, jump], profile(name)),
      null,
      name,
    );
  }
});

test("prev_tooth presses the profile's previous-tooth key, Left in Eaglesoft", () => {
  const redo: Action[] = [
    { type: "prev_tooth" },
    { type: "depth", value: 3 },
    { type: "depth", value: 2 },
  ];
  assert.deepEqual(
    encodeActions(redo, profile("eaglesoft"))?.map(describeKey),
    ["←", "3", "2"],
  );
  assert.throws(
    () => validateProfile({ ...profile("generic"), prev_tooth: "banana" }),
    /prev_tooth must be/,
  );
});

test("program_match is optional text: a string passes, a number is refused", () => {
  const base = profile("generic");
  assert.doesNotThrow(() =>
    validateProfile({ ...base, program_match: "Eaglesoft" }),
  );
  assert.throws(
    () => validateProfile({ ...base, program_match: 123 }),
    /program_match must be text/,
  );
});

test("a profile with no prev_tooth key stays valid, and a tooth redo then types nothing", () => {
  const { prev_tooth: _unused, ...rest } = profile("generic");
  const noRedo = validateProfile(rest);
  assert.equal(noRedo.prev_tooth, undefined);
  assert.equal(encodeActions([{ type: "prev_tooth" }], noRedo), null);
});

test("parseKeySpec reads modifier chords, F keys, and a literal plus", () => {
  assert.deepEqual(parseKeySpec("g"), { key: "g", mods: [] });
  assert.deepEqual(parseKeySpec("alt+g"), { key: "g", mods: ["alt"] });
  assert.deepEqual(parseKeySpec("Ctrl+Shift+F1"), {
    key: "f1",
    mods: ["ctrl", "shift"],
  });
  assert.deepEqual(parseKeySpec("ALT+Backspace"), {
    key: "backspace",
    mods: ["alt"],
  });
  assert.deepEqual(parseKeySpec("F12"), { key: "f12", mods: [] });
  assert.deepEqual(parseKeySpec("+"), { key: "+", mods: [] });
  assert.deepEqual(parseKeySpec("shift++"), { key: "+", mods: ["shift"] });
  assert.deepEqual(parseKeySpec("ctrl+alt+shift+="), {
    key: "=",
    mods: ["ctrl", "alt", "shift"],
  });
});

test("parseKeySpec refuses empty, dangling, unknown, doubled, and control-character keys", () => {
  for (const bad of [
    "",
    "alt+",
    "ctrl+",
    "meta+g",
    "alt+alt+g",
    "Ctrl+ctrl+g",
    "banana",
    "f13",
    "f0",
    "ctrl+banana",
    "\u0000",
    "\t",
    "alt+\u007f",
    "ctrl+shift",
  ])
    assert.equal(parseKeySpec(bad), null, JSON.stringify(bad));
});

test("every F1 to F12 is a named key and shows uppercase", () => {
  for (let n = 1; n <= 12; n++) {
    assert.ok((NAMED_KEYS as readonly string[]).includes(`f${n}`));
    assert.equal(describeKey({ key: `f${n}`, mods: [] }), `F${n}`);
  }
  assert.equal(describeKey({ key: "f", mods: [] }), "F");
});

test("command keys can be modifier chords and F keys", () => {
  const p = validateProfile({
    ...profile("generic"),
    bleeding: "alt+g",
    undo: "ctrl+z",
    skip: "f5",
    prev_tooth: "shift+tab",
  });
  const actions: Action[] = [
    { type: "depth", value: 3 },
    { type: "bleeding" },
    { type: "back" },
    { type: "skip" },
    { type: "prev_tooth" },
  ];
  assert.deepEqual(encodeActions(actions, p)?.map(describeKey), [
    "3",
    "Alt+G",
    "Ctrl+Z",
    "F5",
    "Shift+tab",
  ]);
  const stepBack = { ...p, bleeding_steps_back_first: true };
  assert.deepEqual(
    encodeActions([{ type: "bleeding" }], stepBack)?.map(describeKey),
    ["←", "Alt+G", "→"],
  );
  assert.throws(
    () => validateProfile({ ...profile("generic"), bleeding: "meta+g" }),
    /bleeding must be/,
  );
  assert.throws(
    () => validateProfile({ ...profile("generic"), skip: "alt+" }),
    /skip must be/,
  );
});

test("the new ten to fifteen styles each type their own keys", () => {
  assert.deepEqual(depthKeys(12, "plus_then_digit"), ["+", "2"]);
  assert.deepEqual(depthKeys(10, "shift_digit"), ["Shift+0"]);
  assert.deepEqual(depthKeys(15, "alt_digit"), ["Alt+5"]);
  assert.deepEqual(
    encodeActions([{ type: "depth", value: 13 }], {
      ...profile("generic"),
      ten_to_fifteen: "shift_digit",
    }),
    [{ key: "3", mods: ["shift"] }],
  );
});

const customKeys = {
  "10": "f10",
  "11": ["ctrl+1", "1"],
  "12": "shift++",
  "13": ["/", "3"],
  "14": "alt+4",
  "15": ["1", "5"],
};

test("custom ten to fifteen types exactly the keys the profile lists", () => {
  const p = validateProfile({
    ...profile("generic"),
    ten_to_fifteen: "custom",
    ten_to_fifteen_keys: customKeys,
  });
  const typed = (value: number) =>
    encodeActions([{ type: "depth", value }], p)?.map(describeKey);
  assert.deepEqual(typed(10), ["F10"]);
  assert.deepEqual(typed(11), ["Ctrl+1", "1"]);
  assert.deepEqual(typed(12), ["Shift++"]);
  assert.deepEqual(typed(13), ["/", "3"]);
  assert.deepEqual(typed(14), ["Alt+4"]);
  assert.deepEqual(typed(15), ["1", "5"]);
  assert.deepEqual(typed(9), ["9"]);
  const { "12": _gone, ...partial } = customKeys;
  assert.equal(
    encodeActions([{ type: "depth", value: 12 }], {
      ...p,
      ten_to_fifteen_keys: partial,
    }),
    null,
  );
});

test("custom ten to fifteen keys are checked and must cover 10 to 15", () => {
  const base = { ...profile("generic"), ten_to_fifteen: "custom" };
  assert.throws(() => validateProfile(base), /ten_to_fifteen_keys must set/);
  const { "15": _gone, ...partial } = customKeys;
  assert.throws(
    () => validateProfile({ ...base, ten_to_fifteen_keys: partial }),
    /missing 15/,
  );
  assert.throws(
    () =>
      validateProfile({
        ...base,
        ten_to_fifteen_keys: { ...customKeys, "16": "x" },
      }),
    /unknown depth 16/,
  );
  assert.throws(
    () =>
      validateProfile({
        ...base,
        ten_to_fifteen_keys: { ...customKeys, "11": "banana" },
      }),
    /ten_to_fifteen_keys\.11/,
  );
  assert.throws(
    () =>
      validateProfile({
        ...base,
        ten_to_fifteen_keys: { ...customKeys, "11": [] },
      }),
    /ten_to_fifteen_keys\.11/,
  );
  assert.throws(
    () =>
      validateProfile({
        ...base,
        ten_to_fifteen_keys: { ...customKeys, "11": ["1", 2] },
      }),
    /ten_to_fifteen_keys\.11/,
  );
  for (const notMap of [["f10"], "f10", null])
    assert.throws(
      () => validateProfile({ ...base, ten_to_fifteen_keys: notMap }),
      /ten_to_fifteen_keys must be an object/,
    );
  assert.doesNotThrow(() =>
    validateProfile({
      ...profile("generic"),
      ten_to_fifteen_keys: { "10": "f10" },
    }),
  );
  assert.throws(
    () =>
      validateProfile({
        ...profile("generic"),
        ten_to_fifteen_keys: { "10": "meta+x" },
      }),
    /ten_to_fifteen_keys\.10/,
  );
});

test("program_match lists one or more program file names, split on commas", () => {
  assert.deepEqual(parseProgramMatch("chrome.exe, msedge.exe"), [
    "chrome.exe",
    "msedge.exe",
  ]);
  assert.deepEqual(parseProgramMatch(" Eaglesoft.exe ,, "), ["Eaglesoft.exe"]);
  assert.deepEqual(parseProgramMatch(" , "), []);
  assert.deepEqual(parseProgramMatch(""), []);
  assert.deepEqual(parseProgramMatch(undefined), []);
  const base = profile("generic");
  for (const ok of ["", "   ", "chrome.exe, msedge.exe", "Eaglesoft.exe"])
    assert.doesNotThrow(
      () => validateProfile({ ...base, program_match: ok }),
      ok,
    );
  for (const commaOnly of [",", " , ", ",,,"])
    assert.throws(
      () => validateProfile({ ...base, program_match: commaOnly }),
      /at least one program/,
      commaOnly,
    );
  for (const path of [
    "C:\\Eaglesoft\\Eaglesoft.exe",
    "chrome.exe, /usr/bin/x",
    "bad\u0001.exe",
  ])
    assert.throws(
      () => validateProfile({ ...base, program_match: path }),
      /file names, not paths/,
      path,
    );
});

test("program_match refuses control characters anywhere, even at entry edges", () => {
  const base = profile("generic");
  for (const bad of [
    "chart.exe\n,other.exe",
    "\tchart.exe",
    "Eaglesoft.exe\n",
    "chrome.exe,\n,msedge.exe",
    "\n",
    "chrome.exe,\u007f",
  ])
    assert.throws(
      () => validateProfile({ ...base, program_match: bad }),
      /file names, not paths/,
      JSON.stringify(bad),
    );
  for (const ok of ["chrome.exe , msedge.exe", "  Eaglesoft.exe  "])
    assert.doesNotThrow(
      () => validateProfile({ ...base, program_match: ok }),
      ok,
    );
});

test("shipped profiles mark Eaglesoft keys unverified except window_match, and Generic keys all unverified", () => {
  const eaglesoft = profile("eaglesoft");
  for (const field of VERIFIABLE_KEYS)
    assert.equal(
      eaglesoft.verified?.[field],
      field === "window_match",
      `eaglesoft ${field}`,
    );
  const generic = profile("generic");
  for (const field of VERIFIABLE_KEYS)
    assert.equal(generic.verified?.[field], false, `generic ${field}`);
});

test("isKeyVerified fails closed: only an explicit true counts", () => {
  const base = profile("generic");
  const { verified: _unused, ...noFlags } = base;
  assert.equal(isKeyVerified(validateProfile(noFlags), "undo"), false);
  assert.equal(isKeyVerified({ ...base, verified: {} }, "undo"), false);
  assert.equal(
    isKeyVerified({ ...base, verified: { undo: false } }, "undo"),
    false,
  );
  assert.equal(
    isKeyVerified({ ...base, verified: { undo: true } }, "undo"),
    true,
  );
});

test("verified must be an object of known keys with true or false", () => {
  const base = profile("generic");
  for (const bad of [[], "yes", null, true])
    assert.throws(
      () => validateProfile({ ...base, verified: bad }),
      /verified must be an object/,
    );
  assert.throws(
    () => validateProfile({ ...base, verified: { inter_key_delay_ms: true } }),
    /unknown key inter_key_delay_ms/,
  );
  assert.throws(
    () => validateProfile({ ...base, verified: { undo: "true" } }),
    /verified\.undo must be true or false/,
  );
});

function d(value: number): Action {
  return { type: "depth", value };
}

test("unverifiedKeysForActions names each unverified key a phrase would use, once", () => {
  const eaglesoft = profile("eaglesoft");
  assert.deepEqual(unverifiedKeysForActions([d(3), d(2), d(4)], eaglesoft), []);
  assert.deepEqual(
    unverifiedKeysForActions(
      [d(3), { type: "bleeding" }, d(12), { type: "bleeding" }, d(13)],
      eaglesoft,
    ),
    ["bleeding", "ten_to_fifteen"],
  );
  assert.deepEqual(
    unverifiedKeysForActions(
      [{ type: "back" }, { type: "skip" }, { type: "prev_tooth" }],
      eaglesoft,
    ),
    ["undo", "skip", "prev_tooth"],
  );
  assert.deepEqual(
    unverifiedKeysForActions([d(3)], {
      ...eaglesoft,
      after_each_depth: "tab",
    }),
    ["after_each_depth"],
  );
  assert.deepEqual(
    unverifiedKeysForActions([{ type: "pause" }], eaglesoft),
    [],
  );
  assert.deepEqual(
    unverifiedKeysForActions([d(12), { type: "back" }], {
      ...eaglesoft,
      verified: { ten_to_fifteen: true, undo: true },
    }),
    [],
  );
  assert.deepEqual(
    unverifiedKeysForActions(
      [
        d(3),
        d(12),
        { type: "bleeding" },
        { type: "back" },
        { type: "skip" },
        { type: "prev_tooth" },
      ],
      profile("generic"),
    ),
    [
      "after_each_depth",
      "ten_to_fifteen",
      "bleeding",
      "undo",
      "skip",
      "prev_tooth",
    ],
  );
});

test("depths need a checked after-each-depth key on every profile except Eaglesoft with none", () => {
  const eaglesoft = profile("eaglesoft");
  const checkedAll = Object.fromEntries(VERIFIABLE_KEYS.map((k) => [k, true]));
  // why: a non-Eaglesoft profile whose after-each-depth "none" was never checked on-site must not type depths.
  for (const name of ["generic", "dentrix", "open_dental"]) {
    const p = profile(name);
    assert.ok(
      unverifiedKeysForActions([d(3)], {
        ...p,
        after_each_depth: "none",
        verified: { ...checkedAll, after_each_depth: false },
      }).includes("after_each_depth"),
      name,
    );
  }
  assert.deepEqual(unverifiedKeysForActions([d(3)], eaglesoft), []);
  assert.deepEqual(
    unverifiedKeysForActions([d(3)], {
      ...profile("generic"),
      verified: checkedAll,
    }),
    [],
  );
});

test("whitespace-only or control-character window_match is refused", () => {
  const base = profile("generic");
  for (const bad of [
    " ",
    "\t",
    "  \n ",
    "Perio\u0000Exam",
    "Perio\u007fExam",
    "Perio\nExam",
  ])
    assert.throws(
      () => validateProfile({ ...base, window_match: bad }),
      /window_match/,
      JSON.stringify(bad),
    );
  assert.doesNotThrow(() => validateProfile({ ...base, window_match: "" }));
  assert.doesNotThrow(() =>
    validateProfile({ ...base, window_match: "Perio Exam" }),
  );
});

test("encodeActions refuses non-integer or out-of-range depths and unknown action types", () => {
  const generic = profile("generic");
  for (const value of [0, -2, 16, 3.5, Number.NaN, Infinity])
    assert.equal(encodeActions([d(value)], generic), null, String(value));
  assert.equal(
    encodeActions([d(3), { type: "launch" } as unknown as Action], generic),
    null,
  );
  assert.deepEqual(encodeActions([d(3), { type: "pause" }], generic), [
    { key: "3", mods: [] },
  ]);
});
