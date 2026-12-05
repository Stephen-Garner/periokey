import {
  describeKey,
  encodeActions,
  parseProgramMatch,
  type Keystroke,
  type Profile,
  type VerifiableKey,
} from "../keymap.ts";
import type { Action } from "../parser.ts";
import {
  foldCustomEdits,
  profilesWith,
  type Invoke,
  type Settings,
} from "./host.ts";
import {
  formEdits as editsOnForm,
  keptFromEdit,
  onFormFields,
  type SettingsForm,
} from "./save-form.ts";
import {
  PATIENT_TITLE_ERROR,
  looksLikePatientWindowTitle,
} from "./custom-profiles.ts";

export { updateBaaAckEnv } from "../config.ts";

export type ElevationState =
  "standard" | "elevated" | "access_denied" | "unknown";
export type UipiStatus = "ok" | "blocked" | "unknown";

// why: only the program's file name and yes/no answers cross over; a window title or folder path can hold a patient name (INV-3).
export type ForegroundReport = {
  supported: boolean;
  hasWindow: boolean;
  programName: string | null;
  titleMatches: boolean;
  programMatches: boolean;
  selfElevated: boolean | null;
  targetElevation: ElevationState;
  uipiStatus: UipiStatus;
  // why: macOS only; null on Windows, where no Accessibility permission exists.
  accessibilityGranted: boolean | null;
};

const ELEVATIONS: readonly ElevationState[] = [
  "standard",
  "elevated",
  "access_denied",
  "unknown",
];
const UIPI: readonly UipiStatus[] = ["ok", "blocked", "unknown"];

const oneOf = <T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
): T => (allowed.includes(value as T) ? (value as T) : fallback);

// why: a name with a slash or backslash is a path, which can show a user or patient folder; a control character can hide one.
function safeProgramName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  // why: trimming first would strip a newline or tab before it is seen, so the raw text is checked.
  if ([...value].some((ch) => ch.charCodeAt(0) <= 0x1f || ch === "\u007f"))
    return null;
  const name = value.trim();
  if (!name || name.length > 260) return null;
  if (/[/\\]/.test(name)) return null;
  return name;
}

export function parseForegroundReport(raw: unknown): ForegroundReport {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<
    string,
    unknown
  >;
  const supported = r.supported === true;
  const hasWindow = supported && r.hasWindow === true;
  return {
    supported,
    hasWindow,
    programName: hasWindow ? safeProgramName(r.programName) : null,
    titleMatches: hasWindow && r.titleMatches === true,
    programMatches: hasWindow && r.programMatches === true,
    selfElevated: typeof r.selfElevated === "boolean" ? r.selfElevated : null,
    targetElevation: hasWindow
      ? oneOf(r.targetElevation, ELEVATIONS, "unknown")
      : "unknown",
    uipiStatus: hasWindow ? oneOf(r.uipiStatus, UIPI, "unknown") : "unknown",
    accessibilityGranted:
      supported && typeof r.accessibilityGranted === "boolean"
        ? r.accessibilityGranted
        : null,
  };
}

export async function detectForeground(
  windowMatch: string,
  programMatch: string,
  invoke: Invoke,
): Promise<ForegroundReport> {
  return parseForegroundReport(
    await invoke<unknown>("detect_foreground", { windowMatch, programMatch }),
  );
}

export const UIPI_WARNING =
  "Windows blocks PerioKey from typing into this program, because the program runs as administrator and PerioKey does not. Start both the same way (both normal is best), then try again.";

export const ACCESSIBILITY_WARNING =
  "macOS has not let PerioKey check windows or type. Open System Settings > Privacy & Security > Accessibility, turn on PerioKey, then try again.";

export function describeForeground(
  report: ForegroundReport,
  profileLabel: string,
): string {
  if (!report.supported)
    return "Window detection needs Windows or macOS. Practice mode works here.";
  if (report.accessibilityGranted === false) return ACCESSIBILITY_WARNING;
  if (!report.hasWindow)
    return `No window was in front. Click the ${profileLabel} window during the countdown, then try again.`;
  const program = report.programName ?? "a program PerioKey could not name";
  const lines = [
    `In front: ${program}.`,
    report.titleMatches
      ? "The window title matches the filter."
      : "The window title does not match the filter.",
    report.programMatches
      ? "The program file name matches."
      : "The program file name does not match.",
  ];
  // why: Windows admin blocking (UIPI) does not exist on macOS, so its notes would only confuse.
  if (report.accessibilityGranted === true) return lines.join(" ");
  if (report.uipiStatus === "blocked") lines.push(UIPI_WARNING);
  else if (report.uipiStatus === "unknown")
    lines.push(
      "PerioKey could not tell whether Windows lets it type into this program.",
    );
  return lines.join(" ");
}

export type KeyTestStepId =
  "digits" | "ten_to_fifteen" | "bleeding" | "undo" | "skip" | "prev_tooth";

export type KeyTestStep = {
  id: KeyTestStepId;
  field: VerifiableKey;
  label: string;
  actions: Action[];
};

const depth = (value: number): Action => ({ type: "depth", value });

export const KEY_TEST_STEPS: readonly KeyTestStep[] = [
  {
    id: "digits",
    field: "after_each_depth",
    label: "depths 3 2 3, with the key after each depth",
    actions: [depth(3), depth(2), depth(3)],
  },
  {
    id: "ten_to_fifteen",
    field: "ten_to_fifteen",
    label: "a 12 mm depth",
    actions: [depth(12)],
  },
  {
    id: "bleeding",
    field: "bleeding",
    label: "bleeding",
    actions: [{ type: "bleeding" }],
  },
  { id: "undo", field: "undo", label: "undo", actions: [{ type: "back" }] },
  { id: "skip", field: "skip", label: "skip", actions: [{ type: "skip" }] },
  {
    id: "prev_tooth",
    field: "prev_tooth",
    label: "previous tooth",
    actions: [{ type: "prev_tooth" }],
  },
];

export const KEY_TEST_MAX = 8;

export type KeyTestPlan =
  | { ok: true; keys: Keystroke[]; preview: string }
  | { ok: false; error: string };

export function keyTestStep(stepId: KeyTestStepId): KeyTestStep {
  const step = KEY_TEST_STEPS.find((s) => s.id === stepId);
  if (!step) throw new Error(`unknown key test ${stepId}`);
  return step;
}

export const CUSTOM_TEN_TO_FIFTEEN_NOTE =
  "A custom 10 to 15 list has six separate keys, one each for 10 to 15. One 12 mm test cannot check them all, so they stay unverified here.";

export function buildKeyTestPlan(
  stepId: KeyTestStepId,
  profile: Profile,
): KeyTestPlan {
  const step = keyTestStep(stepId);
  // why: a passing 12 test says nothing about the other five custom keys, so it must never unlock them.
  if (step.field === "ten_to_fifteen" && profile.ten_to_fifteen === "custom")
    return { ok: false, error: CUSTOM_TEN_TO_FIFTEEN_NOTE };
  const keys = encodeActions(step.actions, profile);
  if (!keys || keys.length === 0)
    return {
      ok: false,
      error: `No key is set for ${step.label} in ${profile.label}. Set one above first.`,
    };
  if (keys.length > KEY_TEST_MAX)
    return {
      ok: false,
      error: `The test for ${step.label} would send ${keys.length} keys; a test sends at most ${KEY_TEST_MAX}.`,
    };
  return { ok: true, keys, preview: keys.map(describeKey).join(" ") };
}

// why: a check holds only for the exact keys sent into the exact window and program, so marking compares against this.
export function keyTestSignature(
  stepId: KeyTestStepId,
  profile: Profile,
): string | null {
  const plan = buildKeyTestPlan(stepId, profile);
  if (!plan.ok) return null;
  return JSON.stringify([
    stepId,
    plan.keys,
    profile.window_match.trim(),
    parseProgramMatch(profile.program_match),
  ]);
}

export function targetSignature(profile: Profile): string {
  return JSON.stringify([
    profile.window_match.trim(),
    parseProgramMatch(profile.program_match),
  ]);
}

export type KeyTestResult = { ok: boolean; note: string };

function testReplyNote(reply: string, total: number, label: string): string {
  const lost = /^LOST_FOCUS (\d+)$/.exec(reply);
  if (lost)
    return `Stopped after ${lost[1]} of ${total} keys: the ${label} window was not in front. Click it during the countdown, then try again.`;
  const stopped = /^STOPPED (\d+)$/.exec(reply);
  if (stopped) return `Stopped after ${stopped[1]} of ${total} keys.`;
  return `The test did not type (${reply.replace(/^ERR /, "")}).`;
}

// why: Settings asks this before its countdown, so a test that cannot run refuses at once instead of after 3 seconds.
export function keyTestRefusal(
  stepId: KeyTestStepId,
  profile: Profile,
): string | null {
  if (
    !profile.window_match.trim() ||
    parseProgramMatch(profile.program_match).length === 0
  )
    return "Set the window title and the program file name first, so the test types only into the dental software.";
  const plan = buildKeyTestPlan(stepId, profile);
  return plan.ok ? null : plan.error;
}

// why: a test types into whatever is in front, so it must name the dental window and program first, like Live mode (INV-4).
export async function runKeyTest(
  stepId: KeyTestStepId,
  profile: Profile,
  invoke: Invoke,
): Promise<KeyTestResult> {
  const refusal = keyTestRefusal(stepId, profile);
  if (refusal) return { ok: false, note: refusal };
  const windowMatch = profile.window_match.trim();
  const programs = parseProgramMatch(profile.program_match);
  const plan = buildKeyTestPlan(stepId, profile);
  if (!plan.ok) return { ok: false, note: plan.error };
  let reply: string;
  try {
    reply = await invoke<string>("test_send_keys", {
      keys: plan.keys,
      delayMs: profile.inter_key_delay_ms,
      windowMatch,
      programMatch: programs.join(","),
    });
  } catch {
    return { ok: false, note: "Could not run the test. Try again." };
  }
  if (reply === "OK")
    return {
      ok: true,
      note: `Sent ${plan.preview}. If the chart shows it right, press Mark verified.`,
    };
  return {
    ok: false,
    note: testReplyNote(String(reply), plan.keys.length, profile.label),
  };
}

function mergedEdit(
  settings: Settings,
  profileName: string,
  formEdits: Partial<Profile>,
  onForm: Set<string>,
): Record<string, unknown> {
  return {
    ...formEdits,
    ...keptFromEdit(
      profileName,
      settings.profileEdits[profileName],
      formEdits,
      onForm,
      settings.customProfiles,
    ),
  };
}

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : "Those keys are not valid.";

// why: the tester must use what the form shows now, the same values a Mark verified would save.
export function formProfile(
  settings: Settings,
  profileName: string,
  formEdits: Partial<Profile>,
  onForm: Set<string>,
): Profile | string {
  try {
    const profile = profilesWith(
      {
        ...settings.profileEdits,
        [profileName]: mergedEdit(settings, profileName, formEdits, onForm),
      },
      settings.customProfiles,
    ).get(profileName);
    return profile ?? `No profile named ${profileName}.`;
  } catch (error) {
    return errorText(error);
  }
}

// why: Save fills a blank field from the shipped profile, but a test must never type with a window or program filter the person cleared.
export function testerProfile(
  settings: Settings,
  profileName: string,
  form: SettingsForm,
): Profile | string {
  const profile = formProfile(
    settings,
    profileName,
    editsOnForm(form),
    onFormFields(form),
  );
  if (typeof profile === "string") return profile;
  const blank = new Set(
    form
      .keyFields()
      .filter((field) => field.value.trim() === "")
      .map((field) => field.dataset.key),
  );
  return {
    ...profile,
    ...(blank.has("window_match") ? { window_match: "" } : {}),
    ...(blank.has("program_match") ? { program_match: "" } : {}),
  };
}

// why: marking saves the checked values with their check, keeping hidden fields and other checks just as Save does.
export function withVerifiedFlag(
  settings: Settings,
  profileName: string,
  formEdits: Partial<Profile>,
  onForm: Set<string>,
  field: VerifiableKey | VerifiableKey[],
  verified: boolean,
): Settings | string {
  const edit = mergedEdit(settings, profileName, formEdits, onForm);
  const old = edit.verified;
  const checks: Record<string, unknown> =
    typeof old === "object" && old !== null && !Array.isArray(old)
      ? { ...(old as Record<string, unknown>) }
      : {};
  const fields = Array.isArray(field) ? field : [field];
  for (const name of fields) checks[name] = verified;
  const next: Settings = {
    ...settings,
    profileEdits: {
      ...settings.profileEdits,
      [profileName]: { ...edit, verified: checks } as Partial<Profile>,
    },
  };
  try {
    const marked = profilesWith(next.profileEdits, next.customProfiles).get(
      profileName,
    );
    if (
      verified &&
      fields.includes("ten_to_fifteen") &&
      marked?.ten_to_fifteen === "custom"
    )
      return CUSTOM_TEN_TO_FIFTEEN_NOTE;
    if (looksLikePatientWindowTitle(marked?.window_match ?? ""))
      return PATIENT_TITLE_ERROR;
    return foldCustomEdits(next);
  } catch (error) {
    return errorText(error);
  }
}

export type Wait = (ms: number) => Promise<void>;
const realWait: Wait = (ms) => new Promise((done) => setTimeout(done, ms));

// why: the person needs time to click the dental window; Cancel must stop before anything is read or typed.
export async function countdown(
  seconds: number,
  tick: (left: number) => void,
  cancelled: () => boolean,
  wait: Wait = realWait,
): Promise<boolean> {
  for (let left = seconds; left > 0; left -= 1) {
    if (cancelled()) return false;
    tick(left);
    await wait(1000);
  }
  return !cancelled();
}

// why: a custom 10 to 15 list is set on purpose, so "not set" would mislead; it just cannot be tested here.
export function testerPreview(
  stepId: KeyTestStepId,
  profile: Profile | string,
): string {
  if (typeof profile === "string") return "fix the keys above";
  const step = keyTestStep(stepId);
  if (step.field === "ten_to_fifteen" && profile.ten_to_fifteen === "custom")
    return "custom (not testable here)";
  const plan = buildKeyTestPlan(stepId, profile);
  return plan.ok ? plan.preview : "not set";
}

export const MARKED = "Marked verified.";

export type DetectedTarget = { report: ForegroundReport; target: string };

// why: a window may be marked verified only when the last check passed every test for the profile on screen now.
export function canMarkTarget(
  detected: DetectedTarget | null,
  profile: Profile | string,
): boolean {
  if (!detected || typeof profile === "string") return false;
  const { report } = detected;
  return (
    report.titleMatches &&
    report.programMatches &&
    report.uipiStatus !== "blocked" &&
    report.accessibilityGranted !== false &&
    detected.target === targetSignature(profile)
  );
}

export type OnboardingView = {
  testStatus(text: string): void;
  detectStatus(text: string): void;
  detectTone(tone: "" | "warn"): void;
  showDetectCancel(shown: boolean): void;
  showUseProgram(shown: boolean): void;
  setProgramMatch(name: string): void;
  render(): void;
};

export type OnboardingDeps = {
  view: OnboardingView;
  invoke: Invoke;
  profile: () => Profile | string;
  filters: () => { windowMatch: string; programMatch: string };
  wait?: Wait;
};

export type Onboarding = ReturnType<typeof createOnboarding>;

// why: the tester and window check hold timers and replies that can outlive a profile switch or Cancel; this keeps that state in one testable place.
export function createOnboarding(deps: OnboardingDeps) {
  const { view, invoke } = deps;
  const wait = deps.wait ?? realWait;
  const tested = new Map<KeyTestStepId, string>();
  let detected: DetectedTarget | null = null;
  let testing = false;
  let sending = false;
  let testCancelled = false;
  let testRun = 0;
  let detectRun = 0;
  let detectCancelled = false;

  async function sendTest(step: KeyTestStep): Promise<void> {
    if (testing) return;
    const profile = deps.profile();
    if (typeof profile === "string") {
      view.testStatus(profile);
      return;
    }
    const refusal = keyTestRefusal(step.id, profile);
    if (refusal) {
      view.testStatus(refusal);
      return;
    }
    const run = testRun;
    testing = true;
    testCancelled = false;
    view.render();
    try {
      const go = await countdown(
        3,
        (left) => {
          view.testStatus(
            `Click the ${profile.label} window. Sending ${step.label} in ${left}…`,
          );
        },
        () => testCancelled || run !== testRun,
        wait,
      );
      if (run !== testRun) return;
      if (!go) {
        view.testStatus("Cancelled. Nothing was typed.");
        return;
      }
      const signature = keyTestSignature(step.id, profile);
      sending = true;
      const result = await runKeyTest(step.id, profile, invoke);
      sending = false;
      if (run !== testRun) return;
      // why: a test cancelled while it typed never counts as passed, even if Rust finished it before the Stop landed.
      if (testCancelled) {
        tested.delete(step.id);
        view.testStatus(
          `Cancelled, so this test did not pass. ${result.ok ? "Check the chart: the keys may have been sent." : result.note}`,
        );
        return;
      }
      if (result.ok && signature) tested.set(step.id, signature);
      else tested.delete(step.id);
      view.testStatus(result.note);
    } finally {
      sending = false;
      testing = false;
      view.render();
    }
  }

  async function detect(): Promise<void> {
    detectRun += 1;
    const run = detectRun;
    detectCancelled = false;
    view.detectTone("");
    view.showDetectCancel(true);
    view.showUseProgram(false);
    detected = null;
    view.render();
    const stale = (): boolean => detectCancelled || run !== detectRun;
    try {
      const go = await countdown(
        3,
        (left) => {
          view.detectStatus(
            `Click the dental software window. Checking in ${left}…`,
          );
        },
        stale,
        wait,
      );
      if (!go) {
        if (run === detectRun) view.detectStatus("Cancelled.");
        return;
      }
      const profile = deps.profile();
      const { windowMatch, programMatch } = deps.filters();
      let report: ForegroundReport;
      try {
        report = await detectForeground(windowMatch, programMatch, invoke);
      } catch {
        if (!stale())
          view.detectStatus("Could not check the window. Try again.");
        return;
      }
      // why: only the newest press may show its answer; an older or cancelled reply arriving late is dropped.
      if (stale()) return;
      const label =
        typeof profile === "string" ? "dental software" : profile.label;
      view.detectStatus(describeForeground(report, label));
      detected = {
        report,
        target: typeof profile === "string" ? "" : targetSignature(profile),
      };
      view.detectTone(canMarkTarget(detected, profile) ? "" : "warn");
      view.showUseProgram(!!report.programName && !report.programMatches);
    } finally {
      if (run === detectRun) view.showDetectCancel(false);
      view.render();
    }
  }

  // why: Cancel or a profile switch must stop keys the native tester is typing now, not only the countdown (INV-4).
  function stopTyping(): void {
    if (sending) void invoke("stop_test_typing").catch(() => {});
  }

  return {
    get testing(): boolean {
      return testing;
    },
    get detected(): DetectedTarget | null {
      return detected;
    },
    testedSignature: (stepId: KeyTestStepId): string | undefined =>
      tested.get(stepId),
    sendTest,
    cancelTest(): void {
      testCancelled = true;
      stopTyping();
    },
    detect,
    cancelDetect(): void {
      detectCancelled = true;
      view.detectTone("");
      view.detectStatus("Cancelled.");
      view.showDetectCancel(false);
    },
    useProgram(): void {
      const name = detected?.report.programName;
      if (!name) return;
      view.setProgramMatch(name);
      view.showUseProgram(false);
      view.detectTone("");
      view.detectStatus(
        `Program set to ${name}. Detect again, then press Save or mark it verified.`,
      );
      view.render();
    },
    targetMarked(note: string): void {
      view.detectStatus(note);
      if (note === MARKED) view.detectTone("");
      view.render();
    },
    // why: a countdown or reply started for the old profile must not type, mark, or show anything for the new one.
    switchProfile(): void {
      testCancelled = true;
      stopTyping();
      testRun += 1;
      detectCancelled = true;
      detectRun += 1;
      view.showDetectCancel(false);
      view.showUseProgram(false);
      view.detectStatus("");
      view.detectTone("");
      view.testStatus("");
      tested.clear();
      detected = null;
    },
  };
}
