import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { INVALID_PROVIDER_NOTE, readConfig } from "./config.ts";
import { createEngine, type EngineMessage } from "./engine.ts";
import { createOsInjector } from "./injector.ts";
import type { Injector } from "./focus.ts";
import type { Keystroke } from "./keymap.ts";
import { loadProfiles } from "./load-profiles.ts";
import type { Action, ParseResult } from "./parser.ts";
import type { OpenAiConnect } from "./stt.ts";

const profiles = loadProfiles(
  fileURLToPath(new URL("../profiles", import.meta.url)),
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

test("live: an AI correction types Backspace then the new depth into the dental software", async () => {
  const speech = fakeSpeech();
  const typed: Keystroke[][] = [];
  const asked: string[] = [];
  const engine = createEngine({
    config: readConfig({
      OPENAI_API_KEY: "k",
      PERIOKEY_MODE: "live",
      TARGET_WINDOW: "Perio Exam",
    }),
    profiles,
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
    profiles,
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
