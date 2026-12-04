import { test } from "node:test";
import assert from "node:assert/strict";
import {
  baaAcknowledgedFor,
  INVALID_PROVIDER_NOTE,
  keyStatus,
  missingBaaNote,
  missingKeyNote,
  parseBaaAck,
  pickProvider,
  readConfig,
} from "./config.ts";

test("with no settings, PerioKey starts in practice mode on the Eaglesoft profile with no provider", () => {
  const config = readConfig({});
  assert.equal(config.provider, null);
  assert.equal(config.mode, "practice");
  assert.equal(config.profile, "eaglesoft");
  assert.equal(config.hotkey, "F9");
  assert.equal(config.openAiModel, "gpt-4o-transcribe");
  assert.equal(config.vadSilenceMs, 300);
  assert.match(keyStatus(config), /No API key/);
});

test("Deepgram is chosen first when its key is set", () => {
  assert.equal(
    readConfig({ DEEPGRAM_API_KEY: "dg", OPENAI_API_KEY: "oa" }).provider,
    "deepgram",
  );
  assert.equal(readConfig({ OPENAI_API_KEY: "oa" }).provider, "openai");
});

test("STT_PROVIDER picks that provider when both keys are set", () => {
  const config = readConfig({
    STT_PROVIDER: "openai",
    DEEPGRAM_API_KEY: "dg",
    OPENAI_API_KEY: "oa",
  });
  assert.equal(config.provider, "openai");
  assert.equal(config.keyMissing, false);
});

test("OpenAI chosen with only a Deepgram key stays on OpenAI, marked missing, never falls back", () => {
  const config = readConfig({ STT_PROVIDER: "openai", DEEPGRAM_API_KEY: "dg" });
  assert.equal(config.provider, "openai");
  assert.equal(config.keyMissing, true);
  assert.equal(config.aiFilter, false);
  assert.match(keyStatus(config), /no OpenAI key is saved/);
  assert.match(missingKeyNote(config), /^OpenAI is the chosen speech service/);
});

test("Deepgram chosen with only an OpenAI key stays on Deepgram, with no AI filter", () => {
  const config = readConfig({ STT_PROVIDER: "Deepgram", OPENAI_API_KEY: "oa" });
  assert.equal(config.provider, "deepgram");
  assert.equal(config.keyMissing, true);
  assert.equal(config.aiFilter, false);
  assert.match(missingKeyNote(config), /no Deepgram key is saved/);
});

test("with no choice, the service with a saved key is used, Deepgram first", () => {
  for (const [wanted, saved, expected] of [
    [undefined, { deepgram: true, openai: true }, "deepgram"],
    [undefined, { deepgram: false, openai: true }, "openai"],
    ["", { deepgram: false, openai: false }, null],
    ["deepgram", { deepgram: false, openai: true }, "deepgram"],
    ["openai", { deepgram: true, openai: false }, "openai"],
  ] as const)
    assert.equal(pickProvider(wanted, saved), expected);
  assert.equal(readConfig({ OPENAI_API_KEY: "oa" }).keyMissing, false);
});

test("the key status never shows the key itself", () => {
  const status = keyStatus(
    readConfig({ DEEPGRAM_API_KEY: "secret-value-123" }),
  );
  assert.equal(status, "Deepgram key set");
  assert.ok(!status.includes("secret-value-123"));
});

test("live mode is only on when asked for exactly", () => {
  assert.equal(readConfig({ PERIOKEY_MODE: "live" }).mode, "live");
  assert.equal(readConfig({ PERIOKEY_MODE: "LIVE!" }).mode, "practice");
});

test("VAD_SILENCE_MS sets the OpenAI silence threshold, falling back to 300", () => {
  assert.equal(readConfig({ VAD_SILENCE_MS: "500" }).vadSilenceMs, 500);
  assert.equal(readConfig({ VAD_SILENCE_MS: "abc" }).vadSilenceMs, 300);
});

test("the gpt-5-nano filter is on only with an OpenAI key, and AI_FILTER=off turns it off", () => {
  assert.equal(readConfig({}).aiFilter, false);
  assert.equal(readConfig({ DEEPGRAM_API_KEY: "dg" }).aiFilter, false);
  const on = readConfig({ OPENAI_API_KEY: "oa" });
  assert.equal(on.aiFilter, true);
  assert.equal(on.openAiFilterModel, "gpt-5-nano");
  assert.equal(
    readConfig({ OPENAI_API_KEY: "oa", AI_FILTER: "off" }).aiFilter,
    false,
  );
  assert.equal(
    readConfig({ OPENAI_API_KEY: "oa", AI_FILTER: "False" }).aiFilter,
    false,
  );
  assert.equal(
    readConfig({ OPENAI_API_KEY: "oa", OPENAI_FILTER_MODEL: "m" })
      .openAiFilterModel,
    "m",
  );
});

test("a misspelled STT_PROVIDER picks no service, even with keys saved, and keeps the mic off", () => {
  for (const wanted of ["opneai", "deepgarm", "whisper", " none "]) {
    assert.equal(
      pickProvider(wanted, { deepgram: true, openai: true }),
      null,
      wanted,
    );
    const config = readConfig({
      STT_PROVIDER: wanted,
      DEEPGRAM_API_KEY: "dg-secret-1",
      OPENAI_API_KEY: "oa-secret-2",
    });
    assert.equal(config.provider, null, wanted);
    assert.equal(config.providerInvalid, true, wanted);
    assert.equal(config.aiFilter, false, wanted);
    assert.equal(keyStatus(config), INVALID_PROVIDER_NOTE, wanted);
    assert.equal(missingKeyNote(config), INVALID_PROVIDER_NOTE, wanted);
    assert.ok(!keyStatus(config).includes("secret"), wanted);
  }
});

test("a blank STT_PROVIDER is not an error, so a saved key still decides", () => {
  for (const wanted of [undefined, "", "   "]) {
    const config = readConfig({ STT_PROVIDER: wanted, DEEPGRAM_API_KEY: "dg" });
    assert.equal(config.provider, "deepgram");
    assert.equal(config.providerInvalid, false);
    assert.equal(missingKeyNote(config), "");
  }
});

test("INV-7: PERIOKEY_BAA_ACK lists only known services, trimmed, lowercased, and once each", () => {
  assert.deepEqual(parseBaaAck(undefined), []);
  assert.deepEqual(parseBaaAck(""), []);
  assert.deepEqual(parseBaaAck(" Deepgram , OPENAI,deepgram "), [
    "deepgram",
    "openai",
  ]);
  assert.deepEqual(parseBaaAck("true"), []);
  assert.deepEqual(parseBaaAck("yes, all, 1"), []);
  assert.deepEqual(parseBaaAck("openai deepgram"), []);
  assert.deepEqual(parseBaaAck("all,openai"), ["openai"]);
  assert.deepEqual(readConfig({}).baaAcknowledged, []);
});

test("INV-7: a BAA counts only for the chosen speech service", () => {
  const openai = { OPENAI_API_KEY: "oa", DEEPGRAM_API_KEY: "dg" };
  const chose = (provider: string, ack: string) =>
    readConfig({ ...openai, STT_PROVIDER: provider, PERIOKEY_BAA_ACK: ack });
  assert.equal(baaAcknowledgedFor(chose("openai", "openai")), true);
  assert.equal(baaAcknowledgedFor(chose("openai", "deepgram")), false);
  assert.equal(baaAcknowledgedFor(chose("deepgram", "openai")), false);
  assert.equal(baaAcknowledgedFor(chose("deepgram", "deepgram,openai")), true);
  assert.equal(baaAcknowledgedFor(chose("openai", "")), false);
  assert.equal(baaAcknowledgedFor(chose("openai", "true")), false);
  assert.equal(
    baaAcknowledgedFor(readConfig({ PERIOKEY_BAA_ACK: "deepgram,openai" })),
    false,
  );
});

test("INV-7: the missing-BAA note names the chosen service and is blank once confirmed", () => {
  assert.match(
    missingBaaNote(
      readConfig({ DEEPGRAM_API_KEY: "dg", PERIOKEY_BAA_ACK: "openai" }),
    ),
    /HIPAA BAA with Deepgram/,
  );
  assert.match(missingBaaNote(readConfig({})), /HIPAA BAA/);
  assert.doesNotMatch(missingBaaNote(readConfig({})), /Settings/);
  assert.equal(
    missingBaaNote(
      readConfig({ OPENAI_API_KEY: "oa", PERIOKEY_BAA_ACK: "openai" }),
    ),
    "",
  );
});

test("the hotkey gets one spelling, hold mode is opt-in, and an unusable key is kept as typed", () => {
  assert.equal(readConfig({}).hotkeyMode, "toggle");
  const pedal = readConfig({
    PERIOKEY_HOTKEY: "shift+ctrl+f9",
    PERIOKEY_HOTKEY_MODE: "hold",
  });
  assert.equal(pedal.hotkey, "Ctrl+Shift+F9");
  assert.equal(pedal.hotkeyMode, "hold");
  assert.equal(
    readConfig({ PERIOKEY_HOTKEY: "scroll lock" }).hotkey,
    "ScrollLock",
  );
  assert.equal(readConfig({ PERIOKEY_HOTKEY: "A" }).hotkey, "A");
  assert.equal(
    readConfig({ PERIOKEY_HOTKEY_MODE: "push" }).hotkeyMode,
    "toggle",
  );
});
