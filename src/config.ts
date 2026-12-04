export type Mode = "practice" | "live";

export type Provider = "deepgram" | "openai";

export type Config = {
  provider: Provider | null;
  keyMissing: boolean;
  deepgramKey: string;
  openAiKey: string;
  openAiModel: string;
  vadSilenceMs: number;
  aiFilter: boolean;
  openAiFilterModel: string;
  profile: string;
  mode: Mode;
  hotkey: string;
  targetWindow: string;
  port: number;
};

const NAMES: Record<Provider, string> = {
  deepgram: "Deepgram",
  openai: "OpenAI",
};

// why: a chosen service never falls back to the other, so audio goes only where the office chose.
export function pickProvider(
  wanted: string | undefined,
  saved: Record<Provider, boolean>,
): Provider | null {
  const choice = wanted?.trim().toLowerCase();
  if (choice === "deepgram" || choice === "openai") return choice;
  if (saved.deepgram) return "deepgram";
  if (saved.openai) return "openai";
  return null;
}

export function readConfig(env: Record<string, string | undefined>): Config {
  const deepgramKey = env.DEEPGRAM_API_KEY?.trim() ?? "";
  const openAiKey = env.OPENAI_API_KEY?.trim() ?? "";
  const provider = pickProvider(env.STT_PROVIDER, {
    deepgram: Boolean(deepgramKey),
    openai: Boolean(openAiKey),
  });
  const keyMissing =
    (provider === "deepgram" && !deepgramKey) ||
    (provider === "openai" && !openAiKey);
  const filterSetting = env.AI_FILTER?.trim().toLowerCase();
  return {
    provider,
    keyMissing,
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
    hotkey: env.PERIOKEY_HOTKEY?.trim() || "F9",
    targetWindow: env.TARGET_WINDOW?.trim() ?? "",
    port: Number(env.PORT) || 4317,
  };
}

export function missingKeyNote(config: Config): string {
  if (!config.keyMissing || !config.provider) return "";
  const name = NAMES[config.provider];
  return `${name} is the chosen speech service, but no ${name} key is saved, so the mic stays off. Add the key in Settings or choose the other service.`;
}

export function keyStatus(config: Config): string {
  if (config.keyMissing) return missingKeyNote(config);
  if (config.provider === "deepgram") return "Deepgram key set";
  if (config.provider === "openai") return "OpenAI key set";
  return "No API key: type phrases below to practice";
}
