// why: settings reloads can overlap; only the newest read may apply, so a slow older read finishing late is dropped.
export function createReloadRunner<T>(
  read: () => Promise<T>,
  apply: (value: T) => void | Promise<void>,
): () => Promise<void> {
  let seq = 0;
  return async () => {
    const mine = ++seq;
    const value = await read();
    if (mine !== seq) return;
    await apply(value);
  };
}

// why: a profile picked while a reload is in flight wins; an older pick of a not-yet-known profile must not switch the engine back when the reload lands.
export function createPendingProfile(): {
  note(
    payload: Record<string, unknown>,
    known: { has(name: string): boolean },
  ): void;
  take(known: { has(name: string): boolean }): string;
} {
  let pending = "";
  return {
    note(payload, known) {
      if (payload.type !== "profile" || typeof payload.name !== "string")
        return;
      pending = known.has(payload.name) ? "" : payload.name;
    },
    take(known) {
      const name = pending && known.has(pending) ? pending : "";
      pending = "";
      return name;
    },
  };
}

export const RELOADING_NOTE =
  "Paused: reloading settings. Press Start again once they load.";

// why: a settings change may revoke the BAA or switch service; the mic and engine stop before the new settings are read, and stay blocked until the newest read lands (INV-7).
export function createSettingsReload<T>(deps: {
  stopNow(): void;
  block(note: string): void;
  read(): Promise<T>;
  apply(value: T): void | Promise<void>;
  failNote: string;
}): () => Promise<void> {
  let seq = 0;
  return async () => {
    const mine = ++seq;
    deps.stopNow();
    deps.block(RELOADING_NOTE);
    try {
      const value = await deps.read();
      if (mine !== seq) return;
      await deps.apply(value);
    } catch {
      if (mine === seq) deps.block(deps.failNote);
    }
  };
}
