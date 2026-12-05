import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import {
  CLOSED_MESSAGE,
  createDeepgramCollector,
  createOpenAiCollector,
  deepgramProvider,
  openAiProvider,
  deepgramUrl,
  openAiSessionUpdate,
  KEYTERMS,
  browserConnect,
  headerConnect,
  toBase64,
  withReconnect,
  RECONNECT_FAILED_MESSAGE,
  TRANSCRIPTION_FAILED_MESSAGE,
  DEEPGRAM_KEY_REFUSED,
  OPENAI_KEY_REFUSED,
  type SttHandlers,
  type SttProvider,
} from "./stt.ts";

function result(transcript: string, isFinal: boolean, speechFinal: boolean) {
  return {
    type: "Results",
    is_final: isFinal,
    speech_final: speechFinal,
    channel: { alternatives: [{ transcript }] },
  };
}

test("the collector ignores interim guesses and joins final segments at speech_final", () => {
  const collector = createDeepgramCollector();
  assert.equal(collector.handle(result("three", false, false)), null);
  assert.equal(collector.handle(result("three two", true, false)), null);
  assert.equal(collector.handle(result("thr", false, false)), null);
  assert.equal(
    collector.handle(result("three", true, true)),
    "three two three",
  );
});

test("the collector starts fresh after each phrase and skips empty phrases", () => {
  const collector = createDeepgramCollector();
  assert.equal(collector.handle(result("four", true, true)), "four");
  assert.equal(collector.handle(result("", true, true)), null);
  assert.equal(collector.handle(result("five", true, true)), "five");
});

test("an interim guess is never acted on, even when speech_final arrives with no finals", () => {
  const collector = createDeepgramCollector();
  assert.equal(collector.handle(result("seven", false, false)), null);
  assert.equal(collector.handle(result("", true, true)), null);
});

test("non-result messages are ignored", () => {
  const collector = createDeepgramCollector();
  assert.equal(collector.handle({ type: "Metadata" }), null);
});

test("the Deepgram URL turns off formatting, opts out of training, and boosts perio words", () => {
  const params = new URL(deepgramUrl()).searchParams;
  assert.equal(params.get("model"), "nova-3");
  assert.equal(params.get("smart_format"), "false");
  assert.equal(params.get("numerals"), "false");
  assert.equal(params.get("punctuate"), "false");
  assert.equal(params.get("endpointing"), "300");
  assert.equal(params.get("mip_opt_out"), "true");
  assert.equal(params.get("interim_results"), "true");
  assert.deepEqual(params.getAll("keyterm"), KEYTERMS);
  assert.ok(
    KEYTERMS.includes("fifteen") &&
      KEYTERMS.includes("bleeding") &&
      KEYTERMS.includes("undo"),
  );
});

test("the OpenAI session is transcription-only, with the chosen model and 24 kHz audio", () => {
  const update = openAiSessionUpdate("gpt-4o-transcribe") as {
    session: {
      type: string;
      audio: {
        input: {
          format: { rate: number };
          transcription: { model: string; prompt: string };
        };
      };
    };
  };
  assert.equal(update.session.type, "transcription");
  assert.equal(
    update.session.audio.input.transcription.model,
    "gpt-4o-transcribe",
  );
  assert.equal(update.session.audio.input.format.rate, 24000);
  const prompt = update.session.audio.input.transcription.prompt;
  assert.match(prompt, /space-delimited digits/);
  assert.doesNotMatch(prompt, /\d/);
});

function committed(id: string) {
  return { type: "input_audio_buffer.committed", item_id: id };
}

function completed(id: string, transcript: string) {
  return {
    type: "conversation.item.input_audio_transcription.completed",
    item_id: id,
    transcript,
  };
}

test("OpenAI phrases come out in committed order, and a failed item stops the queue there with a failed marker", () => {
  const collector = createOpenAiCollector();
  assert.deepEqual(collector.handle(committed("a")), []);
  assert.deepEqual(collector.handle(committed("b")), []);
  assert.deepEqual(collector.handle(committed("c")), []);
  assert.deepEqual(
    collector.handle(completed("a", "one")).map((p) => p.text),
    ["one"],
  );
  assert.deepEqual(collector.handle(completed("c", "three")), []);
  const out = collector.handle({
    type: "conversation.item.input_audio_transcription.failed",
    item_id: "b",
  });
  assert.deepEqual(
    out.map((p) => [p.text, p.failed === true]),
    [["", true]],
  );
  assert.deepEqual(collector.handle({ type: "session.updated" }), []);
});

test("OpenAI: a failed item is reported at once, even with an earlier phrase still pending, and nothing comes out after it", () => {
  const collector = createOpenAiCollector();
  assert.deepEqual(collector.handle(committed("a")), []);
  assert.deepEqual(collector.handle(committed("b")), []);
  const out = collector.handle({
    type: "conversation.item.input_audio_transcription.failed",
    item_id: "b",
  });
  assert.deepEqual(
    out.map((p) => [p.text, p.failed === true]),
    [["", true]],
  );
  assert.deepEqual(collector.handle(completed("a", "three two three")), []);
  assert.deepEqual(collector.handle(committed("d")), []);
  assert.deepEqual(collector.handle(completed("d", "four")), []);
});

function started(id: string, ms: number) {
  return {
    type: "input_audio_buffer.speech_started",
    item_id: id,
    audio_start_ms: ms,
  };
}
function stopped(id: string, ms: number) {
  return {
    type: "input_audio_buffer.speech_stopped",
    item_id: id,
    audio_end_ms: ms,
  };
}

test("OpenAI VAD events give real speech length, pause, and latency per phrase", () => {
  let clock = 1000;
  const collector = createOpenAiCollector(300, () => clock);
  collector.handle(started("a", 1000));
  collector.handle(stopped("a", 3000));
  collector.handle(committed("a"));
  clock = 1250;
  assert.deepEqual(collector.handle(completed("a", "3 2 3")), [
    {
      text: "3 2 3",
      timing: { gapMs: undefined, speechMs: 1400, latencyMs: 250 },
    },
  ]);
  collector.handle(started("b", 3200));
  collector.handle(stopped("b", 4600));
  collector.handle(committed("b"));
  const [b] = collector.handle(completed("b", "4"));
  assert.equal(b?.timing?.gapMs, 800);
  assert.equal(b?.timing?.speechMs, 800);
});

test("the OpenAI silence threshold follows the setting", () => {
  const update = openAiSessionUpdate("m", 450) as {
    session: {
      audio: { input: { turn_detection: { silence_duration_ms: number } } };
    };
  };
  assert.equal(
    update.session.audio.input.turn_detection.silence_duration_ms,
    450,
  );
});

type Seen = {
  ready: number;
  errors: string[];
  auth: string;
  protocol: string;
};

async function withServer(
  run: (url: string, server: WebSocketServer, seen: Seen) => Promise<void>,
): Promise<void> {
  const server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  await once(server, "listening");
  const seen: Seen = { ready: 0, errors: [], auth: "", protocol: "" };
  server.on("connection", (_client, request) => {
    seen.auth = request.headers.authorization ?? "";
    seen.protocol = String(request.headers["sec-websocket-protocol"] ?? "");
  });
  const { port } = server.address() as AddressInfo;
  try {
    await run(`ws://127.0.0.1:${port}`, server, seen);
  } finally {
    server.close();
  }
}

function handlersFor(seen: Seen) {
  return {
    onReady: () => (seen.ready += 1),
    onPhrase: () => {},
    onError: (message: string) => seen.errors.push(message),
  };
}

async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !check(); i += 1)
    await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(check(), "condition never became true");
}

for (const [name, make] of [
  ["Deepgram", (url: string) => deepgramProvider("dg", url)],
  ["OpenAI", (url: string) => openAiProvider("oa", "gpt-4o-transcribe", url)],
] as const) {
  test(`${name}: ready fires once the socket opens, and an unexpected close reports an error`, async () => {
    await withServer(async (url, server, seen) => {
      make(url).start(handlersFor(seen));
      await until(() => seen.ready === 1);
      for (const client of server.clients) client.close();
      await until(() => seen.errors.length > 0);
      assert.equal(seen.errors[0], CLOSED_MESSAGE);
    });
  });

  test(`${name}: closing on purpose reports no error`, async () => {
    await withServer(async (url, _server, seen) => {
      const session = make(url).start(handlersFor(seen));
      await until(() => seen.ready === 1);
      session.close();
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.deepEqual(seen.errors, []);
    });
  });
}

test("OpenAI signs in with an Authorization header, not a browser subprotocol", async () => {
  await withServer(async (url, _server, seen) => {
    const fake = "abc";
    const session = openAiProvider(fake, "gpt-4o-transcribe", url).start(
      handlersFor(seen),
    );
    await until(() => seen.ready === 1);
    assert.equal(seen.auth, `Bearer ${fake}`);
    session.close();
  });
});

test("OpenAI in the desktop app signs in with the browser subprotocol", async () => {
  await withServer(async (url, _server, seen) => {
    const session = openAiProvider(
      "abc",
      "gpt-4o-transcribe",
      url,
      300,
      browserConnect,
    ).start(handlersFor(seen));
    await until(() => seen.ready === 1);
    assert.equal(seen.auth, "");
    assert.equal(seen.protocol, "realtime, openai-insecure-api-key.abc");
    session.close();
  });
});

const BAD_KEYS: [string, (key: string) => SttProvider, RegExp][] = [
  [
    "Deepgram",
    (key) => deepgramProvider(key, "ws://127.0.0.1:9"),
    /Deepgram key has characters/,
  ],
  [
    "OpenAI browser",
    (key) => openAiProvider(key, "m", "ws://127.0.0.1:9", 300, browserConnect),
    /OpenAI key has characters/,
  ],
];

function badKeyCases(): [string, SttProvider, RegExp][] {
  return [
    ...BAD_KEYS.map(([name, make, note]): [string, SttProvider, RegExp] => [
      name,
      make("bad key secret123"),
      note,
    ]),
    [
      "OpenAI header",
      openAiProvider(
        "bad\r\nkey secret123",
        "m",
        "ws://127.0.0.1:9",
        300,
        headerConnect,
      ),
      /OpenAI key has characters/,
    ],
  ];
}

test("a malformed key never throws, and the error names no part of the key", async () => {
  for (const [name, provider, note] of badKeyCases()) {
    const errors: string[] = [];
    const session = provider.start({
      onReady: () => assert.fail(`${name} should not open`),
      onPhrase: () => assert.fail(`${name} should hear nothing`),
      onError: (message) => errors.push(message),
    });
    session.sendAudio(new Uint8Array(4));
    await new Promise((done) => setTimeout(done, 5));
    assert.equal(errors.length, 1, name);
    assert.match(errors[0], note, name);
    assert.ok(!errors[0].includes("secret123"), name);
    session.close();
    session.sendAudio(new Uint8Array(4));
  }
});

test("closing a malformed-key session before the next tick silences its error", async () => {
  for (const [name, provider] of badKeyCases()) {
    const errors: string[] = [];
    provider
      .start({
        onReady: () => {},
        onPhrase: () => {},
        onError: (message) => errors.push(message),
      })
      .close();
    await new Promise((done) => setTimeout(done, 5));
    assert.deepEqual(errors, [], name);
  }
});

test("audio is base64 encoded the same way Buffer does it", () => {
  const bytes = new Uint8Array(70000).map((_, i) => (i * 7) % 256);
  assert.equal(toBase64(bytes), Buffer.from(bytes).toString("base64"));
});

for (const [name, make] of [
  ["Deepgram", (url: string) => deepgramProvider("dg", url)],
  ["OpenAI", (url: string) => openAiProvider("oa", "gpt-4o-transcribe", url)],
] as const) {
  test(`${name}: a drop after ready goes to onDisconnect once, never onError`, async () => {
    await withServer(async (url, server, seen) => {
      let drops = 0;
      const session = make(url).start({
        ...handlersFor(seen),
        onDisconnect: () => (drops += 1),
      });
      await until(() => seen.ready === 1);
      for (const client of server.clients) client.terminate();
      await until(() => drops > 0);
      await new Promise((resolve) => setTimeout(resolve, 50));
      assert.equal(drops, 1);
      assert.deepEqual(seen.errors, []);
      session.close();
    });
  });

  test(`${name}: a failure before ready is an error even when a drop handler is set`, async () => {
    const seen: Seen = { ready: 0, errors: [], auth: "", protocol: "" };
    let drops = 0;
    make("ws://127.0.0.1:9").start({
      ...handlersFor(seen),
      onDisconnect: () => (drops += 1),
    });
    await until(() => seen.errors.length > 0);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(drops, 0);
    assert.equal(seen.errors.length, 1);
    assert.ok(!seen.errors[0].includes("dg") && !seen.errors[0].includes("oa"));
  });
}

test("OpenAI: an error message from the service is an error, not a drop to retry", async () => {
  await withServer(async (url, server, seen) => {
    let drops = 0;
    const session = openAiProvider("oa", "gpt-4o-transcribe", url).start({
      ...handlersFor(seen),
      onDisconnect: () => (drops += 1),
    });
    await until(() => seen.ready === 1);
    for (const client of server.clients)
      client.send(JSON.stringify({ type: "error", error: { message: "bad" } }));
    await until(() => seen.errors.length > 0);
    assert.equal(drops, 0);
    assert.match(seen.errors[0], /OpenAI transcription error/);
    session.close();
  });
});

test("Deepgram KeepAlive is sent while open and stops on close", async () => {
  await withServer(async (url, server, seen) => {
    const got: string[] = [];
    server.on("connection", (client) =>
      client.on("message", (data, binary) => {
        if (!binary) got.push(String(data));
      }),
    );
    const session = deepgramProvider("dg", url, { keepAliveMs: 10 }).start(
      handlersFor(seen),
    );
    await until(() => got.filter((m) => m.includes("KeepAlive")).length >= 2);
    session.close();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const count = got.length;
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(got.length, count);
    assert.deepEqual(JSON.parse(got[0] ?? "{}"), { type: "KeepAlive" });
  });
});

test("Deepgram without keepAliveMs sends no KeepAlive", async () => {
  await withServer(async (url, server, seen) => {
    const got: string[] = [];
    server.on("connection", (client) =>
      client.on("message", (data, binary) => {
        if (!binary) got.push(String(data));
      }),
    );
    const session = deepgramProvider("dg", url).start(handlersFor(seen));
    await until(() => seen.ready === 1);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(got, []);
    session.close();
  });
});

type FakeSocket = {
  handlers: SttHandlers;
  audio: number;
  closed: boolean;
};

function fakeProvider(): { provider: SttProvider; sockets: FakeSocket[] } {
  const sockets: FakeSocket[] = [];
  return {
    sockets,
    provider: {
      name: "deepgram",
      start(handlers) {
        const socket: FakeSocket = { handlers, audio: 0, closed: false };
        sockets.push(socket);
        return {
          sendAudio() {
            socket.audio += 1;
          },
          close() {
            socket.closed = true;
          },
        };
      },
    },
  };
}

function manualTimers() {
  const pending: { run(): void; ms: number; cleared: boolean }[] = [];
  return {
    pending,
    setTimer(run: () => void, ms: number) {
      const timer = { run, ms, cleared: false };
      pending.push(timer);
      return timer;
    },
    clearTimer(timer: unknown) {
      (timer as { cleared: boolean }).cleared = true;
    },
    fire() {
      const next = pending.find((t) => !t.cleared);
      assert.ok(next, "no timer waiting");
      next.cleared = true;
      next.run();
    },
  };
}

function recorder() {
  const events: string[] = [];
  const handlers: SttHandlers = {
    onReady: () => events.push("ready"),
    onPhrase: (text) => events.push(`phrase ${text}`),
    onError: (message) => events.push(`error ${message}`),
  };
  return { events, handlers };
}

test("withReconnect retries the same provider with the set delays, drops audio meanwhile, and recovers", () => {
  const fake = fakeProvider();
  const timers = manualTimers();
  const { events, handlers } = recorder();
  const session = withReconnect(fake.provider, {
    delays: [5, 10, 20],
    onReconnecting: (attempt, max) =>
      events.push(`reconnecting ${attempt}/${max}`),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  }).start(handlers);
  fake.sockets[0]?.handlers.onReady();
  session.sendAudio(new Uint8Array(2));
  assert.equal(fake.sockets[0]?.audio, 1);
  fake.sockets[0]?.handlers.onDisconnect?.();
  assert.equal(fake.sockets[0]?.closed, true);
  session.sendAudio(new Uint8Array(2));
  assert.equal(fake.sockets.length, 1);
  assert.equal(timers.pending[0]?.ms, 5);
  timers.fire();
  assert.equal(fake.sockets.length, 2);
  session.sendAudio(new Uint8Array(2));
  assert.equal(fake.sockets[1]?.audio, 0);
  // a try that fails before ready waits the next delay
  fake.sockets[1]?.handlers.onError("Deepgram connection failed.");
  assert.equal(timers.pending[1]?.ms, 10);
  timers.fire();
  fake.sockets[2]?.handlers.onReady();
  session.sendAudio(new Uint8Array(2));
  assert.equal(fake.sockets[2]?.audio, 1);
  fake.sockets[2]?.handlers.onPhrase("three two three");
  // late events from old sockets are ignored
  fake.sockets[0]?.handlers.onPhrase("old");
  fake.sockets[1]?.handlers.onReady();
  assert.deepEqual(events, [
    "ready",
    "reconnecting 1/3",
    "reconnecting 2/3",
    "ready",
    "phrase three two three",
  ]);
  // after recovery the count starts over
  fake.sockets[2]?.handlers.onDisconnect?.();
  assert.equal(events.at(-1), "reconnecting 1/3");
  session.close();
});

test("withReconnect gives up after the last delay with one fixed message that quotes nothing", () => {
  const fake = fakeProvider();
  const timers = manualTimers();
  const { events, handlers } = recorder();
  withReconnect(fake.provider, {
    delays: [1, 1],
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  }).start(handlers);
  fake.sockets[0]?.handlers.onReady();
  fake.sockets[0]?.handlers.onDisconnect?.();
  timers.fire();
  fake.sockets[1]?.handlers.onError("connection failed key=secret123");
  timers.fire();
  fake.sockets[2]?.handlers.onError("connection failed key=secret123");
  assert.equal(fake.sockets.length, 3);
  assert.deepEqual(events, ["ready", `error ${RECONNECT_FAILED_MESSAGE}`]);
  assert.ok(!RECONNECT_FAILED_MESSAGE.includes("secret"));
  assert.ok(fake.sockets.every((s) => s.closed));
});

test("withReconnect passes errors before the first ready, and errors after ready, straight through", () => {
  for (const afterReady of [false, true]) {
    const fake = fakeProvider();
    const timers = manualTimers();
    const { events, handlers } = recorder();
    withReconnect(fake.provider, {
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    }).start(handlers);
    if (afterReady) fake.sockets[0]?.handlers.onReady();
    fake.sockets[0]?.handlers.onError("OpenAI transcription error.");
    assert.equal(events.at(-1), "error OpenAI transcription error.");
    assert.equal(timers.pending.length, 0);
    assert.equal(fake.sockets.length, 1);
  }
});

test("withReconnect stops at once with the service's own message when it refuses during a reconnect", () => {
  const fake = fakeProvider();
  const timers = manualTimers();
  const { events, handlers } = recorder();
  withReconnect(fake.provider, {
    delays: [1, 1, 1],
    onReconnecting: (attempt, max) =>
      events.push(`reconnecting ${attempt}/${max}`),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  }).start(handlers);
  fake.sockets[0]?.handlers.onReady();
  fake.sockets[0]?.handlers.onDisconnect?.();
  timers.fire();
  fake.sockets[1]?.handlers.onError("OpenAI transcription error.", true);
  assert.deepEqual(events, [
    "ready",
    "reconnecting 1/3",
    "error OpenAI transcription error.",
  ]);
  assert.equal(
    timers.pending.filter((t) => !t.cleared).length,
    0,
    "no retry is waiting",
  );
  assert.equal(fake.sockets.length, 2);
  assert.ok(fake.sockets.every((s) => s.closed));
});

test("a service refusal reports itself as fatal, so withReconnect does not retry it", async () => {
  await withServer(async (url, server, seen) => {
    const fatal: (boolean | undefined)[] = [];
    const session = openAiProvider("oa", "gpt-4o-transcribe", url).start({
      ...handlersFor(seen),
      onError: (message, isFatal) => {
        seen.errors.push(message);
        fatal.push(isFatal);
      },
    });
    try {
      await until(() => seen.ready === 1);
      for (const client of server.clients)
        client.send(
          JSON.stringify({ type: "error", error: { message: "bad" } }),
        );
      await until(() => seen.errors.length > 0);
      assert.deepEqual(fatal, [true]);
    } finally {
      session.close();
    }
  });
});

test("closing during a reconnect wait cancels the retry and opens nothing", () => {
  const fake = fakeProvider();
  const timers = manualTimers();
  const { events, handlers } = recorder();
  const session = withReconnect(fake.provider, {
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  }).start(handlers);
  fake.sockets[0]?.handlers.onReady();
  fake.sockets[0]?.handlers.onDisconnect?.();
  session.close();
  assert.equal(timers.pending[0]?.cleared, true);
  timers.pending[0]?.run();
  assert.equal(fake.sockets.length, 1);
  assert.deepEqual(events, ["ready"]);
});

test("withReconnect keeps the provider name, so it never stands in for another service", () => {
  const fake = fakeProvider();
  assert.equal(withReconnect(fake.provider).name, "deepgram");
});

// why: the first upgrade is accepted and then dropped; every later upgrade is refused with this HTTP status.
async function withRefusingServer(
  status: number,
  run: (url: string, upgrades: () => number) => Promise<void>,
): Promise<void> {
  const http = createServer();
  const wss = new WebSocketServer({ noServer: true });
  let upgrades = 0;
  http.on("upgrade", (request, socket, head) => {
    upgrades += 1;
    if (upgrades > 1) {
      socket.end(
        `HTTP/1.1 ${status} Unauthorized\r\nContent-Length: 9\r\nConnection: close\r\n\r\nsecret123`,
      );
      return;
    }
    wss.handleUpgrade(request, socket, head, (client) =>
      setTimeout(() => client.terminate(), 20),
    );
  });
  http.listen(0, "127.0.0.1");
  await once(http, "listening");
  const { port } = http.address() as AddressInfo;
  try {
    await run(`ws://127.0.0.1:${port}`, () => upgrades);
  } finally {
    wss.close();
    http.closeAllConnections();
    http.close();
  }
}

for (const [name, make, note] of [
  [
    "Deepgram",
    (url: string) => deepgramProvider("dg", url),
    DEEPGRAM_KEY_REFUSED,
  ],
  [
    "OpenAI header",
    (url: string) => openAiProvider("oa", "gpt-4o-transcribe", url),
    OPENAI_KEY_REFUSED,
  ],
] as const) {
  for (const status of [401, 403]) {
    test(`${name}: a reconnect refused with HTTP ${status} stops after one try with the key note`, async () => {
      await withRefusingServer(status, async (url, upgrades) => {
        const errors: string[] = [];
        let ready = 0;
        const session = withReconnect(make(url), { delays: [1, 1, 1] }).start({
          onReady: () => (ready += 1),
          onPhrase: () => {},
          onError: (message) => errors.push(message),
        });
        try {
          await until(() => errors.length > 0);
          await new Promise((resolve) => setTimeout(resolve, 50));
          assert.equal(ready, 1);
          assert.deepEqual(errors, [note]);
          assert.equal(upgrades(), 2, "one reconnect try, no more");
          assert.ok(!errors[0].includes("secret123"));
        } finally {
          session.close();
        }
      });
    });
  }
}

test("a refused key reports itself as fatal, so withReconnect does not retry it", async () => {
  for (const make of [
    (url: string) => deepgramProvider("dg", url),
    (url: string) => openAiProvider("oa", "m", url),
  ]) {
    const http = createServer();
    http.on("upgrade", (_request, socket) =>
      socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n"),
    );
    http.listen(0, "127.0.0.1");
    await once(http, "listening");
    const { port } = http.address() as AddressInfo;
    const fatal: (boolean | undefined)[] = [];
    const session = make(`ws://127.0.0.1:${port}`).start({
      onReady: () => {},
      onPhrase: () => {},
      onError: (_message, isFatal) => fatal.push(isFatal),
    });
    try {
      await until(() => fatal.length > 0);
      assert.deepEqual(fatal, [true]);
    } finally {
      session.close();
      http.close();
    }
  }
});

test("OpenAI: a failed transcription ends the session with a fixed note, and later phrases never come out", async () => {
  await withServer(async (url, server, seen) => {
    const phrases: string[] = [];
    let fatal: boolean | undefined;
    const session = openAiProvider("oa", "gpt-4o-transcribe", url).start({
      ...handlersFor(seen),
      onPhrase: (text) => phrases.push(text),
      onError: (message, isFatal) => {
        seen.errors.push(message);
        fatal = isFatal;
      },
    });
    await until(() => seen.ready === 1);
    for (const client of server.clients) {
      for (const id of ["a", "b", "c"])
        client.send(JSON.stringify(committed(id)));
      client.send(JSON.stringify(completed("a", "three two three")));
      client.send(JSON.stringify(completed("c", "four four four")));
      client.send(
        JSON.stringify({
          type: "conversation.item.input_audio_transcription.failed",
          item_id: "b",
        }),
      );
    }
    await until(() => seen.errors.length > 0);
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.deepEqual(phrases, ["three two three"]);
    assert.deepEqual(seen.errors, [TRANSCRIPTION_FAILED_MESSAGE]);
    assert.equal(fatal, true);
    session.close();
  });
});

test("OpenAI: on a failed transcription the provider closes its own socket and reads no later message", () => {
  const listeners = new Map<string, ((event: { data?: unknown }) => void)[]>();
  let closes = 0;
  const fire = (type: string, data?: object): void => {
    for (const listener of listeners.get(type) ?? [])
      listener({ data: data && JSON.stringify(data) });
  };
  const phrases: string[] = [];
  const errors: string[] = [];
  openAiProvider("oa", "m", "ws://unused", 300, () => ({
    readyState: 1,
    send() {},
    close() {
      closes += 1;
    },
    addEventListener(
      type: string,
      listener: (event: { data?: unknown }) => void,
    ) {
      listeners.set(type, [...(listeners.get(type) ?? []), listener]);
    },
  })).start({
    onReady: () => {},
    onPhrase: (text) => phrases.push(text),
    onError: (message) => errors.push(message),
  });
  fire("open");
  fire("message", committed("a"));
  fire("message", {
    type: "conversation.item.input_audio_transcription.failed",
    item_id: "a",
  });
  assert.equal(closes, 1);
  assert.deepEqual(errors, [TRANSCRIPTION_FAILED_MESSAGE]);
  fire("message", { type: "error" });
  fire("close");
  fire("message", committed("b"));
  fire("message", completed("b", "four"));
  assert.deepEqual(phrases, []);
  assert.deepEqual(errors, [TRANSCRIPTION_FAILED_MESSAGE]);
});

type ManualSocket = {
  readyState: number;
  sent: unknown[];
  fire(type: string, data?: string): void;
};

function manualConnect(): {
  connect: (url: string, key: string) => never;
  sockets: ManualSocket[];
} {
  const sockets: ManualSocket[] = [];
  return {
    sockets,
    connect: () => {
      const listeners = new Map<
        string,
        ((event: { data?: unknown }) => void)[]
      >();
      const socket = {
        readyState: 1,
        sent: [] as unknown[],
        send(data: unknown) {
          socket.sent.push(data);
        },
        close() {},
        addEventListener(
          type: string,
          listener: (event: { data?: unknown }) => void,
        ) {
          listeners.set(type, [...(listeners.get(type) ?? []), listener]);
        },
        fire(type: string, data?: string) {
          for (const listener of listeners.get(type) ?? []) listener({ data });
        },
      };
      sockets.push(socket);
      return socket as never;
    },
  };
}

test("open and message events that arrive after close are ignored by both providers", () => {
  for (const name of ["deepgram", "openai"] as const) {
    const fake = manualConnect();
    const events: string[] = [];
    const provider =
      name === "deepgram"
        ? deepgramProvider("dg", "ws://x", {
            connect: fake.connect,
            keepAliveMs: 1,
          })
        : openAiProvider("oa", "m", "ws://x", 300, fake.connect);
    const session = provider.start({
      onReady: () => events.push("ready"),
      onPhrase: (text) => events.push(`phrase ${text}`),
      onError: (message) => events.push(`error ${message}`),
    });
    session.close();
    const socket = fake.sockets[0];
    assert.ok(socket);
    const sentAtClose = socket.sent.length;
    socket.fire("open");
    socket.fire(
      "message",
      JSON.stringify(result("three two three", true, true)),
    );
    socket.fire("message", JSON.stringify(committed("a")));
    socket.fire("message", JSON.stringify(completed("a", "three two three")));
    socket.fire("message", JSON.stringify({ type: "error" }));
    assert.deepEqual(events, [], name);
    assert.equal(socket.sent.length, sentAtClose, name);
  }
});

test("browser OpenAI: a reconnect the server refuses looks like a plain drop, so it retries a bounded number of times, sends no audio meanwhile, and ends with the internet-and-key note", async () => {
  await withRefusingServer(401, async (url, upgrades) => {
    const appends: number[] = [];
    let tries = 0;
    let session: { sendAudio(pcm16: Uint8Array): void; close(): void } | null =
      null;
    const counting = (target: string, key: string) => {
      tries += 1;
      const socket = browserConnect(target, key);
      const send = socket.send.bind(socket);
      socket.send = (data: string | Uint8Array) => {
        if (
          typeof data === "string" &&
          data.includes("input_audio_buffer.append")
        )
          appends.push(1);
        send(data);
      };
      return socket;
    };
    const errors: string[] = [];
    let ready = 0;
    session = withReconnect(openAiProvider("oa", "m", url, 300, counting), {
      delays: [1, 1, 1],
      onReconnecting: () => session?.sendAudio(new Uint8Array(4)),
    }).start({
      onReady: () => (ready += 1),
      onPhrase: () => {},
      onError: (message) => errors.push(message),
    });
    try {
      await until(() => errors.length > 0);
      await new Promise((resolve) => setTimeout(resolve, 50));
      assert.equal(ready, 1);
      assert.deepEqual(errors, [RECONNECT_FAILED_MESSAGE]);
      assert.match(
        RECONNECT_FAILED_MESSAGE,
        /internet connection and the API key/,
      );
      // why: the browser socket's own HTTP client may resend a refused upgrade, so count PerioKey's tries, not upgrades.
      assert.equal(tries, 4, "first open plus three refused tries");
      assert.ok(upgrades() >= 4);
      assert.deepEqual(appends, []);
      assert.ok(!errors[0].includes("secret123"));
    } finally {
      session.close();
    }
  });
});
