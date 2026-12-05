// why: the browser page also loads this file with its types stripped (/mic-sync.js), so it may import types only, never code.

// why: deviceId tells a USB unplug or re-plug apart from an unrelated device change.
export type MicHandle = { start(): void; close(): void; deviceId?: string };

export type MicSync = {
  sync(): void;
  stop(): void;
  isOpen(): boolean;
  handleTrackEnded(from?: MicHandle): void;
  handleDeviceChange(availableIds: string[], preferredId: string): void;
};

export const MIC_UNPLUGGED_NOTE =
  "Microphone unplugged. Switching to another mic…";
export const MIC_BACK_NOTE = "Saved microphone is back. Switching to it…";

// why: Chromium and WebView2 list "default" and "communications" as stand-ins; no open track ever has those ids.
const VIRTUAL_IDS = new Set(["default", "communications"]);

// why: Start, Stop, Start while the mic opens must end with it on, so each open rechecks.
export function createMicSync(deps: {
  wanted(): boolean;
  open(): Promise<MicHandle>;
  onBlocked(): void;
  onStatus?(note: string): void;
}): MicSync {
  let mic: MicHandle | null = null;
  let opening = false;
  let token = 0;
  // why: after a failure, wait for the next Start (wanted goes false, then true) before trying again.
  let failed = false;
  // why: a status note was shown for a swap, so the next open clears it.
  let swapping = false;
  // why: a device change that comes while a mic is still opening is checked again once that mic is open.
  let pendingChange: { availableIds: string[]; preferredId: string } | null =
    null;

  // why: Stop, a released pedal, or lost focus during a swap must not leave the swap note on the pill.
  function stop(): void {
    token += 1;
    mic?.close();
    mic = null;
    pendingChange = null;
    if (swapping) {
      swapping = false;
      deps.onStatus?.("");
    }
  }

  function blocked(): void {
    stop();
    failed = true;
    deps.onBlocked();
  }

  function sync(): void {
    if (!deps.wanted()) {
      failed = false;
      return stop();
    }
    if (mic || opening || failed) return;
    opening = true;
    const mine = token;
    deps
      .open()
      .then(
        (handle) => {
          // why: Stop may have come while the mic was opening; a late stream is closed, never kept.
          if (mine !== token || !deps.wanted()) return handle.close();
          try {
            handle.start();
          } catch {
            // why: audio setup failed after the mic opened; close it now so it is not left on.
            handle.close();
            return blocked();
          }
          mic = handle;
          if (swapping) {
            swapping = false;
            deps.onStatus?.("");
          }
          const change = pendingChange;
          pendingChange = null;
          if (change)
            handleDeviceChange(change.availableIds, change.preferredId);
        },
        () => {
          if (mine === token) blocked();
        },
      )
      .finally(() => {
        opening = false;
        sync();
      });
  }

  // why: closes the current mic and opens again; the open picks the saved mic if present, or another one.
  function reopen(note: string): void {
    stop();
    swapping = true;
    deps.onStatus?.(note);
    sync();
  }

  function handleTrackEnded(from?: MicHandle): void {
    // why: an old stream ending after a swap or Stop is not the open mic.
    if (!mic || (from && from !== mic) || !deps.wanted()) return;
    reopen(MIC_UNPLUGGED_NOTE);
  }

  function handleDeviceChange(
    availableIds: string[],
    preferredId: string,
  ): void {
    if (!deps.wanted()) return;
    if (!mic) {
      if (opening) pendingChange = { availableIds, preferredId };
      return;
    }
    const current = mic.deviceId;
    if (current && !availableIds.includes(current))
      return reopen(MIC_UNPLUGGED_NOTE);
    // why: the saved USB mic came back while a fallback mic was in use.
    if (
      preferredId &&
      !VIRTUAL_IDS.has(preferredId) &&
      current &&
      current !== preferredId &&
      availableIds.includes(preferredId)
    )
      return reopen(MIC_BACK_NOTE);
  }

  return {
    sync,
    stop,
    isOpen: () => mic !== null,
    handleTrackEnded,
    handleDeviceChange,
  };
}

// why: replies to a repeated async read can come back out of order; only the newest reply is used.
export function createLatestRunner<T>(
  read: () => Promise<T>,
  use: (value: T) => void,
): () => Promise<void> {
  let seq = 0;
  return async () => {
    const mine = ++seq;
    const value = await read();
    if (mine === seq) use(value);
  };
}

export type PageMic = { deviceId?: string; close(): void };

export type MicSwitch<M extends PageMic> = {
  open(deviceId: string): Promise<boolean>;
  recover(chosen: string, live?: () => boolean): Promise<void>;
  deviceChange(availableIds: string[], chosen: string): Promise<void>;
  current(): M | null;
  close(): void;
};

// why: the page's mic switch; the working mic stays on until its replacement opens, and only the newest open keeps its mic.
export function createMicSwitch<M extends PageMic>(deps: {
  open(deviceId: string): Promise<M>;
  onFallback(): void;
  onBlocked(): void;
}): MicSwitch<M> {
  let mic: M | null = null;
  let token = 0;

  // why: true when this open now holds the mic; false when a newer open replaced it; throws only while still the newest.
  async function open(deviceId: string): Promise<boolean> {
    const mine = ++token;
    let next: M;
    try {
      next = await deps.open(deviceId);
    } catch (error) {
      if (mine !== token) return false;
      throw error;
    }
    if (mine !== token) {
      next.close();
      return false;
    }
    mic?.close();
    mic = next;
    return true;
  }

  // why: with no mic left, listening stops instead of sending silence.
  function blocked(): void {
    token += 1;
    mic?.close();
    mic = null;
    deps.onBlocked();
  }

  // why: the open mic ended (USB unplug): reopen the chosen mic, else the system default. Once live() is false (Stop, capture lost) it asks for no fallback mic and shows no note or pause.
  async function recover(
    chosen: string,
    live: () => boolean = () => true,
  ): Promise<void> {
    // why: drop the ended mic first, so an overlapping device change never mistakes it for a working mic.
    mic?.close();
    mic = null;
    try {
      await open(chosen);
      return;
    } catch {}
    if (!live()) return;
    try {
      if ((await open("")) && live()) deps.onFallback();
    } catch {
      if (live()) blocked();
    }
  }

  // why: switch back to the chosen USB mic when it returns; other USB events and virtual ids never touch a working mic.
  async function deviceChange(
    availableIds: string[],
    chosen: string,
  ): Promise<void> {
    if (
      !mic ||
      !chosen ||
      VIRTUAL_IDS.has(chosen) ||
      mic.deviceId === chosen ||
      !availableIds.includes(chosen)
    )
      return;
    // why: a failed switch closes nothing, so the working mic keeps listening.
    await open(chosen).catch(() => {});
  }

  // why: this tab no longer holds capture; the open mic and any mic still opening are both closed.
  function close(): void {
    token += 1;
    mic?.close();
    mic = null;
  }

  return { open, recover, deviceChange, current: () => mic, close };
}

// why: a Start still opening the mic is cancelled when another tab takes capture or listening changes, so it never sends a stale toggle.
export type StartGate = { begin(): () => boolean; cancel(): void };

export function createStartGate(): StartGate {
  let generation = 0;
  return {
    begin() {
      const mine = generation;
      return () => mine === generation;
    },
    cancel() {
      generation += 1;
    },
  };
}

// why: checked after every wait, so a cancelled Start opens no mic, keeps none it opened, and sends nothing.
export async function startThenSend(deps: {
  live(): boolean;
  resume(): Promise<void>;
  open(): Promise<void>;
  close(): void;
  send(): void;
}): Promise<boolean> {
  await deps.resume();
  if (!deps.live()) return false;
  await deps.open();
  if (!deps.live()) {
    deps.close();
    return false;
  }
  deps.send();
  return true;
}

export type PageCaptureState = {
  listening: boolean;
  captureOwner?: boolean;
  provider?: string;
};

export type PageCapture = {
  onState(wasListening: boolean | undefined): void;
  start(send: () => void): Promise<void>;
  switchMic(): Promise<void>;
  recover(): Promise<void>;
  deviceChange(availableIds: string[]): Promise<void>;
};

// why: a Start that lands while unplug recovery has dropped the old mic finds micStarted still true but no mic; it must open one, not trust the flag.
export function shouldOpenMic(
  micStarted: boolean,
  hasMic: boolean,
  restart: boolean,
): boolean {
  return restart || !micStarted || !hasMic;
}

// why: every mic open on the page (button or hotkey Start, the automatic start on a listening state, a mic change, USB unplug recovery, a switch back to the saved USB mic) goes through one gate, so a tab that loses capture opens no mic and keeps none.
export function createPageCapture(deps: {
  state(): PageCaptureState | null;
  resume(): Promise<void>;
  open(restart: boolean): Promise<void>;
  micStarted(): boolean;
  close(): void;
  // why: reopen after the open mic ended, and switch back to the saved USB mic; both keep the working mic until the new one opens. live() turns false on Stop or capture loss.
  recover(live: () => boolean): Promise<void>;
  switchBack(availableIds: string[]): Promise<void>;
  onBlocked(): void;
  onError(error: unknown): void;
}): PageCapture {
  // why: a listening change (Stop included) cancels Starts and mic changes; losing capture cancels both too.
  const starts = createStartGate();
  const owned = createStartGate();
  const owns = (): boolean => deps.state()?.captureOwner !== false;
  const listening = (): boolean => deps.state()?.listening === true;

  function run(
    live: () => boolean,
    restart: boolean,
    send: () => void,
  ): Promise<boolean> {
    return startThenSend({
      live,
      resume: deps.resume,
      open: () => deps.open(restart),
      // why: a cancelled open that lands after Stop or after losing capture shuts its mic; a Start cancelled by listening turning on keeps it.
      close: () => {
        if (!owns() || !listening()) deps.close();
      },
      send,
    });
  }

  function startLive(): () => boolean {
    const notStopped = starts.begin();
    const own = owned.begin();
    return () => notStopped() && own() && owns();
  }

  async function start(send: () => void): Promise<void> {
    const live = startLive();
    try {
      await run(live, false, send);
    } catch (error) {
      if (live()) deps.onError(error);
    }
  }

  async function autoStart(): Promise<void> {
    const live = startLive();
    try {
      await run(live, false, () => {});
    } catch {
      if (live()) deps.onBlocked();
    }
  }

  async function switchMic(): Promise<void> {
    if (!deps.micStarted()) return;
    // why: after Stop no mic opens; the old one closes, so the next Start opens the newly chosen mic.
    if (!listening()) {
      deps.close();
      return;
    }
    const notStopped = starts.begin();
    const own = owned.begin();
    const live = (): boolean => notStopped() && own() && owns() && listening();
    try {
      await run(live, true, () => {});
    } catch (error) {
      if (live()) deps.onError(error);
    }
  }

  // why: a replacement mic that lands after Stop or after losing capture is shut, so no mic stays open.
  async function replace(open: () => Promise<void>): Promise<void> {
    await open();
    if (!owns() || !listening()) deps.close();
  }

  async function recover(): Promise<void> {
    if (!deps.micStarted()) return;
    // why: the ended mic is gone; after Stop or capture loss nothing reopens, and the next Start opens a fresh mic.
    if (!owns() || !listening()) return deps.close();
    const notStopped = starts.begin();
    const own = owned.begin();
    const live = (): boolean => notStopped() && own() && owns() && listening();
    await replace(() => deps.recover(live));
  }

  async function deviceChange(availableIds: string[]): Promise<void> {
    if (!deps.micStarted() || !owns() || !listening()) return;
    await replace(() => deps.switchBack(availableIds));
  }

  function onState(wasListening: boolean | undefined): void {
    const state = deps.state();
    if (!state) return;
    if (state.captureOwner === false) {
      starts.cancel();
      owned.cancel();
      // why: another tab holds capture, so this tab's mic closes, including one still opening.
      if (deps.micStarted()) deps.close();
    } else if (state.listening !== wasListening) starts.cancel();
    if (state.listening && state.captureOwner && state.provider !== "none")
      void autoStart();
  }

  return { onState, start, switchMic, recover, deviceChange };
}
