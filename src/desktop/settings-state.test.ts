import { test } from "node:test";
import assert from "node:assert/strict";
import { settingsFrom, type Settings } from "./host.ts";
import {
  SETTINGS_BUSY,
  SETTINGS_READ_ERROR,
  createSettingsState,
  saveMode,
} from "./settings-state.ts";

const SAVED = settingsFrom(
  JSON.stringify({
    env: { STT_PROVIDER: "openai", PERIOKEY_MODE: "practice" },
    mic: "usb-mic-7",
    profileEdits: { eaglesoft: { program_match: "Eaglesoft.exe" } },
  }),
);

function storage(): {
  readable: boolean;
  writes: Settings[];
  load: () => Promise<Settings>;
  save: (s: Settings) => Promise<void>;
} {
  const disk = {
    readable: false,
    writes: [] as Settings[],
    load: async () => {
      if (!disk.readable) throw new Error("disk busy");
      return SAVED;
    },
    save: async (s: Settings) => {
      disk.writes.push(s);
    },
  };
  return disk;
}

test("a mode switch after a failed first read writes nothing while storage stays unreadable", async () => {
  const disk = storage();
  const state = await createSettingsState(disk.load);
  assert.equal(state.unread(), true);
  assert.equal(await saveMode(state, "live", disk.save), SETTINGS_READ_ERROR);
  assert.equal(await state.beforeWrite(), null);
  assert.deepEqual(disk.writes, []);
  assert.equal(state.unread(), true);
});

test("a mode switch after a failed first read keeps the saved mic, service, and program once storage recovers", async () => {
  const disk = storage();
  const state = await createSettingsState(disk.load);
  disk.readable = true;
  assert.equal(await saveMode(state, "live", disk.save), "");
  assert.equal(disk.writes.length, 1);
  const written = disk.writes[0];
  assert.equal(written?.env.PERIOKEY_MODE, "live");
  assert.equal(written?.env.STT_PROVIDER, "openai");
  assert.equal(written?.mic, "usb-mic-7");
  assert.deepEqual(written?.profileEdits, SAVED.profileEdits);
  assert.equal(state.unread(), false);
});

test("Save after a failed first read reloads the real settings instead of writing the blank form", async () => {
  const disk = storage();
  const state = await createSettingsState(disk.load);
  disk.readable = true;
  const base = await state.beforeWrite();
  assert.equal(base?.reloaded, true);
  assert.equal(base?.settings.mic, "usb-mic-7");
  assert.equal((await state.beforeWrite())?.reloaded, false);
});

test("Save and a second mode switch are refused while a recovering mode switch is still saving", async () => {
  const disk = storage();
  const state = await createSettingsState(disk.load);
  disk.readable = true;
  const held: Array<() => void> = [];
  const holdSave = async (s: Settings): Promise<void> => {
    disk.writes.push(s);
    await new Promise<void>((resolve) => held.push(resolve));
  };
  let formShows = "";
  const first = state.exclusive(async () => {
    const note = await saveMode(state, "live", holdSave);
    formShows = state.current().mic;
    return note;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(state.unread(), false);
  assert.equal(state.busy(), true);
  let saveRan = false;
  const blankForm = { ...SAVED, mic: "", env: {} };
  const saveNote = await state.exclusive(async () => {
    saveRan = true;
    await disk.save(blankForm);
    return "write";
  });
  assert.equal(saveNote, SETTINGS_BUSY);
  assert.equal(saveRan, false);
  assert.equal(
    await state.exclusive(() => saveMode(state, "practice", disk.save)),
    SETTINGS_BUSY,
  );
  held[0]?.();
  assert.equal(await first, "");
  assert.equal(formShows, "usb-mic-7");
  assert.equal(state.busy(), false);
  assert.equal(disk.writes.length, 1);
  assert.equal(disk.writes[0]?.mic, "usb-mic-7");
  assert.equal(disk.writes[0]?.env.STT_PROVIDER, "openai");
  assert.equal(disk.writes[0]?.env.PERIOKEY_MODE, "live");
  assert.equal(state.current().mic, "usb-mic-7");
});
