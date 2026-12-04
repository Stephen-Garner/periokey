import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

// why: the page runs the same chart, drill, and hotkey rules as the desktop app; Node strips the types, so there is no second copy to drift.
const SHARED: Record<string, string> = {
  "/chart.js": "chart.ts",
  "/hotkey.js": "hotkey.ts",
  "/mic-sync.js": "desktop/mic-sync.ts",
};

const cache = new Map<string, string>();

export function pageModule(path: string): string | null {
  const file = Object.hasOwn(SHARED, path) ? SHARED[path] : undefined;
  if (!file) return null;
  let code = cache.get(file);
  if (code === undefined) {
    code = stripTypeScriptTypes(
      readFileSync(new URL(file, import.meta.url), "utf8"),
    );
    cache.set(file, code);
  }
  return code;
}
