import { normalizeHotkey, parseHotkeyMode, type HotkeyMode } from "./hotkey.ts";

export type Mode = "practice" | "live";

export type Provider = "deepgram" | "openai";

export type Config = {
  provider: Provider | null;
  keyMissing: boolean;
  providerInvalid: boolean;
  deepgramKey: string;
  openAiKey: string;
  openAiModel: string;
  vadSilenceMs: number;
  aiFilter: boolean;
  openAiFilterModel: string;
  profile: string;
  mode: Mode;
  hotkey: string;
  // why: "hold" is push-to-talk for a foot pedal: listen while it is down, stop when it comes up.
  hotkeyMode: HotkeyMode;
  targetWindow: string;
  port: number;
  // why: a BAA signed with one service must never unlock Live mode for the other (INV-7).
  baaAcknowledged: Provider[];
};

const NAMES: Record<Provider, string> = {
  deepgram: "Deepgram",
  openai: "OpenAI",
};

function isProvider(choice: string): choice is Provider {
  return choice === "deepgram" || choice === "openai";
}

// why: a chosen or misspelled service never falls back, so audio goes only where the office chose; only a blank choice lets a saved key decide.
export function pickProvider(
  wanted: string | undefined,
  saved: Record<Provider, boolean>,
): Provider | null {
  const choice = wanted?.trim().toLowerCase() ?? "";
  if (isProvider(choice)) return choice;
  if (choice) return null;
  if (saved.deepgram) return "deepgram";
  if (saved.openai) return "openai";
  return null;
}

// why: only the exact service names count; "true", "yes", or "all" must not unlock Live mode for a service with no signed BAA.
export function parseBaaAck(raw: string | undefined): Provider[] {
  const found = new Set<Provider>();
  for (const token of (raw ?? "").split(",")) {
    const name = token.trim().toLowerCase();
    if (isProvider(name)) found.add(name);
  }
  return [...found];
}

// why: a checkbox for one service must never add or drop the other service's BAA, and junk tokens are cleaned out.
export function updateBaaAckEnv(
  existing: string | undefined,
  provider: Provider,
  acknowledged: boolean,
): string {
  const others = parseBaaAck(existing).filter((name) => name !== provider);
  return (acknowledged ? [...others, provider] : others).join(",");
}

// why: a known key gets one spelling; an unknown one is kept as typed so the page can say it is not usable.
function hotkeyFrom(raw: string | undefined): string {
  const text = raw?.trim() || "F9";
  return normalizeHotkey(text) ?? text;
}

export function readConfig(env: Record<string, string | undefined>): Config {
  const deepgramKey = env.DEEPGRAM_API_KEY?.trim() ?? "";
  const openAiKey = env.OPENAI_API_KEY?.trim() ?? "";
  const provider = pickProvider(env.STT_PROVIDER, {
    deepgram: Boolean(deepgramKey),
    openai: Boolean(openAiKey),
  });
  const choice = env.STT_PROVIDER?.trim().toLowerCase() ?? "";
  const providerInvalid = choice !== "" && !isProvider(choice);
  const keyMissing =
    (provider === "deepgram" && !deepgramKey) ||
    (provider === "openai" && !openAiKey);
  const filterSetting = env.AI_FILTER?.trim().toLowerCase();
  return {
    provider,
    keyMissing,
    providerInvalid,
    deepgramKey,
    openAiKey,
    openAiModel: env.OPENAI_STT_MODEL?.trim() || "gpt-4o-transcribe",
    vadSilenceMs: Number(env.VAD_SILENCE_MS) || 300,
    // why: the filter sends phrases to OpenAI, so it runs only when OpenAI is the chosen service.
    aiFilter:
      provider === "openai" &&
      !keyMissing &&
      filterSetting !== "off" &&
      filterSetting !== "false",
    openAiFilterModel: env.OPENAI_FILTER_MODEL?.trim() || "gpt-5-nano",
    profile: env.PMS_PROFILE?.trim() || "eaglesoft",
    mode: env.PERIOKEY_MODE?.trim() === "live" ? "live" : "practice",
    hotkey: hotkeyFrom(env.PERIOKEY_HOTKEY),
    hotkeyMode: parseHotkeyMode(env.PERIOKEY_HOTKEY_MODE),
    targetWindow: env.TARGET_WINDOW?.trim() ?? "",
    port: Number(env.PORT) || 4317,
    baaAcknowledged: parseBaaAck(env.PERIOKEY_BAA_ACK),
  };
}

export const INVALID_PROVIDER_NOTE =
  "STT_PROVIDER is set to a speech service PerioKey does not know, so the mic stays off. Set it to deepgram or openai, or leave it blank.";

export function missingKeyNote(config: Config): string {
  if (config.providerInvalid) return INVALID_PROVIDER_NOTE;
  if (!config.keyMissing || !config.provider) return "";
  const name = NAMES[config.provider];
  return `${name} is the chosen speech service, but no ${name} key is saved, so the mic stays off. Add the key in Settings or choose the other service.`;
}

export function keyStatus(config: Config): string {
  if (config.providerInvalid || config.keyMissing)
    return missingKeyNote(config);
  if (config.provider === "deepgram") return "Deepgram key set";
  if (config.provider === "openai") return "OpenAI key set";
  return "No API key: type phrases below to practice";
}

export function baaAcknowledgedFor(config: Config): boolean {
  return (
    config.provider !== null && config.baaAcknowledged.includes(config.provider)
  );
}

export function missingBaaNote(config: Config): string {
  if (baaAcknowledgedFor(config)) return "";
  if (!config.provider)
    return "Live mode needs a speech service with a signed HIPAA BAA. Choose a service and confirm its signed BAA, or use Practice mode.";
  const name = NAMES[config.provider];
  return `Live mode is off until the office confirms a signed HIPAA BAA with ${name}. Add ${config.provider} to PERIOKEY_BAA_ACK, or use Practice mode.`;
}
