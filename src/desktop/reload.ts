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
