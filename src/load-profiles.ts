import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { profilesFrom, type Profile } from "./keymap.ts";

export function loadProfiles(
  dir: string,
  listDir: (dir: string) => string[] = readdirSync,
): Map<string, Profile> {
  return profilesFrom(
    listDir(dir)
      .filter((name) => name.endsWith(".json"))
      .toSorted()
      .map((file) => JSON.parse(readFileSync(join(dir, file), "utf8"))),
  );
}
