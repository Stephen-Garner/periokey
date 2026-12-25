import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { readConfig } from "./config.ts";
import { createEngine } from "./engine.ts";
import type { Keystroke } from "./keymap.ts";
import { loadProfiles } from "./load-profiles.ts";

const shipped = loadProfiles(
  fileURLToPath(new URL("../profiles", import.meta.url)),
);

for (const configured of [false, true]) {
  test(`simulated speech with AI off rejects whole phrases with 10 to 15 keys ${configured ? "configured" : "as shipped"}`, async () => {
    const profile = shipped.get("eaglesoft");
    assert.ok(profile);
    const socket = new EventEmitter();
    let item = 0;
    function say(transcript: string): void {
      const item_id = String(++item);
      for (const message of [
        { type: "input_audio_buffer.committed", item_id },
        {
          type: "conversation.item.input_audio_transcription.completed",
          item_id,
          transcript,
        },
      ])
        socket.emit("message", { data: JSON.stringify(message) });
    }

    const typed: Keystroke[][] = [];
    let calls = 0;
    const engine = createEngine({
      config: readConfig({
        OPENAI_API_KEY: "fake",
        PERIOKEY_MODE: "live",
        PERIOKEY_BAA_ACK: "openai",
        AI_FILTER: "off",
      }),
      profiles: new Map([
        [
          "eaglesoft",
          {
            ...profile,
            program_match: "fake.exe",
            ten_to_fifteen: configured ? "two_digits" : profile.ten_to_fifteen,
            verified: {
              ...profile.verified,
              program_match: true,
              ten_to_fifteen: configured,
            },
          },
        ],
      ]),
      openAiConnect: () => ({
        readyState: 1,
        send() {},
        close() {},
        addEventListener: (type, listener) => socket.on(type, listener),
      }),
      filter: async () => {
        calls++;
        return { status: "ignore" };
      },
      makeInjector: () => ({
        name: "fake",
        async focusCheck() {
          return "match";
        },
        async type(keys) {
          typed.push(keys);
        },
        watchHotkey: () => false,
        showStatus() {},
        close() {},
      }),
      emit() {},
    });
    try {
      engine.toggle();
      await setImmediate();
      assert.ok(socket.emit("open"));
      for (const text of [
        "go to three two three",
        "change the last one to 323",
        "change tooth 5 to 323",
        "323 fix that",
        "323 wrong 434",
        "delete 323",
        "remove 323",
        "tooth three three two three",
        "teeth for 323",
        "tooth number 14 323",
        "number 5 323",
        "#5323",
        "tooth is 5 323",
        "323 go too 434",
        "323 tooth 5 then later 434",
      ])
        say(text);
      for (let value = 10; value <= 15; value++) say(`tooth ${value} 323`);
      say("next tooth three two three");
      say("123");
      say("three to four");
      say("tooth 5 buccal 434");
      say("10 11 12 13 14 15");
      say("nine");
      // why: the fake window and keyboard resolve immediately, so all queued jobs finish before the next event loop turn.
      await setImmediate();
      assert.equal(calls, 0);
      assert.deepEqual(
        typed,
        [
          "323",
          "123",
          "324",
          "434",
          ...(configured ? ["101112131415"] : []),
          "9",
        ].map((digits) => [...digits].map((key) => ({ key, mods: [] }))),
      );
    } finally {
      engine.close();
    }
  });
}
