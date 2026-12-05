import {
  SITES_PER_TOOTH,
  applyToChart as applyActions,
  createDrill,
  drillLine,
  emptyChart,
  teethIn,
} from "./chart.js";
import { matchesBrowserHotkey } from "./hotkey.js";
import {
  createLatestRunner,
  createMicSwitch,
  createStartGate,
  startThenSend,
} from "./mic-sync.js";

const SAMPLE_RATE = 24000;
const FRAMES_PER_SEND = 2400;

const el = (id) => document.getElementById(id);
const socket = new WebSocket(`ws://${location.host}/ws`);
let state = null;
let audio = null;
let micStarted = false;
let captureNode = null;
let workletLoaded = null;
let chosenMic = "";
try {
  chosenMic = localStorage.getItem("micDevice") || "";
} catch {}
let pending = [];
let pendingLength = 0;
let log = [];
let floatWin = null;
let chart = emptyChart();
let drill = null;
let heldKey = null;

function audioContext() {
  // why: forcing 24 kHz can leave Chrome on macOS capturing silence; resample() converts instead.
  audio ??= new AudioContext();
  return audio;
}

function earcon(kind) {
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

function merge(chunks, length) {
  const out = new Float32Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

// why: browsers often run the mic at 44.1 or 48 kHz; the speech APIs expect 24 kHz.
function resample(input, fromRate) {
  if (fromRate === SAMPLE_RATE) return input;
  const ratio = fromRate / SAMPLE_RATE;
  const out = new Float32Array(Math.round(input.length / ratio));
  for (let i = 0; i < out.length; i += 1) {
    const pos = i * ratio;
    const j = Math.min(Math.floor(pos), input.length - 1);
    const next = input[Math.min(j + 1, input.length - 1)];
    out[i] = input[j] + (next - input[j]) * (pos - j);
  }
  return out;
}

function toPcm16(samples) {
  const out = new Int16Array(samples.length);
  samples.forEach((sample, i) => {
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  });
  return out;
}

function showLevel(chunk) {
  let sum = 0;
  for (const sample of chunk) sum += sample * sample;
  const rms = Math.sqrt(sum / chunk.length);
  // why: dB scale so quiet laptop mics still move the bar (-60 dB empty, 0 dB full).
  const db = 20 * Math.log10(rms + 1e-8);
  const width = `${Math.max(0, Math.min(100, ((db + 60) / 60) * 100))}%`;
  el("level").style.width = width;
  const floatLevel = floatWin?.document.getElementById("level");
  if (floatLevel) floatLevel.style.width = state?.listening ? width : "0";
}

async function captureNodeFor(ctx) {
  workletLoaded ??= ctx.audioWorklet
    .addModule("/mic-worklet.js")
    .catch((error) => {
      workletLoaded = null;
      throw error;
    });
  await workletLoaded;
  if (captureNode) return captureNode;
  const node = new AudioWorkletNode(ctx, "mic-capture");
  const batch = Math.round((FRAMES_PER_SEND * ctx.sampleRate) / SAMPLE_RATE);
  node.port.addEventListener("message", ({ data }) => {
    showLevel(data);
    // why: only the tab that pressed Start sends audio; the server also drops audio from any other tab.
    if (
      !state?.listening ||
      state.captureOwner === false ||
      socket.readyState !== WebSocket.OPEN
    ) {
      pending = [];
      pendingLength = 0;
      return;
    }
    pending.push(data);
    pendingLength += data.length;
    if (pendingLength >= batch) {
      const samples = resample(merge(pending, pendingLength), ctx.sampleRate);
      socket.send(toPcm16(samples).buffer);
      pending = [];
      pendingLength = 0;
    }
  });
  node.port.start();
  // why: without a muted path to the speakers, Safari and Chrome can stop calling process().
  const mute = ctx.createGain();
  mute.gain.value = 0;
  node.connect(mute).connect(ctx.destination);
  captureNode = node;
  return node;
}

// why: opens one mic and wires it to the capture node; closing it stops the tracks so the USB mic light goes off.
async function openMic(deviceId) {
  const ctx = audioContext();
  const node = await captureNodeFor(ctx);
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: deviceId ? { exact: deviceId } : undefined,
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
    },
  });
  const track = stream.getAudioTracks()[0];
  const source = ctx.createMediaStreamSource(stream);
  source.connect(node);
  const handle = {
    deviceId: track?.getSettings().deviceId,
    close() {
      source.disconnect();
      for (const t of stream.getTracks()) t.stop();
    },
  };
  track?.addEventListener("ended", () => {
    if (mics.current() === handle) void recoverMic();
  });
  return handle;
}

const mics = createMicSwitch({
  open: openMic,
  onFallback: () =>
    showNote("The chosen microphone is unplugged. Using the system default."),
  onBlocked: () => {
    micStarted = false;
    // why: a tab that does not hold capture must never pause the tab that does.
    if (state?.captureOwner !== false) sendJson({ type: "micBlocked" });
  },
});

async function resumeAudio() {
  if (!state || state.provider === "none") return;
  const ctx = audioContext();
  await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 300))]);
  if (ctx.state !== "running") throw new Error("audio is blocked");
}

async function startMic(restart = false) {
  await resumeAudio();
  await openChosenMic(restart);
}

async function openChosenMic(restart = false) {
  if (!state || state.provider === "none") return;
  if (micStarted && !restart) return;
  micStarted = true;
  try {
    if (await mics.open(chosenMic)) void listMics();
  } catch (error) {
    // why: a failed switch keeps the mic that was working; only with no mic at all is the mic not started.
    if (!mics.current()) micStarted = false;
    throw error;
  }
}

// why: a USB mic pulled mid-exam falls back to another mic; with none left, listening stops instead of sending silence.
async function recoverMic() {
  if (micStarted) await mics.recover(chosenMic);
}

// why: set by a device change, so only a real USB event (never a plain list refresh) tries the switch back.
let switchBack = false;

// why: enumerateDevices replies can come back out of order; only the newest list is shown and acted on.
const listMics = createLatestRunner(
  () => navigator.mediaDevices.enumerateDevices(),
  (devices) => {
    const inputs = devices.filter((d) => d.kind === "audioinput");
    const select = el("micDevice");
    select.replaceChildren(
      ...inputs.map(
        (d, i) => new Option(d.label || `Microphone ${i + 1}`, d.deviceId),
      ),
    );
    select.value = mics.current()?.deviceId || chosenMic || select.value;
    if (!switchBack) return;
    switchBack = false;
    // why: when the chosen USB mic is plugged back in, switch back to it; other USB events leave a working mic alone.
    if (micStarted)
      void mics.deviceChange(
        inputs.map((d) => d.deviceId),
        chosenMic,
      );
  },
);

function onDeviceChange() {
  switchBack = true;
  void listMics();
}

function sendJson(message) {
  if (socket.readyState === WebSocket.OPEN)
    socket.send(JSON.stringify(message));
}

// why: a pending Start is cancelled when another tab takes capture or listening changes (see the state handler).
const starts = createStartGate();

// why: Start opens the mic first, then sends; a Start cancelled while waiting sends nothing and keeps no mic.
async function startThen(message) {
  const live = starts.begin();
  try {
    await startThenSend({
      live,
      resume: resumeAudio,
      open: () => openChosenMic(),
      close: () => {
        // why: a tab that lost capture shuts the mic it just opened; the owner keeps it, as after a plain Stop.
        if (state?.captureOwner !== false) return;
        micStarted = false;
        mics.close();
      },
      send: () => {
        // why: in hold mode a release while the mic was opening already ended this press.
        const released =
          message.type === "hotkeyPress" &&
          state.hotkeyMode === "hold" &&
          heldKey === null;
        if (!released) sendJson(message);
      },
    });
  } catch (error) {
    if (live()) showNote(`Microphone error: ${error.message}`);
  }
}

async function toggle() {
  if (!state?.listening) return startThen({ type: "toggle" });
  sendJson({ type: "toggle" });
}

async function openFloat() {
  if (!("documentPictureInPicture" in window))
    return showNote(
      "The floating button needs Chrome or Edge 116 or newer. Use this tab instead.",
    );
  if (floatWin) return floatWin.focus();
  floatWin = await window.documentPictureInPicture.requestWindow({
    width: 250,
    height: 110,
  });
  const doc = floatWin.document;
  const css = doc.createElement("link");
  css.rel = "stylesheet";
  css.href = "/style.css";
  doc.head.append(css);
  doc.body.className = "floating";
  doc.body.innerHTML =
    '<button id="toggle" type="button" class="pill"></button><div class="meter" aria-hidden="true"><span id="level"></span></div><ol id="recent" class="recent"></ol>';
  doc.getElementById("toggle").addEventListener("click", () => void toggle());
  floatWin.addEventListener("pagehide", () => {
    floatWin = null;
  });
  if (state) renderFloat();
}

function renderFloat() {
  const doc = floatWin?.document;
  if (!doc) return;
  const button = doc.getElementById("toggle");
  button.textContent = `${state.status} · ${state.listening ? "Stop" : "Start"}`;
  button.dataset.status = state.status;
  if (!state.listening) doc.getElementById("level").style.width = "0";
  doc.getElementById("recent").replaceChildren(
    ...state.recent.slice(-6).map((value) => {
      const item = doc.createElement("li");
      item.textContent = value;
      return item;
    }),
  );
}

function showNote(text) {
  el("note").textContent = text;
  el("note").hidden = !text;
}

function applyToChart(actions) {
  const note = drill ? drill.apply(actions) : applyActions(chart, actions);
  if (note) showNote(note);
  renderChart();
  renderLog();
}

function cell(text, className = "") {
  const div = document.createElement("div");
  div.textContent = text;
  div.className = className;
  return div;
}

function renderChart() {
  const half = SITES_PER_TOOTH / 2;
  const status = drill?.status();
  const misses = new Set(status?.mismatches ?? []);
  const cells = [
    cell("Tooth", "head"),
    cell(`Buccal (1-${half})`, "head span split"),
    cell(`Lingual (${half + 1}-${SITES_PER_TOOTH})`, "head span"),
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

function cadence() {
  const timed = log.filter((h) => h.timing.speechMs);
  const speech = timed.reduce((sum, h) => sum + h.timing.speechMs, 0);
  const nums = timed.reduce((sum, h) => sum + h.depths, 0);
  const gaps = log.map((h) => h.timing.gapMs).filter((g) => g !== undefined);
  const count = (v) => log.filter((h) => h.verdict === v).length;
  return `Phrases: ${log.length} · Speed: ${speech ? ((nums * 1000) / speech).toFixed(1) : "-"} nums/sec · Avg pause: ${gaps.length ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : "-"} ms · Accepted: ${count("accept")} / Rejected: ${count("reject")} / Ignored: ${count("ignore")}`;
}

function logLine(h) {
  const t = h.timing;
  const times = [
    t.speechMs !== undefined && `${(t.speechMs / 1000).toFixed(1)}s speech`,
    t.gapMs !== undefined && `${t.gapMs}ms pause`,
    t.latencyMs !== undefined && `${t.latencyMs}ms latency`,
  ].filter(Boolean);
  const verdict =
    h.verdict === "accept"
      ? `accept (${h.depths} depths)`
      : h.verdict === "reject"
        ? `reject: ${h.reason}`
        : h.reason
          ? `ignore (${h.reason})`
          : "ignore";
  const via = h.ai ? " (nano)" : "";
  return [`"${h.text}" → ${verdict}${via}`, ...times].join(" · ");
}

function renderLog() {
  el("cadence").textContent = cadence();
  el("log").replaceChildren(
    ...log.slice(-20).map((h) => {
      const item = document.createElement("li");
      item.textContent = logLine(h);
      return item;
    }),
  );
}

function renderState() {
  el("status").textContent = state.status;
  el("status").dataset.status = state.status;
  el("toggle").textContent =
    `${state.listening ? "Stop" : "Start"} listening (${state.hotkey})`;
  el("provider").textContent =
    state.provider === "none"
      ? state.keyStatus
      : `${state.provider === "deepgram" ? "Deepgram Nova-3" : "OpenAI"}, ${state.keyStatus}`;
  el("target").textContent =
    state.mode === "practice"
      ? "Practice chart below (nothing is typed)"
      : `Types into: ${state.targetSet ? (state.profiles.find((p) => p.name === state.profile)?.label ?? "the dental software") : "(not set)"}`;
  const select = el("profile");
  if (select.options.length !== state.profiles.length) {
    select.replaceChildren(
      ...state.profiles.map((p) => new Option(p.label, p.name)),
    );
  }
  select.value = state.profile;
  for (const button of document.querySelectorAll("[data-mode]")) {
    button.setAttribute(
      "aria-checked",
      String(button.dataset.mode === state.mode),
    );
  }
  el("practice").hidden = state.mode !== "practice";
  el("mic").hidden = !state.listening || state.provider === "none";
  if (!state.listening) el("level").style.width = "0";
  showNote(state.note);
  el("recent").replaceChildren(
    ...state.recent.map((value) => {
      const item = document.createElement("li");
      item.textContent = value;
      return item;
    }),
  );
  renderFloat();
}

socket.addEventListener("message", ({ data }) => {
  const message = JSON.parse(data);
  if (message.type === "state") {
    const wasListening = state?.listening;
    state = message;
    if (state.captureOwner === false || state.listening !== wasListening)
      starts.cancel();
    renderState();
    // why: another tab holds capture, so this tab's mic closes, including one still opening.
    if (state.captureOwner === false && micStarted) {
      micStarted = false;
      mics.close();
    }
    if (state.listening && state.captureOwner && state.provider !== "none")
      startMic().catch(() => {
        if (state?.captureOwner !== false) sendJson({ type: "micBlocked" });
      });
  } else if (message.type === "earcon") {
    earcon(message.kind);
  } else if (message.type === "entry") {
    el("keys").textContent = message.keys.length
      ? message.keys.join("  ")
      : "none";
    if (state?.mode === "practice") applyToChart(message.actions);
  } else if (message.type === "heard") {
    el("heard").textContent = `Last heard: "${message.text}"`;
    log.push(message);
    renderLog();
  }
});
socket.addEventListener("close", () =>
  showNote("PerioKey stopped. Start it again in the terminal, then reload."),
);

el("toggle").addEventListener("click", toggle);
el("float").addEventListener("click", () =>
  openFloat().catch((error) =>
    showNote(`Could not open the floating button: ${error.message}`),
  ),
);
el("micDevice").addEventListener("change", (event) => {
  chosenMic = event.target.value;
  try {
    localStorage.setItem("micDevice", chosenMic);
  } catch {}
  if (micStarted)
    startMic(true).catch((error) =>
      showNote(`Microphone error: ${error.message}`),
    );
});
navigator.mediaDevices.addEventListener(
  "devicechange",
  () => void onDeviceChange(),
);
void listMics();
el("profile").addEventListener("change", (event) =>
  sendJson({ type: "profile", name: event.target.value }),
);
for (const button of document.querySelectorAll("[data-mode]")) {
  button.addEventListener("click", () =>
    sendJson({ type: "mode", mode: button.dataset.mode }),
  );
}
el("simulate").addEventListener("submit", (event) => {
  event.preventDefault();
  audioContext();
  const text = el("phrase").value.trim();
  if (text) sendJson({ type: "simulate", text });
  el("phrase").value = "";
});
function resetChart(withDrill) {
  drill = withDrill ? createDrill() : null;
  chart = drill ? drill.chart : emptyChart();
}

el("drillToggle").addEventListener("click", () => {
  resetChart(!drill);
  renderChart();
  sendJson({ type: "clear" });
});
el("clear").addEventListener("click", () => {
  resetChart(drill !== null);
  renderChart();
  log = [];
  renderLog();
  sendJson({ type: "clear" });
});
el("copyLog").addEventListener("click", () => {
  const text = [cadence(), ...log.map(logLine)].join("\n");
  navigator.clipboard
    .writeText(text)
    .catch(() => showNote("Could not copy the log."));
});
// why: a foot pedal held down repeats keydown; only the first press counts, and hold mode stops on release.
async function pressHotkey() {
  if (!state.listening) return startThen({ type: "hotkeyPress" });
  sendJson({ type: "hotkeyPress" });
}

function releaseHotkey() {
  if (heldKey === null) return;
  heldKey = null;
  sendJson({ type: "hotkeyRelease" });
}

document.addEventListener("keydown", (event) => {
  if (!state || state.globalHotkey) return;
  if (!matchesBrowserHotkey(event, state.hotkey)) return;
  event.preventDefault();
  if (event.repeat || heldKey !== null) return;
  heldKey = event.code || event.key;
  void pressHotkey();
});
document.addEventListener("keyup", (event) => {
  if ((event.code || event.key) === heldKey) releaseHotkey();
});
window.addEventListener("blur", releaseHotkey);

renderChart();
renderLog();
