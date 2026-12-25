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
  test(`simulated speech with AI off rejects whole phrases with 10 to 15 keys ${configured ? "configured" : "as shipped"}`, async (t) => {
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
              bleeding: true,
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
        "moving to three two three",
        "switch to three two three",
        "return to three two three",
        "resume at tooth 3 buccal three two three",
        "replace that three two three",
        "correct that three two three",
        "erase that three two three",
        "323 moving on to 434",
        "okay next tooth 5 323",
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
      await setImmediate();
      assert.deepEqual(typed, []);
      say("next tooth three two three");
      say("okay next tooth three two three");
      say("next tooth three two three bleeding");
      say("next tooth three two three, four three two");
      say("next tooth three to three four for five");
      say("tooth No. 5 buccal 323");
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
          "323",
          "323b",
          "323432",
          "323445",
          "323",
          "123",
          "324",
          "434",
          ...(configured ? ["101112131415"] : []),
          "9",
        ].map((digits) => [...digits].map((key) => ({ key, mods: [] }))),
      );
      for (const [finding, phrases] of Object.entries({
        "R1.1": [
          "jumping to 323",
          "323 moved to 434",
          "picking up from tooth 5 buccal 323",
          "changing tooth 5 buccal to 323",
          "fixed the last one 323",
          "323 deleted that then later 434",
        ],
        "R1.2": [
          "tooth’s 5 323",
          "teeth were 5 323",
          "No. 5 323",
          "Nos. 12 323",
        ],
        "R1.3": ["go2 323", "next tooth5 2 3", "next tooth12 2 3"],
        "R1.4": [
          "next tooth to three two three four five",
          "next tooth for three two three four five",
        ],
      })) {
        await t.test(finding, async () => {
          const before = typed.length;
          for (const phrase of phrases) say(phrase);
          await setImmediate();
          assert.equal(typed.length, before);
          assert.equal(calls, 0);
        });
      }
    } finally {
      engine.close();
    }
  });
}
