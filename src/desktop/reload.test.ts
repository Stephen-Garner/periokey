import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createPendingProfile,
  createReloadRunner,
  createSettingsReload,
  RELOADING_NOTE,
} from "./reload.ts";
import { createEngine, type EngineMessage } from "../engine.ts";
import {
  configOf,
  PLAINTEXT_KEY_NOTE,
  profilesSafe,
  readSettings,
  settingsFrom,
  SETTINGS_UNREAD_NOTE,
} from "./host.ts";

type Read = { settings: string; keys: string; block: string };

function deferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

// why: each reload call takes the next read; an extra read is a test bug, so it fails loudly.
function reads<T>(...items: Promise<T>[]): () => Promise<T> {
  let next = 0;
  return () => items[next++] ?? Promise.reject(new Error("unexpected read"));
}

test("a slow earlier reload finishing after a newer one is dropped", async () => {
  const first = deferred<Read>();
  const second = deferred<Read>();
  const applied: Read[] = [];
  const reload = createReloadRunner(
    reads(first.promise, second.promise),
    (value) => {
      applied.push(value);
    },
  );

  const one = reload();
  const two = reload();
  second.resolve({ settings: "new", keys: "new-key", block: "" });
  await two;
  first.resolve({ settings: "old", keys: "old-key", block: "old block" });
  await one;

  assert.deepEqual(applied, [{ settings: "new", keys: "new-key", block: "" }]);
});

test("a reload that finishes before the next one starts still applies", async () => {
  const applied: string[] = [];
  const reload = createReloadRunner(
    reads(Promise.resolve("a"), Promise.resolve("b")),
    (value) => {
      applied.push(value);
    },
  );

  await reload();
  await reload();

  assert.deepEqual(applied, ["a", "b"]);
});

test("an earlier reload finishing first is dropped once a newer one has started", async () => {
  const first = deferred<string>();
  const second = deferred<string>();
  const applied: string[] = [];
  const reload = createReloadRunner(
    reads(first.promise, second.promise),
    (value) => {
      applied.push(value);
    },
  );

  const one = reload();
  const two = reload();
  first.resolve("old");
  await one;
  second.resolve("new");
  await two;

  assert.deepEqual(applied, ["new"]);
});

test("a newer pick of a known profile beats an older pick that waits on a reload", async () => {
  const read = deferred<Set<string>>();
  const pending = createPendingProfile();
  const switched: string[] = [];
  let known = new Set(["eaglesoft"]);
  const reload = createReloadRunner(reads(read.promise), (next) => {
    known = next;
    const picked = pending.take(next);
    if (picked) switched.push(picked);
  });
  const running = reload();
  pending.note({ type: "profile", name: "clinic" }, known);
  pending.note({ type: "profile", name: "eaglesoft" }, known);
  read.resolve(new Set(["eaglesoft", "clinic"]));
  await running;
  assert.deepEqual(switched, []);
});

test("a pick of a not-yet-known profile is applied once the reload knows it", async () => {
  const read = deferred<Set<string>>();
  const pending = createPendingProfile();
  const switched: string[] = [];
  const reload = createReloadRunner(reads(read.promise), (next) => {
    const picked = pending.take(next);
    if (picked) switched.push(picked);
  });
  const running = reload();
  pending.note({ type: "profile", name: "clinic" }, new Set(["eaglesoft"]));
  pending.note({ type: "mode" }, new Set(["eaglesoft"]));
  read.resolve(new Set(["eaglesoft", "clinic"]));
  await running;
  assert.deepEqual(switched, ["clinic"]);
});

const KEYS = { OPENAI_API_KEY: "sk-test", DEEPGRAM_API_KEY: "dg-test" };
const OPENAI = '{"env":{"STT_PROVIDER":"openai"}}';

// why: the real engine, wired the way pill.ts wires it, so a reload that forgets to stop or block is caught.
function pillLike(): {
  engine: ReturnType<typeof createEngine>;
  connections: string[];
  lastNote(): string;
} {
  const sent: EngineMessage[] = [];
  const connections: string[] = [];
  const settings = settingsFrom(OPENAI);
  const engine = createEngine({
    config: configOf(settings, KEYS),
    profiles: profilesSafe(settings.profileEdits),
    emit: (message) => sent.push(message),
    makeInjector: () => null,
    openAiConnect: (url) => {
      connections.push(url);
      throw new Error("no socket in tests");
    },
  });
  return {
    engine,
    connections,
    lastNote: () =>
      String(sent.filter((m) => m.type === "state").at(-1)?.note ?? ""),
  };
}

type BlockRead = { block: string };

function settingsReload(
  engine: ReturnType<typeof createEngine>,
  read: () => Promise<BlockRead>,
  micStops: string[],
): () => Promise<void> {
  return createSettingsReload<BlockRead>({
    stopNow: () => micStops.push("mic.stop"),
    block: (note) => engine.setConfigBlock(note),
    read,
    apply: ({ block }) => engine.setConfigBlock(block),
    failNote: SETTINGS_UNREAD_NOTE,
  });
}

test("INV-7: settings-changed stops the mic and the engine before the new settings are read, and Start stays refused until they land", async () => {
  const { engine, lastNote } = pillLike();
  const read = deferred<BlockRead>();
  const micStops: string[] = [];
  const reload = settingsReload(engine, reads(read.promise), micStops);
  try {
    engine.toggle();
    assert.equal(engine.isListening(), true);

    const running = reload();
    // why: checked before the read answers, as with a BAA revoked while the credential store is slow.
    assert.deepEqual(micStops, ["mic.stop"]);
    assert.equal(engine.isListening(), false);
    assert.equal(lastNote(), RELOADING_NOTE);

    engine.toggle();
    engine.pressHotkey();
    engine.handle({ type: "mode", mode: "live" });
    engine.toggle();
    assert.equal(engine.isListening(), false);

    read.resolve({ block: "" });
    await running;
    engine.handle({ type: "mode", mode: "practice" });
    engine.toggle();
    assert.equal(engine.isListening(), true);
  } finally {
    engine.close();
  }
});

test("INV-7: an older reload landing while a newer one is in flight keeps the reload block", async () => {
  const { engine, lastNote } = pillLike();
  const first = deferred<BlockRead>();
  const second = deferred<BlockRead>();
  const micStops: string[] = [];
  const reload = settingsReload(
    engine,
    reads(first.promise, second.promise),
    micStops,
  );
  try {
    const one = reload();
    const two = reload();
    assert.equal(micStops.length, 2);
    first.resolve({ block: "" });
    await one;
    engine.toggle();
    assert.equal(engine.isListening(), false);
    assert.equal(lastNote(), RELOADING_NOTE);

    second.resolve({ block: "" });
    await two;
    engine.toggle();
    assert.equal(engine.isListening(), true);
  } finally {
    engine.close();
  }
});

test("INV-7: a failed older reload does not replace the block of a newer one in flight; a failed newest reload shows the unread note", async () => {
  const { engine, lastNote } = pillLike();
  const second = deferred<BlockRead>();
  let failFirst!: (error: Error) => void;
  const firstFails = new Promise<BlockRead>((_, reject) => {
    failFirst = reject;
  });
  const reload = settingsReload(
    engine,
    reads(firstFails, second.promise, Promise.reject(new Error("disk busy"))),
    [],
  );
  try {
    const one = reload();
    const two = reload();
    failFirst(new Error("disk busy"));
    await one;
    assert.equal(lastNote(), RELOADING_NOTE);
    second.resolve({ block: "" });
    await two;
    assert.equal(lastNote(), "");

    await reload();
    assert.equal(lastNote(), SETTINGS_UNREAD_NOTE);
    engine.toggle();
    assert.equal(engine.isListening(), false);
  } finally {
    engine.close();
  }
});

test("INV-5: a key left in plain text blocks Start on startup and on reload, until a reread no longer reports it", async () => {
  const { engine, connections, lastNote } = pillLike();
  const flagged =
    '{"env":{"STT_PROVIDER":"openai"},"plaintextKeyRemaining":true,"migrationError":"Could not finish moving an older API key out of settings.json."}';
  const replies = [flagged, flagged, OPENAI];
  const invoke = async <T>(command: string): Promise<T> => {
    assert.equal(command, "load_settings");
    return replies.shift() as T;
  };
  const reload = createSettingsReload({
    stopNow: () => {},
    block: (note) => engine.setConfigBlock(note),
    read: () => readSettings(settingsFrom(""), invoke),
    apply: (read) => engine.setConfigBlock(read.block),
    failNote: SETTINGS_UNREAD_NOTE,
  });
  try {
    const startup = await readSettings(settingsFrom(""), invoke);
    assert.equal(startup.block, PLAINTEXT_KEY_NOTE);
    engine.setConfigBlock(startup.block);
    engine.toggle();
    assert.equal(engine.isListening(), false);
    assert.equal(lastNote(), PLAINTEXT_KEY_NOTE);

    await reload();
    engine.toggle();
    assert.equal(engine.isListening(), false);
    assert.equal(lastNote(), PLAINTEXT_KEY_NOTE);
    assert.deepEqual(connections, []);

    await reload();
    engine.toggle();
    assert.equal(engine.isListening(), true);
    assert.equal(connections.length, 1);
  } finally {
    engine.close();
  }
});
