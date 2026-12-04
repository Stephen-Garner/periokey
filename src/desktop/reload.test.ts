import { test } from "node:test";
import assert from "node:assert/strict";
import { createReloadRunner } from "./reload.ts";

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
