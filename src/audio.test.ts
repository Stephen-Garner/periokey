import { test } from "node:test";
import assert from "node:assert/strict";
import { levelOf, merge, resample, toPcm16 } from "./audio.ts";

test("48 kHz audio is halved to 24 kHz", () => {
  assert.equal(resample(new Float32Array(4800), 48000).length, 2400);
});

test("resampling 48 kHz keeps every other sample of a ramp and a steady level", () => {
  const ramp = new Float32Array(8).map((_, i) => i / 10);
  assert.deepEqual(
    [...resample(ramp, 48000)].map((v) => Math.round(v * 10)),
    [0, 2, 4, 6],
  );
  const steady = resample(new Float32Array(480).fill(0.5), 48000);
  assert.ok(steady.every((v) => v === 0.5));
});

test("resampling 32 kHz interpolates between neighboring samples", () => {
  const ramp = new Float32Array(8).map((_, i) => i);
  assert.deepEqual(
    [...resample(ramp, 32000)],
    [0, 4 / 3, 8 / 3, 4, 16 / 3, 20 / 3].map(Math.fround),
  );
});

test("merge joins chunks in order into one buffer of the given length", () => {
  const out = merge(
    [new Float32Array([1, 2]), new Float32Array([3]), new Float32Array([4, 5])],
    5,
  );
  assert.deepEqual([...out], [1, 2, 3, 4, 5]);
});

test("PCM16 clamps loud samples instead of wrapping", () => {
  const pcm = new Int16Array(toPcm16(new Float32Array([2, -2, 0])).buffer);
  assert.deepEqual([...pcm], [32767, -32768, 0]);
});

test("silence reads as level 0 and a full-scale tone near 1", () => {
  assert.equal(levelOf(new Float32Array(100)), 0);
  assert.ok(levelOf(new Float32Array(100).fill(0.9)) > 0.95);
});
