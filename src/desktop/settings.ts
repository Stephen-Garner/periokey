import { isKeyVerified, type Profile, type VerifiableKey } from "../keymap.ts";
import type { Action } from "../parser.ts";
import { SITES_PER_TOOTH, TEETH, applyToChart, emptyChart } from "../chart.ts";
import { pickProvider } from "../config.ts";
import {
  clearKeys,
  configOf,
  loadKeyStatus,
  loadSettings,
  profilesSafe,
  saveSettings,
  tauri,
  tenToFifteenChoices,
  type KeyStatus,
  type Settings,
} from "./host.ts";
import {
  UNKNOWN_KEYS as UNKNOWN,
  saveForm,
  showKeyStatus,
  type SettingsForm,
} from "./save-form.ts";
import {
  SETTINGS_BUSY,
  SETTINGS_READ_ERROR,
  SETTINGS_RELOADED,
  createSettingsState,
  saveMode,
} from "./settings-state.ts";

type View = {
  status: string;
  mode: "practice" | "live";
  profile: string;
  note: string;
};
type Heard = {
  text: string;
  ai: boolean;
  verdict: string;
  reason: string;
  depths: number;
  timing: { speechMs?: number; gapMs?: number; latencyMs?: number };
};

const el = <T extends HTMLElement = HTMLInputElement>(id: string): T => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`missing #${id}`);
  return found as T;
};

const settingsState = await createSettingsState(() => loadSettings());
let settings: Settings = settingsState.current();
let saved: KeyStatus = await loadKeyStatus().catch(() => UNKNOWN);
let view: View | null = null;
let log: Heard[] = [];
const chart = emptyChart();

const send = (message: Record<string, unknown>): void => {
  void tauri.event.emit("engine-in", message);
};

function keyFields(): HTMLInputElement[] {
  return [...document.querySelectorAll<HTMLInputElement>("[data-key]")];
}

const form: SettingsForm = {
  field: (id) => el<HTMLInputElement>(id),
  keyFields,
};

// why: after a reload the dropdown must show the saved profile, not the one from a stale read.
function fillForm(savedProfile = false): void {
  const config = configOf(settings);
  // why: same rule as configOf, so the dropdown shows the service the pill will use.
  el<HTMLSelectElement>("provider").value =
    pickProvider(settings.env.STT_PROVIDER, saved) ?? "deepgram";
  showKeyStatus(form, saved);
  el("hotkey").value = config.hotkey;
  const profiles = profilesSafe(settings.profileEdits);
  const select = el<HTMLSelectElement>("profile");
  select.replaceChildren(
    ...[...profiles.values()].map((p) => new Option(p.label, p.name)),
  );
  select.value = (savedProfile ? undefined : view?.profile) ?? config.profile;
  fillKeys(profiles.get(select.value));
}

function fillKeys(profile: Profile | undefined): void {
  if (!profile) return;
  el("keysHeading").textContent = `${profile.label} keys`;
  for (const badge of document.querySelectorAll<HTMLElement>("[data-verified]"))
    badge.hidden = isKeyVerified(
      profile,
      badge.dataset.verified as VerifiableKey,
    );
  for (const select of document.querySelectorAll<HTMLSelectElement>(
    '[data-key="ten_to_fifteen"]',
  ))
    select.replaceChildren(
      ...tenToFifteenChoices(profile).map((s) => new Option(s, s)),
    );
  for (const field of keyFields())
    field.value = String(profile[field.dataset.key as keyof Profile] ?? "");
}

// why: WebView2 hides mic names and ids until the mic is allowed once, so ask here and close it.
async function allowMic(): Promise<void> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  for (const track of stream.getTracks()) track.stop();
}

// why: Settings starts hidden; asking for the mic then would pop an OS prompt nobody asked for.
let micsHidden = false;

async function listMics(): Promise<void> {
  let devices = await navigator.mediaDevices.enumerateDevices();
  const namesHidden = devices.some(
    (d) => d.kind === "audioinput" && !d.deviceId,
  );
  micsHidden = namesHidden && document.hidden;
  if (namesHidden && !micsHidden) {
    await allowMic().catch(() => {
      el("saved").textContent = "Allow the microphone to choose one.";
    });
    devices = await navigator.mediaDevices.enumerateDevices();
  }
  const inputs = devices.filter((d) => d.kind === "audioinput");
  const select = el<HTMLSelectElement>("mic");
  select.replaceChildren(
    new Option("System default", ""),
    ...inputs.map(
      (d, i) => new Option(d.label || `Microphone ${i + 1}`, d.deviceId),
    ),
  );
  select.value = settings.mic;
}

function reloaded(): void {
  settings = settingsState.current();
  fillForm(true);
  el<HTMLSelectElement>("mic").value = settings.mic;
}

function saveControls(): HTMLButtonElement[] {
  return [
    el<HTMLButtonElement>("save"),
    ...document.querySelectorAll<HTMLButtonElement>("[data-mode]"),
  ];
}

// why: Save and the mode buttons stay off until a pending write ends and the form shows its result.
async function oneWrite(work: () => Promise<string>): Promise<void> {
  const note = await settingsState.exclusive(async () => {
    for (const button of saveControls()) button.disabled = true;
    try {
      return await work();
    } finally {
      for (const button of saveControls()) button.disabled = false;
    }
  });
  el("saved").textContent = note;
}

async function save(): Promise<string> {
  const base = await settingsState.beforeWrite();
  if (!base) return SETTINGS_READ_ERROR;
  if (base.reloaded) {
    reloaded();
    return SETTINGS_RELOADED;
  }
  return await saveForm({
    form,
    settings,
    keysSaved: (status) => {
      saved = status;
    },
    refill: (next) => {
      settings = next;
      settingsState.set(next);
      fillForm();
    },
    announce: () => tauri.event.emit("settings-changed"),
  });
}

function renderState(): void {
  if (!view) return;
  el("status").textContent = view.status.toLowerCase();
  el("note").textContent = view.note;
  for (const button of document.querySelectorAll<HTMLElement>("[data-mode]"))
    button.setAttribute(
      "aria-pressed",
      String(button.dataset.mode === view.mode),
    );
  el("practice").hidden = view.mode !== "practice";
}

function cell(text: string, className = ""): HTMLDivElement {
  const div = document.createElement("div");
  div.textContent = text;
  div.className = className;
  return div;
}

function renderChart(): void {
  const half = SITES_PER_TOOTH / 2;
  const cells = [
    cell("tooth", "head"),
    cell(`buccal 1-${half}`, "head span split"),
    cell(`lingual ${half + 1}-${SITES_PER_TOOTH}`, "head span"),
  ];
  for (let tooth = 0; tooth < TEETH; tooth += 1) {
    cells.push(cell(String(tooth + 1), "tooth"));
    for (let site = 0; site < SITES_PER_TOOTH; site += 1) {
      const index = tooth * SITES_PER_TOOTH + site;
      const box = cell(chart.values[index], site === half - 1 ? "split" : "");
      box.classList.toggle("cursor", index === chart.cursor);
      box.classList.toggle("bleed", chart.bleed.has(index));
      cells.push(box);
    }
  }
  el("grid").replaceChildren(...cells);
}

function cadence(): string {
  const timed = log.filter((h) => h.timing.speechMs);
  const speech = timed.reduce((sum, h) => sum + (h.timing.speechMs ?? 0), 0);
  const nums = timed.reduce((sum, h) => sum + h.depths, 0);
  const gaps = log.flatMap((h) => h.timing.gapMs ?? []);
  const count = (v: string) => log.filter((h) => h.verdict === v).length;
  const speed = speech ? ((nums * 1000) / speech).toFixed(1) : "-";
  const pause = gaps.length
    ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length)
    : "-";
  return `phrases ${log.length} · ${speed} nums/sec · avg pause ${pause} ms · accepted ${count("accept")} / rejected ${count("reject")} / ignored ${count("ignore")}`;
}

function logLine(h: Heard): string {
  const t = h.timing;
  const times = [
    t.speechMs !== undefined && `${(t.speechMs / 1000).toFixed(1)}s speech`,
    t.gapMs !== undefined && `${t.gapMs}ms pause`,
    t.latencyMs !== undefined && `${t.latencyMs}ms latency`,
  ].filter(Boolean);
  const verdict =
    h.verdict === "accept"
      ? `accept (${h.depths} depths)`
      : h.reason
        ? `${h.verdict}: ${h.reason}`
        : h.verdict;
  return [`"${h.text}" → ${verdict}${h.ai ? " (nano)" : ""}`, ...times].join(
    " · ",
  );
}

function renderLog(): void {
  el("cadence").textContent = cadence();
  el("log").replaceChildren(
    ...log.slice(-20).map((h) => {
      const item = document.createElement("li");
      item.textContent = logLine(h);
      return item;
    }),
  );
}

await tauri.event.listen<Record<string, unknown>>(
  "engine-out",
  ({ payload }) => {
    if (payload.type === "state") {
      const first = view === null;
      view = payload as unknown as View;
      renderState();
      if (first) fillForm();
    } else if (payload.type === "entry" && view?.mode === "practice") {
      const note = applyToChart(chart, payload.actions as Action[]);
      if (note) el("note").textContent = note;
      renderChart();
    } else if (payload.type === "heard") {
      log.push(payload as unknown as Heard);
      renderLog();
    }
  },
);

for (const button of document.querySelectorAll<HTMLElement>("[data-mode]"))
  button.addEventListener("click", () => {
    if (settingsState.busy()) {
      el("saved").textContent = SETTINGS_BUSY;
      return;
    }
    const mode = button.dataset.mode ?? "practice";
    send({ type: "mode", mode });
    void oneWrite(async () => {
      const wasUnread = settingsState.unread();
      const note = await saveMode(settingsState, mode, (next) =>
        saveSettings(next),
      );
      if (wasUnread && !settingsState.unread()) reloaded();
      settings = settingsState.current();
      return note;
    });
  });
el<HTMLSelectElement>("profile").addEventListener("change", (event) => {
  const name = (event.target as HTMLSelectElement).value;
  send({ type: "profile", name });
  fillKeys(profilesSafe(settings.profileEdits).get(name));
});
el("save").addEventListener("click", () => {
  void oneWrite(save);
});
el("clearKeys").addEventListener("click", () => {
  void clearKeys()
    .then(async () => {
      saved = await loadKeyStatus().catch(() => UNKNOWN);
      fillForm();
      el("saved").textContent = "Saved keys cleared.";
      await tauri.event.emit("settings-changed");
    })
    .catch(() => {
      el("saved").textContent = "Could not clear the saved keys. Try again.";
    });
});
el<HTMLFormElement>("simulate").addEventListener("submit", (event) => {
  event.preventDefault();
  const text = el("phrase").value.trim();
  if (text) send({ type: "simulate", text });
  el("phrase").value = "";
});
el("clear").addEventListener("click", () => {
  Object.assign(chart, emptyChart());
  log = [];
  renderChart();
  renderLog();
  send({ type: "clear" });
});
// why: the clipboard can outlive the app, so only counts and timings are copied, never words.
function statLine(h: Heard): string {
  const t = h.timing;
  return [
    h.verdict,
    `${h.depths} depths`,
    h.ai ? "nano" : "",
    t.speechMs === undefined ? "" : `${t.speechMs}ms speech`,
    t.gapMs === undefined ? "" : `${t.gapMs}ms pause`,
    t.latencyMs === undefined ? "" : `${t.latencyMs}ms latency`,
  ]
    .filter(Boolean)
    .join(" · ");
}

el("copyLog").addEventListener("click", () => {
  void navigator.clipboard
    .writeText([cadence(), ...log.map(statLine)].join("\n"))
    .catch(() => {
      el("note").textContent = "Could not copy the log.";
    });
});
navigator.mediaDevices.addEventListener("devicechange", () => {
  void listMics();
});
const listMicsIfHidden = (): void => {
  if (!micsHidden || document.hidden) return;
  // why: visibilitychange and focus can fire back to back; only the first starts a mic ask.
  micsHidden = false;
  void listMics();
};
document.addEventListener("visibilitychange", listMicsIfHidden);
window.addEventListener("focus", listMicsIfHidden);

fillForm();
if (settingsState.unread()) el("saved").textContent = SETTINGS_READ_ERROR;
void listMics();
renderChart();
renderLog();
send({ type: "hello" });
