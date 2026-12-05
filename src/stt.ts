import WsSocket from "ws";

export const SAMPLE_RATE = 24000;

export const KEYTERMS = [
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "bleeding",
  "back",
  "undo",
  "skip",
  "pause",
];

export type PhraseTiming = {
  speechMs?: number;
  gapMs?: number;
  latencyMs?: number;
};
// why: failed marks a phrase the service could not transcribe; it stops the session so later phrases never type over a gap (INV-1).
export type TimedPhrase = {
  text: string;
  timing?: PhraseTiming;
  failed?: boolean;
};

export const TRANSCRIPTION_FAILED_MESSAGE =
  "Paused: one phrase could not be heard. Check the chart, then press Start and say it again.";
const PREFIX_PADDING_MS = 300;

export type SttHandlers = {
  onReady(): void;
  onPhrase(text: string, timing?: PhraseTiming): void;
  // why: fatal is true when the service itself refused (bad key, model, or request), so a retry would only repeat it.
  onError(message: string, fatal?: boolean): void;
  // why: set only by withReconnect; a drop after the socket was ready can be retried, while a key or protocol error cannot.
  onDisconnect?(): void;
};

export const CLOSED_MESSAGE =
  "Speech connection closed. Press F9 to reconnect.";
export type SttSession = { sendAudio(pcm16: Uint8Array): void; close(): void };

// why: a bad key makes WebSocket throw an error quoting the key, so only a fixed message is sent, and close() cancels it like a live session.
function openSafely<T>(
  open: () => T,
  handlers: SttHandlers,
  message: string,
): { socket: T } | { dead: SttSession } {
  try {
    return { socket: open() };
  } catch {
    const timer = setTimeout(() => handlers.onError(message), 0);
    return { dead: { sendAudio() {}, close: () => clearTimeout(timer) } };
  }
}
export type SttProvider = {
  name: "deepgram" | "openai";
  start(handlers: SttHandlers): SttSession;
};

export function deepgramUrl(): string {
  const params = new URLSearchParams({
    model: "nova-3",
    language: "en-US",
    encoding: "linear16",
    sample_rate: String(SAMPLE_RATE),
    channels: "1",
    smart_format: "false",
    numerals: "false",
    punctuate: "false",
    interim_results: "true",
    endpointing: "300",
    mip_opt_out: "true",
  });
  for (const term of KEYTERMS) params.append("keyterm", term);
  return `wss://api.deepgram.com/v1/listen?${params.toString()}`;
}

type DeepgramMessage = {
  type?: string;
  is_final?: boolean;
  speech_final?: boolean;
  channel?: { alternatives?: { transcript?: string }[] };
};

export function createDeepgramCollector(): {
  handle(message: DeepgramMessage): string | null;
} {
  let parts: string[] = [];
  return {
    handle(message) {
      if (message.type !== "Results") return null;
      const text = message.channel?.alternatives?.[0]?.transcript?.trim() ?? "";
      if (message.is_final && text) parts.push(text);
      if (!message.speech_final) return null;
      const phrase = parts.join(" ");
      parts = [];
      return phrase || null;
    },
  };
}

function parseJson(data: unknown): Record<string, unknown> | null {
  if (typeof data !== "string") return null;
  try {
    return JSON.parse(String(data)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

// why: one socket can fire error then close; only the first report counts, and a drop after ready goes to onDisconnect when the caller can retry.
function createLossReporter(handlers: SttHandlers): {
  ready(): void;
  lost(message: string): void;
  fail(message: string): void;
} {
  let isReady = false;
  let reported = false;
  return {
    ready() {
      isReady = true;
    },
    lost(message) {
      if (reported) return;
      reported = true;
      if (isReady && handlers.onDisconnect) handlers.onDisconnect();
      else handlers.onError(message);
    },
    fail(message) {
      if (reported) return;
      reported = true;
      handlers.onError(message, true);
    },
  };
}

// why: a ws handshake refused with 401 or 403 reports only this fixed text; the body and key are never read.
function refusedKey(event: SocketEvent): boolean {
  const text =
    typeof event.message === "string"
      ? event.message
      : event.error instanceof Error
        ? event.error.message
        : "";
  return /^Unexpected server response: 40[13]$/.test(text);
}

export const DEEPGRAM_KEY_REFUSED =
  "Deepgram refused the key. Check DEEPGRAM_API_KEY.";
export const OPENAI_KEY_REFUSED =
  "OpenAI refused the key. Check OPENAI_API_KEY.";

type SocketEvent = { data?: unknown; message?: unknown; error?: unknown };
type SocketLike = {
  readyState: number;
  send(data: string | Uint8Array): void;
  close(): void;
  addEventListener(type: string, listener: (event: SocketEvent) => void): void;
};
export type SttConnect = (url: string, apiKey: string) => SocketLike;
export type OpenAiConnect = SttConnect;

// why: the Node ws socket shows the handshake's HTTP status, so a refused key is told apart from a drop.
export const deepgramHeaderConnect: SttConnect = (url, apiKey) =>
  new WsSocket(url, ["token", apiKey]) as unknown as SocketLike;

export const deepgramBrowserConnect: SttConnect = (url, apiKey) =>
  new WebSocket(url, ["token", apiKey]) as unknown as SocketLike;

const OPEN = 1;

export type DeepgramOptions = { keepAliveMs?: number; connect?: SttConnect };

export function deepgramProvider(
  apiKey: string,
  url = deepgramUrl(),
  options: DeepgramOptions = {},
): SttProvider {
  return {
    name: "deepgram",
    start(handlers) {
      const opened = openSafely(
        () => (options.connect ?? deepgramHeaderConnect)(url, apiKey),
        handlers,
        "The Deepgram key has characters a key cannot have. Paste it again.",
      );
      if ("dead" in opened) return opened.dead;
      const socket = opened.socket;
      const collector = createDeepgramCollector();
      const loss = createLossReporter(handlers);
      let closing = false;
      let keepAlive: ReturnType<typeof setInterval> | undefined;
      socket.addEventListener("open", () => {
        if (closing) return;
        loss.ready();
        // why: Deepgram closes a stream after about 10 seconds with no audio; KeepAlive holds it open through quiet stretches.
        if (options.keepAliveMs && options.keepAliveMs > 0)
          keepAlive = setInterval(() => {
            if (socket.readyState === OPEN)
              socket.send(JSON.stringify({ type: "KeepAlive" }));
          }, options.keepAliveMs);
        handlers.onReady();
      });
      socket.addEventListener("close", () => {
        clearInterval(keepAlive);
        if (!closing) loss.lost(CLOSED_MESSAGE);
      });
      socket.addEventListener("message", (event) => {
        if (closing) return;
        const message = parseJson(event.data);
        if (!message) return;
        const phrase = collector.handle(message as DeepgramMessage);
        if (phrase) handlers.onPhrase(phrase);
      });
      socket.addEventListener("error", (event) => {
        if (closing) return;
        if (refusedKey(event)) loss.fail(DEEPGRAM_KEY_REFUSED);
        else loss.lost("Deepgram connection failed. Check DEEPGRAM_API_KEY.");
      });
      return {
        sendAudio(pcm16) {
          if (socket.readyState === OPEN) socket.send(new Uint8Array(pcm16));
        },
        close() {
          closing = true;
          clearInterval(keepAlive);
          if (socket.readyState === OPEN)
            socket.send(JSON.stringify({ type: "CloseStream" }));
          socket.close();
        },
      };
    },
  };
}

export function openAiSessionUpdate(
  model: string,
  silenceMs = 300,
): Record<string, unknown> {
  return {
    type: "session.update",
    session: {
      type: "transcription",
      audio: {
        input: {
          format: { type: "audio/pcm", rate: SAMPLE_RATE },
          noise_reduction: { type: "near_field" },
          transcription: {
            model,
            language: "en",
            // why: example numbers in the prompt made the model invent "10" and "12" in pauses.
            prompt:
              "Dental periodontal pocket depth charting. Transcribe accurately; write spoken depth measurements as separate space-delimited digits.",
          },
          turn_detection: {
            type: "server_vad",
            silence_duration_ms: silenceMs,
            prefix_padding_ms: PREFIX_PADDING_MS,
            threshold: 0.5,
          },
        },
      },
    },
  };
}

type OpenAiMessage = {
  type?: unknown;
  item_id?: unknown;
  transcript?: unknown;
  audio_start_ms?: unknown;
  audio_end_ms?: unknown;
};

// why: OpenAI's VAD times include prefix padding and the silence wait; remove them to get real speech and pause lengths.
export function createOpenAiCollector(
  silenceMs = 300,
  now = Date.now,
): { handle(message: OpenAiMessage): TimedPhrase[] } {
  const order: string[] = [];
  const done = new Map<string, string>();
  const timing = new Map<string, PhraseTiming>();
  const starts = new Map<string, number>();
  const stoppedAt = new Map<string, number>();
  let lastEnd: number | undefined;
  // why: after a lost phrase, nothing later may come out, or depths would land on the wrong sites.
  let halted = false;
  return {
    handle(message) {
      if (halted) return [];
      const id = typeof message.item_id === "string" ? message.item_id : "";
      if (!id) return [];
      const start = message.audio_start_ms;
      const end = message.audio_end_ms;
      if (
        message.type === "input_audio_buffer.speech_started" &&
        typeof start === "number"
      ) {
        starts.set(id, start);
        timing.set(id, {
          gapMs:
            lastEnd === undefined
              ? undefined
              : Math.max(0, start - lastEnd + PREFIX_PADDING_MS + silenceMs),
        });
        return [];
      }
      if (
        message.type === "input_audio_buffer.speech_stopped" &&
        typeof end === "number"
      ) {
        const began = starts.get(id);
        const t = timing.get(id);
        if (t && began !== undefined)
          t.speechMs = Math.max(0, end - began - PREFIX_PADDING_MS - silenceMs);
        lastEnd = end;
        stoppedAt.set(id, now());
        return [];
      }
      if (message.type === "input_audio_buffer.committed") order.push(id);
      else if (
        message.type === "conversation.item.input_audio_transcription.completed"
      ) {
        const text =
          typeof message.transcript === "string"
            ? message.transcript.trim()
            : "";
        done.set(id, text);
      } else if (
        message.type === "conversation.item.input_audio_transcription.failed"
      ) {
        // why: report the loss now, not after earlier phrases that may never arrive; every waiting phrase is dropped.
        halted = true;
        const t = timing.get(id) ?? {};
        order.length = 0;
        done.clear();
        timing.clear();
        starts.clear();
        stoppedAt.clear();
        return [{ text: "", timing: t, failed: true }];
      } else return [];
      const phrases: TimedPhrase[] = [];
      while (order[0] !== undefined && done.has(order[0])) {
        const next = order.shift() ?? "";
        const text = done.get(next) ?? "";
        const t = timing.get(next) ?? {};
        const stopped = stoppedAt.get(next);
        if (stopped !== undefined) t.latencyMs = now() - stopped;
        done.delete(next);
        timing.delete(next);
        starts.delete(next);
        stoppedAt.delete(next);
        if (text) phrases.push({ text, timing: t });
      }
      return phrases;
    },
  };
}

export const headerConnect: OpenAiConnect = (url, apiKey) =>
  new WsSocket(url, {
    headers: { Authorization: `Bearer ${apiKey}` },
  }) as unknown as SocketLike;

// why: a browser WebSocket cannot send headers; OpenAI reads the key from this subprotocol instead.
export const browserConnect: OpenAiConnect = (url, apiKey) =>
  new WebSocket(url, [
    "realtime",
    `openai-insecure-api-key.${apiKey}`,
  ]) as unknown as SocketLike;

export function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

export function openAiProvider(
  apiKey: string,
  model: string,
  url = "wss://api.openai.com/v1/realtime?intent=transcription",
  silenceMs = 300,
  connect: OpenAiConnect = headerConnect,
): SttProvider {
  return {
    name: "openai",
    start(handlers) {
      const opened = openSafely(
        () => connect(url, apiKey),
        handlers,
        "The OpenAI key has characters a key cannot have. Paste it again.",
      );
      if ("dead" in opened) return opened.dead;
      const socket = opened.socket;
      const collector = createOpenAiCollector(silenceMs);
      const loss = createLossReporter(handlers);
      let closing = false;
      socket.addEventListener("open", () => {
        if (closing) return;
        socket.send(JSON.stringify(openAiSessionUpdate(model, silenceMs)));
        loss.ready();
        handlers.onReady();
      });
      socket.addEventListener("message", (event) => {
        if (closing) return;
        const message = parseJson(event.data);
        if (!message) return;
        // why: an error message means a bad key, model, or request; retrying would only repeat it.
        if (message.type === "error") {
          loss.fail(
            "OpenAI transcription error. Check OPENAI_API_KEY and OPENAI_STT_MODEL.",
          );
          return;
        }
        for (const phrase of collector.handle(message)) {
          // why: a phrase lost in the middle means later ones would land on the wrong sites, so the session ends here.
          if (phrase.failed) {
            // why: stop reading and close now, so no later message or audio goes through this socket.
            closing = true;
            socket.close();
            return loss.fail(TRANSCRIPTION_FAILED_MESSAGE);
          }
          handlers.onPhrase(phrase.text, phrase.timing);
        }
      });
      socket.addEventListener("error", (event) => {
        if (closing) return;
        if (refusedKey(event)) loss.fail(OPENAI_KEY_REFUSED);
        else loss.lost("OpenAI connection failed. Check OPENAI_API_KEY.");
      });
      socket.addEventListener("close", () => {
        if (!closing) loss.lost(CLOSED_MESSAGE);
      });
      return {
        sendAudio(pcm16) {
          if (socket.readyState !== OPEN) return;
          socket.send(
            JSON.stringify({
              type: "input_audio_buffer.append",
              audio: toBase64(pcm16),
            }),
          );
        },
        close() {
          closing = true;
          socket.close();
        },
      };
    },
  };
}

export const DEFAULT_RECONNECT_DELAYS = [500, 1500, 3000];

export const RECONNECT_FAILED_MESSAGE =
  "Speech connection dropped and did not come back. Check the internet connection and the API key, then press Start.";

type Timer = unknown;

export type ReconnectOptions = {
  delays?: number[];
  onReconnecting?(attempt: number, maxAttempts: number): void;
  setTimer?(run: () => void, ms: number): Timer;
  clearTimer?(timer: Timer): void;
};

// why: a short internet blip should not end charting; the same provider is retried a few times, never another one (INV-5).
export function withReconnect(
  provider: SttProvider,
  options: ReconnectOptions = {},
): SttProvider {
  const delays = options.delays ?? DEFAULT_RECONNECT_DELAYS;
  const setTimer =
    options.setTimer ?? ((run: () => void, ms: number) => setTimeout(run, ms));
  const clearTimer =
    options.clearTimer ??
    ((timer: Timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  return {
    name: provider.name,
    start(handlers) {
      let done = false;
      let attempt = 0;
      let reconnecting = false;
      let timer: Timer | undefined;
      let inner: SttSession | null = null;
      let current = 0;

      function finish(message: string): void {
        done = true;
        if (timer !== undefined) clearTimer(timer);
        timer = undefined;
        inner?.close();
        inner = null;
        handlers.onError(message);
      }

      function retry(): void {
        inner?.close();
        inner = null;
        current += 1;
        if (attempt >= delays.length) return finish(RECONNECT_FAILED_MESSAGE);
        attempt += 1;
        reconnecting = true;
        options.onReconnecting?.(attempt, delays.length);
        if (done) return;
        timer = setTimer(
          () => {
            timer = undefined;
            if (!done) open();
          },
          delays[attempt - 1] ?? 0,
        );
      }

      function open(): void {
        const mine = ++current;
        const live = (): boolean => !done && mine === current;
        let ready = false;
        inner = provider.start({
          onReady() {
            if (!live()) return;
            ready = true;
            reconnecting = false;
            attempt = 0;
            handlers.onReady();
          },
          onPhrase(text, timing) {
            if (live()) handlers.onPhrase(text, timing);
          },
          onError(message, fatal) {
            if (!live()) return;
            // why: while reconnecting, a socket that cannot connect is one more failed try; a refusal from the service ends it now.
            if (reconnecting && !ready && !fatal) retry();
            else finish(message);
          },
          onDisconnect() {
            if (live()) retry();
          },
        });
      }

      open();
      return {
        sendAudio(pcm16) {
          // why: audio spoken during a reconnect is dropped, never queued, so no half phrase is typed later (INV-1).
          if (!done && !reconnecting) inner?.sendAudio(pcm16);
        },
        close() {
          done = true;
          if (timer !== undefined) clearTimer(timer);
          timer = undefined;
          inner?.close();
          inner = null;
        },
      };
    },
  };
}
