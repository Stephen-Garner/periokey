import { test } from "node:test";
import assert from "node:assert/strict";
import { LIVE_LOCK, NOT_LEGAL_ADVICE, baaGuidanceFor } from "./baa-guidance.ts";

test("Deepgram guidance names Deepgram, its BAA request, and the training opt-out", () => {
  const g = baaGuidanceFor("deepgram");
  const text = [g.title, ...g.steps, g.note].join(" ");
  assert.match(g.title, /Deepgram/);
  assert.match(text, /Business Associate Agreement/);
  assert.match(text, /mip_opt_out=true/);
  assert.doesNotMatch(text, /OpenAI/);
});

test("OpenAI guidance names OpenAI, Zero Data Retention, and the AI filter", () => {
  const g = baaGuidanceFor("openai");
  const text = [g.title, ...g.steps, g.note].join(" ");
  assert.match(g.title, /OpenAI/);
  assert.match(text, /Zero Data Retention/);
  assert.match(text, /AI correction filter/);
  assert.doesNotMatch(text, /Deepgram/);
});

test("the shared notes say it is not legal advice and that Live mode stays locked (INV-7)", () => {
  assert.match(NOT_LEGAL_ADVICE, /not legal advice/);
  assert.match(LIVE_LOCK, /Live mode stays off/);
});
