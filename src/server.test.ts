import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { request } from "node:http";
import { fileURLToPath } from "node:url";
import { WebSocket } from "ws";
import { readConfig } from "./config.ts";
import { CAPTURE_LOST_NOTE } from "./engine.ts";
import type { Injector } from "./focus.ts";
import type { Keystroke, Profile } from "./keymap.ts";
import { loadProfiles } from "./load-profiles.ts";
import {
  createLocalServer,
  type LocalServer,
  type LocalServerOptions,
} from "./server.ts";
import type { OpenAiConnect } from "./stt.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const shipped = loadProfiles(
  fileURLToPath(new URL("../profiles", import.meta.url)),
);

type Listener = (event: { data?: unknown }) => void;

// why: a fake speech service that records every audio chunk and can "hear" a phrase.
function fakeSpeech(): {
  connect: OpenAiConnect;
  appends: number;
  say(text: string): void;
} {
  const listeners = new Map<string, Listener[]>();
  let item = 0;
  const fire = (type: string, data?: string): void => {
    for (const listener of listeners.get(type) ?? []) listener({ data });
  };
  const speech = {
    appends: 0,
    connect: (() => {
      setTimeout(() => fire("open"), 0);
      return {
        readyState: 1,
        send(data: unknown) {
          if (String(data).includes("input_audio_buffer.append"))
            speech.appends += 1;
        },
        close() {},
        addEventListener(type: string, listener: Listener) {
          listeners.set(type, [...(listeners.get(type) ?? []), listener]);
        },
      };
    }) as OpenAiConnect,
    say(text: string) {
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
  return speech;
}

async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !check(); i += 1)
    await new Promise((resolve) => setTimeout(resolve, 5));
  assert.ok(check(), "condition never became true");
}

async function withServer(
  options: Partial<LocalServerOptions>,
  run: (port: number, local: LocalServer) => Promise<void>,
): Promise<void> {
  const local = createLocalServer({
    config: readConfig({ OPENAI_API_KEY: "k" }),
    profiles: shipped,
    root,
    makeInjector: () => null,
    ...options,
  });
  const port = await local.listen(0);
  try {
    await run(port, local);
  } finally {
    await local.close();
  }
}

type Client = { socket: WebSocket; messages: Record<string, unknown>[] };

async function connect(
  port: number,
  origin = `http://localhost:${port}`,
): Promise<Client> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin });
  const messages: Record<string, unknown>[] = [];
  socket.on("message", (data, isBinary) => {
    if (!isBinary)
      messages.push(JSON.parse(String(data)) as Record<string, unknown>);
  });
  await once(socket, "open");
  return { socket, messages };
}

const lastState = (client: Client): Record<string, unknown> | undefined =>
  client.messages.filter((m) => m.type === "state").at(-1);

function refused(
  port: number,
  origin: string | undefined,
  path = "/ws",
): Promise<boolean> {
  return new Promise((done) => {
    const socket = new WebSocket(
      `ws://127.0.0.1:${port}${path}`,
      origin === undefined ? {} : { origin },
    );
    socket.on("open", () => {
      socket.close();
      done(false);
    });
    socket.on("error", () => done(true));
  });
}

function status(port: number, path: string): Promise<number> {
  return new Promise((done, fail) => {
    const req = request({ host: "127.0.0.1", port, path }, (response) => {
      response.resume();
      done(response.statusCode ?? 0);
    });
    req.on("error", fail);
    req.end();
  });
}

test("the server listens on 127.0.0.1 only", async () => {
  const local = createLocalServer({
    config: readConfig({}),
    profiles: shipped,
    root,
    makeInjector: () => null,
  });
  try {
    await local.listen(0);
    const address = local.server.address();
    assert.ok(address && typeof address === "object");
    assert.equal(address.address, "127.0.0.1");
  } finally {
    await local.close();
  }
});

test("/ws accepts only this page's own origin on the same port and the /ws path", async () => {
  await withServer({}, async (port) => {
    for (const origin of [
      `http://localhost:${port}`,
      `http://127.0.0.1:${port}`,
    ]) {
      const client = await connect(port, origin);
      client.socket.close();
    }
    assert.equal(await refused(port, undefined), true, "missing origin");
    assert.equal(
      await refused(port, "http://evil.example"),
      true,
      "foreign origin",
    );
    assert.equal(
      await refused(port, `http://localhost:${port + 1}`),
      true,
      "wrong port",
    );
    assert.equal(
      await refused(port, `https://localhost:${port}`),
      true,
      "wrong scheme",
    );
    assert.equal(await refused(port, "null"), true, "null origin");
    assert.equal(
      await refused(port, `http://localhost:${port}`, "/other"),
      true,
      "wrong path",
    );
  });
});

test("only allowlisted page files are served; secrets and traversal paths get 404", async () => {
  await withServer({}, async (port) => {
    assert.equal(await status(port, "/"), 200);
    assert.equal(await status(port, "/app.js"), 200);
    assert.equal(await status(port, "/chart.js"), 200);
    for (const path of [
      "/.env",
      "/../.env",
      "/%2e%2e/.env",
      "/..%2f.env",
      "/package.json",
      "/src/server.ts",
      "/profiles/generic.json",
      "/public/../.env",
      "//etc/passwd.js",
    ])
      assert.equal(await status(port, path), 404, path);
  });
});

test("only the tab that pressed Start sends audio, and closing that tab stops listening", async () => {
  const speech = fakeSpeech();
  await withServer(
    { engine: { openAiConnect: speech.connect } },
    async (port) => {
      const owner = await connect(port);
      const other = await connect(port);
      owner.socket.send(JSON.stringify({ type: "toggle" }));
      await until(() => lastState(other)?.listening === true);
      await until(
        () =>
          lastState(owner)?.captureOwner === true &&
          lastState(other)?.captureOwner === false,
      );
      other.socket.send(new Uint8Array(8));
      await new Promise((resolve) => setTimeout(resolve, 30));
      assert.equal(speech.appends, 0, "another tab's audio is dropped");
      owner.socket.send(new Uint8Array(8));
      await until(() => speech.appends === 1);
      owner.socket.close();
      await until(() => lastState(other)?.listening === false);
      assert.equal(lastState(other)?.note, CAPTURE_LOST_NOTE);
      // a new tab must press Start itself; its audio is not forwarded meanwhile
      other.socket.send(new Uint8Array(8));
      await new Promise((resolve) => setTimeout(resolve, 30));
      assert.equal(speech.appends, 1);
      other.socket.close();
    },
  );
});

test("a socket error or a closed tab never crashes the server", async () => {
  await withServer({}, async (port, local) => {
    const client = await connect(port);
    const second = await connect(port);
    const [broken] = local.sockets.clients;
    assert.ok(broken);
    // why: a real "error" event on the server-side socket; with no handler it throws and fails this test.
    broken.emit("error", new Error("socket broke"));
    await once(client.socket, "close");
    second.messages.length = 0;
    second.socket.send(JSON.stringify({ type: "hello" }));
    await until(() => lastState(second) !== undefined);
    const third = await connect(port);
    third.socket.terminate();
    second.messages.length = 0;
    second.socket.send(JSON.stringify({ type: "hello" }));
    await until(() => lastState(second) !== undefined);
    second.socket.close();
  });
});

test("the very first listening state other tabs get already says they do not hold capture", async () => {
  const speech = fakeSpeech();
  await withServer(
    { engine: { openAiConnect: speech.connect } },
    async (port) => {
      const owner = await connect(port);
      const other = await connect(port);
      owner.socket.send(JSON.stringify({ type: "toggle" }));
      await until(() => lastState(other)?.listening === true);
      const listening = other.messages.filter(
        (m) => m.type === "state" && m.listening === true,
      );
      assert.ok(listening.length > 0);
      for (const message of listening)
        assert.equal(message.captureOwner, false);
      const ownerListening = owner.messages.filter(
        (m) => m.type === "state" && m.listening === true,
      );
      for (const message of ownerListening)
        assert.equal(message.captureOwner, true);
      owner.socket.close();
      other.socket.close();
    },
  );
});

test("a mic error from a tab that does not hold capture never pauses the charting tab", async () => {
  const speech = fakeSpeech();
  await withServer(
    { engine: { openAiConnect: speech.connect } },
    async (port) => {
      const owner = await connect(port);
      const other = await connect(port);
      owner.socket.send(JSON.stringify({ type: "toggle" }));
      await until(() => lastState(owner)?.listening === true);
      other.socket.send(JSON.stringify({ type: "micBlocked" }));
      await new Promise((resolve) => setTimeout(resolve, 30));
      assert.equal(lastState(owner)?.listening, true);
      owner.socket.send(new Uint8Array(8));
      await until(() => speech.appends === 1);
      owner.socket.send(JSON.stringify({ type: "micBlocked" }));
      await until(() => lastState(owner)?.listening === false);
      owner.socket.close();
      other.socket.close();
    },
  );
});

// why: Live mode must log no words, readings, keys, or window titles to the console (INV-3).
test("a Live run through the server logs no transcripts, readings, API keys, or patient window titles", async () => {
  const speech = fakeSpeech();
  const typed: Keystroke[][] = [];
  const injector: Injector = {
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
  const title = "Perio Exam - DOE, JANE 1957";
  const profiles = new Map<string, Profile>(
    [...shipped].map(([name, profile]) => [
      name,
      {
        ...profile,
        program_match: "Eaglesoft.exe",
        // why: Live only trusts a TARGET_WINDOW the profile's checked window name matches.
        window_match: title,
        verified: {
          ...profile.verified,
          window_match: true,
          program_match: true,
        },
      },
    ]),
  );
  const logged: string[] = [];
  const originals = {
    log: console.log,
    warn: console.warn,
    error: console.error,
  };
  for (const name of ["log", "warn", "error"] as const)
    console[name] = (...args: unknown[]) =>
      logged.push(args.map(String).join(" "));
  try {
    await withServer(
      {
        config: readConfig({
          OPENAI_API_KEY: "key-marker-KEYMARK",
          PERIOKEY_MODE: "live",
          PERIOKEY_BAA_ACK: "openai",
          TARGET_WINDOW: title,
          AI_FILTER: "on",
        }),
        profiles,
        makeInjector: () => injector,
        engine: {
          openAiConnect: speech.connect,
          filter: async () => ({ status: "ignore", reason: "conversation" }),
        },
      },
      async (port) => {
        const page = await connect(port);
        page.socket.send(JSON.stringify({ type: "toggle" }));
        await until(
          () =>
            lastState(page)?.listening === true &&
            lastState(page)?.connecting === false,
        );
        for (const text of [
          "three two three",
          "Jane Doe has sixteen",
          "302",
          "actually make that four",
        ])
          speech.say(text);
        await until(() => typed.length === 1);
        await new Promise((resolve) => setTimeout(resolve, 30));
        const wire = JSON.stringify(page.messages);
        for (const secret of [
          "DOE",
          "JANE",
          "1957",
          "KEYMARK",
          "three two",
          "302",
          "sixteen",
        ])
          assert.ok(!wire.includes(secret), `page got ${secret}`);
        page.socket.close();
      },
    );
  } finally {
    Object.assign(console, originals);
  }
  const text = logged.join("\n");
  for (const secret of [
    "DOE",
    "JANE",
    "1957",
    "KEYMARK",
    "three two",
    "302",
    "sixteen",
    "Jane",
  ])
    assert.ok(!text.includes(secret), `console got ${secret}`);
});
