import { test } from "node:test";
import assert from "node:assert/strict";
import { createPendingProfile, createReloadRunner } from "./reload.ts";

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
