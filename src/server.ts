import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket, WebSocketServer } from "ws";
import { loadProfiles } from "./load-profiles.ts";
import { createOsInjector, isolatedDesktopWarning } from "./injector.ts";
import { missingKeyNote, readConfig, type Config } from "./config.ts";
import {
  createEngine,
  providerFor,
  type Engine,
  type EngineDeps,
  type EngineMessage,
} from "./engine.ts";
import type { Profile } from "./keymap.ts";
import { pageModule } from "./page-modules.ts";

const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
};

export type LocalServerOptions = {
  config: Config;
  profiles: Map<string, Profile>;
  root: string;
  makeInjector: EngineDeps["makeInjector"];
  // why: tests pass fake speech and filter services; the app uses the real ones.
  engine?: Partial<Omit<EngineDeps, "config" | "profiles" | "emit">>;
};

export type LocalServer = {
  server: Server;
  engine: Engine;
  // why: tests reach the server-side tab sockets to raise a real socket error.
  sockets: WebSocketServer;
  listen(port: number): Promise<number>;
  close(): Promise<void>;
};

// why: a closing or broken socket is skipped, never written to.
function send(client: WebSocket, text: string): void {
  if (client.readyState === WebSocket.OPEN) client.send(text);
}

// why: builds the server without listening, so tests can start it on a spare port.
export function createLocalServer(options: LocalServerOptions): LocalServer {
  const { config, profiles, root } = options;
  const clients = new Set<WebSocket>();
  // why: only the tab that pressed Start sends mic audio; other open tabs never add their audio (INV-3).
  let captureOwner: WebSocket | null = null;

  function emit(message: EngineMessage): void {
    if (message.type === "state" && message.listening !== true)
      captureOwner = null;
    if (message.type !== "state") {
      const text = JSON.stringify(message);
      for (const client of clients) send(client, text);
      return;
    }
    for (const client of clients)
      send(
        client,
        JSON.stringify({
          ...message,
          captureOwner: captureOwner === null || captureOwner === client,
        }),
      );
  }

  const engine = createEngine({
    ...options.engine,
    config,
    profiles,
    emit,
    makeInjector: options.makeInjector,
  });

  const server = createServer((request, response) => {
    const path = request.url === "/" ? "/index.html" : (request.url ?? "");
    const type = contentTypes[extname(path)];
    if (!type || !/^\/[a-z-]+\.[a-z]+$/.test(path)) {
      response.writeHead(404).end();
      return;
    }
    const shared = pageModule(path);
    if (shared !== null) {
      response.writeHead(200, { "content-type": type }).end(shared);
      return;
    }
    readFile(join(root, "public", path))
      .then((body) =>
        response.writeHead(200, { "content-type": type }).end(body),
      )
      .catch(() => response.writeHead(404).end());
  });

  const sockets = new WebSocketServer({
    server,
    path: "/ws",
    verifyClient: ({ origin }: { origin: string }) => {
      const port = (server.address() as AddressInfo | null)?.port;
      return (
        origin === `http://127.0.0.1:${port}` ||
        origin === `http://localhost:${port}`
      );
    },
  });

  sockets.on("connection", (client) => {
    clients.add(client);
    // why: a broken socket must not crash the server; it is dropped like a closed one.
    client.on("error", () => client.terminate());
    client.on("close", () => {
      clients.delete(client);
      if (client !== captureOwner) return;
      captureOwner = null;
      // why: the tab holding the mic is gone, so listening stops; another tab must press Start itself.
      if (engine.isListening()) engine.handle({ type: "captureLost" });
    });
    client.on("message", (data, isBinary) => {
      if (isBinary) {
        if (!engine.isListening() || !Buffer.isBuffer(data)) return;
        // why: a global hotkey starts listening with no tab; the first tab to send audio then holds the mic.
        if (captureOwner === null) {
          captureOwner = client;
          engine.broadcastState();
        }
        if (client === captureOwner) engine.sendAudio(data);
        return;
      }
      let message: unknown;
      try {
        message = JSON.parse(String(data));
      } catch {
        return;
      }
      const type = (message as { type?: unknown } | null)?.type;
      // why: only the tab holding the mic may pause it for a blocked mic; another tab's mic error says nothing about the charting tab.
      if (
        type === "micBlocked" &&
        captureOwner !== null &&
        client !== captureOwner
      )
        return;
      const wasListening = engine.isListening();
      const mayStart =
        !wasListening && (type === "toggle" || type === "hotkeyPress");
      // why: set before Start so the very first listening state already names this tab; other tabs never see captureOwner true and open their mic.
      if (mayStart) captureOwner = client;
      engine.handle(message);
      if (mayStart && !engine.isListening()) captureOwner = null;
    });
    engine.broadcastState();
  });

  return {
    server,
    engine,
    sockets,
    listen: (port) =>
      new Promise((done, fail) => {
        server.once("error", fail);
        server.listen(port, "127.0.0.1", () => {
          server.off("error", fail);
          done((server.address() as AddressInfo).port);
        });
      }),
    close: () =>
      new Promise((done) => {
        engine.close();
        for (const client of clients) client.terminate();
        sockets.close();
        server.closeAllConnections();
        server.close(() => done());
      }),
  };
}

function main(): void {
  try {
    process.loadEnvFile();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const config = readConfig(process.env);
  const root = fileURLToPath(new URL("..", import.meta.url));
  const profiles = loadProfiles(join(root, "profiles"));
  if (!profiles.has(config.profile)) {
    throw new Error(
      `PMS_PROFILE "${config.profile}" not found. Choose one of: ${[...profiles.keys()].join(", ")}`,
    );
  }
  // why: a chosen service with no key stays off; it never falls back to the other service.
  const configNote = missingKeyNote(config);
  if (configNote) console.log(`[config] ${configNote}`);
  const local: LocalServer = createLocalServer({
    config,
    profiles,
    root,
    makeInjector: () =>
      createOsInjector(process.platform, (desktop) => {
        console.log(
          `[live] helper started (desktop: ${desktop}, hotkey: ${config.hotkey})`,
        );
        const warning = isolatedDesktopWarning(desktop);
        if (!warning) return;
        console.warn(`[live] WARNING: ${warning.replace(/^R/, "r")}`);
        local.engine.setDesktopWarning(warning);
      }),
  });
  void local.listen(config.port).then(() => {
    console.log(`PerioKey is running: open http://localhost:${config.port}`);
    console.log(
      `Mode ${config.mode}, profile ${config.profile}, speech ${providerFor(config)?.name ?? "none (practice by typing)"}`,
    );
  });
}

// why: importing this file (as tests do) builds nothing; only `node src/server.ts` starts the app.
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main();
