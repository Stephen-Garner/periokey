import {
  parsePhrase,
  type Action,
  type ParseResult,
  type Surface,
} from "./parser.ts";
import { filterWithNano, needsAiFilter } from "./ai-filter.ts";
import {
  describeKey,
  encodeActions,
  isKeyVerified,
  parseProgramMatch,
  unverifiedKeysForActions,
  type Profile,
  type VerifiableKey,
} from "./keymap.ts";
import { focusProblem, type FocusStatus, type Injector } from "./focus.ts";
import {
  deepgramProvider,
  openAiProvider,
  headerConnect,
  deepgramHeaderConnect,
  withReconnect,
  type SttConnect,
  type OpenAiConnect,
  type PhraseTiming,
  type SttProvider,
  type SttSession,
} from "./stt.ts";
import {
  baaAcknowledgedFor,
  keyStatus,
  missingBaaNote,
  missingKeyNote,
  type Config,
  type Mode,
} from "./config.ts";
import { createSerialQueue } from "./serial.ts";

export type EngineMessage = Record<string, unknown>;

export type EngineDeps = {
  config: Config;
  profiles: Map<string, Profile>;
  makeInjector(): Injector | null;
  emit(message: EngineMessage): void;
  openAiConnect?: OpenAiConnect;
  deepgramConnect?: SttConnect;
  filter?: typeof filterWithNano;
  // why: set by the desktop app, whose mic and window setting live in Settings, not a browser tab or .env.
  micBlockedNote?: string;
  noTargetNote?: string;
  // why: set by the desktop app, whose typing also checks the program that owns the window.
  noProgramNote?: string;
  // why: set by the desktop app, whose BAA choice is a Settings checkbox, not a .env line.
  noBaaNote?: string;
  // why: tests pass short waits; the app uses the default backoff in withReconnect.
  reconnectDelays?: number[];
};

export type Engine = {
  handle(message: unknown): void;
  sendAudio(pcm16: Uint8Array): void;
  isListening(): boolean;
  toggle(): void;
  // why: in hold mode a foot pedal down starts listening and up stops it; in toggle mode a press toggles and a release does nothing.
  pressHotkey(): void;
  releaseHotkey(): void;
  reconfigure(config: Config, profiles: Map<string, Profile>): void;
  setDesktopWarning(warning: string): void;
  setConfigBlock(note: string): void;
  broadcastState(): void;
  close(): void;
};

const DEEPGRAM_KEEPALIVE_MS = 5000;
const WINDOW_WAIT_MS = 2000;
const HELPER_STALLED_NOTE =
  "Paused: the typing helper took too long. Check the chart and the dental window before pressing Start again.";

export function providerFor(
  config: Config,
  connect: OpenAiConnect = headerConnect,
  deepgramConnect: SttConnect = deepgramHeaderConnect,
): SttProvider | null {
  if (config.keyMissing || config.providerInvalid) return null;
  // why: KeepAlive holds the Deepgram stream open through a short mic gap, such as a USB mic being swapped.
  if (config.provider === "deepgram")
    return deepgramProvider(config.deepgramKey, undefined, {
      keepAliveMs: DEEPGRAM_KEEPALIVE_MS,
      connect: deepgramConnect,
    });
  if (config.provider === "openai")
    return openAiProvider(
      config.openAiKey,
      config.openAiModel,
      undefined,
      config.vadSilenceMs,
      connect,
    );
  return null;
}

const isToothAction = (action: Action): boolean =>
  action.type === "set_tooth" || action.type === "goto_tooth";

const side = (surface: Surface): string => (surface === "lingual" ? "L" : "B");

export function entryLabel(action: Action): string {
  if (action.type === "depth") return String(action.value);
  if (action.type === "set_tooth")
    return `T${action.tooth}${side(action.surface)}:${action.depths.join(",")}`;
  if (action.type === "goto_tooth")
    return `→T${action.tooth}${side(action.surface)}`;
  return {
    bleeding: "B",
    back: "⌫",
    skip: "→",
    pause: "pause",
    prev_tooth: "↶tooth",
  }[action.type];
}

function practiceSummary(action: Action): string | null {
  if (action.type === "set_tooth")
    return `Practice: Tooth ${action.tooth} ${side(action.surface)} → ${action.depths.join(" ")}`;
  if (action.type === "goto_tooth")
    return `Practice: go to Tooth ${action.tooth} ${side(action.surface)}`;
  return null;
}

const KEY_NAMES: Record<VerifiableKey, string> = {
  window_match: "window name",
  program_match: "program file name",
  ten_to_fifteen: "10 to 15 mm key",
  after_each_depth: "after-each-depth key",
  bleeding: "bleeding key",
  undo: "undo key",
  skip: "skip key",
  prev_tooth: "previous-tooth key",
};

// why: names only the profile and key kinds, never words or readings, so it is safe in Live mode.
export function unverifiedNote(
  fields: VerifiableKey[],
  profileLabel: string,
): string {
  const names = fields.map((field) => KEY_NAMES[field]).join(", ");
  return `Not checked in ${profileLabel} yet: ${names}. Live mode will not type it; use Practice mode until someone checks it on-site.`;
}

// why: names only the try count, never a key, audio, or words (INV-3).
export function reconnectNote(attempt: number, maxAttempts: number): string {
  return `Speech connection dropped. Reconnecting (try ${attempt} of ${maxAttempts})…`;
}

export const CAPTURE_LOST_NOTE =
  "Paused: the tab that was listening closed. Press Start in the tab you want to listen from.";

export const TYPING_FAILED_NOTE = "Paused: typing failed. Check the chart.";

const SAFE_TYPING_PAUSE =
  /^Paused: (?:stopped|the dental software lost focus) after (\d+) of \d+ keys\. Check the chart\.$/;

// why: a typing error can repeat the typed keys (chart readings), so only count-only Stop and focus-loss notes reach the page.
function safeTypingPause(error: unknown): RegExpExecArray | null {
  return error instanceof Error ? SAFE_TYPING_PAUSE.exec(error.message) : null;
}

export function typingPauseNote(error: unknown): string {
  return safeTypingPause(error)?.[0] ?? TYPING_FAILED_NOTE;
}

export function createEngine(deps: EngineDeps): Engine {
  let config = deps.config;
  let profiles = deps.profiles;
  const connect = deps.openAiConnect ?? headerConnect;
  const deepgramConnect = deps.deepgramConnect ?? deepgramHeaderConnect;
  const filter = deps.filter ?? filterWithNano;
  const emit = deps.emit;
  let provider = providerFor(config, connect, deepgramConnect);
  const state = {
    listening: false,
    connecting: false,
    repeat: false,
    repeatNote: "",
    mode: config.mode,
    profile: config.profile,
    note: "",
    recent: [] as string[],
  };
  let injector: Injector | null = null;
  let globalHotkey = false;
  let session: SttSession | null = null;
  let sessionId = 0;
  let targetSeen = false;
  let repeatTimer: ReturnType<typeof setTimeout> | undefined;
  // why: gives the filter context; in memory only, never logged or saved.
  let recentPhrases: string[] = [];
  let pillStatus = "";
  let desktopWarning = "";
  let configBlock = "";
  // why: after close, late replies from the helper or the filter must not type, emit, or start timers.
  let closed = false;
  let pendingCheck: Promise<void> | null = null;
  let sendingKeys = false;
  let helperTimer: ReturnType<typeof setTimeout> | undefined;
  let needsMatch = false;
  let typing = phraseQueue(sessionId);

  // why: a previous session's slow filter must neither block nor pause this session.
  function phraseQueue(id: number) {
    return createSerialQueue((error) => {
      if (!closed && id === sessionId) stopListening(typingPauseNote(error));
    });
  }

  function targetWindow(): string {
    // why: a blank-looking match would match any window, so spaces alone count as no target (INV-4).
    return (
      config.targetWindow.trim() ||
      profiles.get(state.profile)?.window_match.trim() ||
      ""
    );
  }

  function targetProgram(): string {
    // why: a blank or comma-only value names no program, so Live mode stays blocked.
    return parseProgramMatch(profiles.get(state.profile)?.program_match).join(
      ",",
    );
  }

  function broadcastState(): void {
    if (closed) return;
    const status = state.repeat
      ? "Repeat"
      : state.connecting
        ? "Connecting…"
        : state.listening
          ? "Listening"
          : "Paused";
    if (injector && status !== pillStatus) {
      pillStatus = status;
      injector.showStatus(status);
    }
    emit({
      type: "state",
      status,
      listening: state.listening,
      connecting: state.connecting,
      mode: state.mode,
      profile: state.profile,
      profiles: [...profiles.values()].map((p) => ({
        name: p.name,
        label: p.label,
      })),
      provider: provider?.name ?? "none",
      keyStatus: keyStatus(config),
      baaAcknowledged: baaAcknowledgedFor(config),
      hotkey: config.hotkey,
      hotkeyMode: config.hotkeyMode,
      globalHotkey,
      // why: the window match may be a pasted patient title, so pages learn only whether one is set (INV-3).
      targetSet: targetWindow() !== "",
      note: (state.repeat && state.repeatNote) || state.note || desktopWarning,
      recent: state.recent,
    });
  }

  // why: a stale "Repeat" must never hide a "Paused" or focus-loss note.
  function clearRepeat(): void {
    clearTimeout(repeatTimer);
    state.repeat = false;
    state.repeatNote = "";
  }

  function stopListening(note = ""): void {
    if (closed) return;
    clearRepeat();
    state.listening = false;
    state.connecting = false;
    state.note = note;
    typing = phraseQueue(++sessionId);
    if (pendingCheck || sendingKeys) needsMatch = true;
    clearTimeout(helperTimer);
    injector?.stop?.();
    recentPhrases = [];
    session?.close();
    session = null;
    broadcastState();
  }

  function startListening(): void {
    // why: a late hotkey or page message after close must not reopen speech or the helper.
    if (closed) return;
    if (state.mode === "live" && !injector)
      return stopListening(
        "Live mode needs Windows (use Practice mode on macOS until native macOS key delivery lands).",
      );
    if (state.mode === "live" && !targetWindow()) {
      return stopListening(
        deps.noTargetNote ??
          "Set TARGET_WINDOW in .env (for example Notepad) to use live mode with this profile.",
      );
    }
    // why: live typing waits until the office has checked which program owns the chart window.
    if (state.mode === "live" && !targetProgram())
      return stopListening(
        deps.noProgramNote ??
          'Set "program_match" in the active profile (for example Eaglesoft.exe, or chrome.exe, msedge.exe) to use Live mode.',
      );
    // why: a target nobody checked in the real software could match the wrong window or program, so Live waits for both checks (INV-6).
    // why: the check covers only the profile's window name; a different TARGET_WINDOW override was never checked.
    const liveProfile = profiles.get(state.profile);
    const override = config.targetWindow.trim();
    if (
      state.mode === "live" &&
      (!liveProfile ||
        !isKeyVerified(liveProfile, "window_match") ||
        (override !== "" && override !== liveProfile.window_match.trim()) ||
        !isKeyVerified(liveProfile, "program_match"))
    )
      return stopListening(
        `Check the window name and program file name for ${liveProfile?.label ?? "this profile"} first, then mark them verified (in Settings, or "verified" in the profile file). Until then, use Practice mode.`,
      );
    // why: the chosen service has no key, or the setting names no service; the mic stays off rather than sending audio elsewhere.
    if (config.keyMissing || config.providerInvalid)
      return stopListening(missingKeyNote(config));
    // why: settings that failed to load are not a first launch; guessing could pick the other service.
    if (configBlock) return stopListening(configBlock);
    // why: real patient audio goes to the speech service only once the office confirms a signed BAA with that service (INV-7).
    if (state.mode === "live" && !baaAcknowledgedFor(config))
      return stopListening(deps.noBaaNote ?? missingBaaNote(config));
    clearRepeat();
    state.listening = true;
    state.note = provider
      ? ""
      : "No API key, so the mic is off. Type phrases below.";
    targetSeen = false;
    state.connecting = provider !== null;
    const id = ++sessionId;
    typing = phraseQueue(id);
    if (state.mode === "live") {
      if (pendingCheck || sendingKeys) {
        // why: Stop cannot retract a request. Keep its slot and wait without opening speech.
        armHelperTimer(id);
      } else {
        void checkWindow(id);
        if (id !== sessionId) return;
      }
      if (needsMatch) {
        state.note = "Checking the dental window before listening…";
        return broadcastState();
      }
    }
    startSpeech(id);
  }

  function startSpeech(id: number): void {
    // why: every exit path (Stop, focus loss, profile or mode change, reconfigure, close) closes this session, which cancels any waiting retry.
    const speech =
      provider &&
      withReconnect(provider, {
        delays: deps.reconnectDelays,
        onReconnecting: (attempt, maxAttempts) => {
          if (closed || id !== sessionId) return;
          state.connecting = true;
          state.note = reconnectNote(attempt, maxAttempts);
          broadcastState();
        },
      });
    session =
      speech?.start({
        onReady: () => {
          if (id !== sessionId) return;
          state.connecting = false;
          state.note = "";
          emit({ type: "earcon", kind: "ready" });
          broadcastState();
        },
        onPhrase: (text, timing) => {
          if (id === sessionId) handlePhrase(text, timing);
        },
        onError: (message) => {
          if (id === sessionId) stopListening(message);
        },
      }) ?? null;
    broadcastState();
  }

  function toggle(): void {
    if (closed) return;
    if (state.listening) stopListening();
    else startListening();
  }

  function pressHotkey(): void {
    if (closed) return;
    if (config.hotkeyMode !== "hold") return toggle();
    if (!state.listening) startListening();
  }

  function releaseHotkey(): void {
    if (closed || config.hotkeyMode !== "hold") return;
    if (state.listening) stopListening();
  }

  function flashRepeat(note = ""): void {
    if (closed) return;
    state.repeat = true;
    state.repeatNote = note;
    clearTimeout(repeatTimer);
    repeatTimer = setTimeout(() => {
      state.repeat = false;
      broadcastState();
    }, 1500);
    emit({ type: "earcon", kind: "buzz" });
    broadcastState();
  }

  function armHelperTimer(id: number, extraMs = 0): number {
    clearTimeout(helperTimer);
    const wait = WINDOW_WAIT_MS + extraMs;
    helperTimer = setTimeout(() => {
      if (!closed && id === sessionId) stopListening(HELPER_STALLED_NOTE);
    }, wait);
    return Date.now() + wait;
  }

  function helperFinished(id: number): void {
    clearTimeout(helperTimer);
    // why: the old reply only frees the helper. A waiting Start needs its own answer.
    if (id !== sessionId && !closed && state.listening && state.mode === "live")
      void checkWindow(sessionId);
  }

  function checkWindow(id: number, beforeEntry = false): Promise<void> {
    pendingCheck = readWindow(id, beforeEntry).finally(() => {
      pendingCheck = null;
      helperFinished(id);
    });
    return pendingCheck;
  }

  async function readWindow(id: number, beforeEntry: boolean): Promise<void> {
    const deadline = armHelperTimer(id);
    let status: FocusStatus;
    try {
      status = injector
        ? await injector.focusCheck(targetWindow(), targetProgram())
        : "empty";
    } catch {
      if (closed || id !== sessionId) return;
      needsMatch = true;
      return stopListening(
        "Paused: could not check the dental window. Check the typing helper and press Start again.",
      );
    }
    if (closed || id !== sessionId) return;
    // why: the reply can run before an overdue timer when the event loop was blocked.
    if (Date.now() >= deadline) return stopListening(HELPER_STALLED_NOTE);
    if (status !== "match") {
      if (beforeEntry || targetSeen) pauseForFocus(status);
      else if (needsMatch) {
        state.note = "Click the dental chart to resume listening.";
        broadcastState();
      }
      return;
    }
    targetSeen = true;
    if (needsMatch) {
      needsMatch = false;
      state.note = "";
      startSpeech(id);
    }
  }

  function pauseForFocus(status: FocusStatus): void {
    console.warn(`[live] focus check failed: ${status}`);
    stopListening(focusProblem(status, profiles.get(state.profile)?.label));
  }

  function handlePhrase(text: string, timing?: PhraseTiming): void {
    const parsed = parsePhrase(text);
    const context = recentPhrases;
    recentPhrases = [...recentPhrases, text].slice(-3);
    const id = sessionId;
    if (!config.aiFilter || !needsAiFilter(text, parsed)) {
      const job = decide(text, parsed, false, id, timing);
      if (job) void typing(job);
      return;
    }
    // why: the filter runs inside the typing queue, so phrases type in the order spoken.
    void typing(async () => {
      // why: Stop, close, or a settings block may come while the phrase waits in the queue; no speech goes out then.
      if (closed || id !== sessionId || configBlock) return;
      const result = await filter(
        config.openAiKey,
        config.openAiFilterModel,
        text,
        context,
      );
      if (closed || id !== sessionId) return;
      await decide(text, result, true, id, timing)?.();
    });
  }

  function decide(
    text: string,
    result: ParseResult,
    ai: boolean,
    id: number,
    timing?: PhraseTiming,
  ): (() => Promise<void>) | null {
    // why: practice only, so live mode never echoes patient speech; kept in memory, never saved.
    if (state.mode === "practice")
      emit({
        type: "heard",
        text,
        ai,
        verdict: result.status,
        reason: result.status === "accept" ? "" : (result.reason ?? ""),
        depths:
          result.status === "accept"
            ? result.actions.filter((a) => a.type === "depth").length
            : 0,
        timing: timing ?? {},
      });
    if (result.status === "ignore") return null;
    if (result.status === "reject") {
      flashRepeat();
      return null;
    }
    if (result.actions.some((action) => action.type === "pause")) {
      stopListening();
      return null;
    }

    const profile = profiles.get(state.profile);
    if (!profile) return null;
    const keys = encodeActions(result.actions, profile);
    const mode: Mode = state.mode;
    const toothJump = result.actions.some(isToothAction);
    if (toothJump && mode === "live") {
      flashRepeat(
        `Click that tooth in ${profile.label} — voice tooth jumps are Practice-only for now.`,
      );
      return null;
    }
    if (
      mode === "live" &&
      profile.prev_tooth === undefined &&
      result.actions.some((a) => a.type === "prev_tooth")
    ) {
      flashRepeat(
        `Redo a whole tooth is Practice-only until a previous-tooth key is set for ${profile.label}.`,
      );
      return null;
    }
    // why: practice still fills the chart so cadence tests are not blocked; live refuses.
    if (keys === null && mode === "live") {
      flashRepeat("The 10 to 15 mm key is not set for this profile yet.");
      return null;
    }
    // why: a key nobody has checked in the real software could mark the wrong site, so live refuses the whole phrase.
    const unverified =
      mode === "live" ? unverifiedKeysForActions(result.actions, profile) : [];
    if (unverified.length > 0) {
      flashRepeat(unverifiedNote(unverified, profile.label));
      return null;
    }
    return async () => {
      if (closed || id !== sessionId) return;
      if (mode === "live") {
        if (!state.listening || !injector || !keys) return;
        // why: a poll may predate this phrase. Wait for it, then ask again.
        if (pendingCheck) await pendingCheck;
        if (closed || id !== sessionId) return;
        await checkWindow(id, true);
        if (closed || id !== sessionId || !state.listening || !injector) return;
        // why: PowerShell cannot poll during typing. Allow each key's delay plus window checks and SendWait.
        sendingKeys = true;
        const deadline = armHelperTimer(
          id,
          keys.length * (profile.inter_key_delay_ms + 50),
        );
        try {
          await injector.type(
            keys,
            profile.inter_key_delay_ms,
            targetWindow(),
            targetProgram(),
          );
          if (id === sessionId && Date.now() >= deadline)
            stopListening(HELPER_STALLED_NOTE);
        } catch (error) {
          if (id === sessionId) throw error;
          // why: a confirmed partial entry must be checked before a waiting Live Start opens speech.
          const pause = safeTypingPause(error);
          if (
            !closed &&
            state.mode === "live" &&
            !session &&
            pause &&
            Number(pause[1]) > 0
          )
            stopListening(pause[0]);
          return;
        } finally {
          sendingKeys = false;
          helperFinished(id);
        }
        if (closed || id !== sessionId) return;
      }
      // why: chart readings are patient data, so only practice shows them on the page.
      if (mode === "practice") {
        state.recent = [
          ...state.recent,
          ...result.actions.map(entryLabel),
        ].slice(-9);
        emit({
          type: "entry",
          actions: result.actions,
          keys: keys
            ? keys.map(describeKey)
            : toothJump
              ? result.actions.flatMap(
                  (action) => practiceSummary(action) ?? [],
                )
              : [`(10-15 key not set for ${profile.label})`],
        });
      }
      emit({ type: "earcon", kind: "tick" });
      broadcastState();
    };
  }

  function setMode(mode: Mode): void {
    if (closed) return;
    stopListening();
    state.mode = mode;
    if (mode === "live") state.recent = [];
    if (mode === "live" && !injector) {
      injector = deps.makeInjector();
      globalHotkey =
        injector?.watchHotkey(
          config.hotkey,
          pressHotkey,
          releaseHotkey,
          toggle,
        ) ?? false;
      pillStatus = "";
    }
    broadcastState();
  }

  const focusTimer = setInterval(() => {
    if (
      state.mode !== "live" ||
      !state.listening ||
      pendingCheck ||
      sendingKeys
    )
      return;
    void checkWindow(sessionId);
  }, 500);

  function handle(raw: unknown): void {
    if (closed) return;
    if (typeof raw !== "object" || raw === null) return;
    const message = raw as {
      type?: unknown;
      text?: unknown;
      name?: unknown;
      mode?: unknown;
    };
    if (message.type === "toggle") toggle();
    if (message.type === "hotkeyPress") pressHotkey();
    if (message.type === "hotkeyRelease") releaseHotkey();
    if (message.type === "clear") recentPhrases = [];
    if (message.type === "captureLost" && state.listening)
      stopListening(CAPTURE_LOST_NOTE);
    if (message.type === "micBlocked" && state.listening)
      stopListening(
        deps.micBlockedNote ??
          "Click Start listening once in this tab to allow microphone access.",
      );
    if (
      message.type === "simulate" &&
      state.mode === "practice" &&
      !configBlock &&
      typeof message.text === "string"
    )
      handlePhrase(message.text);
    if (
      message.type === "profile" &&
      typeof message.name === "string" &&
      profiles.has(message.name)
    ) {
      stopListening();
      state.profile = message.name;
      broadcastState();
    }
    if (
      message.type === "mode" &&
      (message.mode === "practice" || message.mode === "live")
    )
      setMode(message.mode);
    // why: the desktop Settings window asks for the current state when it opens.
    if (message.type === "hello") broadcastState();
  }

  if (state.mode === "live") setMode("live");

  return {
    handle,
    sendAudio(pcm16) {
      if (!closed && state.listening && session) session.sendAudio(pcm16);
    },
    isListening: () => state.listening,
    toggle,
    pressHotkey,
    releaseHotkey,
    reconfigure(next, nextProfiles) {
      if (closed) return;
      stopListening();
      const prevHotkey = config.hotkey;
      config = next;
      if (injector && config.hotkey !== prevHotkey)
        globalHotkey = injector.watchHotkey(
          config.hotkey,
          pressHotkey,
          releaseHotkey,
          toggle,
        );
      profiles = nextProfiles;
      provider = providerFor(config, connect, deepgramConnect);
      if (!profiles.has(state.profile)) state.profile = config.profile;
      broadcastState();
    },
    setDesktopWarning(warning) {
      if (closed) return;
      desktopWarning = warning;
      broadcastState();
    },
    setConfigBlock(note) {
      if (closed) return;
      if (configBlock && state.note === configBlock) state.note = "";
      configBlock = note;
      if (note) stopListening(note);
      else broadcastState();
    },
    broadcastState,
    close() {
      if (closed) return;
      closed = true;
      state.listening = false;
      state.connecting = false;
      sessionId += 1;
      recentPhrases = [];
      clearInterval(focusTimer);
      clearTimeout(helperTimer);
      clearTimeout(repeatTimer);
      injector?.stop?.();
      session?.close();
      session = null;
      injector?.close();
      injector = null;
    },
  };
}
