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

  function stop(): void {
    token += 1;
    mic?.close();
    mic = null;
  }

  function blocked(): void {
    stop();
    failed = true;
    if (swapping) {
      swapping = false;
      deps.onStatus?.("");
    }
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
    if (!mic || !deps.wanted()) return;
    const current = mic.deviceId;
    if (current && !availableIds.includes(current))
      return reopen(MIC_UNPLUGGED_NOTE);
    // why: the saved USB mic came back while a fallback mic was in use.
    if (
      preferredId &&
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
