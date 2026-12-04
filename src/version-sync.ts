import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export interface VersionSyncOptions {
  tag?: string;
}

const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

const PUBKEY_HEADER = "untrusted comment: minisign public key:";
const RELEASES_PATH = "/Stephen-Garner/periokey/releases/";

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readJson(path: string): Json {
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isObject(parsed)) throw new Error(`${path} is not a JSON object`);
  return parsed;
}

function isInside(base: string, target: string): boolean {
  const rel = relative(base, target);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

function isFile(path: string): boolean {
  return existsSync(path) && statSync(path).isFile();
}

export function isStrictSemver(version: string): boolean {
  return SEMVER.test(version);
}

export function cargoPackageVersion(toml: string): string | undefined {
  let section = "";
  for (const raw of toml.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const header = /^\[\[?\s*([^\]]+?)\s*\]\]?\s*(?:#.*)?$/.exec(line);
    if (header?.[1] !== undefined) {
      section = line.startsWith("[[") ? "" : header[1];
      continue;
    }
    if (section !== "package") continue;
    const match = /^version\s*=\s*"([^"]*)"\s*(?:#.*)?$/.exec(line);
    if (match?.[1] !== undefined) return match[1];
  }
  return undefined;
}

export function cargoLockVersion(
  lock: string,
  name: string,
): string | undefined {
  for (const block of lock.split(/^\[\[package\]\]\s*$/m).slice(1)) {
    const nameMatch = /^name\s*=\s*"([^"]*)"\s*$/m.exec(block);
    if (nameMatch?.[1] !== name) continue;
    return /^version\s*=\s*"([^"]*)"\s*$/m.exec(block)?.[1];
  }
  return undefined;
}

function tauriVersion(
  rootDir: string,
  tauriDir: string,
  value: unknown,
): { version?: string; error?: string } {
  if (typeof value !== "string" || value === "") {
    return { error: "src-tauri/tauri.conf.json has no version" };
  }
  if (!value.endsWith(".json")) return { version: value };
  const target = resolve(tauriDir, value);
  if (!isInside(rootDir, target)) {
    return {
      error: `src-tauri/tauri.conf.json version path ${value} points outside the project`,
    };
  }
  if (!isFile(target)) {
    return {
      error: `src-tauri/tauri.conf.json version path ${value} does not exist`,
    };
  }
  const version = readJson(target).version;
  if (typeof version !== "string") {
    return {
      error: `src-tauri/tauri.conf.json version path ${value} has no version`,
    };
  }
  return { version };
}

export function checkVersionSync(
  rootDir: string,
  options: VersionSyncOptions = {},
): string[] {
  const root = resolve(rootDir);
  const tauriDir = join(root, "src-tauri");
  const errors: string[] = [];

  const version = readJson(join(root, "package.json")).version;
  if (typeof version !== "string" || !isStrictSemver(version)) {
    errors.push(
      `package.json version ${JSON.stringify(version)} is not valid SemVer`,
    );
    return errors;
  }

  const cargoVersion = cargoPackageVersion(
    readFileSync(join(tauriDir, "Cargo.toml"), "utf8"),
  );
  if (cargoVersion !== version) {
    errors.push(
      `src-tauri/Cargo.toml [package] version ${String(cargoVersion)} does not match package.json ${version}`,
    );
  }

  const lockPath = join(tauriDir, "Cargo.lock");
  if (existsSync(lockPath)) {
    const lockVersion = cargoLockVersion(
      readFileSync(lockPath, "utf8"),
      "periokey",
    );
    if (lockVersion !== version) {
      errors.push(
        `src-tauri/Cargo.lock periokey version ${String(lockVersion)} does not match package.json ${version}`,
      );
    }
  }

  const tauri = readJson(join(tauriDir, "tauri.conf.json"));
  const resolved = tauriVersion(root, tauriDir, tauri.version);
  if (resolved.error !== undefined) {
    errors.push(resolved.error);
  } else if (resolved.version !== version) {
    errors.push(
      `src-tauri/tauri.conf.json version ${String(resolved.version)} does not match package.json ${version}`,
    );
  }

  if (options.tag !== undefined && options.tag !== `v${version}`) {
    errors.push(`tag ${options.tag} does not match v${version}`);
  }

  return errors;
}

function nonEmpty(value: unknown): boolean {
  return typeof value === "string" && value.trim() !== "";
}

function checkPubkey(pubkey: unknown): string | undefined {
  if (typeof pubkey !== "string" || pubkey === "") {
    return "plugins.updater.pubkey is missing";
  }
  const text = Buffer.from(pubkey, "base64").toString("utf8");
  const lines = text.split("\n").filter((line) => line.trim() !== "");
  if (!text.startsWith(PUBKEY_HEADER) || lines.length < 2) {
    return "plugins.updater.pubkey is not a minisign public key";
  }
  return undefined;
}

function checkEndpoint(endpoint: unknown): string | undefined {
  if (typeof endpoint !== "string") {
    return "plugins.updater.endpoints has a non-string entry";
  }
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return `plugins.updater endpoint ${endpoint} is not a valid URL`;
  }
  if (url.protocol !== "https:") {
    return `plugins.updater endpoint ${endpoint} is not https`;
  }
  if (
    url.hostname !== "github.com" ||
    !url.pathname.startsWith(RELEASES_PATH) ||
    !url.pathname.endsWith("/latest.json")
  ) {
    return `plugins.updater endpoint ${endpoint} is not a PerioKey GitHub release latest.json`;
  }
  return undefined;
}

function checkIcon(tauriDir: string, label: string, icon: unknown): string[] {
  if (typeof icon !== "string" || icon === "") return [`${label} is missing`];
  const target = resolve(tauriDir, icon);
  if (!isInside(tauriDir, target)) {
    return [`${label} ${icon} points outside src-tauri`];
  }
  if (!isFile(target)) return [`${label} ${icon} does not exist`];
  return [];
}

export function checkInstallerMetadata(rootDir: string): string[] {
  const tauriDir = join(resolve(rootDir), "src-tauri");
  const conf = readJson(join(tauriDir, "tauri.conf.json"));
  const errors: string[] = [];

  if (conf.productName !== "PerioKey") {
    errors.push("productName is not PerioKey");
  }
  if (conf.identifier !== "com.periokey.desktop") {
    errors.push("identifier is not com.periokey.desktop");
  }

  const bundle = isObject(conf.bundle) ? conf.bundle : {};
  if (bundle.active !== true) errors.push("bundle.active is not true");
  if (!Array.isArray(bundle.targets) || !bundle.targets.includes("nsis")) {
    errors.push("bundle.targets does not include nsis");
  }
  if (bundle.createUpdaterArtifacts !== true) {
    errors.push("bundle.createUpdaterArtifacts is not true");
  }
  for (const field of [
    "publisher",
    "shortDescription",
    "longDescription",
    "copyright",
    "category",
  ]) {
    if (!nonEmpty(bundle[field])) errors.push(`bundle.${field} is missing`);
  }
  if (!Array.isArray(bundle.icon) || bundle.icon.length === 0) {
    errors.push("bundle.icon is missing");
  } else {
    for (const icon of bundle.icon) {
      errors.push(...checkIcon(tauriDir, "bundle.icon", icon));
    }
  }

  const windows = isObject(bundle.windows) ? bundle.windows : {};
  const nsis = isObject(windows.nsis) ? windows.nsis : {};
  if (nsis.installMode !== "currentUser") {
    errors.push("bundle.windows.nsis.installMode is not currentUser");
  }
  if (nsis.displayLanguageSelector !== false) {
    errors.push("bundle.windows.nsis.displayLanguageSelector is not false");
  }
  if (!Array.isArray(nsis.languages) || !nsis.languages.includes("English")) {
    errors.push("bundle.windows.nsis.languages does not include English");
  }
  errors.push(
    ...checkIcon(
      tauriDir,
      "bundle.windows.nsis.installerIcon",
      nsis.installerIcon,
    ),
    ...checkIcon(
      tauriDir,
      "bundle.windows.nsis.uninstallerIcon",
      nsis.uninstallerIcon,
    ),
  );

  const plugins = isObject(conf.plugins) ? conf.plugins : {};
  const updater = isObject(plugins.updater) ? plugins.updater : {};
  const updaterWindows = isObject(updater.windows) ? updater.windows : {};
  if (updaterWindows.installMode !== "passive") {
    errors.push("plugins.updater.windows.installMode is not passive");
  }
  const pubkeyError = checkPubkey(updater.pubkey);
  if (pubkeyError !== undefined) errors.push(pubkeyError);
  if (!Array.isArray(updater.endpoints) || updater.endpoints.length === 0) {
    errors.push("plugins.updater.endpoints is empty");
  } else {
    for (const endpoint of updater.endpoints) {
      const endpointError = checkEndpoint(endpoint);
      if (endpointError !== undefined) errors.push(endpointError);
    }
  }

  return errors;
}

export function checkReleaseConfig(
  rootDir: string,
  options: VersionSyncOptions = {},
): string[] {
  return [
    ...checkVersionSync(rootDir, options),
    ...checkInstallerMetadata(rootDir),
  ];
}

export function parseArgs(args: string[]): VersionSyncOptions {
  const options: VersionSyncOptions = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--") continue;
    if (arg === "--tag") {
      const value = args[i + 1];
      if (value === undefined || value === "" || value.startsWith("--")) {
        throw new Error("--tag needs a value");
      }
      options.tag = value;
      i++;
    } else if (arg?.startsWith("--tag=")) {
      const value = arg.slice("--tag=".length);
      if (value === "") throw new Error("--tag needs a value");
      options.tag = value;
    } else {
      throw new Error(`unknown argument ${String(arg)}`);
    }
  }
  return options;
}

export function main(args: string[], rootDir: string): number {
  let errors: string[];
  try {
    errors = checkReleaseConfig(rootDir, parseArgs(args));
  } catch (error) {
    errors = [error instanceof Error ? error.message : String(error)];
  }
  if (errors.length > 0) {
    for (const error of errors) console.error(`version-sync: ${error}`);
    return 1;
  }
  console.log("version-sync: versions and installer metadata are in sync");
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2), process.cwd());
}
