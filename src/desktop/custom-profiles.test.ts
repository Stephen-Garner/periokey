import { test } from "node:test";
import assert from "node:assert/strict";
import { VERIFIABLE_KEYS, validateProfile, type Profile } from "../keymap.ts";
import {
  BASE_PROFILE_NAMES,
  profilesSafe,
  settingsFrom,
  type Settings,
} from "./host.ts";
import {
  IMPORT_MAX_BYTES,
  LABEL_MAX,
  createCustomProfile,
  deleteCustomProfile,
  duplicateProfile,
  exportProfileJson,
  importProfileJson,
  looksLikePatientWindowTitle,
  PATIENT_TITLE_ERROR,
  sanitizeProfile,
  slugifyProfileName,
  unverifiedMap,
} from "./custom-profiles.ts";

const SECRET = "sk-live-SECRETVALUE123";

const office: Profile = {
  name: "office_one",
  label: "Office One",
  window_match: "Perio Exam",
  program_match: "perio.exe",
  ten_to_fifteen: "two_digits",
  after_each_depth: "tab",
  bleeding: "b",
  undo: "backspace",
  skip: "right",
  prev_tooth: "left",
  inter_key_delay_ms: 30,
  bleeding_steps_back_first: false,
  verified: {
    window_match: true,
    program_match: true,
    ten_to_fifteen: true,
    after_each_depth: true,
    bleeding: true,
    undo: true,
    skip: true,
    prev_tooth: true,
  },
};

const allFalse = Object.fromEntries(VERIFIABLE_KEYS.map((k) => [k, false]));

const ok = (next: Settings | string): Settings => {
  assert.ok(typeof next !== "string", String(next));
  return next;
};

const withOffice = (): Settings =>
  settingsFrom(
    JSON.stringify({
      env: { PMS_PROFILE: "office_one" },
      profileEdits: {},
      customProfiles: { office_one: office },
    }),
  );

test("sanitizeProfile copies only profile fields and drops secrets, also inside nested maps", () => {
  const clean = sanitizeProfile({
    ...office,
    OPENAI_API_KEY: SECRET,
    DEEPGRAM_API_KEY: SECRET,
    env: { OPENAI_API_KEY: SECRET },
    apiKey: SECRET,
    token: SECRET,
    secret: SECRET,
    password: SECRET,
    ten_to_fifteen_keys: { "10": "f10", apiKey: SECRET },
    verified: { bleeding: true, token: SECRET },
  });
  assert.equal(JSON.stringify(clean).includes(SECRET), false);
  assert.deepEqual(Object.keys(clean).toSorted(), [
    "after_each_depth",
    "bleeding",
    "bleeding_steps_back_first",
    "inter_key_delay_ms",
    "label",
    "name",
    "prev_tooth",
    "program_match",
    "skip",
    "ten_to_fifteen",
    "ten_to_fifteen_keys",
    "undo",
    "verified",
    "window_match",
  ]);
  assert.deepEqual(clean.ten_to_fifteen_keys, { "10": "f10" });
  assert.deepEqual(clean.verified, { bleeding: true });
  assert.deepEqual(sanitizeProfile("text"), {});
  assert.deepEqual(sanitizeProfile([office]), {});
});

test("unverifiedMap sets all 8 checks to false", () => {
  assert.deepEqual(unverifiedMap(), allFalse);
});

test("slugifyProfileName makes a valid free name and never takes a shipped or reserved one", () => {
  assert.equal(slugifyProfileName("My Office!", []), "my_office");
  assert.equal(slugifyProfileName("My Office", ["my_office"]), "my_office_2");
  assert.equal(
    slugifyProfileName("My Office", ["my_office", "my_office_2"]),
    "my_office_3",
  );
  assert.equal(slugifyProfileName("Eaglesoft", []), "eaglesoft_2");
  assert.equal(slugifyProfileName("tab32", []), "tab32_2");
  assert.equal(slugifyProfileName("constructor", []), "constructor_2");
  assert.equal(slugifyProfileName("32 chairs", []), "custom_32_chairs");
  assert.equal(slugifyProfileName("!!!", []), "custom");
  const long = slugifyProfileName("x".repeat(200), []);
  assert.ok(long.length <= 64);
  for (const name of BASE_PROFILE_NAMES)
    assert.notEqual(slugifyProfileName(name, []), name);
});

test("create adds an unverified custom profile, selects it, and keeps shipped profiles", () => {
  const next = ok(createCustomProfile(settingsFrom(""), "  Front Desk  "));
  assert.equal(next.env.PMS_PROFILE, "front_desk");
  const made = next.customProfiles?.front_desk;
  assert.ok(made);
  assert.equal(made.label, "Front Desk");
  assert.deepEqual(made.verified, allFalse);
  const profiles = profilesSafe(next.profileEdits, next.customProfiles);
  assert.ok(profiles.has("front_desk"));
  assert.ok(profiles.has("eaglesoft"));
  const again = ok(createCustomProfile(next, "Front Desk"));
  assert.equal(again.env.PMS_PROFILE, "front_desk_2");
  assert.ok(again.customProfiles?.front_desk);
  assert.equal(typeof createCustomProfile(next, "   "), "string");
  assert.equal(typeof createCustomProfile(next, "x".repeat(81)), "string");
});

test("INV-6: duplicate copies the profile as it is now and resets every check", () => {
  const settings = withOffice();
  const copy = ok(duplicateProfile(settings, "office_one"));
  assert.equal(copy.env.PMS_PROFILE, "office_one_copy");
  const made = copy.customProfiles?.office_one_copy;
  assert.ok(made);
  assert.equal(made.label, "Office One copy");
  assert.equal(made.window_match, "Perio Exam");
  assert.deepEqual(made.verified, allFalse);
  assert.deepEqual(copy.customProfiles?.office_one?.verified, office.verified);
  const edited = settingsFrom(
    JSON.stringify({
      env: {},
      profileEdits: { eaglesoft: { bleeding: "x" } },
    }),
  );
  const shipped = ok(duplicateProfile(edited, "eaglesoft", "My Eaglesoft"));
  const mine = shipped.customProfiles?.my_eaglesoft;
  assert.equal(mine?.bleeding, "x");
  assert.deepEqual(mine?.verified, allFalse);
  assert.equal(typeof duplicateProfile(settings, "missing"), "string");
});

test("duplicate of a custom profile with a long label still fits the label limit", () => {
  for (const length of [76, 78, 80]) {
    const label = "L".repeat(length);
    const settings = settingsFrom(
      JSON.stringify({
        env: {},
        profileEdits: {},
        customProfiles: { office_one: { ...office, label } },
      }),
    );
    const copy = ok(duplicateProfile(settings, "office_one"));
    const made = Object.values(copy.customProfiles ?? {}).find(
      (profile) => profile.name !== "office_one",
    );
    assert.equal(made?.label, `${"L".repeat(LABEL_MAX - 5)} copy`);
  }
});

test("delete refuses shipped and missing names and falls back to eaglesoft when the active one goes", () => {
  const settings = {
    ...withOffice(),
    profileEdits: { office_one: { bleeding: "x" } },
  };
  assert.equal(typeof deleteCustomProfile(settings, "eaglesoft"), "string");
  assert.equal(typeof deleteCustomProfile(settings, "generic"), "string");
  assert.equal(typeof deleteCustomProfile(settings, "nobody"), "string");
  const next = ok(deleteCustomProfile(settings, "office_one"));
  assert.equal(next.env.PMS_PROFILE, "eaglesoft");
  assert.equal("customProfiles" in next, false);
  assert.deepEqual(next.profileEdits, {});
  const two = ok(createCustomProfile(withOffice(), "Second"));
  const kept = ok(deleteCustomProfile(two, "office_one"));
  assert.equal(kept.env.PMS_PROFILE, "second");
  assert.deepEqual(Object.keys(kept.customProfiles ?? {}), ["second"]);
});

test("INV-5, INV-6: export holds only profile fields and no checks", () => {
  const json = exportProfileJson({
    ...office,
    OPENAI_API_KEY: SECRET,
    env: { DEEPGRAM_API_KEY: SECRET },
  } as Profile);
  assert.equal(json.includes(SECRET), false);
  assert.equal(json.includes("API_KEY"), false);
  const parsed = JSON.parse(json) as Profile;
  assert.deepEqual(parsed.verified, allFalse);
  assert.equal(parsed.window_match, "Perio Exam");
  assert.doesNotThrow(() => validateProfile(parsed));
  assert.throws(() => exportProfileJson({ ...office, bleeding: "" }));
});

test("INV-5, INV-6: import strips secrets, renames a taken name, resets checks, and selects it", () => {
  const settings = withOffice();
  const next = ok(
    importProfileJson(
      settings,
      JSON.stringify({ ...office, OPENAI_API_KEY: SECRET, token: SECRET }),
    ),
  );
  assert.equal(next.env.PMS_PROFILE, "office_one_2");
  const made = next.customProfiles?.office_one_2;
  assert.ok(made);
  assert.deepEqual(made.verified, allFalse);
  assert.equal(JSON.stringify(next).includes(SECRET), false);
  assert.deepEqual(
    next.customProfiles?.office_one?.verified,
    office.verified,
    "the existing profile is not overwritten",
  );
  const shipped = ok(
    importProfileJson(
      settingsFrom(""),
      JSON.stringify({ ...office, name: "eaglesoft" }),
    ),
  );
  assert.equal(shipped.env.PMS_PROFILE, "eaglesoft_2");
  assert.equal("eaglesoft" in (shipped.customProfiles ?? {}), false);
  const unnamed = ok(
    importProfileJson(
      settingsFrom(""),
      JSON.stringify({ ...office, name: undefined, label: "Clinic B" }),
    ),
  );
  assert.equal(unnamed.env.PMS_PROFILE, "clinic_b");
});

test("INV-3, INV-5: a failed import never quotes the file, even a .env or secrets file", () => {
  const settings = settingsFrom("");
  const tries = [
    `OPENAI_API_KEY=${SECRET}\nDEEPGRAM_API_KEY=${SECRET}\n`,
    JSON.stringify({ OPENAI_API_KEY: SECRET, password: SECRET }),
    JSON.stringify({ ...office, bleeding: SECRET, name: SECRET }),
    JSON.stringify({ ...office, label: SECRET.repeat(10) }),
    JSON.stringify([SECRET]),
    `"${SECRET}"`,
    "null",
  ];
  for (const text of tries) {
    const result = importProfileJson(settings, text);
    assert.equal(typeof result, "string", text.slice(0, 20));
    assert.equal(String(result).includes(SECRET), false);
    assert.equal(String(result).includes("sk-"), false);
  }
  const named = importProfileJson(
    settings,
    JSON.stringify({ ...office, bleeding: SECRET }),
  );
  assert.match(String(named), /Check: bleeding\./);
  const nested = ok(
    importProfileJson(
      settings,
      JSON.stringify({ ...office, ten_to_fifteen_keys: { [SECRET]: "f1" } }),
    ),
  );
  assert.equal(JSON.stringify(nested).includes(SECRET), false);
});

test("import refuses a file over the size cap before reading it as JSON", () => {
  const big = JSON.stringify({
    ...office,
    label: "a".repeat(IMPORT_MAX_BYTES),
  });
  const result = importProfileJson(settingsFrom(""), big);
  assert.equal(typeof result, "string");
  assert.match(String(result), /larger than 64 KB/);
});

const PATIENT_TITLES: [string, string[]][] = [
  ["New Perio Exam for - Jane Doe (12345)", ["Jane", "Doe", "12345"]],
  ["Chart for - John Smith", ["John", "Smith"]],
  ["Perio Exam - Smith, Jane (P-4821)", ["Smith", "Jane", "4821"]],
  ["Perio Chart for: Maria Lopez", ["Maria", "Lopez"]],
  ["Perio Exam (#456)", ["456"]],
  ["Perio Exam (P-123)", ["123"]],
  ["Perio Exam \u2013 O\u2019Brien, Se\u00e1n", ["Brien", "Se\u00e1n"]],
];

const GENERIC_TITLES = [
  "Perio Exam",
  "Patterson Eaglesoft",
  "Open Dental",
  "Dentrix - Perio Chart",
  "Curve Hero (Perio)",
  "tab32",
  "SoftDent (v16)",
  "Perio Exam - Patterson Eaglesoft",
];

test("INV-3: patient-specific window titles are recognized; generic dental software titles are not", () => {
  for (const [title] of PATIENT_TITLES)
    assert.equal(looksLikePatientWindowTitle(title), true, title);
  for (const title of GENERIC_TITLES)
    assert.equal(looksLikePatientWindowTitle(title), false, title);
});

test("INV-3: import refuses a profile whose window title names a patient, and never quotes it", () => {
  for (const [title, parts] of PATIENT_TITLES) {
    const result = importProfileJson(
      settingsFrom(""),
      JSON.stringify({ ...office, window_match: title }),
    );
    assert.equal(typeof result, "string", title);
    assert.ok(String(result).includes(PATIENT_TITLE_ERROR), title);
    for (const part of parts)
      assert.equal(String(result).includes(part), false, `${title}: ${part}`);
  }
  for (const title of GENERIC_TITLES) {
    const next = ok(
      importProfileJson(
        settingsFrom(""),
        JSON.stringify({ ...office, window_match: title }),
      ),
    );
    assert.equal(next.customProfiles?.office_one?.window_match, title);
  }
});

test("INV-3: export refuses a profile whose window title names a patient, and the error never quotes it", () => {
  for (const [title, parts] of PATIENT_TITLES) {
    assert.throws(
      () => exportProfileJson({ ...office, window_match: title }),
      (error: unknown) =>
        error instanceof Error &&
        error.message === PATIENT_TITLE_ERROR &&
        parts.every((part) => !error.message.includes(part)),
      title,
    );
  }
  for (const title of GENERIC_TITLES)
    assert.equal(
      JSON.parse(exportProfileJson({ ...office, window_match: title }))
        .window_match,
      title,
    );
});
