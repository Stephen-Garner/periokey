import { test } from "node:test";
import assert from "node:assert/strict";
import {
  profilesWith,
  settingsFrom,
  type KeyStatus,
  type Settings,
} from "./host.ts";
import {
  saveForm,
  showKeyStatus,
  type Field,
  type FieldId,
  type SettingsForm,
} from "./save-form.ts";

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
): Promise<{ note: string; next: Settings | null }> {
  let next: Settings | null = null;
  const note = await saveForm({
    form: keyForm(values),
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
