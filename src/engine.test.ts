import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { INVALID_PROVIDER_NOTE, readConfig } from "./config.ts";
import {
  CAPTURE_LOST_NOTE,
  createEngine,
  type EngineMessage,
} from "./engine.ts";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import {
  createOsInjector,
  windowsInjectorFromProcess,
  type HelperProcess,
} from "./injector.ts";
import { typeReplyProblem, type Injector } from "./focus.ts";
import type { Keystroke, Profile } from "./keymap.ts";
import { loadProfiles } from "./load-profiles.ts";
import type { Action, ParseResult } from "./parser.ts";
import {
  TRANSCRIPTION_FAILED_MESSAGE,
  type OpenAiConnect,
  type SttConnect,
} from "./stt.ts";

const shipped = loadProfiles(
  fileURLToPath(new URL("../profiles", import.meta.url)),
);
// why: Live mode refuses to start without a program file name and a checked window and program, so most tests set both.
const profiles = new Map(
  [...shipped].map(([name, profile]) => [
    name,
    {
      ...profile,
      program_match: "Eaglesoft.exe",
      verified: {
        ...profile.verified,
        window_match: true,
        program_match: true,
      },
    },
  ]),
);

type Listener = (event: { data?: unknown }) => void;

function fakeSpeech(): { connect: OpenAiConnect; say(text: string): void } {
  const listeners = new Map<string, Listener[]>();
  let item = 0;
  const fire = (type: string, data?: string): void => {
    for (const listener of listeners.get(type) ?? []) listener({ data });
  };
  return {
    connect: () => {
      setTimeout(() => fire("open"), 0);
      return {
        readyState: 1,
        send() {},
        close() {},
        addEventListener(type, listener) {
          listeners.set(type, [...(listeners.get(type) ?? []), listener]);
        },
      };
    },
    say(text) {
      const item_id = `item-${++item}`;
      fire(
        "message",
        JSON.stringify({ type: "input_audio_buffer.committed", item_id }),
      );
      fire(
        "message",
        JSON.stringify({
          type: "conversation.item.input_audio_transcription.completed",
          item_id,
          transcript: text,
        }),
      );
    },
  };
}

function fakeInjector(typed: Keystroke[][]): Injector {
  return {
    name: "fake",
    async type(keys) {
      typed.push(keys);
    },
    async focusCheck() {
      return "match";
    },
    watchHotkey: () => false,
    showStatus() {},
    close() {},
  };
}

async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !check(); i += 1)
    await new Promise((resolve) => setTimeout(resolve, 5));
  assert.ok(check(), "condition never became true");
}

// why: Live mode only types keys someone checked, so this profile marks undo as checked.
function eaglesoftWith(change: Partial<Profile>): Map<string, Profile> {
  const eaglesoft = profiles.get("eaglesoft");
  assert.ok(eaglesoft);
  return new Map(profiles).set("eaglesoft", {
    ...eaglesoft,
    ...change,
    verified: { ...eaglesoft.verified, ...change.verified },
  });
}

test("live: an AI correction types Backspace then the new depth into the dental software", async () => {
  const speech = fakeSpeech();
  const typed: Keystroke[][] = [];
  const asked: string[] = [];
  const engine = createEngine({
    config: readConfig({
      OPENAI_API_KEY: "k",
      PERIOKEY_MODE: "live",
      PERIOKEY_BAA_ACK: "openai",
      TARGET_WINDOW: "Perio Exam",
    }),
    profiles: eaglesoftWith({ verified: { undo: true } }),
    emit() {},
    makeInjector: () => fakeInjector(typed),
    openAiConnect: speech.connect,
    filter: async (_key, _model, text): Promise<ParseResult> => {
      asked.push(text);
      return {
        status: "accept",
        actions: [{ type: "back" }, { type: "depth", value: 4 }],
      };
    },
  });
  try {
    engine.toggle();
    await until(() => engine.isListening());
    speech.say("oh undo that and put four");
    await until(() => typed.length === 1);
    assert.deepEqual(asked, ["oh undo that and put four"]);
    assert.deepEqual(typed[0], [
      { key: "backspace", mods: [] },
      { key: "4", mods: [] },
    ]);
  } finally {
    engine.close();
  }
});

test("live: a phrase with a refused depth never reaches the AI and types nothing, even with a tooth word", async () => {
  const speech = fakeSpeech();
  const typed: Keystroke[][] = [];
  const asked: string[] = [];
  const engine = createEngine({
    config: readConfig({ ...LIVE, AI_FILTER: "on" }),
    profiles,
    emit() {},
    makeInjector: () => fakeInjector(typed),
    openAiConnect: speech.connect,
    filter: async (_key, _model, text): Promise<ParseResult> => {
      asked.push(text);
      return { status: "accept", actions: [{ type: "depth", value: 3 }] };
    },
  });
  try {
    engine.toggle();
    await until(() => engine.isListening());
    speech.say("buccal three two three sixteen");
    speech.say("four");
    await until(() => typed.length === 1);
    assert.deepEqual(asked, []);
    assert.deepEqual(typed, [[{ key: "4", mods: [] }]]);
  } finally {
    engine.close();
  }
});

test("live: a trailing 'oh', a bad tooth number, or talk around 'not' never reaches the AI and types nothing", async () => {
  const speech = fakeSpeech();
  const typed: Keystroke[][] = [];
  const asked: string[] = [];
  const engine = createEngine({
    config: readConfig({ ...LIVE, AI_FILTER: "on" }),
    profiles,
    emit() {},
    makeInjector: () => fakeInjector(typed),
    openAiConnect: speech.connect,
    filter: async (_key, _model, text): Promise<ParseResult> => {
      asked.push(text);
      return { status: "accept", actions: [{ type: "depth", value: 3 }] };
    },
  });
  try {
    engine.toggle();
    await until(() => engine.isListening());
    speech.say("buccal three two three oh");
    speech.say("tooth -2 buccal three two three");
    speech.say("I have to leave, not stay for lunch");
    speech.say("try to not open too wide");
    speech.say("four");
    await until(() => typed.length === 1);
    assert.deepEqual(asked, []);
    assert.deepEqual(typed, [[{ key: "4", mods: [] }]]);
    // why: a real tooth number still goes to the AI, so the block above is not just the AI being off.
    speech.say("tooth 16 buccal three two three");
    await until(() => typed.length === 2);
    assert.deepEqual(asked, ["tooth 16 buccal three two three"]);
  } finally {
    engine.close();
  }
});

test("live: a tooth number above 32 never reaches the AI and types nothing, with the AI on or off", async () => {
  for (const aiFilter of ["off", "on"]) {
    const speech = fakeSpeech();
    const typed: Keystroke[][] = [];
    const asked: string[] = [];
    const engine = createEngine({
      config: readConfig({ ...LIVE, AI_FILTER: aiFilter }),
      profiles,
      emit() {},
      makeInjector: () => fakeInjector(typed),
      openAiConnect: speech.connect,
      filter: async (_key, _model, text): Promise<ParseResult> => {
        asked.push(text);
        return { status: "accept", actions: [{ type: "depth", value: 3 }] };
      },
    });
    try {
      engine.toggle();
      await until(() => engine.isListening());
      speech.say("tooth 33 buccal three two three");
      speech.say("tooth thirty-three buccal three two three");
      speech.say("four");
      await until(() => typed.length === 1);
      assert.deepEqual(asked, [], aiFilter);
      assert.deepEqual(typed, [[{ key: "4", mods: [] }]], aiFilter);
    } finally {
      engine.close();
    }
  }
});

test("live: a spoken signed or decimal tooth number, or teeth talk with only sound-alikes, never reaches the AI and types nothing, with the AI on or off (R4.1, R4.2)", async () => {
  for (const aiFilter of ["off", "on"]) {
    const speech = fakeSpeech();
    const typed: Keystroke[][] = [];
    const asked: string[] = [];
    const engine = createEngine({
      config: readConfig({ ...LIVE, AI_FILTER: aiFilter }),
      profiles,
      emit() {},
      makeInjector: () => fakeInjector(typed),
      openAiConnect: speech.connect,
      filter: async (_key, _model, text): Promise<ParseResult> => {
        asked.push(text);
        return { status: "accept", actions: [{ type: "depth", value: 3 }] };
      },
    });
    try {
      engine.toggle();
      await until(() => engine.isListening());
      speech.say("tooth three point five buccal three two three");
      speech.say("tooth minus two buccal three two three");
      speech.say("My teeth are not too sensitive");
      speech.say("four");
      await until(() => typed.length === 1);
      assert.deepEqual(asked, [], aiFilter);
      assert.deepEqual(typed, [[{ key: "4", mods: [] }]], aiFilter);
      // why: real tooth edits still work, so the block above is not just everything being refused.
      speech.say("tooth three buccal four three four");
      await until(() => typed.length === 2);
      if (aiFilter === "off")
        assert.deepEqual(typed[1], [
          { key: "4", mods: [] },
          { key: "3", mods: [] },
          { key: "4", mods: [] },
        ]);
      else {
        speech.say("tooth 16 buccal three two three");
        await until(() => typed.length === 3);
        assert.deepEqual(asked, [
          "tooth three buccal four three four",
          "tooth 16 buccal three two three",
        ]);
      }
    } finally {
      engine.close();
    }
  }
});

test("live: a signed or decimal tooth number with a sound-alike, or patient talk about teeth with an unrelated number, never reaches the AI and types nothing, with the AI on or off (R1.1, R1.3)", async () => {
  for (const aiFilter of ["off", "on"]) {
    const speech = fakeSpeech();
    const typed: Keystroke[][] = [];
    const asked: string[] = [];
    const engine = createEngine({
      config: readConfig({ ...LIVE, AI_FILTER: aiFilter }),
      profiles,
      emit() {},
      makeInjector: () => fakeInjector(typed),
      openAiConnect: speech.connect,
      filter: async (_key, _model, text): Promise<ParseResult> => {
        asked.push(text);
        return { status: "accept", actions: [{ type: "depth", value: 3 }] };
      },
    });
    try {
      engine.toggle();
      await until(() => engine.isListening());
      speech.say("tooth minus too buccal three two three");
      speech.say("tooth three point too buccal three two three");
      speech.say("My teeth hurt for three days");
      speech.say("four");
      await until(() => typed.length === 1);
      assert.deepEqual(asked, [], aiFilter);
      assert.deepEqual(typed, [[{ key: "4", mods: [] }]], aiFilter);
      if (aiFilter === "on") {
        // why: real tooth edits still go to the AI, so the block above is not just the AI being off.
        for (const text of [
          "tooth 16 buccal three two three",
          "tooth three buccal four three four",
          "tooth 14 three two three",
        ])
          speech.say(text);
        await until(() => typed.length === 4);
        assert.deepEqual(asked, [
          "tooth 16 buccal three two three",
          "tooth three buccal four three four",
          "tooth 14 three two three",
        ]);
      }
    } finally {
      engine.close();
    }
  }
});

test("live: 'tooth number' with a bad number never reaches the AI and types nothing, while 'tooth number sixteen' goes to the AI, with the AI on or off (R2.2)", async () => {
  for (const aiFilter of ["off", "on"]) {
    const speech = fakeSpeech();
    const typed: Keystroke[][] = [];
    const asked: string[] = [];
    const engine = createEngine({
      config: readConfig({ ...LIVE, AI_FILTER: aiFilter }),
      profiles,
      emit() {},
      makeInjector: () => fakeInjector(typed),
      openAiConnect: speech.connect,
      filter: async (_key, _model, text): Promise<ParseResult> => {
        asked.push(text);
        return { status: "accept", actions: [{ type: "depth", value: 3 }] };
      },
    });
    try {
      engine.toggle();
      await until(() => engine.isListening());
      speech.say("tooth number minus two buccal three two three");
      speech.say("tooth number 33 buccal three two three");
      if (aiFilter === "off")
        speech.say("tooth number sixteen buccal three two three");
      speech.say("four");
      await until(() => typed.length === 1);
      assert.deepEqual(asked, [], aiFilter);
      assert.deepEqual(typed, [[{ key: "4", mods: [] }]], aiFilter);
      if (aiFilter === "on") {
        speech.say("tooth number sixteen buccal three two three");
        await until(() => typed.length === 2);
        assert.deepEqual(asked, [
          "tooth number sixteen buccal three two three",
        ]);
      }
    } finally {
      engine.close();
    }
  }
});

test("live: talk about teeth around 'not' never reaches the AI, while a spoken 'no' edit still does", async () => {
  const speech = fakeSpeech();
  const typed: Keystroke[][] = [];
  const asked: string[] = [];
  const engine = createEngine({
    config: readConfig({ ...LIVE, AI_FILTER: "on" }),
    profiles,
    emit() {},
    makeInjector: () => fakeInjector(typed),
    openAiConnect: speech.connect,
    filter: async (_key, _model, text): Promise<ParseResult> => {
      asked.push(text);
      return { status: "accept", actions: [{ type: "depth", value: 4 }] };
    },
  });
  try {
    engine.toggle();
    await until(() => engine.isListening());
    speech.say("My front teeth do not touch my back teeth");
    speech.say("five");
    await until(() => typed.length === 1);
    assert.deepEqual(asked, []);
    assert.deepEqual(typed, [[{ key: "5", mods: [] }]]);
    speech.say("three, no, four");
    await until(() => typed.length === 2);
    speech.say("Three two three, no, four");
    await until(() => typed.length === 3);
    assert.deepEqual(asked, ["three, no, four", "Three two three, no, four"]);
  } finally {
    engine.close();
  }
});

test("live: a spoken 'no' correction after a depth run types nothing with AI off, and goes whole to the AI with AI on", async () => {
  for (const aiFilter of ["off", "on"]) {
    const speech = fakeSpeech();
    const typed: Keystroke[][] = [];
    const asked: string[] = [];
    const engine = createEngine({
      config: readConfig({ ...LIVE, AI_FILTER: aiFilter }),
      profiles,
      emit() {},
      makeInjector: () => fakeInjector(typed),
      openAiConnect: speech.connect,
      filter: async (_key, _model, text): Promise<ParseResult> => {
        asked.push(text);
        return {
          status: "accept",
          actions: [
            { type: "depth", value: 3 },
            { type: "depth", value: 2 },
            { type: "depth", value: 4 },
          ],
        };
      },
    });
    try {
      engine.toggle();
      await until(() => engine.isListening());
      speech.say("Three two three, no, four");
      speech.say("five");
      await until(() => typed.some((keys) => keys[0]?.key === "5"));
      if (aiFilter === "off") {
        assert.deepEqual(asked, []);
        assert.deepEqual(typed, [[{ key: "5", mods: [] }]]);
      } else {
        assert.deepEqual(asked, ["Three two three, no, four"]);
        assert.deepEqual(typed, [
          [
            { key: "3", mods: [] },
            { key: "2", mods: [] },
            { key: "4", mods: [] },
          ],
          [{ key: "5", mods: [] }],
        ]);
      }
    } finally {
      engine.close();
    }
  }
});

test("live: with the AI off, 'next tooth three two three' types 3 2 3 and no extra number", async () => {
  const speech = fakeSpeech();
  const typed: Keystroke[][] = [];
  const asked: string[] = [];
  const engine = createEngine({
    config: readConfig({ ...LIVE, AI_FILTER: "off" }),
    profiles,
    emit() {},
    makeInjector: () => fakeInjector(typed),
    openAiConnect: speech.connect,
    filter: async (_key, _model, text): Promise<ParseResult> => {
      asked.push(text);
      return { status: "ignore" };
    },
  });
  try {
    engine.toggle();
    await until(() => engine.isListening());
    speech.say("next tooth three two three");
    // why: phrases type in order, so once this one is typed, any extra number from the first would already be here.
    speech.say("four");
    await until(() => typed.some((keys) => keys[0]?.key === "4"));
    assert.deepEqual(asked, []);
    assert.deepEqual(typed, [
      [
        { key: "3", mods: [] },
        { key: "2", mods: [] },
        { key: "3", mods: [] },
      ],
      [{ key: "4", mods: [] }],
    ]);
  } finally {
    engine.close();
  }
});

test("practice: a whole-tooth redo shows the Left key and never types", async () => {
  const sent: EngineMessage[] = [];
  const typed: Keystroke[][] = [];
  const engine = createEngine({
    config: readConfig({ OPENAI_API_KEY: "k" }),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => fakeInjector(typed),
    filter: async () => ({
      status: "accept",
      actions: [
        { type: "prev_tooth" },
        { type: "depth", value: 3 },
        { type: "depth", value: 3 },
        { type: "depth", value: 2 },
      ],
    }),
  });
  try {
    engine.handle({ type: "simulate", text: "redo that tooth as 3 3 2" });
    await until(() => sent.some((m) => m.type === "entry"));
    const entry = sent.find((m) => m.type === "entry");
    assert.deepEqual(entry?.keys, ["←", "3", "3", "2"]);
    assert.equal(typed.length, 0);
  } finally {
    engine.close();
  }
});

test("reconfigure swaps the speech key without a restart", () => {
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig({}),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => null,
  });
  try {
    engine.reconfigure(readConfig({ DEEPGRAM_API_KEY: "d" }), profiles);
    const last = sent.filter((m) => m.type === "state").at(-1);
    assert.equal(last?.provider, "deepgram");
  } finally {
    engine.close();
  }
});

test("live: a whole-tooth redo is refused with a buzz and types nothing", async () => {
  const speech = fakeSpeech();
  const sent: EngineMessage[] = [];
  const typed: Keystroke[][] = [];
  const engine = createEngine({
    config: readConfig({
      OPENAI_API_KEY: "k",
      PERIOKEY_MODE: "live",
      PERIOKEY_BAA_ACK: "openai",
      TARGET_WINDOW: "Perio Exam",
    }),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => fakeInjector(typed),
    openAiConnect: speech.connect,
    filter: async () => ({
      status: "accept",
      actions: [{ type: "prev_tooth" }, { type: "depth", value: 3 }],
    }),
  });
  try {
    engine.toggle();
    await until(() => engine.isListening());
    speech.say("redo that tooth as 3");
    await until(() =>
      sent.some((m) => m.type === "earcon" && m.kind === "buzz"),
    );
    assert.equal(typed.length, 0);
    assert.equal(
      sent.some((m) => m.type === "entry"),
      false,
    );
  } finally {
    engine.close();
  }
});

test("live: Stop pressed during the focus check means nothing is typed", async () => {
  const speech = fakeSpeech();
  const typed: Keystroke[][] = [];
  let hold = false;
  let release: (() => void) | undefined;
  const injector = fakeInjector(typed);
  injector.focusCheck = () => {
    // why: checks made while starting pass at once; only the one before typing is held.
    if (!hold) return Promise.resolve("match");
    return new Promise((resolve) => {
      release = () => resolve("match");
    });
  };
  const engine = createEngine({
    config: readConfig({
      OPENAI_API_KEY: "k",
      PERIOKEY_MODE: "live",
      PERIOKEY_BAA_ACK: "openai",
      TARGET_WINDOW: "Perio Exam",
      AI_FILTER: "off",
    }),
    profiles,
    emit() {},
    makeInjector: () => injector,
    openAiConnect: speech.connect,
  });
  try {
    engine.toggle();
    await until(() => engine.isListening());
    await new Promise((resolve) => setTimeout(resolve, 20));
    hold = true;
    speech.say("three two three");
    await until(() => release !== undefined);
    engine.toggle();
    release?.();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(typed.length, 0);
  } finally {
    engine.close();
  }
});

test("desktop live: refuses to start until the office sets the program file name", () => {
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig({
      PERIOKEY_MODE: "live",
      TARGET_WINDOW: "Perio Exam",
    }),
    profiles: shipped,
    emit: (message) => sent.push(message),
    makeInjector: () => fakeInjector([]),
    noProgramNote: "check the program first",
  });
  try {
    engine.toggle();
    assert.equal(engine.isListening(), false);
    const last = sent.filter((m) => m.type === "state").at(-1);
    assert.equal(last?.note, "check the program first");
  } finally {
    engine.close();
  }
});

test("desktop live: the program file name goes with every focus check and typed phrase", async () => {
  const speech = fakeSpeech();
  const typed: Keystroke[][] = [];
  const programs: (string | undefined)[] = [];
  const injector = fakeInjector(typed);
  injector.focusCheck = async (_window, program) => {
    programs.push(program);
    return "match";
  };
  injector.type = async (keys, _delay, _window, program) => {
    programs.push(program);
    typed.push(keys);
  };
  const checked = new Map(profiles);
  const eaglesoft = profiles.get("eaglesoft");
  assert.ok(eaglesoft);
  checked.set("eaglesoft", { ...eaglesoft, program_match: "Eaglesoft.exe" });
  const engine = createEngine({
    config: readConfig({
      OPENAI_API_KEY: "k",
      PERIOKEY_MODE: "live",
      PERIOKEY_BAA_ACK: "openai",
      TARGET_WINDOW: "Perio Exam",
      AI_FILTER: "off",
    }),
    profiles: checked,
    emit() {},
    makeInjector: () => injector,
    openAiConnect: speech.connect,
    noProgramNote: "check the program first",
  });
  try {
    engine.toggle();
    await until(() => engine.isListening());
    speech.say("three two three");
    await until(() => typed.length === 1);
    assert.ok(programs.length >= 2);
    assert.ok(programs.every((program) => program === "Eaglesoft.exe"));
  } finally {
    engine.close();
  }
});

test("live: Stop while keys are being typed tells the typer to stop", async () => {
  const speech = fakeSpeech();
  let stops = 0;
  let typing = false;
  const injector = fakeInjector([]);
  injector.type = () => {
    typing = true;
    return new Promise(() => {});
  };
  injector.stop = () => {
    stops += 1;
  };
  const engine = createEngine({
    config: readConfig({
      OPENAI_API_KEY: "k",
      PERIOKEY_MODE: "live",
      PERIOKEY_BAA_ACK: "openai",
      TARGET_WINDOW: "Perio Exam",
      AI_FILTER: "off",
    }),
    profiles,
    emit() {},
    makeInjector: () => injector,
    openAiConnect: speech.connect,
  });
  try {
    engine.toggle();
    await until(() => engine.isListening());
    speech.say("three two three");
    await until(() => typing);
    const before = stops;
    engine.toggle();
    assert.equal(stops, before + 1);
  } finally {
    engine.close();
  }
});

// why: Live mode may use the AI filter for corrections (decision 002), but tooth jumps stay Practice-only.
for (const jump of [
  { type: "goto_tooth", tooth: 5, surface: "buccal" },
  { type: "set_tooth", tooth: 5, surface: "buccal", depths: [3, 2, 3] },
] satisfies Action[]) {
  test(`live: an AI reply with ${jump.type} is refused with a buzz and types nothing`, async () => {
    const speech = fakeSpeech();
    const sent: EngineMessage[] = [];
    const typed: Keystroke[][] = [];
    const asked: string[] = [];
    const engine = createEngine({
      config: readConfig({
        OPENAI_API_KEY: "k",
        PERIOKEY_MODE: "live",
        PERIOKEY_BAA_ACK: "openai",
        TARGET_WINDOW: "Perio Exam",
      }),
      profiles,
      emit: (message) => sent.push(message),
      makeInjector: () => fakeInjector(typed),
      openAiConnect: speech.connect,
      filter: async (_key, _model, text) => {
        asked.push(text);
        return { status: "accept", actions: [jump] };
      },
    });
    try {
      engine.toggle();
      await until(() => engine.isListening());
      speech.say("actually go to tooth five");
      await until(() =>
        sent.some((m) => m.type === "earcon" && m.kind === "buzz"),
      );
      assert.deepEqual(asked, ["actually go to tooth five"]);
      const last = sent.filter((m) => m.type === "state").at(-1);
      assert.match(String(last?.note), /tooth jumps are Practice-only/);
      assert.match(
        String(last?.note),
        /^Click that tooth in Patterson Eaglesoft /,
      );
      assert.equal(typed.length, 0);
      assert.equal(
        sent.some((m) => m.type === "entry"),
        false,
      );
    } finally {
      engine.close();
    }
  });
}

test("live: a clean single depth types it with fixed rules and never calls the AI", async () => {
  const speech = fakeSpeech();
  const typed: Keystroke[][] = [];
  const asked: string[] = [];
  const engine = createEngine({
    config: readConfig({
      OPENAI_API_KEY: "k",
      PERIOKEY_MODE: "live",
      PERIOKEY_BAA_ACK: "openai",
      TARGET_WINDOW: "Perio Exam",
    }),
    profiles,
    emit() {},
    makeInjector: () => fakeInjector(typed),
    openAiConnect: speech.connect,
    filter: async (_key, _model, text) => {
      asked.push(text);
      return { status: "ignore", reason: "conversation" };
    },
  });
  try {
    engine.toggle();
    await until(() => engine.isListening());
    speech.say("three");
    await until(() => typed.length === 1);
    assert.deepEqual(typed[0], [{ key: "3", mods: [] }]);
    assert.deepEqual(asked, []);
  } finally {
    engine.close();
  }
});

// why: Stop, then Start, while a phrase is typing; the old phrase's Stop reply arrives in the new session.
for (const sent of [0, 2]) {
  test(`live: a late "stopped after ${sent}" from before Stop ${sent === 0 ? "leaves the new session listening" : "pauses the new session with the count"}`, async () => {
    const speech = fakeSpeech();
    const states: EngineMessage[] = [];
    const pending: { finish?: (error: Error) => void } = {};
    const injector = fakeInjector([]);
    injector.type = () =>
      new Promise((_resolve, reject) => {
        pending.finish = reject;
      });
    injector.stop = () => {};
    const engine = createEngine({
      config: readConfig({
        OPENAI_API_KEY: "k",
        PERIOKEY_MODE: "live",
        PERIOKEY_BAA_ACK: "openai",
        TARGET_WINDOW: "Perio Exam",
        AI_FILTER: "off",
      }),
      profiles,
      emit: (message) => {
        if (message.type === "state") states.push(message);
      },
      makeInjector: () => injector,
      openAiConnect: speech.connect,
    });
    try {
      engine.toggle();
      await until(() => engine.isListening());
      speech.say("three two three");
      await until(() => pending.finish !== undefined);
      engine.toggle();
      engine.toggle();
      assert.equal(engine.isListening(), true);
      pending.finish?.(
        new Error(`Paused: stopped after ${sent} of 3 keys. Check the chart.`),
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
      const note = String(states.at(-1)?.note);
      if (sent === 0) {
        assert.equal(engine.isListening(), true);
        assert.doesNotMatch(note, /stopped after/);
      } else {
        assert.equal(engine.isListening(), false);
        assert.match(note, /stopped after 2 of 3 keys/);
      }
    } finally {
      engine.close();
    }
  });
}

// why: a chosen service with no key must block Start, never send audio or phrases to the other service.
for (const [chosen, otherKey, name] of [
  ["deepgram", "OPENAI_API_KEY", "Deepgram"],
  ["openai", "DEEPGRAM_API_KEY", "OpenAI"],
] as const) {
  test(`${name} chosen with only the other key: Start is blocked and nothing connects`, async () => {
    const sent: EngineMessage[] = [];
    const connections: string[] = [];
    const asked: string[] = [];
    const realSocket = globalThis.WebSocket;
    Reflect.set(globalThis, "WebSocket", function FakeSocket(url: string) {
      connections.push(url);
      throw new Error("no socket in tests");
    });
    const engine = createEngine({
      config: readConfig({ STT_PROVIDER: chosen, [otherKey]: "k" }),
      profiles,
      emit: (message) => sent.push(message),
      makeInjector: () => null,
      openAiConnect: (url) => {
        connections.push(url);
        throw new Error("no socket in tests");
      },
      // why: Deepgram connects through its own connect function, not the global WebSocket, so the spy goes here.
      deepgramConnect: (url) => {
        connections.push(url);
        throw new Error("no socket in tests");
      },
      filter: async (_key, _model, text) => {
        asked.push(text);
        return { status: "ignore", reason: "conversation" };
      },
    });
    try {
      engine.toggle();
      const last = sent.filter((m) => m.type === "state").at(-1);
      assert.equal(engine.isListening(), false);
      assert.equal(last?.provider, "none");
      assert.match(String(last?.note), new RegExp(`no ${name} key is saved`));
      engine.handle({ type: "simulate", text: "to" });
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.deepEqual(connections, []);
      assert.deepEqual(asked, []);
    } finally {
      engine.close();
      Reflect.set(globalThis, "WebSocket", realSocket);
    }
  });
}

const LIVE = {
  OPENAI_API_KEY: "k",
  PERIOKEY_MODE: "live",
  PERIOKEY_BAA_ACK: "openai",
  TARGET_WINDOW: "Perio Exam",
  AI_FILTER: "off",
};

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const lastState = (sent: EngineMessage[]): EngineMessage | undefined =>
  sent.filter((m) => m.type === "state").at(-1);

test("a misspelled STT_PROVIDER blocks Start, connects nothing, and shows the setting note", () => {
  const sent: EngineMessage[] = [];
  const connections: string[] = [];
  const engine = createEngine({
    config: readConfig({ STT_PROVIDER: "opneai", OPENAI_API_KEY: "k" }),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => null,
    openAiConnect: (url) => {
      connections.push(url);
      throw new Error("no socket in tests");
    },
  });
  try {
    engine.toggle();
    assert.equal(engine.isListening(), false);
    assert.equal(lastState(sent)?.provider, "none");
    assert.equal(lastState(sent)?.note, INVALID_PROVIDER_NOTE);
    assert.deepEqual(connections, []);
  } finally {
    engine.close();
  }
});

test("a config block stops listening, refuses Start and typed phrases, and lifts cleanly", async () => {
  const speech = fakeSpeech();
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig({ OPENAI_API_KEY: "k", AI_FILTER: "off" }),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => null,
    openAiConnect: speech.connect,
  });
  try {
    engine.toggle();
    await until(() => engine.isListening());
    engine.setConfigBlock("Settings could not be read.");
    assert.equal(engine.isListening(), false);
    assert.equal(lastState(sent)?.note, "Settings could not be read.");
    engine.toggle();
    assert.equal(engine.isListening(), false);
    engine.handle({ type: "simulate", text: "three" });
    await wait(20);
    assert.equal(
      sent.some((m) => m.type === "heard" || m.type === "entry"),
      false,
    );
    engine.setConfigBlock("");
    assert.equal(lastState(sent)?.note, "");
    engine.toggle();
    assert.equal(engine.isListening(), true);
  } finally {
    engine.close();
  }
});

test("live: the dental software losing focus after it was seen pauses listening", async () => {
  const speech = fakeSpeech();
  let focus: "match" | "mismatch" = "match";
  let checks = 0;
  const injector = fakeInjector([]);
  injector.focusCheck = async () => {
    checks += 1;
    return focus;
  };
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig(LIVE),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => injector,
    openAiConnect: speech.connect,
  });
  try {
    engine.toggle();
    await until(() => engine.isListening());
    await until(() => checks >= 1);
    focus = "mismatch";
    await until(() => !engine.isListening());
    assert.match(String(lastState(sent)?.note), /not focused/);
  } finally {
    engine.close();
  }
});

test("live: focus never seen yet does not pause, so the hygienist can click into the chart", async () => {
  const speech = fakeSpeech();
  let checks = 0;
  const injector = fakeInjector([]);
  injector.focusCheck = async () => {
    checks += 1;
    return "mismatch";
  };
  const engine = createEngine({
    config: readConfig(LIVE),
    profiles,
    emit() {},
    makeInjector: () => injector,
    openAiConnect: speech.connect,
  });
  try {
    engine.toggle();
    await until(() => checks >= 1);
    await wait(20);
    assert.equal(engine.isListening(), true);
  } finally {
    engine.close();
  }
});

test("live: a failed focus check right before typing pauses and types nothing", async () => {
  const speech = fakeSpeech();
  const typed: Keystroke[][] = [];
  const injector = fakeInjector(typed);
  injector.focusCheck = async () => "empty";
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig(LIVE),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => injector,
    openAiConnect: speech.connect,
  });
  try {
    engine.toggle();
    await until(() => engine.isListening());
    speech.say("three two three");
    await until(() => !engine.isListening());
    assert.equal(typed.length, 0);
    assert.match(String(lastState(sent)?.note), /no active window/);
  } finally {
    engine.close();
  }
});

test("live: no message to the page ever holds the spoken words", async () => {
  const speech = fakeSpeech();
  const typed: Keystroke[][] = [];
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig(LIVE),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => fakeInjector(typed),
    openAiConnect: speech.connect,
  });
  try {
    engine.toggle();
    await until(() => engine.isListening());
    speech.say("three two three");
    speech.say("Mrs Garcia says hello");
    await until(() => typed.length === 1);
    await wait(20);
    assert.equal(
      sent.some((m) => m.type === "heard" || m.type === "entry"),
      false,
    );
    assert.ok(sent.some((m) => m.type === "earcon" && m.kind === "tick"));
    for (const state of sent.filter((m) => m.type === "state"))
      assert.deepEqual(state.recent, []);
    const all = JSON.stringify(sent);
    assert.doesNotMatch(all, /three two three|Garcia|"depth"|"value"/);
  } finally {
    engine.close();
  }
});

test("practice: the page hears the words for the practice log", async () => {
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig({ AI_FILTER: "off" }),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => null,
  });
  try {
    engine.handle({ type: "simulate", text: "three two three" });
    await until(() => sent.some((m) => m.type === "entry"));
    const heard = sent.find((m) => m.type === "heard");
    assert.equal(heard?.text, "three two three");
    assert.equal(heard?.verdict, "accept");
  } finally {
    engine.close();
  }
});

test("live: a 10 to 15 depth with no key set is refused with a buzz and types nothing", async () => {
  const speech = fakeSpeech();
  const typed: Keystroke[][] = [];
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig({ ...LIVE, PMS_PROFILE: "eaglesoft" }),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => fakeInjector(typed),
    openAiConnect: speech.connect,
  });
  try {
    engine.toggle();
    await until(() => engine.isListening());
    speech.say("three twelve three");
    await until(() =>
      sent.some((m) => m.type === "earcon" && m.kind === "buzz"),
    );
    await wait(20);
    assert.equal(typed.length, 0);
    assert.match(String(lastState(sent)?.note), /10 to 15 mm key is not set/);
  } finally {
    engine.close();
  }
});

test("practice: a 10 to 15 depth with no key set still fills the chart and says the key is not set", async () => {
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig({ PMS_PROFILE: "eaglesoft", AI_FILTER: "off" }),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => null,
  });
  try {
    engine.handle({ type: "simulate", text: "twelve" });
    await until(() => sent.some((m) => m.type === "entry"));
    const entry = sent.find((m) => m.type === "entry");
    assert.match(String(entry?.keys), /10-15 key not set/);
  } finally {
    engine.close();
  }
});

test("reconfigure stops listening, drops a vanished profile, and honors a bad provider setting", async () => {
  const speech = fakeSpeech();
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig({ OPENAI_API_KEY: "k", PMS_PROFILE: "generic" }),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => null,
    openAiConnect: speech.connect,
  });
  try {
    engine.toggle();
    await until(() => engine.isListening());
    const onlyEaglesoft = new Map(
      [...profiles].filter(([name]) => name === "eaglesoft"),
    );
    engine.reconfigure(
      readConfig({ STT_PROVIDER: "nope", PMS_PROFILE: "eaglesoft" }),
      onlyEaglesoft,
    );
    assert.equal(engine.isListening(), false);
    assert.equal(lastState(sent)?.profile, "eaglesoft");
    assert.equal(lastState(sent)?.provider, "none");
    engine.toggle();
    assert.equal(engine.isListening(), false);
    assert.equal(lastState(sent)?.note, INVALID_PROVIDER_NOTE);
  } finally {
    engine.close();
  }
});

test("close stops the focus watch and closes the speech connection", async () => {
  let checks = 0;
  let socketsClosed = 0;
  const speech = fakeSpeech();
  const connect: OpenAiConnect = (url, key) => {
    const socket = speech.connect(url, key);
    return {
      ...socket,
      addEventListener: socket.addEventListener,
      close() {
        socketsClosed += 1;
      },
    };
  };
  const injector = fakeInjector([]);
  injector.focusCheck = async () => {
    checks += 1;
    return "match";
  };
  const engine = createEngine({
    config: readConfig(LIVE),
    profiles,
    emit() {},
    makeInjector: () => injector,
    openAiConnect: connect,
  });
  engine.toggle();
  await until(() => engine.isListening() && checks >= 1);
  engine.close();
  const after = checks;
  assert.equal(socketsClosed, 1);
  await wait(600);
  assert.equal(checks, after);
});

test("practice still shows chart readings, and switching to live clears them from the page", async () => {
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig({ AI_FILTER: "off", TARGET_WINDOW: "Perio Exam" }),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => fakeInjector([]),
  });
  try {
    engine.handle({ type: "simulate", text: "three two three" });
    await until(() => sent.some((m) => m.type === "entry"));
    assert.deepEqual(lastState(sent)?.recent, ["3", "2", "3"]);
    engine.handle({ type: "mode", mode: "live" });
    assert.equal(lastState(sent)?.mode, "live");
    assert.deepEqual(lastState(sent)?.recent, []);
  } finally {
    engine.close();
  }
});

function heldInjector(typed: Keystroke[][]): {
  injector: Injector;
  calls: string[];
} {
  const calls: string[] = [];
  const injector = fakeInjector(typed);
  injector.showStatus = (status) => calls.push(`status:${status}`);
  injector.stop = () => calls.push("stop");
  return { injector, calls };
}

test("close during the focus check before typing types nothing and sends nothing", async () => {
  const speech = fakeSpeech();
  const typed: Keystroke[][] = [];
  const { injector, calls } = heldInjector(typed);
  let hold = false;
  let release: (() => void) | undefined;
  injector.focusCheck = () => {
    if (!hold) return Promise.resolve("match");
    return new Promise((resolve) => {
      release = () => resolve("match");
    });
  };
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig(LIVE),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => injector,
    openAiConnect: speech.connect,
  });
  engine.toggle();
  await until(() => engine.isListening());
  await wait(20);
  hold = true;
  speech.say("three two three");
  await until(() => release !== undefined);
  engine.close();
  assert.ok(calls.includes("stop"));
  assert.equal(engine.isListening(), false);
  const before = sent.length;
  const statusBefore = calls.length;
  release?.();
  await wait(20);
  assert.equal(typed.length, 0);
  assert.equal(sent.length, before);
  assert.equal(calls.length, statusBefore);
});

test("close while keys are typing: a late typing failure sends nothing and pauses nothing", async () => {
  const speech = fakeSpeech();
  const { injector, calls } = heldInjector([]);
  let fail: (() => void) | undefined;
  injector.type = () =>
    new Promise((_resolve, reject) => {
      fail = () => reject(new Error("helper gone"));
    });
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig(LIVE),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => injector,
    openAiConnect: speech.connect,
  });
  engine.toggle();
  await until(() => engine.isListening());
  speech.say("three two three");
  await until(() => fail !== undefined);
  engine.close();
  const before = sent.length;
  const callsBefore = calls.length;
  fail?.();
  await wait(20);
  assert.equal(sent.length, before);
  assert.equal(calls.length, callsBefore);
});

for (const verdict of ["accept", "reject"] as const) {
  test(`close during the AI filter (${verdict}): nothing is typed, sent, or timed afterwards`, async () => {
    const speech = fakeSpeech();
    const typed: Keystroke[][] = [];
    const { injector, calls } = heldInjector(typed);
    let answer: ((result: ParseResult) => void) | undefined;
    const sent: EngineMessage[] = [];
    const engine = createEngine({
      config: readConfig({ ...LIVE, AI_FILTER: "on" }),
      profiles,
      emit: (message) => sent.push(message),
      makeInjector: () => injector,
      openAiConnect: speech.connect,
      filter: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    engine.toggle();
    await until(() => engine.isListening());
    speech.say("oh undo that and put four");
    await until(() => answer !== undefined);
    engine.close();
    const before = sent.length;
    const callsBefore = calls.length;
    answer?.(
      verdict === "accept"
        ? {
            status: "accept",
            actions: [{ type: "back" }, { type: "depth", value: 4 }],
          }
        : { status: "reject", reason: "unclear" },
    );
    // why: longer than the 1500 ms repeat flash, so a timer started after close would show here.
    await wait(1600);
    assert.equal(typed.length, 0);
    assert.equal(sent.length, before);
    assert.equal(calls.length, callsBefore);
  });
}

for (const late of ["mismatch", "throws"] as const) {
  test(`close during the focus watch: a late ${late} reply sends nothing and pauses nothing`, async () => {
    const speech = fakeSpeech();
    const { injector, calls } = heldInjector([]);
    let checks = 0;
    let finish: (() => void) | undefined;
    injector.focusCheck = () => {
      checks += 1;
      if (checks === 1) return Promise.resolve("match");
      return new Promise((resolve, reject) => {
        finish = () =>
          late === "throws"
            ? reject(new Error("helper gone"))
            : resolve("mismatch");
      });
    };
    const sent: EngineMessage[] = [];
    const engine = createEngine({
      config: readConfig(LIVE),
      profiles,
      emit: (message) => sent.push(message),
      makeInjector: () => injector,
      openAiConnect: speech.connect,
    });
    engine.toggle();
    await until(() => engine.isListening());
    await until(() => finish !== undefined);
    engine.close();
    const before = sent.length;
    const callsBefore = calls.length;
    finish?.();
    await wait(20);
    assert.equal(sent.length, before);
    assert.equal(calls.length, callsBefore);
  });
}

test("a settings block while a correction waits in the queue sends no speech to the AI filter", async () => {
  let asked = 0;
  const engine = createEngine({
    config: readConfig({ OPENAI_API_KEY: "k" }),
    profiles,
    emit() {},
    makeInjector: () => null,
    filter: async () => {
      asked += 1;
      return { status: "ignore" };
    },
  });
  try {
    engine.handle({ type: "simulate", text: "oh undo that and put four" });
    engine.setConfigBlock("Settings could not be read.");
    await wait(20);
    assert.equal(asked, 0);
  } finally {
    engine.close();
  }
});

test("live: a slow focus reply from before Stop and Start does not judge the new session", async () => {
  const speech = fakeSpeech();
  const injector = fakeInjector([]);
  let session = 1;
  let staleMatch: (() => void) | undefined;
  injector.focusCheck = () => {
    if (session === 1)
      return new Promise((resolve) => {
        staleMatch = () => resolve("match");
      });
    return Promise.resolve("mismatch");
  };
  const engine = createEngine({
    config: readConfig(LIVE),
    profiles,
    emit() {},
    makeInjector: () => injector,
    openAiConnect: speech.connect,
  });
  try {
    engine.toggle();
    await until(() => staleMatch !== undefined);
    engine.toggle();
    session = 2;
    engine.toggle();
    await until(() => engine.isListening());
    staleMatch?.();
    // why: one more 500 ms focus watch tick sees "mismatch" in the new session.
    await wait(600);
    assert.equal(engine.isListening(), true);
  } finally {
    engine.close();
  }
});

// why: when old work resumes after Stop and Start, a new session is already listening, so only the session check can drop it.
// why: phrases run in order, so once a phrase from after Stop comes out, the old work has had its turn.
// why: after Stop alone the mic is off, so that later phrase is typed on the page, which only Practice allows.
for (const restart of [false, true]) {
  test(`${restart ? "live" : "practice"}: a correction still waiting its turn at Stop never reaches the AI${restart ? ", even after the next Start" : ""}`, async () => {
    const speech = fakeSpeech();
    const asked: string[] = [];
    let release: (() => void) | undefined;
    const engine = createEngine({
      config: readConfig({
        ...LIVE,
        PERIOKEY_MODE: restart ? "live" : "practice",
        AI_FILTER: "on",
      }),
      profiles,
      emit() {},
      makeInjector: () => fakeInjector([]),
      openAiConnect: speech.connect,
      filter: async (_key, _model, text): Promise<ParseResult> => {
        asked.push(text);
        if (asked.length === 1)
          await new Promise<void>((resolve) => {
            release = resolve;
          });
        return { status: "ignore" };
      },
    });
    try {
      engine.toggle();
      speech.say("oh undo that and put four");
      speech.say("oh undo that and put five");
      await until(() => release !== undefined);
      engine.toggle();
      if (restart) engine.toggle();
      release?.();
      const later = "oh undo that and put six";
      if (restart) speech.say(later);
      else engine.handle({ type: "simulate", text: later });
      await until(() => asked.length > 1);
      assert.deepEqual(asked, ["oh undo that and put four", later]);
    } finally {
      engine.close();
    }
  });
}

test("live: an AI pause that arrives after Stop and Start does not pause the new session", async () => {
  const speech = fakeSpeech();
  const typed: Keystroke[][] = [];
  let release: (() => void) | undefined;
  const engine = createEngine({
    config: readConfig({ ...LIVE, AI_FILTER: "on" }),
    profiles,
    emit() {},
    makeInjector: () => fakeInjector(typed),
    openAiConnect: speech.connect,
    filter: () =>
      new Promise((resolve) => {
        release = () =>
          resolve({ status: "accept", actions: [{ type: "pause" }] });
      }),
  });
  try {
    engine.toggle();
    speech.say("oh undo that and put four");
    await until(() => release !== undefined);
    engine.toggle();
    engine.toggle();
    release?.();
    speech.say("three");
    await until(() => typed.length > 0 || !engine.isListening());
    assert.equal(engine.isListening(), true);
    assert.deepEqual(typed, [[{ key: "3", mods: [] }]]);
  } finally {
    engine.close();
  }
});

for (const restart of [false, true]) {
  test(`practice: a clear phrase still waiting its turn at Stop never fills the chart${restart ? ", even after the next Start" : ""}`, async () => {
    const speech = fakeSpeech();
    const entries: unknown[] = [];
    let release: (() => void) | undefined;
    const engine = createEngine({
      config: readConfig({ OPENAI_API_KEY: "k" }),
      profiles,
      emit: (message) => {
        if (message.type === "entry") entries.push(message.actions);
      },
      makeInjector: () => null,
      openAiConnect: speech.connect,
      filter: () =>
        new Promise((resolve) => {
          release = () => resolve({ status: "ignore" });
        }),
    });
    try {
      engine.toggle();
      // why: the AI is still thinking about this correction, so the clear phrase behind it has to wait.
      speech.say("oh undo that and put four");
      speech.say("three two three");
      await until(() => release !== undefined);
      engine.toggle();
      if (restart) engine.toggle();
      release?.();
      if (restart) speech.say("five");
      else engine.handle({ type: "simulate", text: "five" });
      await until(() => entries.length > 0);
      assert.deepEqual(entries, [[{ type: "depth", value: 5 }]]);
    } finally {
      engine.close();
    }
  });
}

test("live: a phrase still in its window check at Stop never types, even after the next Start", async () => {
  const speech = fakeSpeech();
  const typed: Keystroke[][] = [];
  const injector = fakeInjector(typed);
  let checks = 0;
  let release: (() => void) | undefined;
  injector.focusCheck = () => {
    // why: only the old phrase's check is held; the new session's checks pass at once.
    if (++checks !== 2) return Promise.resolve("match");
    return new Promise((resolve) => {
      release = () => resolve("match");
    });
  };
  const engine = createEngine({
    config: readConfig(LIVE),
    profiles,
    emit() {},
    makeInjector: () => injector,
    openAiConnect: speech.connect,
  });
  try {
    engine.toggle();
    speech.say("three two three");
    await until(() => release !== undefined);
    engine.toggle();
    engine.toggle();
    speech.say("six");
    release?.();
    await settle();
    assert.equal(checks, 3);
    speech.say("four");
    await until(() => typed.length > 0);
    assert.deepEqual(typed, [[{ key: "4", mods: [] }]]);
  } finally {
    engine.close();
  }
});

test("live: reconfigure with a new hotkey makes the helper watch the new key", () => {
  const injector = fakeInjector([]);
  const watched: string[] = [];
  injector.watchHotkey = (hotkey) => {
    watched.push(hotkey);
    return true;
  };
  const engine = createEngine({
    config: readConfig(LIVE),
    profiles,
    emit() {},
    makeInjector: () => injector,
  });
  try {
    engine.reconfigure(
      readConfig({ ...LIVE, PERIOKEY_HOTKEY: "F8" }),
      profiles,
    );
    engine.reconfigure(
      readConfig({ ...LIVE, PERIOKEY_HOTKEY: "F8" }),
      profiles,
    );
    assert.deepEqual(watched, ["F9", "F8"]);
  } finally {
    engine.close();
  }
});

test("after close, a late hotkey press or page call opens no speech, makes no helper, and sends nothing", async () => {
  const speech = fakeSpeech();
  let connects = 0;
  let injectors = 0;
  let hotkey: (() => void) | undefined;
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig(LIVE),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => {
      injectors += 1;
      const injector = fakeInjector([]);
      injector.watchHotkey = (_key, onPress) => {
        hotkey = onPress;
        return true;
      };
      return injector;
    },
    openAiConnect: (...args) => {
      connects += 1;
      return speech.connect(...args);
    },
  });
  engine.handle({ type: "mode", mode: "practice" });
  engine.close();
  const before = sent.length;
  assert.equal(injectors, 1);
  hotkey?.();
  engine.toggle();
  engine.handle({ type: "toggle" });
  engine.handle({ type: "simulate", text: "three two three" });
  engine.handle({ type: "mode", mode: "live" });
  engine.reconfigure(
    readConfig({ ...LIVE, PERIOKEY_MODE: "practice" }),
    profiles,
  );
  engine.setDesktopWarning("late warning");
  engine.setConfigBlock("late block");
  engine.setConfigBlock("");
  engine.sendAudio(new Uint8Array(320));
  await wait(20);
  assert.equal(connects, 0);
  assert.equal(injectors, 1);
  assert.equal(engine.isListening(), false);
  assert.equal(sent.length, before);
  engine.close();
});

test("live: reconfigure from F9 to an unsupported F25 watches F25 and shows no global hotkey", () => {
  const injector = fakeInjector([]);
  const watched: string[] = [];
  injector.watchHotkey = (key) => {
    watched.push(key);
    return /^F([1-9]|1[0-9]|2[0-4])$/.test(key);
  };
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig(LIVE),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => injector,
  });
  try {
    engine.broadcastState();
    assert.equal(lastState(sent)?.globalHotkey, true);
    engine.reconfigure(
      readConfig({ ...LIVE, PERIOKEY_HOTKEY: "F25" }),
      profiles,
    );
    assert.deepEqual(watched, ["F9", "F25"]);
    assert.equal(lastState(sent)?.globalHotkey, false);
  } finally {
    engine.close();
  }
});

// why: a typing error can repeat the typed keys; these synthetic readings must never reach the page.
const SYNTH = 'keystroke "9" 9 8 7';
for (const [how, message, note] of [
  [
    "a raw command error",
    `Command failed: osascript -e tell application "System Events" to ${SYNTH}`,
    "Paused: typing failed. Check the chart.",
  ],
  [
    "a Paused message that embeds a reading",
    `Paused: typing failed (${SYNTH}). Check the chart.`,
    "Paused: typing failed. Check the chart.",
  ],
  [
    "a Paused Stop message with a reading after it",
    `Paused: stopped after 2 of 3 keys. Check the chart. ${SYNTH}`,
    "Paused: typing failed. Check the chart.",
  ],
  [
    "a count-only Stop",
    "Paused: stopped after 2 of 3 keys. Check the chart.",
    "Paused: stopped after 2 of 3 keys. Check the chart.",
  ],
  [
    "a count-only focus loss",
    "Paused: the dental software lost focus after 1 of 3 keys. Check the chart.",
    "Paused: the dental software lost focus after 1 of 3 keys. Check the chart.",
  ],
] as const) {
  test(`live: a typing failure from ${how} pauses with a safe note and no reading`, async () => {
    const speech = fakeSpeech();
    const injector = fakeInjector([]);
    injector.type = async () => {
      throw new Error(message);
    };
    const sent: EngineMessage[] = [];
    const engine = createEngine({
      config: readConfig(LIVE),
      profiles,
      emit: (out) => sent.push(out),
      makeInjector: () => injector,
      openAiConnect: speech.connect,
    });
    try {
      engine.toggle();
      await until(() => engine.isListening());
      speech.say("three two three");
      await until(() => !engine.isListening());
      assert.equal(lastState(sent)?.note, note);
      for (const out of sent) {
        const text = JSON.stringify(out);
        assert.doesNotMatch(text, /9 8 7|keystroke/);
      }
    } finally {
      engine.close();
    }
  });
}

test("macOS: Live mode is refused before any speech connects, and Practice still works", async () => {
  const speech = fakeSpeech();
  const sent: EngineMessage[] = [];
  let connections = 0;
  const engine = createEngine({
    config: readConfig(LIVE),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => createOsInjector("darwin"),
    openAiConnect: (...args) => {
      connections += 1;
      return speech.connect(...args);
    },
  });
  try {
    engine.toggle();
    assert.equal(engine.isListening(), false);
    assert.equal(lastState(sent)?.listening, false);
    assert.equal(
      lastState(sent)?.note,
      "Live mode needs Windows (use Practice mode on macOS until native macOS key delivery lands).",
    );
    assert.equal(connections, 0);
    assert.equal(sent.filter((m) => m.type === "entry").length, 0);

    engine.handle({ type: "mode", mode: "practice" });
    engine.toggle();
    await until(() => engine.isListening());
    speech.say("three two bleeding");
    await until(() => sent.some((m) => m.type === "entry"));
    assert.deepEqual(sent.find((m) => m.type === "entry")?.keys, [
      "3",
      "2",
      "B",
    ]);
    assert.equal(connections, 1);
  } finally {
    engine.close();
  }
});

test("desktop: a hello from the Settings window gets the current state", () => {
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig({}),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => null,
  });
  try {
    sent.length = 0;
    engine.handle({ type: "hello" });
    assert.equal(sent.filter((m) => m.type === "state").length, 1);
  } finally {
    engine.close();
  }
});

type LiveRun = { typed: Keystroke[][]; sent: EngineMessage[]; note: string };

// why: the fake AI filter hands back exact actions, so each test controls which keys a phrase needs.
async function liveRun(
  profileMap: Map<string, Profile>,
  actions: Action[],
  injector?: (typed: Keystroke[][]) => Injector,
): Promise<LiveRun> {
  const speech = fakeSpeech();
  const typed: Keystroke[][] = [];
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig({ ...LIVE, AI_FILTER: "on", PMS_PROFILE: "eaglesoft" }),
    profiles: profileMap,
    emit: (message) => sent.push(message),
    makeInjector: () => (injector ?? fakeInjector)(typed),
    openAiConnect: speech.connect,
    filter: async () => ({ status: "accept", actions }),
  });
  try {
    engine.toggle();
    await until(() => engine.isListening());
    speech.say("actually fix that one");
    await until(
      () =>
        typed.length > 0 ||
        !engine.isListening() ||
        sent.some((m) => m.type === "earcon" && m.kind === "buzz"),
    );
    await wait(20);
    return { typed, sent, note: String(lastState(sent)?.note ?? "") };
  } finally {
    engine.close();
  }
}

const buzzed = (sent: EngineMessage[]): boolean =>
  sent.some((m) => m.type === "earcon" && m.kind === "buzz");

for (const { name, change, actions, key } of [
  {
    name: "bleeding",
    change: {},
    actions: [{ type: "depth", value: 3 }, { type: "bleeding" }],
    key: "bleeding key",
  },
  {
    name: "undo",
    change: {},
    actions: [{ type: "back" }, { type: "depth", value: 4 }],
    key: "undo key",
  },
  { name: "skip", change: {}, actions: [{ type: "skip" }], key: "skip key" },
  {
    name: "prev_tooth",
    change: {},
    actions: [
      { type: "prev_tooth" },
      { type: "depth", value: 3 },
      { type: "depth", value: 2 },
    ],
    key: "previous-tooth key",
  },
  {
    name: "ten_to_fifteen",
    change: { ten_to_fifteen: "ctrl_digit" },
    actions: [
      { type: "depth", value: 3 },
      { type: "depth", value: 12 },
    ],
    key: "10 to 15 mm key",
  },
  {
    name: "after_each_depth",
    change: { after_each_depth: "tab" },
    actions: [{ type: "depth", value: 3 }],
    key: "after-each-depth key",
  },
] satisfies {
  name: string;
  change: Partial<Profile>;
  actions: Action[];
  key: string;
}[]) {
  test(`live: an unchecked ${name} key refuses the whole phrase with a buzz and types nothing`, async () => {
    const run = await liveRun(eaglesoftWith(change), actions);
    assert.equal(run.typed.length, 0);
    assert.ok(buzzed(run.sent));
    assert.equal(
      run.note,
      `Not checked in Patterson Eaglesoft yet: ${key}. Live mode will not type it; use Practice mode until someone checks it on-site.`,
    );
    assert.equal(
      run.sent.some((m) => m.type === "entry"),
      false,
    );
  });
}

test("live: a phrase with checked and unchecked keys types none of them and names each unchecked key once", async () => {
  const run = await liveRun(eaglesoftWith({ verified: { bleeding: true } }), [
    { type: "depth", value: 3 },
    { type: "bleeding" },
    { type: "skip" },
    { type: "back" },
    { type: "skip" },
  ]);
  assert.equal(run.typed.length, 0);
  assert.ok(buzzed(run.sent));
  assert.match(run.note, /yet: skip key, undo key\./);
});

test("live: checked keys type, including modifier combos, F-keys, the previous tooth, and 10 to 15", async () => {
  const run = await liveRun(
    eaglesoftWith({
      bleeding: "alt+g",
      skip: "f5",
      ten_to_fifteen: "ctrl_digit",
      after_each_depth: "tab",
      verified: {
        bleeding: true,
        skip: true,
        prev_tooth: true,
        ten_to_fifteen: true,
        after_each_depth: true,
      },
    }),
    [
      { type: "prev_tooth" },
      { type: "depth", value: 12 },
      { type: "bleeding" },
      { type: "skip" },
    ],
  );
  assert.equal(buzzed(run.sent), false);
  assert.deepEqual(run.typed, [
    [
      { key: "left", mods: [] },
      { key: "2", mods: ["ctrl"] },
      { key: "tab", mods: [] },
      { key: "g", mods: ["alt"] },
      { key: "f5", mods: [] },
    ],
  ]);
});

test("live: single digits 1 to 9 still type when nothing else is checked", async () => {
  const run = await liveRun(eaglesoftWith({}), [
    { type: "depth", value: 3 },
    { type: "depth", value: 9 },
    { type: "depth", value: 1 },
  ]);
  assert.equal(buzzed(run.sent), false);
  assert.deepEqual(run.typed, [
    [
      { key: "3", mods: [] },
      { key: "9", mods: [] },
      { key: "1", mods: [] },
    ],
  ]);
});

test("live: a checked previous-tooth flag with no previous-tooth key names the profile", async () => {
  const eaglesoft = profiles.get("eaglesoft");
  assert.ok(eaglesoft);
  const { prev_tooth: _dropped, ...noPrev } = eaglesoft;
  const run = await liveRun(
    new Map(profiles).set("eaglesoft", {
      ...noPrev,
      label: "Office PMS",
      verified: { ...eaglesoft.verified, prev_tooth: true },
    }),
    [{ type: "prev_tooth" }],
  );
  assert.equal(run.typed.length, 0);
  assert.equal(
    run.note,
    "Redo a whole tooth is Practice-only until a previous-tooth key is set for Office PMS.",
  );
});

test("practice: unchecked keys still fill the chart", async () => {
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig({ OPENAI_API_KEY: "k", PMS_PROFILE: "eaglesoft" }),
    profiles: eaglesoftWith({ after_each_depth: "tab" }),
    emit: (message) => sent.push(message),
    makeInjector: () => null,
    filter: async () => ({
      status: "accept",
      actions: [
        { type: "back" },
        { type: "depth", value: 4 },
        { type: "bleeding" },
        { type: "skip" },
        { type: "prev_tooth" },
      ],
    }),
  });
  try {
    engine.handle({ type: "simulate", text: "actually fix that one" });
    await until(() => sent.some((m) => m.type === "entry"));
    assert.deepEqual(sent.find((m) => m.type === "entry")?.keys, [
      "⌫",
      "4",
      "tab",
      "B",
      "→",
      "←",
    ]);
    assert.equal(buzzed(sent), false);
  } finally {
    engine.close();
  }
});

test("live: the focus pause names the profile's software, not Eaglesoft", async () => {
  const run = await liveRun(
    eaglesoftWith({ label: "Office PMS" }),
    [{ type: "depth", value: 3 }],
    (typed) => {
      const injector = fakeInjector(typed);
      injector.focusCheck = async () => "mismatch";
      return injector;
    },
  );
  assert.equal(run.typed.length, 0);
  assert.equal(run.note, "Paused: Office PMS window is not focused.");
});

for (const programMatch of [",", " , , ", "   "]) {
  test(`desktop live: a program file name of ${JSON.stringify(programMatch)} names no program, so Start is refused`, () => {
    const sent: EngineMessage[] = [];
    const engine = createEngine({
      config: readConfig({ ...LIVE, PMS_PROFILE: "eaglesoft" }),
      profiles: eaglesoftWith({ program_match: programMatch }),
      emit: (message) => sent.push(message),
      makeInjector: () => fakeInjector([]),
      noProgramNote: "check the program first",
    });
    try {
      engine.toggle();
      assert.equal(engine.isListening(), false);
      assert.equal(lastState(sent)?.note, "check the program first");
    } finally {
      engine.close();
    }
  });
}

for (const programMatch of [undefined, ",", " , "]) {
  test(`server live: a program file name of ${JSON.stringify(programMatch)} refuses Start even with no host note`, () => {
    const sent: EngineMessage[] = [];
    const typed: Keystroke[][] = [];
    const engine = createEngine({
      config: readConfig({ ...LIVE, PMS_PROFILE: "eaglesoft" }),
      profiles: eaglesoftWith({ program_match: programMatch }),
      emit: (message) => sent.push(message),
      makeInjector: () => fakeInjector(typed),
    });
    try {
      engine.toggle();
      assert.equal(engine.isListening(), false);
      assert.match(
        String(lastState(sent)?.note),
        /Set "program_match" in the active profile .* to use Live mode\./,
      );
      assert.equal(typed.length, 0);
    } finally {
      engine.close();
    }
  });
}

test("desktop live: several program file names go to every check as one clean list", async () => {
  const programs: (string | undefined)[] = [];
  const run = await liveRun(
    eaglesoftWith({ program_match: " chrome.exe , , msedge.exe " }),
    [{ type: "depth", value: 3 }],
    (typed) => {
      const injector = fakeInjector(typed);
      injector.focusCheck = async (_window, program) => {
        programs.push(program);
        return "match";
      };
      injector.type = async (keys, _delay, _window, program) => {
        programs.push(program);
        typed.push(keys);
      };
      return injector;
    },
  );
  assert.equal(run.typed.length, 1);
  assert.ok(programs.length >= 2);
  assert.ok(programs.every((program) => program === "chrome.exe,msedge.exe"));
});

// why: stands in for win-helper.ps1 with the right title in front but a different program.
function helperWithFrontProgram(front: string) {
  const proc = new EventEmitter() as EventEmitter & {
    stdin: PassThrough;
    stdout: PassThrough;
    kill(): boolean;
  };
  proc.stdin = new PassThrough();
  proc.stdout = new PassThrough();
  proc.kill = () => true;
  const commands: string[] = [];
  proc.stdin.on("data", (chunk: Buffer) => {
    for (const line of chunk.toString().split("\n").filter(Boolean)) {
      commands.push(line[0] ?? "");
      const parts = line.split("\t");
      const program = Buffer.from(
        parts[parts[0] === "K" ? 3 : 2] ?? "",
        "base64",
      )
        .toString("utf8")
        .split(",")
        .map((entry) => entry.trim().toLowerCase());
      const ok = program.includes(front.toLowerCase());
      if (parts[0] === "F")
        proc.stdout.write(`F\t${ok ? "MATCH" : "MISMATCH"}\n`);
      if (parts[0] === "K") proc.stdout.write(ok ? "OK\n" : "LOST_FOCUS 0\n");
    }
  });
  return { helper: proc as unknown as HelperProcess, commands };
}

// why: records only phrases the helper answered OK, so a refused phrase counts as untyped.
function recordingWindowsInjector(
  helper: HelperProcess,
  typed: Keystroke[][],
): Injector {
  const injector = windowsInjectorFromProcess(helper);
  const type = injector.type.bind(injector);
  injector.type = async (keys, delayMs, windowMatch, programMatch) => {
    await type(keys, delayMs, windowMatch, programMatch);
    typed.push(keys);
  };
  return injector;
}

test("server live: the title matches but another program is in front, so Live pauses and types nothing", async () => {
  const fake = helperWithFrontProgram("notepad.exe");
  const run = await liveRun(
    eaglesoftWith({ program_match: "Eaglesoft.exe" }),
    [{ type: "depth", value: 3 }],
    (typed) => recordingWindowsInjector(fake.helper, typed),
  );
  assert.equal(fake.commands.includes("K"), false);
  assert.equal(run.typed.length, 0);
  assert.match(run.note, /not focused/);
});

test("server live: the checked program in front lets the same phrase through", async () => {
  const fake = helperWithFrontProgram("Eaglesoft.exe");
  const run = await liveRun(
    eaglesoftWith({ program_match: "Eaglesoft.exe" }),
    [{ type: "depth", value: 3 }],
    (typed) => recordingWindowsInjector(fake.helper, typed),
  );
  assert.equal(fake.commands.includes("K"), true);
  assert.deepEqual(run.typed, [[{ key: "3", mods: [] }]]);
  assert.equal(run.note.includes("not focused"), false);
});

// INV-7: real patient audio goes to a speech service only after the office confirms a signed BAA with that service.
for (const [label, ack] of [
  ["no BAA confirmed", ""],
  ["a BAA confirmed only for the other service", "deepgram"],
  ["a vague yes instead of a service name", "true, yes, all"],
] as const) {
  test(`INV-7 live: ${label} blocks Start before any speech connection opens`, async () => {
    const sent: EngineMessage[] = [];
    const connections: string[] = [];
    const realSocket = globalThis.WebSocket;
    Reflect.set(globalThis, "WebSocket", function FakeSocket(url: string) {
      connections.push(url);
      throw new Error("no socket in tests");
    });
    const engine = createEngine({
      config: readConfig({ ...LIVE, PERIOKEY_BAA_ACK: ack }),
      profiles,
      emit: (message) => sent.push(message),
      makeInjector: () => fakeInjector([]),
      openAiConnect: (url) => {
        connections.push(url);
        throw new Error("no socket in tests");
      },
    });
    try {
      engine.toggle();
      await wait(20);
      assert.equal(engine.isListening(), false);
      assert.deepEqual(connections, []);
      const last = lastState(sent);
      assert.equal(last?.baaAcknowledged, false);
      assert.equal(last?.connecting, false);
      assert.match(String(last?.note), /HIPAA BAA with OpenAI/);
    } finally {
      engine.close();
      Reflect.set(globalThis, "WebSocket", realSocket);
    }
  });
}

test("INV-7 desktop live: the desktop BAA note replaces the .env hint", () => {
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig({ ...LIVE, PERIOKEY_BAA_ACK: "" }),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => fakeInjector([]),
    noBaaNote: "confirm the BAA in Settings",
  });
  try {
    engine.toggle();
    assert.equal(engine.isListening(), false);
    assert.equal(lastState(sent)?.note, "confirm the BAA in Settings");
  } finally {
    engine.close();
  }
});

test("INV-7 live: a BAA confirmed for the chosen service opens the speech connection", async () => {
  const sent: EngineMessage[] = [];
  const connections: string[] = [];
  const speech = fakeSpeech();
  const engine = createEngine({
    config: readConfig({ ...LIVE, PERIOKEY_BAA_ACK: " OpenAI " }),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => fakeInjector([]),
    openAiConnect: (url, key) => {
      connections.push(url);
      return speech.connect(url, key);
    },
  });
  try {
    engine.toggle();
    assert.equal(engine.isListening(), true);
    assert.equal(connections.length, 1);
    assert.equal(lastState(sent)?.baaAcknowledged, true);
  } finally {
    engine.close();
  }
});

test("INV-7 practice: no BAA is needed, so Practice mode still listens", async () => {
  const connections: string[] = [];
  const speech = fakeSpeech();
  const engine = createEngine({
    config: readConfig({ OPENAI_API_KEY: "k", AI_FILTER: "off" }),
    profiles,
    emit() {},
    makeInjector: () => null,
    openAiConnect: (url, key) => {
      connections.push(url);
      return speech.connect(url, key);
    },
  });
  try {
    engine.toggle();
    assert.equal(engine.isListening(), true);
    assert.equal(connections.length, 1);
  } finally {
    engine.close();
  }
});

test("INV-7 live: switching from Practice to Live without a BAA closes the open speech connection on the next Start", async () => {
  const connections: string[] = [];
  const speech = fakeSpeech();
  const engine = createEngine({
    config: readConfig({
      OPENAI_API_KEY: "k",
      AI_FILTER: "off",
      TARGET_WINDOW: "Perio Exam",
    }),
    profiles,
    emit() {},
    makeInjector: () => fakeInjector([]),
    openAiConnect: (url, key) => {
      connections.push(url);
      return speech.connect(url, key);
    },
  });
  try {
    engine.toggle();
    assert.equal(connections.length, 1);
    engine.handle({ type: "mode", mode: "live" });
    assert.equal(engine.isListening(), false);
    engine.toggle();
    assert.equal(engine.isListening(), false);
    assert.equal(connections.length, 1);
  } finally {
    engine.close();
  }
});

// why: a speech socket the test can drop, to check reconnects without a network.
function droppableSpeech() {
  type Socket = {
    fire(type: string, data?: string): void;
    sent: number;
    closed: boolean;
  };
  const sockets: Socket[] = [];
  const connect: OpenAiConnect = () => {
    const listeners = new Map<string, Listener[]>();
    const socket: Socket = {
      sent: 0,
      closed: false,
      fire(type, data) {
        for (const listener of listeners.get(type) ?? []) listener({ data });
      },
    };
    sockets.push(socket);
    return {
      readyState: 1,
      send() {
        socket.sent += 1;
      },
      close() {
        socket.closed = true;
      },
      addEventListener(type, listener) {
        listeners.set(type, [...(listeners.get(type) ?? []), listener]);
      },
    };
  };
  return { sockets, connect };
}

const PRACTICE_OPENAI = { OPENAI_API_KEY: "k", AI_FILTER: "off" };

test("a speech drop after ready reconnects: Connecting… with a safe note, audio dropped, then ready again", async () => {
  const speech = droppableSpeech();
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig(PRACTICE_OPENAI),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => null,
    openAiConnect: speech.connect,
    reconnectDelays: [5, 5, 5],
  });
  try {
    engine.toggle();
    speech.sockets[0]?.fire("open");
    assert.equal(lastState(sent)?.status, "Listening");
    speech.sockets[0]?.fire("close");
    const reconnecting = lastState(sent);
    assert.equal(reconnecting?.status, "Connecting…");
    assert.equal(reconnecting?.listening, true);
    assert.equal(
      reconnecting?.note,
      "Speech connection dropped. Reconnecting (try 1 of 3)…",
    );
    const before = speech.sockets[0]?.sent ?? 0;
    engine.sendAudio(new Uint8Array(320));
    assert.equal(speech.sockets[0]?.sent, before);
    await until(() => speech.sockets.length === 2);
    speech.sockets[1]?.fire("open");
    const back = lastState(sent);
    assert.equal(back?.status, "Listening");
    assert.equal(back?.note, "");
    assert.equal(
      sent.filter((m) => m.type === "earcon" && m.kind === "ready").length,
      2,
    );
    const opened = speech.sockets[1]?.sent ?? 0;
    engine.sendAudio(new Uint8Array(320));
    assert.equal(speech.sockets[1]?.sent, opened + 1);
  } finally {
    engine.close();
  }
});

test("speech that never comes back stops listening with one fixed message after the last try", async () => {
  const speech = droppableSpeech();
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig(PRACTICE_OPENAI),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => null,
    openAiConnect: speech.connect,
    reconnectDelays: [1, 1],
  });
  try {
    engine.toggle();
    speech.sockets[0]?.fire("open");
    speech.sockets[0]?.fire("close");
    await until(() => speech.sockets.length === 2);
    speech.sockets[1]?.fire("error");
    await until(() => speech.sockets.length === 3);
    speech.sockets[2]?.fire("close");
    await until(() => !engine.isListening());
    assert.equal(
      lastState(sent)?.note,
      "Speech connection dropped and did not come back. Check the internet connection and the API key, then press Start.",
    );
    await wait(10);
    assert.equal(speech.sockets.length, 3);
  } finally {
    engine.close();
  }
});

test("a key or protocol error before ready still stops at once, with no retry", async () => {
  const speech = droppableSpeech();
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig(PRACTICE_OPENAI),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => null,
    openAiConnect: speech.connect,
    reconnectDelays: [1],
  });
  try {
    engine.toggle();
    speech.sockets[0]?.fire("error");
    assert.equal(engine.isListening(), false);
    assert.match(String(lastState(sent)?.note), /OpenAI connection failed/);
    await wait(10);
    assert.equal(speech.sockets.length, 1);
  } finally {
    engine.close();
  }
});

for (const [how, act] of [
  ["Stop", (engine: ReturnType<typeof createEngine>) => engine.toggle()],
  [
    "a profile change",
    (engine: ReturnType<typeof createEngine>) =>
      engine.handle({ type: "profile", name: "generic" }),
  ],
  [
    "a mode change",
    (engine: ReturnType<typeof createEngine>) =>
      engine.handle({ type: "mode", mode: "practice" }),
  ],
  [
    "reconfigure",
    (engine: ReturnType<typeof createEngine>) =>
      engine.reconfigure(readConfig(PRACTICE_OPENAI), profiles),
  ],
  ["close", (engine: ReturnType<typeof createEngine>) => engine.close()],
] as const) {
  test(`${how} during a reconnect wait cancels the retry and opens no new connection`, async () => {
    const speech = droppableSpeech();
    const engine = createEngine({
      config: readConfig(PRACTICE_OPENAI),
      profiles,
      emit() {},
      makeInjector: () => null,
      openAiConnect: speech.connect,
      reconnectDelays: [10],
    });
    try {
      engine.toggle();
      speech.sockets[0]?.fire("open");
      speech.sockets[0]?.fire("close");
      act(engine);
      await wait(30);
      assert.equal(speech.sockets.length, 1);
      assert.equal(engine.isListening(), false);
    } finally {
      engine.close();
    }
  });
}

test("INV-4 live: focus loss during a reconnect wait pauses and cancels the retry", async () => {
  const speech = droppableSpeech();
  let focus: "match" | "mismatch" = "match";
  const injector = fakeInjector([]);
  injector.focusCheck = async () => focus;
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig(LIVE),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => injector,
    openAiConnect: speech.connect,
    reconnectDelays: [2000],
  });
  try {
    engine.toggle();
    speech.sockets[0]?.fire("open");
    await wait(600);
    speech.sockets[0]?.fire("close");
    assert.equal(lastState(sent)?.status, "Connecting…");
    focus = "mismatch";
    await until(() => !engine.isListening());
    assert.match(String(lastState(sent)?.note), /not focused/);
    assert.equal(speech.sockets.length, 1);
  } finally {
    engine.close();
  }
});

test("hold mode: a pedal press starts listening once, and its release stops it", () => {
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig({ PERIOKEY_HOTKEY_MODE: "hold" }),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => null,
  });
  try {
    engine.pressHotkey();
    assert.equal(engine.isListening(), true);
    assert.equal(lastState(sent)?.hotkeyMode, "hold");
    engine.pressHotkey();
    assert.equal(engine.isListening(), true);
    engine.releaseHotkey();
    assert.equal(engine.isListening(), false);
    engine.releaseHotkey();
    assert.equal(engine.isListening(), false);
    engine.handle({ type: "hotkeyPress" });
    assert.equal(engine.isListening(), true);
    engine.handle({ type: "hotkeyRelease" });
    assert.equal(engine.isListening(), false);
  } finally {
    engine.close();
  }
});

test("toggle mode: each press toggles and a release does nothing", () => {
  const engine = createEngine({
    config: readConfig({}),
    profiles,
    emit() {},
    makeInjector: () => null,
  });
  try {
    engine.pressHotkey();
    assert.equal(engine.isListening(), true);
    engine.releaseHotkey();
    assert.equal(engine.isListening(), true);
    engine.handle({ type: "hotkeyPress" });
    assert.equal(engine.isListening(), false);
  } finally {
    engine.close();
  }
});

test("live hold mode: the helper's key down, key up, and pill click reach the engine", () => {
  let press: (() => void) | undefined;
  let release: (() => void) | undefined;
  let click: (() => void) | undefined;
  const injector = fakeInjector([]);
  injector.watchHotkey = (_key, onPress, onRelease, onClick) => {
    press = onPress;
    release = onRelease;
    click = onClick;
    return true;
  };
  const engine = createEngine({
    config: readConfig({ ...LIVE, PERIOKEY_HOTKEY_MODE: "hold" }),
    profiles,
    emit() {},
    makeInjector: () => injector,
    openAiConnect: droppableSpeech().connect,
  });
  try {
    press?.();
    assert.equal(engine.isListening(), true);
    release?.();
    assert.equal(engine.isListening(), false);
    click?.();
    assert.equal(engine.isListening(), true);
    click?.();
    assert.equal(engine.isListening(), false);
  } finally {
    engine.close();
  }
});

test("after close, a late pedal press or release does nothing", () => {
  const engine = createEngine({
    config: readConfig({ PERIOKEY_HOTKEY_MODE: "hold" }),
    profiles,
    emit() {},
    makeInjector: () => null,
  });
  engine.close();
  engine.pressHotkey();
  engine.handle({ type: "hotkeyPress" });
  assert.equal(engine.isListening(), false);
});

// --- Slice 010 sweep fixes ---

function rawSpeech(): {
  connect: OpenAiConnect;
  send(message: object): void;
  appends: number;
  closes: number;
} {
  const listeners = new Map<string, Listener[]>();
  const fire = (type: string, data?: string): void => {
    for (const listener of listeners.get(type) ?? []) listener({ data });
  };
  const speech = {
    appends: 0,
    closes: 0,
    connect: (() => {
      setTimeout(() => fire("open"), 0);
      return {
        readyState: 1,
        send(data: unknown) {
          if (String(data).includes("input_audio_buffer.append"))
            speech.appends += 1;
        },
        close() {
          speech.closes += 1;
        },
        addEventListener(type: string, listener: Listener) {
          listeners.set(type, [...(listeners.get(type) ?? []), listener]);
        },
      };
    }) as OpenAiConnect,
    send: (message: object) => fire("message", JSON.stringify(message)),
  };
  return speech;
}

// INV-7 for Deepgram, matching the OpenAI checks above.
for (const [label, ack, expected] of [
  ["no BAA confirmed", "", 0],
  ["a BAA confirmed only for OpenAI", "openai", 0],
  ["a BAA confirmed for Deepgram", "deepgram", 1],
] as const) {
  test(`INV-7 live Deepgram: ${label} opens ${expected} speech connections`, async () => {
    const connections: string[] = [];
    const deepgramConnect: SttConnect = (url) => {
      connections.push(url);
      return {
        readyState: 0,
        send() {},
        close() {},
        addEventListener() {},
      };
    };
    const engine = createEngine({
      config: readConfig({
        DEEPGRAM_API_KEY: "d",
        STT_PROVIDER: "deepgram",
        PERIOKEY_MODE: "live",
        PERIOKEY_BAA_ACK: ack,
        TARGET_WINDOW: "Perio Exam",
      }),
      profiles,
      emit() {},
      makeInjector: () => fakeInjector([]),
      deepgramConnect,
    });
    try {
      engine.toggle();
      await wait(20);
      assert.equal(connections.length, expected);
      assert.equal(engine.isListening(), expected === 1);
    } finally {
      engine.close();
    }
  });
}

test("INV-6 live: Start is refused until the profile's window name and program file name are both marked verified", async () => {
  for (const verified of [
    { window_match: false, program_match: false },
    { window_match: true, program_match: false },
    { window_match: false, program_match: true },
  ]) {
    const sent: EngineMessage[] = [];
    const connections: string[] = [];
    const engine = createEngine({
      config: readConfig({ ...LIVE, PMS_PROFILE: "eaglesoft" }),
      profiles: eaglesoftWith({ verified }),
      emit: (message) => sent.push(message),
      makeInjector: () => fakeInjector([]),
      openAiConnect: (url) => {
        connections.push(url);
        throw new Error("no socket in tests");
      },
    });
    try {
      engine.toggle();
      await wait(10);
      assert.equal(engine.isListening(), false, JSON.stringify(verified));
      assert.deepEqual(connections, []);
      assert.match(String(lastState(sent)?.note), /mark them verified/);
    } finally {
      engine.close();
    }
  }
});

test("INV-6 live: a TARGET_WINDOW override that differs from the checked window name blocks Start", async () => {
  const sent: EngineMessage[] = [];
  const connections: string[] = [];
  const focusTargets: string[] = [];
  const engine = createEngine({
    config: readConfig({
      ...LIVE,
      PMS_PROFILE: "eaglesoft",
      TARGET_WINDOW: "Billing",
    }),
    profiles: eaglesoftWith({ window_match: "Perio Exam" }),
    emit: (message) => sent.push(message),
    makeInjector: () => {
      const injector = fakeInjector([]);
      injector.focusCheck = async (target) => {
        focusTargets.push(target);
        return "match";
      };
      return injector;
    },
    openAiConnect: (url) => {
      connections.push(url);
      throw new Error("no socket in tests");
    },
  });
  try {
    engine.toggle();
    await wait(10);
    assert.equal(engine.isListening(), false);
    assert.deepEqual(connections, []);
    assert.deepEqual(focusTargets, []);
    assert.match(String(lastState(sent)?.note), /mark them verified/);
  } finally {
    engine.close();
  }
});

test("INV-6 live: the shipped Generic profile cannot start Live before an office checks it", () => {
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig({ ...LIVE, PMS_PROFILE: "generic" }),
    profiles: new Map(
      [...shipped].map(([n, p]) => [n, { ...p, program_match: "notepad.exe" }]),
    ),
    emit: (message) => sent.push(message),
    makeInjector: () => fakeInjector([]),
  });
  try {
    engine.toggle();
    assert.equal(engine.isListening(), false);
    assert.match(String(lastState(sent)?.note), /mark them verified/);
  } finally {
    engine.close();
  }
});

test("INV-4 live: a whitespace-only window match counts as no target, so Live refuses", () => {
  for (const windowMatch of [" ", "\t", "  \t "]) {
    const sent: EngineMessage[] = [];
    const engine = createEngine({
      config: readConfig({
        ...LIVE,
        TARGET_WINDOW: "",
        PMS_PROFILE: "eaglesoft",
      }),
      profiles: eaglesoftWith({ window_match: windowMatch }),
      emit: (message) => sent.push(message),
      makeInjector: () => fakeInjector([]),
      noTargetNote: "no target",
    });
    try {
      engine.toggle();
      assert.equal(engine.isListening(), false, JSON.stringify(windowMatch));
      assert.equal(lastState(sent)?.note, "no target");
      assert.equal(lastState(sent)?.targetSet, false);
    } finally {
      engine.close();
    }
  }
});

test("INV-3 live: a patient title in the window match never reaches state or focus messages", async () => {
  const title = "Perio Exam - DOE, JANE 1957";
  const speech = fakeSpeech();
  const sent: EngineMessage[] = [];
  let focus: "match" | "mismatch" = "match";
  const engine = createEngine({
    config: readConfig({ ...LIVE, TARGET_WINDOW: title }),
    // why: Live only trusts a TARGET_WINDOW the profile's checked window name matches.
    profiles: eaglesoftWith({ window_match: title }),
    emit: (message) => sent.push(message),
    makeInjector: () => {
      const injector = fakeInjector([]);
      injector.focusCheck = async () => focus;
      return injector;
    },
    openAiConnect: speech.connect,
  });
  try {
    engine.toggle();
    await until(
      () => engine.isListening() && lastState(sent)?.connecting === false,
    );
    assert.equal(lastState(sent)?.targetSet, true);
    focus = "mismatch";
    speech.say("three two three");
    await until(() => !engine.isListening());
    assert.match(String(lastState(sent)?.note), /not focused/);
    const wire = JSON.stringify(sent);
    for (const part of ["DOE", "JANE", "1957", "Perio Exam -"])
      assert.ok(!wire.includes(part), part);
  } finally {
    engine.close();
  }
});

test("Stop clears a stale Repeat at once, so Paused is shown, not Repeat", async () => {
  const speech = fakeSpeech();
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig({ OPENAI_API_KEY: "k", AI_FILTER: "off" }),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => null,
    openAiConnect: speech.connect,
  });
  try {
    engine.toggle();
    await until(() => engine.isListening());
    speech.say("302");
    await until(() => lastState(sent)?.status === "Repeat");
    engine.toggle();
    assert.equal(lastState(sent)?.status, "Paused");
    engine.toggle();
    assert.notEqual(lastState(sent)?.status, "Repeat");
    await wait(1600);
    assert.notEqual(lastState(sent)?.status, "Repeat");
  } finally {
    engine.close();
  }
});

test("INV-4 live: once a phrase passes its focus check, the next poll that sees another window pauses", async () => {
  const speech = fakeSpeech();
  const typed: Keystroke[][] = [];
  const sent: EngineMessage[] = [];
  let phraseSaid = false;
  let typedCheck = false;
  const engine = createEngine({
    config: readConfig({ ...LIVE, PMS_PROFILE: "eaglesoft" }),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => {
      const injector = fakeInjector(typed);
      // why: polls before the phrase see nothing; only the phrase's own check matches, then the window changes.
      injector.focusCheck = async () => {
        if (phraseSaid && !typedCheck) {
          typedCheck = true;
          return "match";
        }
        return phraseSaid ? "mismatch" : "empty";
      };
      return injector;
    },
    openAiConnect: speech.connect,
  });
  try {
    engine.toggle();
    await until(
      () => engine.isListening() && lastState(sent)?.connecting === false,
    );
    phraseSaid = true;
    speech.say("three two three");
    await until(() => typed.length === 1);
    for (let i = 0; i < 150 && engine.isListening(); i += 1) await wait(10);
    assert.equal(engine.isListening(), false);
    assert.match(String(lastState(sent)?.note), /not focused/);
    speech.say("four four four");
    await wait(20);
    assert.equal(typed.length, 1);
  } finally {
    engine.close();
  }
});

test("INV-1 live: a failed transcription pauses Live and later phrases never type", async () => {
  const speech = rawSpeech();
  const typed: Keystroke[][] = [];
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig({ ...LIVE, PMS_PROFILE: "eaglesoft" }),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => fakeInjector(typed),
    openAiConnect: speech.connect,
  });
  try {
    engine.toggle();
    await until(
      () => engine.isListening() && lastState(sent)?.connecting === false,
    );
    for (const item_id of ["a", "b", "c"])
      speech.send({ type: "input_audio_buffer.committed", item_id });
    const done = (item_id: string, transcript: string) =>
      speech.send({
        type: "conversation.item.input_audio_transcription.completed",
        item_id,
        transcript,
      });
    done("a", "three two three");
    await until(() => typed.length === 1);
    done("c", "four four four");
    speech.send({
      type: "conversation.item.input_audio_transcription.failed",
      item_id: "b",
    });
    await until(() => !engine.isListening());
    await wait(20);
    assert.deepEqual(typed, [
      [
        { key: "3", mods: [] },
        { key: "2", mods: [] },
        { key: "3", mods: [] },
      ],
    ]);
    assert.equal(lastState(sent)?.note, TRANSCRIPTION_FAILED_MESSAGE);
  } finally {
    engine.close();
  }
});

test("INV-1 live: a failed transcription pauses Live at once, even while an earlier phrase is still pending, and stops forwarding audio", async () => {
  const speech = rawSpeech();
  const typed: Keystroke[][] = [];
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig({ ...LIVE, PMS_PROFILE: "eaglesoft" }),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => fakeInjector(typed),
    openAiConnect: speech.connect,
  });
  try {
    engine.toggle();
    await until(
      () => engine.isListening() && lastState(sent)?.connecting === false,
    );
    engine.sendAudio(Buffer.alloc(8));
    assert.equal(speech.appends, 1);
    for (const item_id of ["a", "b"])
      speech.send({ type: "input_audio_buffer.committed", item_id });
    speech.send({
      type: "conversation.item.input_audio_transcription.failed",
      item_id: "b",
    });
    assert.equal(engine.isListening(), false);
    assert.equal(lastState(sent)?.note, TRANSCRIPTION_FAILED_MESSAGE);
    assert.ok(speech.closes >= 1);
    engine.sendAudio(Buffer.alloc(8));
    assert.equal(speech.appends, 1);
    speech.send({
      type: "conversation.item.input_audio_transcription.completed",
      item_id: "a",
      transcript: "three two three",
    });
    await wait(20);
    assert.deepEqual(typed, []);
  } finally {
    engine.close();
  }
});

test("a lost capture tab pauses listening with a fixed note", async () => {
  const speech = fakeSpeech();
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig({ OPENAI_API_KEY: "k" }),
    profiles,
    emit: (message) => sent.push(message),
    makeInjector: () => null,
    openAiConnect: speech.connect,
  });
  try {
    engine.toggle();
    engine.handle({ type: "captureLost" });
    assert.equal(engine.isListening(), false);
    assert.equal(lastState(sent)?.note, CAPTURE_LOST_NOTE);
  } finally {
    engine.close();
  }
});

// INV-3: Live mode logs no transcripts, readings, keys, or titles, even for rejected or AI-filtered phrases.
test("INV-3 live: rejected, AI-filtered, typed, and focus-lost phrases log nothing private to the console", async () => {
  const title = "Perio Exam - DOE, JANE 1957";
  const speech = fakeSpeech();
  const typed: Keystroke[][] = [];
  const sent: EngineMessage[] = [];
  let focus: "match" | "mismatch" = "match";
  const logged: string[] = [];
  const originals = {
    log: console.log,
    warn: console.warn,
    error: console.error,
  };
  for (const name of ["log", "warn", "error"] as const)
    console[name] = (...args: unknown[]) =>
      logged.push(args.map(String).join(" "));
  const engine = createEngine({
    config: readConfig({
      ...LIVE,
      OPENAI_API_KEY: "key-marker-KEYMARK",
      TARGET_WINDOW: title,
      AI_FILTER: "on",
    }),
    // why: Live only trusts a TARGET_WINDOW the profile's checked window name matches.
    profiles: eaglesoftWith({ window_match: title }),
    emit: (message) => sent.push(message),
    makeInjector: () => {
      const injector = fakeInjector(typed);
      injector.focusCheck = async () => focus;
      return injector;
    },
    openAiConnect: speech.connect,
    filter: async () => ({
      status: "accept",
      actions: [{ type: "back" }, { type: "depth", value: 4 }],
    }),
  });
  try {
    engine.toggle();
    await until(
      () => engine.isListening() && lastState(sent)?.connecting === false,
    );
    for (const text of [
      "Jane sixteen",
      "302",
      "actually make that four",
      "three two three",
    ])
      speech.say(text);
    await until(() => typed.length === 1);
    focus = "mismatch";
    speech.say("four four four");
    await until(() => !engine.isListening());
  } finally {
    engine.close();
    Object.assign(console, originals);
  }
  const text = logged.join("\n") + JSON.stringify(sent);
  for (const secret of [
    "Jane",
    "DOE",
    "1957",
    "KEYMARK",
    "sixteen",
    "302",
    "make that",
    "three two",
    "four four",
  ])
    assert.ok(!text.includes(secret), secret);
});

// why: let all pending promises settle without advancing the simulated clock.
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

function controlledLive(
  t: TestContext,
  injector: Injector,
  profile: Partial<Profile> = {},
) {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  const speech = rawSpeech();
  const sent: EngineMessage[] = [];
  const engine = createEngine({
    config: readConfig(LIVE),
    profiles: eaglesoftWith(profile),
    emit: (message) => sent.push(message),
    makeInjector: () => injector,
    openAiConnect: speech.connect,
  });
  t.after(() => engine.close());
  let item = 0;
  function say(transcript: string) {
    const item_id = String(++item);
    speech.send({ type: "input_audio_buffer.committed", item_id });
    speech.send({
      type: "conversation.item.input_audio_transcription.completed",
      item_id,
      transcript,
    });
  }
  const tick = (ms: number) => t.mock.timers.tick(ms);
  engine.toggle();
  tick(0);
  return { engine, speech, say, tick, state: () => lastState(sent), sent };
}

for (const stage of ["startup", "poll", "entry"] as const) {
  test(`live: one stalled ${stage} check pauses, stops audio and drops queued phrases`, async (t) => {
    const typed: Keystroke[][] = [];
    const { injector, calls } = heldInjector(typed);
    let checks = 0;
    let release: (() => void) | undefined;
    injector.focusCheck = () => {
      if (++checks === 1 && stage !== "startup")
        return Promise.resolve("match");
      return new Promise((resolve) => {
        release = () => resolve("match");
      });
    };
    const { engine, say, speech, state, tick } = controlledLive(t, injector);
    await settle();
    if (stage === "poll") tick(500);
    const stops = calls.filter((call) => call === "stop").length;
    engine.sendAudio(Buffer.alloc(8));
    assert.equal(speech.appends, 1);
    say("three");
    say("four");
    await settle();
    assert.ok(release);
    tick(1999);
    assert.equal(engine.isListening(), true);
    tick(1);
    assert.equal(checks, stage === "startup" ? 1 : 2);
    assert.equal(engine.isListening(), false);
    assert.equal(state()?.status, "Paused");
    assert.match(String(state()?.note), /helper.*too long.*chart.*Start/);
    assert.equal(calls.filter((call) => call === "stop").length, stops + 1);
    assert.equal(speech.closes, 1);
    engine.sendAudio(Buffer.alloc(8));
    assert.equal(speech.appends, 1);
    release();
    await settle();
    assert.deepEqual(typed, []);
    assert.equal(checks, stage === "startup" ? 1 : 2);
    // why: the old answer arrived while paused. Start still needs a fresh match.
    engine.toggle();
    tick(0);
    engine.sendAudio(Buffer.alloc(8));
    assert.equal(speech.appends, 1);
    assert.equal(state()?.status, "Connecting…");
    release();
    await settle();
    tick(0);
    engine.sendAudio(Buffer.alloc(8));
    assert.equal(speech.appends, 2);
    assert.deepEqual(typed, []);
  });
}

test("live: a late Windows reply frees only its own slot across repeated Starts and a timeout", async (t) => {
  const proc = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    kill: () => true,
  });
  const commands: string[] = [];
  proc.stdin.on("data", (chunk: Buffer) => {
    const command = chunk.toString().trim();
    if (/^[KF]\t/.test(command)) commands.push(command[0] ?? "");
  });
  const injector = windowsInjectorFromProcess(proc as unknown as HelperProcess);
  const { engine, tick, state, say, speech } = controlledLive(t, injector);
  for (let i = 0; i < 3; i++) {
    engine.toggle();
    engine.toggle();
    tick(300);
    say("five");
  }
  tick(2000);
  assert.equal(state()?.status, "Paused");
  assert.deepEqual(commands, ["F"]);
  engine.toggle();
  tick(0);
  say("six");
  engine.sendAudio(Buffer.alloc(8));
  assert.equal(speech.appends, 0);
  assert.deepEqual(commands, ["F"]);
  proc.stdout.write("F\tMATCH\n");
  await settle();
  assert.deepEqual(commands, ["F", "F"]);
  proc.stdout.write("F\tMISMATCH\n");
  await settle();
  tick(0);
  say("seven");
  engine.sendAudio(Buffer.alloc(8));
  assert.equal(speech.appends, 0);
  assert.equal(state()?.status, "Connecting…");
  tick(500);
  await settle();
  assert.deepEqual(commands, ["F", "F", "F"]);
  proc.stdout.write("F\tMATCH\n");
  await settle();
  tick(0);
  assert.equal(state()?.status, "Listening");
  engine.sendAudio(Buffer.alloc(8));
  assert.equal(speech.appends, 1);
  await settle();
  assert.deepEqual(commands, ["F", "F", "F"]);
  say("four");
  await settle();
  assert.deepEqual(commands, ["F", "F", "F", "F"]);
  proc.stdout.write("F\tMATCH\n");
  await settle();
  assert.deepEqual(commands, ["F", "F", "F", "F", "K"]);
  proc.stdout.write("OK\n");
  await settle();
  assert.equal(state()?.status, "Listening");
});

test("live: a rejected startup check pauses safely and a rejected old poll cannot pause recovery", async (t) => {
  const injector = fakeInjector([]);
  let fail: (() => void) | undefined;
  let checks = 0;
  injector.focusCheck = () => {
    if (++checks === 1) return Promise.reject(new Error(SYNTH));
    if (checks === 3)
      return new Promise((_, reject) => {
        fail = () => reject(new Error(SYNTH));
      });
    return Promise.resolve("match");
  };
  const { engine, tick, state, sent } = controlledLive(t, injector);
  await settle();
  assert.equal(state()?.status, "Paused");
  assert.match(String(state()?.note), /could not check.*window/);
  engine.toggle();
  await settle();
  tick(500);
  assert.ok(fail);
  tick(1400);
  engine.toggle();
  engine.toggle();
  fail();
  await settle();
  tick(0);
  assert.equal(checks, 4);
  tick(700);
  await settle();
  assert.equal(state()?.status, "Listening");
  assert.ok(!JSON.stringify(sent).includes(SYNTH));
});

test("live: a full 48-depth phrase with Tab can finish before polling resumes", async (t) => {
  const injector = fakeInjector([]);
  let checks = 0;
  let finish: (() => void) | undefined;
  injector.focusCheck = async () => {
    checks++;
    return "match";
  };
  const runs: { keys: Keystroke[]; delay: number }[] = [];
  injector.type = (keys, delay) => {
    runs.push({ keys, delay });
    return new Promise((resolve) => {
      finish = resolve;
    });
  };
  const { say, tick, state, sent } = controlledLive(t, injector, {
    after_each_depth: "tab",
    inter_key_delay_ms: 40,
    verified: { after_each_depth: true },
  });
  say(Array(48).fill("three").join(" "));
  await settle();
  assert.ok(finish);
  assert.equal(runs[0]?.delay, 40);
  assert.deepEqual(
    runs[0]?.keys.map((key) => key.key),
    Array.from({ length: 48 }, () => ["3", "tab"]).flat(),
  );
  tick(96 * 40);
  assert.equal(checks, 2);
  assert.equal(state()?.status, "Listening");
  finish();
  await settle();
  assert.ok(sent.some((msg) => msg.kind === "tick"));
  tick(500);
  await settle();
  assert.equal(checks, 3);
  assert.equal(state()?.status, "Listening");
});

for (const mode of ["live", "practice"]) {
  test(`${mode}: a stalled AI request cannot block a new phrase or stop it on late failure`, async () => {
    const speech = fakeSpeech();
    const typed: Keystroke[][] = [];
    const sent: EngineMessage[] = [];
    let fail: (() => void) | undefined;
    const engine = createEngine({
      config: readConfig({ ...LIVE, AI_FILTER: "on", PERIOKEY_MODE: mode }),
      profiles,
      emit: (message) => sent.push(message),
      makeInjector: () => fakeInjector(typed),
      openAiConnect: speech.connect,
      filter: () =>
        new Promise((_, reject) => {
          fail = () => reject(new Error(SYNTH));
        }),
    });
    try {
      engine.toggle();
      speech.say("oh undo that and put four");
      await settle();
      assert.ok(fail);
      engine.toggle();
      engine.toggle();
      speech.say("five");
      await settle();
      if (mode === "live") assert.deepEqual(typed, [[{ key: "5", mods: [] }]]);
      else assert.deepEqual(lastState(sent)?.recent, ["5"]);
      fail();
      await settle();
      assert.equal(engine.isListening(), true);
      assert.ok(!JSON.stringify(sent).includes(SYNTH));
    } finally {
      engine.close();
    }
  });
}

for (const count of [0, 1]) {
  test(`live: late focus loss after ${count} of 3 keys ${count ? "pauses" : "allows"} a pending restart`, async (t) => {
    const injector = fakeInjector([]);
    let fail: (() => void) | undefined;
    injector.type = (keys) =>
      new Promise((_, reject) => {
        const note = typeReplyProblem(`LOST_FOCUS ${count}`, keys.length);
        assert.ok(note);
        fail = () => reject(new Error(note));
      });
    const { engine, say, tick, state, speech } = controlledLive(t, injector);
    say("three two three");
    await settle();
    assert.ok(fail);
    engine.toggle();
    engine.toggle();
    assert.equal(state()?.status, "Connecting…");
    fail();
    await settle();
    tick(0);
    engine.sendAudio(Buffer.alloc(8));
    if (count === 0) {
      assert.equal(state()?.status, "Listening");
      assert.equal(speech.appends, 1);
    } else {
      assert.equal(state()?.status, "Paused");
      assert.equal(
        state()?.note,
        "Paused: the dental software lost focus after 1 of 3 keys. Check the chart.",
      );
      assert.equal(speech.appends, 0);
    }
  });
}

test("live: a stuck typing run times out and its late failure cannot stop a fresh Start", async (t) => {
  const typed: Keystroke[][] = [];
  const injector = fakeInjector(typed);
  let fail: (() => void) | undefined;
  injector.type = async (keys) => {
    typed.push(keys);
    if (typed.length === 1)
      await new Promise<void>((_, reject) => {
        fail = () => reject(new Error(SYNTH));
      });
  };
  const { engine, say, tick, state, sent } = controlledLive(t, injector);
  say("three");
  say("four");
  await settle();
  assert.ok(fail);
  tick(3000);
  assert.equal(state()?.status, "Paused");
  assert.match(String(state()?.note), /Check the chart/);
  engine.toggle();
  say("five");
  fail();
  await settle();
  tick(0);
  assert.equal(state()?.status, "Listening");
  say("six");
  await settle();
  assert.deepEqual(
    typed.map((run) => run.map((key) => key.key)),
    [["3"], ["6"]],
  );
  assert.equal(sent.filter((msg) => msg.kind === "tick").length, 1);
  assert.ok(!JSON.stringify(sent).includes(SYNTH));
});

test("live: an overdue entry check that beats its timer still drops the phrase", async (t) => {
  const typed: Keystroke[][] = [];
  const injector = fakeInjector(typed);
  const { state, say } = controlledLive(t, injector);
  await settle();
  injector.focusCheck = async () => {
    t.mock.timers.setTime(Date.now() + 2500);
    return "match";
  };
  say("three");
  await settle();
  assert.equal(state()?.status, "Paused");
  assert.deepEqual(typed, []);
});
