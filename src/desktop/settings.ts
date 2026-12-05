import {
  isKeyVerified,
  parseProgramMatch,
  type Profile,
  type VerifiableKey,
} from "../keymap.ts";
import type { Action } from "../parser.ts";
import {
  SITES_PER_TOOTH,
  applyToChart,
  createDrill,
  drillLine,
  emptyChart,
  teethIn,
  type Drill,
} from "../chart.ts";
import { captureHotkeyFromEvent } from "../hotkey.ts";
import { LIVE_LOCK, NOT_LEGAL_ADVICE, baaGuidanceFor } from "./baa-guidance.ts";
import { parseBaaAck, pickProvider, type Provider } from "../config.ts";
import {
  activeProfile,
  clearKeys,
  configOf,
  isShippedProfile,
  loadKeyStatus,
  loadSettings,
  PLAINTEXT_KEY_WARNING,
  profilesSafe,
  saveSettings,
  tauri,
  tenToFifteenChoices,
  type KeyStatus,
  type Settings,
} from "./host.ts";
import {
  BAD_HOTKEY,
  UNKNOWN_KEYS as UNKNOWN,
  formEdits,
  createMicList,
  onFormFields,
  saveForm,
  showKeyStatus,
  type MicInput,
  type MicView,
  type SettingsForm,
} from "./save-form.ts";
import {
  KEY_TEST_STEPS,
  MARKED,
  createOnboarding,
  keyTestSignature,
  testerPreview,
  testerProfile,
  canMarkTarget,
  withVerifiedFlag,
  type KeyTestStep,
} from "./onboarding.ts";
import {
  IMPORT_MAX_BYTES,
  PATIENT_TITLE_ERROR,
  createCustomProfile,
  deleteCustomProfile,
  duplicateProfile,
  exportProfileJson,
  importProfileJson,
} from "./custom-profiles.ts";
import {
  SETTINGS_BUSY,
  SETTINGS_READ_ERROR,
  SETTINGS_RELOADED,
  createSettingsState,
  saveMode,
} from "./settings-state.ts";
import { commitCheck, createDeleteButton } from "./settings-actions.ts";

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
let chart = emptyChart();
let drill: Drill | null = null;
// why: Mark verified is allowed only for the exact keys and target a passing test just sent.

const send = (message: Record<string, unknown>): void => {
  void tauri.event.emit("engine-in", message);
};

// why: the label field is switched off for a shipped profile, so its label is never saved as an edit.
function keyFields(): HTMLInputElement[] {
  return [
    ...document.querySelectorAll<HTMLInputElement>("[data-key]:not(:disabled)"),
  ];
}

const allProfiles = () =>
  profilesSafe(settings.profileEdits, settings.customProfiles);

const form: SettingsForm = {
  field: (id) => el<HTMLInputElement>(id),
  keyFields,
  baaAck: () => el("baaAck").checked,
  hotkeyMode: () => el<HTMLSelectElement>("hotkeyMode").value,
};

const invoke = <T>(command: string, args?: Record<string, unknown>) =>
  tauri.core.invoke<T>(command, args);

const onboarding = createOnboarding({
  view: {
    testStatus: (text) => {
      el("testStatus").textContent = text;
    },
    detectStatus: (text) => {
      el("detectStatus").textContent = text;
    },
    detectTone: (tone) => {
      el("detectStatus").dataset.tone = tone;
    },
    showDetectCancel: (shown) => {
      el("detectCancel").hidden = !shown;
    },
    showUseProgram: (shown) => {
      el("useProgram").hidden = !shown;
    },
    setProgramMatch: (name) => {
      keyInput("program_match").value = name;
    },
    render: () => renderTester(),
  },
  invoke,
  profile: () => currentProfile(),
  filters: () => ({
    windowMatch: keyInput("window_match").value.trim(),
    programMatch: parseProgramMatch(keyInput("program_match").value).join(","),
  }),
});

const NAMES: Record<Provider, string> = {
  deepgram: "Deepgram",
  openai: "OpenAI",
};

function chosenProvider(): Provider {
  return el<HTMLSelectElement>("provider").value === "openai"
    ? "openai"
    : "deepgram";
}

// why: the checkbox and badge always speak for the service in the dropdown, read from what is saved (INV-7).
function fillBaa(): void {
  const provider = chosenProvider();
  const baaSaved = parseBaaAck(settings.env.PERIOKEY_BAA_ACK).includes(
    provider,
  );
  el("baaLabel").textContent =
    `the office has a signed HIPAA BAA with ${NAMES[provider]}`;
  el("baaAck").checked = baaSaved;
  const badge = el("baaBadge");
  badge.textContent = baaSaved
    ? "BAA saved: live mode allowed"
    : "no BAA saved: live mode stays off";
  badge.dataset.tone = baaSaved ? "ok" : "warn";
  fillBaaGuide(provider);
}

function textElement(tag: string, text: string): HTMLElement {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function fillBaaGuide(provider: Provider): void {
  const guide = baaGuidanceFor(provider);
  const steps = document.createElement("ol");
  steps.append(...guide.steps.map((step) => textElement("li", step)));
  el("baaGuide").replaceChildren(
    textElement("h3", guide.title),
    steps,
    textElement("p", `${guide.note} ${LIVE_LOCK}`),
    textElement("p", NOT_LEGAL_ADVICE),
  );
}

// why: the warning is fixed text only, never a key or the file, and it tells the person why Live mode is paused (INV-5).
function showPlaintextKeyWarning(): void {
  let warning = document.getElementById("plaintextKeyWarning");
  if (!warning) {
    warning = textElement("p", PLAINTEXT_KEY_WARNING);
    warning.id = "plaintextKeyWarning";
    warning.className = "msg";
    warning.dataset.tone = "warn";
    el("micHint").after(warning);
  }
  warning.hidden = !settings.plaintextKeyRemaining;
}

// why: after a reload the dropdown must show the saved profile, not the one from a stale read.
function fillForm(savedProfile = false): void {
  const config = configOf(settings);
  // why: same rule as configOf, so the dropdown shows the service the pill will use.
  el<HTMLSelectElement>("provider").value =
    pickProvider(settings.env.STT_PROVIDER, saved) ?? "deepgram";
  showKeyStatus(form, saved);
  showPlaintextKeyWarning();
  fillBaa();
  el("hotkey").value = config.hotkey;
  el<HTMLSelectElement>("hotkeyMode").value = config.hotkeyMode;
  fillProfiles((savedProfile ? undefined : view?.profile) ?? config.profile);
}

function fillProfiles(wanted: string): void {
  const profiles = allProfiles();
  const select = el<HTMLSelectElement>("profile");
  select.replaceChildren(
    ...[...profiles.values()].map((p) => new Option(p.label, p.name)),
  );
  select.value = activeProfile(wanted, profiles);
  fillKeys(profiles.get(select.value));
}

const deleteButton = createDeleteButton((text) => {
  el("deleteProfile").textContent = text;
});

function fillKeys(profile: Profile | undefined): void {
  if (!profile) return;
  el("keysHeading").textContent = `${profile.label} keys`;
  const custom = !isShippedProfile(profile.name);
  el("labelField").hidden = !custom;
  keyInput("label").disabled = !custom;
  el("deleteProfile").hidden = !custom;
  deleteButton.reset();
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
  renderTester();
}

// why: WebView2 hides mic names and ids until the mic is allowed once, so ask here and close it.
async function allowMic(): Promise<void> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  for (const track of stream.getTracks()) track.stop();
}

// why: Settings starts hidden; asking for the mic then would pop an OS prompt nobody asked for.
let micsHidden = false;

async function readMics(): Promise<MicInput[]> {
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
  return devices.filter((d) => d.kind === "audioinput");
}

function showMics(mics: MicView): void {
  const select = el<HTMLSelectElement>("mic");
  select.replaceChildren(
    ...mics.options.map((o) => new Option(o.label, o.value)),
  );
  select.value = mics.value;
  const hint = el("micHint");
  hint.hidden = !mics.hint;
  hint.textContent = mics.hint;
}

const listMics = createMicList({
  read: readMics,
  savedMic: () => settings.mic,
  show: showMics,
});

function reloaded(): void {
  settings = settingsState.current();
  fillForm(true);
  void listMics.reload();
}

function saveControls(): HTMLButtonElement[] {
  return [
    el<HTMLButtonElement>("save"),
    ...document.querySelectorAll<HTMLButtonElement>(
      "[data-mode], [data-write]",
    ),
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
      // why: a new saved mic drops the old unplugged choice and its hint.
      void listMics();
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
  const status = drill?.status();
  const misses = new Set(status?.mismatches ?? []);
  const cells = [
    cell("tooth", "head"),
    cell(`buccal 1-${half}`, "head span split"),
    cell(`lingual ${half + 1}-${SITES_PER_TOOTH}`, "head span"),
  ];
  for (let tooth = 0; tooth < teethIn(chart); tooth += 1) {
    cells.push(cell(String(tooth + 1), "tooth"));
    for (let site = 0; site < SITES_PER_TOOTH; site += 1) {
      const index = tooth * SITES_PER_TOOTH + site;
      const box = cell(chart.values[index], site === half - 1 ? "split" : "");
      box.classList.toggle("cursor", index === chart.path[chart.cursor]);
      box.classList.toggle("bleed", chart.bleed.has(index));
      box.classList.toggle("miss", misses.has(index));
      cells.push(box);
    }
  }
  el("grid").replaceChildren(...cells);
  el("drill").textContent = status ? drillLine(status) : "";
  el("drill").hidden = !status;
  el("drillToggle").textContent = drill
    ? "end full-mouth drill"
    : "full-mouth drill (32 teeth)";
}

function resetChart(withDrill: boolean): void {
  drill = withDrill ? createDrill() : null;
  chart = drill ? drill.chart : emptyChart();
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
      const actions = payload.actions as Action[];
      const note = drill ? drill.apply(actions) : applyToChart(chart, actions);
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
  onboarding.switchProfile();
  fillKeys(allProfiles().get(name));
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
el("drillToggle").addEventListener("click", () => {
  resetChart(!drill);
  renderChart();
  send({ type: "clear" });
});
el("clear").addEventListener("click", () => {
  resetChart(drill !== null);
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

function profileName(): string {
  return el<HTMLSelectElement>("profile").value;
}

function currentProfile(): Profile | string {
  return testerProfile(settings, profileName(), form);
}

function keyInput(name: string): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>(
    `[data-key="${name}"]`,
  );
  if (!found) throw new Error(`missing ${name} field`);
  return found;
}

function makeButton(text: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "btn";
  b.textContent = text;
  b.addEventListener("click", onClick);
  return b;
}

function testerRow(step: KeyTestStep, profile: Profile | string): HTMLElement {
  const row = document.createElement("div");
  row.className = "tester-row";
  const what = document.createElement("span");
  what.className = "what";
  const preview = document.createElement("code");
  preview.textContent = testerPreview(step.id, profile);
  what.append(`${step.label}: `, preview);
  const badge = document.createElement("span");
  badge.className = "badge";
  const verified =
    typeof profile !== "string" && isKeyVerified(profile, step.field);
  badge.textContent = verified ? "verified" : "unverified";
  badge.dataset.tone = verified ? "ok" : "warn";
  const sendButton = makeButton(
    "send test (3s)",
    () => void onboarding.sendTest(step),
  );
  sendButton.disabled = onboarding.testing;
  const mark = makeButton("mark verified", () => void markStep(step, true));
  const unmark = makeButton("unmark", () => void markStep(step, false));
  mark.dataset.write = "";
  unmark.dataset.write = "";
  mark.hidden = verified;
  unmark.hidden = !verified;
  mark.disabled = settingsState.busy();
  unmark.disabled = settingsState.busy();
  row.append(what, badge, sendButton, mark, unmark);
  return row;
}

function renderTester(): void {
  const profile = currentProfile();
  el("tester").replaceChildren(
    ...KEY_TEST_STEPS.map((step) => testerRow(step, profile)),
  );
  const cancel = makeButton("cancel", () => onboarding.cancelTest());
  cancel.hidden = !onboarding.testing;
  el("tester").append(cancel);
  el("markTarget").hidden = !canMarkTarget(onboarding.detected, profile);
}

// why: a check, like Save, writes from the file as it is now and keeps hidden fields; the pill hears of it at once.
async function saveCheck(
  fields: VerifiableKey[],
  verified: boolean,
  stillTested: (profile: Profile) => boolean,
): Promise<string> {
  const base = await settingsState.beforeWrite();
  if (!base) return SETTINGS_READ_ERROR;
  if (base.reloaded) {
    reloaded();
    return SETTINGS_RELOADED;
  }
  const profile = currentProfile();
  if (typeof profile === "string") return profile;
  if (verified && !stillTested(profile))
    return "Run a passing test first. If the keys or the window changed since then, test again.";
  const next = withVerifiedFlag(
    settings,
    profileName(),
    formEdits(form),
    onFormFields(form),
    fields,
    verified,
  );
  if (typeof next === "string") return next;
  return commitCheck(next, verified ? MARKED : "Unmarked.", {
    save: saveSettings,
    keep: (kept) => {
      settings = kept;
      settingsState.set(kept);
    },
    refreshProfiles: fillProfiles,
    currentProfile: profileName,
    announce: () => tauri.event.emit("settings-changed"),
  });
}

// why: new, duplicate, delete, and import write from the file as it is now, like Save, then the pill and the dropdown move to the result.
async function profileWrite(
  change: (current: Settings) => Settings | string,
  done: string,
): Promise<string> {
  const base = await settingsState.beforeWrite();
  if (!base) return SETTINGS_READ_ERROR;
  if (base.reloaded) {
    reloaded();
    return SETTINGS_RELOADED;
  }
  const next = change(settings);
  if (typeof next === "string") return next;
  try {
    await saveSettings(next);
  } catch {
    return "Could not save the profile. Try again.";
  }
  settings = next;
  settingsState.set(next);
  onboarding.switchProfile();
  fillProfiles(next.env.PMS_PROFILE ?? "eaglesoft");
  await tauri.event.emit("settings-changed");
  send({ type: "profile", name: profileName() });
  return done;
}

const ADDED =
  "Saved as a new profile. Its keys are unverified: test each one before Live mode.";

el("newProfile").addEventListener("click", () => {
  void oneWrite(async () => {
    const note = await profileWrite(
      (current) => createCustomProfile(current, el("newLabel").value),
      ADDED,
    );
    if (note === ADDED) el("newLabel").value = "";
    return note;
  });
});
el("duplicateProfile").addEventListener("click", () => {
  const source = profileName();
  const label = el("newLabel").value.trim();
  void oneWrite(async () => {
    const note = await profileWrite(
      (current) => duplicateProfile(current, source, label || undefined),
      ADDED,
    );
    if (note === ADDED) el("newLabel").value = "";
    return note;
  });
});
el("deleteProfile").addEventListener("click", () => {
  const name = profileName();
  deleteButton.press(name, () =>
    oneWrite(() =>
      profileWrite(
        (current) => deleteCustomProfile(current, name),
        "Profile deleted.",
      ),
    ),
  );
});
el("importProfile").addEventListener("change", (event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  if (file.size > IMPORT_MAX_BYTES) {
    el("saved").textContent =
      `That file is larger than ${IMPORT_MAX_BYTES / 1024} KB, so nothing was imported.`;
    return;
  }
  void oneWrite(async () => {
    const text = await file.text().catch(() => null);
    if (text === null) return "Could not read that file. Try again.";
    return await profileWrite(
      (current) => importProfileJson(current, text),
      ADDED,
    );
  });
});
el("exportProfile").addEventListener("click", () => {
  const profile = currentProfile();
  if (typeof profile === "string") {
    el("saved").textContent = profile;
    return;
  }
  let json: string;
  try {
    json = exportProfileJson(profile);
  } catch (error) {
    // why: only the fixed patient-title text is shown; other errors could quote a field value (INV-3).
    el("saved").textContent =
      error instanceof Error && error.message === PATIENT_TITLE_ERROR
        ? PATIENT_TITLE_ERROR
        : "Fix the keys above, then export again.";
    return;
  }
  const url = URL.createObjectURL(
    new Blob([json], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `${profile.name}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  el("saved").textContent =
    "Exported. The file holds no API keys, and its keys are marked unverified.";
});

async function markStep(step: KeyTestStep, verified: boolean): Promise<void> {
  await oneWrite(() =>
    saveCheck(
      [step.field],
      verified,
      (profile) =>
        onboarding.testedSignature(step.id) ===
        keyTestSignature(step.id, profile),
    ),
  );
  el("testStatus").textContent = el("saved").textContent;
  renderTester();
}

el("detect").addEventListener("click", () => void onboarding.detect());
el("detectCancel").addEventListener("click", () => onboarding.cancelDetect());
el("useProgram").addEventListener("click", () => onboarding.useProgram());
el("markTarget").addEventListener("click", () => {
  void oneWrite(() =>
    saveCheck(["window_match", "program_match"], true, (profile) =>
      canMarkTarget(onboarding.detected, profile),
    ),
  ).then(() => onboarding.targetMarked(el("saved").textContent ?? ""));
});
el("keys").addEventListener("input", () => renderTester());
el("keys").addEventListener("change", () => renderTester());
el<HTMLSelectElement>("provider").addEventListener("change", () => fillBaa());

const HOTKEY_HINT = el("hotkeyHint").textContent ?? "";
let stopCapture: (() => void) | null = null;

// why: capture waits past a lone Ctrl, Alt, or Shift for the real key; Escape cancels and keeps the old hotkey.
function captureHotkey(): void {
  stopCapture?.();
  const hint = el("hotkeyHint");
  hint.textContent = "Press the key or step on the pedal now. Escape cancels.";
  const onKey = (event: KeyboardEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") return finish(HOTKEY_HINT);
    if (["Control", "Alt", "Shift", "Meta"].includes(event.key)) return;
    const hotkey = captureHotkeyFromEvent(event);
    if (!hotkey) return finish(BAD_HOTKEY);
    el("hotkey").value = hotkey;
    finish(`Captured ${hotkey}. Press save to use it.`);
  };
  // why: clicking elsewhere or leaving the window cancels, so a later key press is never taken as the hotkey.
  const onAway = (event: Event): void => {
    if (
      event.type === "pointerdown" &&
      el("captureHotkey").contains(event.target as Node)
    )
      return;
    finish(HOTKEY_HINT);
  };
  const finish = (text: string): void => {
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("blur", onAway);
    window.removeEventListener("pointerdown", onAway, true);
    stopCapture = null;
    hint.textContent = text;
  };
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("blur", onAway);
  window.addEventListener("pointerdown", onAway, true);
  stopCapture = () => finish(HOTKEY_HINT);
}
el("captureHotkey").addEventListener("click", captureHotkey);

fillForm();
if (settingsState.unread()) el("saved").textContent = SETTINGS_READ_ERROR;
void listMics();
renderChart();
renderLog();
send({ type: "hello" });
