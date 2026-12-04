import { createEngine, type EngineMessage } from "../engine.ts";
import { browserConnect, deepgramBrowserConnect } from "../stt.ts";
import {
  FRAMES_PER_SEND,
  SAMPLE_RATE,
  levelOf,
  merge,
  resample,
  toPcm16,
} from "../audio.ts";
import {
  activeProfile,
  configOf,
  desktopInjectorFor,
  loadKeys,
  profilesSafe,
  readSettings,
  settingsFrom,
  SETTINGS_UNREAD_NOTE,
  tauri,
  type Keys,
  type Settings,
} from "./host.ts";
import type { Config } from "../config.ts";
import type { Profile } from "../keymap.ts";
import { createMicSync, type MicHandle } from "./mic-sync.ts";
import { formatTauriShortcut } from "../hotkey.ts";
import { createPendingProfile, createReloadRunner } from "./reload.ts";

const COLS = 13;
const ROWS = 5;
const SHAPE = Array.from(
  { length: COLS },
  (_, c) => 1 - (Math.abs(c - (COLS - 1) / 2) / COLS) * 1.2,
);

type View = {
  status: string;
  listening: boolean;
  provider: string;
  note: string;
  recent: string[];
};

const el = (id: string): HTMLElement => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`missing #${id}`);
  return found;
};

const firstRead = await readSettings(settingsFrom(""));
let settings: Settings = firstRead.settings;
// why: a broken credential store must not stop the pill; it runs as if no key is saved.
const readKeys = (): Promise<Keys> => loadKeys().catch(() => ({}));
let keys: Keys = await readKeys();
let view: View | null = null;
let sideNote = "";
let micNote = "";
let audio: AudioContext | null = null;
let capture: Promise<AudioWorkletNode> | null = null;
let level = 0;
let pending: Float32Array[] = [];
let pendingLength = 0;

const dots = Array.from({ length: COLS * ROWS }, () =>
  document.createElement("i"),
);
el("eq").replaceChildren(...dots);

const mic = createMicSync({
  wanted: () => Boolean(view?.listening && view.provider !== "none"),
  open: openMic,
  onBlocked: () => engine.handle({ type: "micBlocked" }),
  onStatus: (note) => {
    micNote = note;
    render();
  },
});

// why: a deleted or broken custom profile falls back to eaglesoft instead of leaving the engine on a missing name.
function engineSetup(): { config: Config; profiles: Map<string, Profile> } {
  const profiles = profilesSafe(settings.profileEdits, settings.customProfiles);
  const config = configOf(settings, keys);
  return {
    config: { ...config, profile: activeProfile(config.profile, profiles) },
    profiles,
  };
}

// why: Settings picks a new custom profile right after saving it; that pick can arrive before this window has read the new file.
const pendingProfile = createPendingProfile();
const firstSetup = engineSetup();
let knownProfiles = firstSetup.profiles;

const engine = createEngine({
  ...firstSetup,
  makeInjector: desktopInjectorFor(navigator.platform || navigator.userAgent),
  emit,
  openAiConnect: browserConnect,
  deepgramConnect: deepgramBrowserConnect,
  micBlockedNote:
    "Microphone blocked or missing. Open Settings, pick a mic, then press Start.",
  noTargetNote:
    'Set "window title contains" in Settings to use Live mode with this profile.',
  noProgramNote:
    'Live mode waits until the office checks the dental program. Find its file name (for example in Task Manager), then enter it under "program file name" in Settings. List more than one with commas (chrome.exe, msedge.exe).',
  noBaaNote:
    "Live mode is off until the office confirms a signed HIPAA BAA with the chosen speech service. Confirm it in Settings, or use Practice mode.",
});

function emit(message: EngineMessage): void {
  if (message.type === "state") {
    view = message as unknown as View;
    render();
    mic.sync();
  } else if (message.type === "earcon") earcon(String(message.kind));
  void tauri.event.emit("engine-out", message);
}

function render(): void {
  if (!view) return;
  el("frame").dataset.status = view.status;
  el("go").dataset.on = String(view.listening);
  el("goText").textContent = view.listening ? "Stop" : "Start";
  const label = el("label");
  const note = view.note || micNote || sideNote;
  label.textContent = (note || view.status).toLowerCase();
  label.title = note;
  label.dataset.tone = view.note.startsWith("Paused")
    ? "bad"
    : note
      ? "warn"
      : "";
  el("strip").textContent = view.recent.slice(-6).join(" ");
}

function drawEq(): void {
  level *= 0.86;
  dots.forEach((dot, i) => {
    const col = i % COLS;
    const row = Math.floor(i / COLS);
    const half = Math.round(level * SHAPE[col] * (ROWS / 2 + 0.5));
    dot.classList.toggle("on", Math.abs(row - (ROWS - 1) / 2) < half);
  });
  requestAnimationFrame(drawEq);
}

function earcon(kind: string): void {
  if (!audio) return;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  const tick = kind !== "buzz";
  osc.type = tick ? "sine" : "square";
  osc.frequency.value = kind === "ready" ? 1200 : tick ? 1800 : 140;
  const now = audio.currentTime;
  const length = tick ? 0.03 : 0.22;
  gain.gain.setValueAtTime(tick ? 0.08 : 0.05, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + length);
  osc.connect(gain).connect(audio.destination);
  osc.start(now);
  osc.stop(now + length);
}

function captureNode(ctx: AudioContext): Promise<AudioWorkletNode> {
  capture ??= makeCaptureNode(ctx).catch((error: unknown) => {
    capture = null;
    throw error;
  });
  return capture;
}

async function makeCaptureNode(ctx: AudioContext): Promise<AudioWorkletNode> {
  await ctx.audioWorklet.addModule("js/mic-worklet.js");
  const node = new AudioWorkletNode(ctx, "mic-capture");
  const batch = Math.round((FRAMES_PER_SEND * ctx.sampleRate) / SAMPLE_RATE);
  node.port.addEventListener("message", ({ data }: { data: Float32Array }) => {
    level = Math.max(level, levelOf(data));
    if (!engine.isListening()) return;
    pending.push(data);
    pendingLength += data.length;
    if (pendingLength >= batch) {
      engine.sendAudio(
        toPcm16(resample(merge(pending, pendingLength), ctx.sampleRate)),
      );
      pending = [];
      pendingLength = 0;
    }
  });
  node.port.start();
  // why: without a muted path to the speakers, WebView2 can stop calling process().
  const mute = ctx.createGain();
  mute.gain.value = 0;
  node.connect(mute).connect(ctx.destination);
  return node;
}

async function openMic(): Promise<MicHandle> {
  audio ??= new AudioContext();
  await audio.resume();
  const ctx = audio;
  const node = await captureNode(ctx);
  // why: "ideal" falls back to the default mic when the saved one is unplugged.
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: settings.mic ? { ideal: settings.mic } : undefined,
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
    },
  });
  let source: MediaStreamAudioSourceNode | null = null;
  const micTrack = stream.getAudioTracks()[0];
  const handle: MicHandle = {
    deviceId: micTrack?.getSettings().deviceId,
    start() {
      source = ctx.createMediaStreamSource(stream);
      source.connect(node);
      // why: a USB mic pulled out ends its track; the mic sync opens another one.
      micTrack?.addEventListener("ended", () => mic.handleTrackEnded(handle));
    },
    close() {
      source?.disconnect();
      for (const track of stream.getTracks()) track.stop();
      pending = [];
      pendingLength = 0;
    },
  };
  return handle;
}

// why: replies to enumerateDevices can come back out of order; only the newest list reaches the mic sync.
let deviceChangeSeq = 0;

// why: a USB mic plugged in or out; device ids only, never labels, go to the mic sync.
async function onDeviceChange(): Promise<void> {
  const mine = ++deviceChangeSeq;
  const devices = await navigator.mediaDevices.enumerateDevices();
  if (mine !== deviceChangeSeq) return;
  mic.handleDeviceChange(
    devices.filter((d) => d.kind === "audioinput").map((d) => d.deviceId),
    settings.mic,
  );
}

async function applyHotkey(): Promise<void> {
  const hotkey = configOf(settings).hotkey;
  const shortcut = formatTauriShortcut(hotkey);
  if (!shortcut) {
    sideNote = `Hotkey ${hotkey} cannot be used; pick an F-key, pedal key, or Ctrl/Alt/Shift combo in Settings.`;
    render();
    return;
  }
  try {
    await tauri.core.invoke("set_hotkey", { hotkey: shortcut });
    if (sideNote.startsWith("Hotkey")) {
      sideNote = "";
      render();
    }
  } catch {
    sideNote = `Hotkey ${hotkey} is taken; pick another in Settings.`;
    render();
  }
}

el("go").addEventListener("click", () => {
  engine.toggle();
});
el("gear").addEventListener("click", () => {
  void tauri.core.invoke("show_settings");
});
el("hide").addEventListener("click", () => {
  void tauri.core.invoke("hide_pill");
});

void tauri.event.listen("hotkey", () => {
  engine.pressHotkey();
});
void tauri.event.listen("hotkey-release", () => {
  engine.releaseHotkey();
});
navigator.mediaDevices.addEventListener("devicechange", () => {
  void onDeviceChange().catch(() => {});
});
void tauri.event.listen<Record<string, unknown>>("engine-in", ({ payload }) => {
  pendingProfile.note(payload, knownProfiles);
  engine.handle(payload);
});
const reloadSettings = createReloadRunner(
  async () => ({
    read: await readSettings(settings),
    nextKeys: await readKeys(),
  }),
  async ({ read, nextKeys }) => {
    settings = read.settings;
    keys = nextKeys;
    mic.stop();
    const setup = engineSetup();
    knownProfiles = setup.profiles;
    engine.reconfigure(setup.config, setup.profiles);
    const picked = pendingProfile.take(setup.profiles);
    if (picked) engine.handle({ type: "profile", name: picked });
    engine.setConfigBlock(read.block);
    await applyHotkey();
  },
);

void tauri.event.listen("settings-changed", () => {
  void reloadSettings().catch(() => {
    engine.setConfigBlock(SETTINGS_UNREAD_NOTE);
  });
});
void tauri.event.listen<string>("update-status", ({ payload }) => {
  sideNote = payload;
  render();
});

engine.setConfigBlock(firstRead.block);
void applyHotkey();
requestAnimationFrame(drawEq);
