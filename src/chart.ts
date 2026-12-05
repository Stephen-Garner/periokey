import type { Action } from "./parser.ts";

// why: the browser page loads this file with its types stripped, so it may import types only, never code.

export const SITES_PER_TOOTH = 6;
export const TEETH = 16;
export const FULL_MOUTH_TEETH = 32;
export const FULL_MOUTH_SITES = FULL_MOUTH_TEETH * SITES_PER_TOOTH;
const GROUP = SITES_PER_TOOTH / 2;

type Surface = "buccal" | "lingual";

// why: cursor counts steps along path, the order a hygienist charts the sites; the 16-tooth chart walks them in plain order.
export type Chart = {
  values: string[];
  bleed: Set<number>;
  cursor: number;
  path: number[];
};

const siteOf = (tooth: number, lingual: boolean): number =>
  (tooth - 1) * SITES_PER_TOOTH + (lingual ? GROUP : 0);

const range = (from: number, to: number): number[] => {
  const step = from <= to ? 1 : -1;
  return Array.from(
    { length: Math.abs(to - from) + 1 },
    (_, i) => from + i * step,
  );
};

// why: the usual full-mouth walk: upper buccal 1-16, upper lingual 16-1, lower lingual 32-17, lower buccal 17-32.
export const FULL_MOUTH_ORDER: { tooth: number; surface: Surface }[] = [
  ...range(1, 16).map((tooth) => ({ tooth, surface: "buccal" as const })),
  ...range(16, 1).map((tooth) => ({ tooth, surface: "lingual" as const })),
  ...range(32, 17).map((tooth) => ({ tooth, surface: "lingual" as const })),
  ...range(17, 32).map((tooth) => ({ tooth, surface: "buccal" as const })),
];

const fullMouthPath = (): number[] =>
  FULL_MOUTH_ORDER.flatMap(({ tooth, surface }) =>
    range(0, GROUP - 1).map((i) => siteOf(tooth, surface === "lingual") + i),
  );

export const emptyChart = (teeth = TEETH): Chart => ({
  values: Array<string>(SITES_PER_TOOTH * teeth).fill(""),
  bleed: new Set(),
  cursor: 0,
  path:
    teeth === FULL_MOUTH_TEETH
      ? fullMouthPath()
      : range(0, SITES_PER_TOOTH * teeth - 1),
});

export const teethIn = (chart: Chart): number =>
  chart.values.length / SITES_PER_TOOTH;

const isSideEdit = (depths: number[]): boolean =>
  Array.isArray(depths) &&
  depths.length >= 1 &&
  depths.length <= GROUP &&
  depths.every((d) => Number.isInteger(d) && d >= 1 && d <= 15);

export function applyToChart(chart: Chart, actions: Action[]): string {
  const end = chart.path.length;
  const teeth = teethIn(chart);
  const at = (step: number): number => chart.path[step] ?? 0;
  let note = "";
  for (const action of actions) {
    if (action.type === "depth") {
      if (chart.cursor >= end) continue;
      chart.values[at(chart.cursor)] = String(action.value);
      chart.bleed.delete(at(chart.cursor));
      chart.cursor += 1;
    } else if (action.type === "bleeding") {
      chart.bleed.add(at(Math.max(chart.cursor - 1, 0)));
    } else if (action.type === "back") {
      chart.cursor = Math.max(chart.cursor - 1, 0);
      chart.values[at(chart.cursor)] = "";
      chart.bleed.delete(at(chart.cursor));
    } else if (action.type === "skip") {
      chart.cursor = Math.min(chart.cursor + 1, end);
    } else if (action.type === "prev_tooth") {
      // why: simulates the profile's Left key as a jump back one 3-site tooth group; unverified until checked in real Eaglesoft, so Live mode refuses it.
      chart.cursor = Math.max(
        Math.floor((chart.cursor - 1) / GROUP) * GROUP,
        0,
      );
    } else if (action.type === "pause") {
      continue;
    } else if (action.tooth < 1 || action.tooth > teeth) {
      note = `Tooth ${action.tooth} is outside the 1-${teeth} practice chart.`;
    } else if (action.type === "goto_tooth") {
      chart.cursor = chart.path.indexOf(
        siteOf(action.tooth, action.surface === "lingual"),
      );
    } else if (!isSideEdit(action.depths)) {
      // why: checked before any write, so a buccal edit never spills into lingual and extra depths are never dropped silently.
      note = `A tooth edit needs 1 to ${GROUP} whole depths from 1 to 15.`;
    } else {
      const base = siteOf(action.tooth, action.surface === "lingual");
      action.depths.forEach((depth, i) => {
        chart.values[base + i] = String(depth);
        chart.bleed.delete(base + i);
      });
    }
  }
  return note;
}

export type DrillPrompt = {
  tooth: number;
  surface: Surface;
  depths: number[];
  bleed: boolean[];
  say: string;
};

const WORDS = [
  "",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];

// why: a fixed seed gives every hygienist the same drill, so scores compare run to run.
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// why: mostly healthy 2-4 mm pockets, with fewer deep ones up to 12 mm, like a real mouth with some periodontal disease.
function depthFrom(r: number, pick: number): number {
  const within = (lo: number, hi: number) =>
    lo + Math.floor(pick * (hi - lo + 1));
  if (r < 0.04) return 1;
  if (r < 0.55) return within(2, 3);
  if (r < 0.84) return 4;
  if (r < 0.94) return within(5, 7);
  if (r < 0.98) return within(8, 9);
  return within(10, 12);
}

const sayFrom = (depths: number[], bleed: boolean[], from: number): string =>
  depths
    .slice(from)
    .map((d, i) => (bleed[from + i] ? `${WORDS[d]} bleeding` : WORDS[d]))
    .join(" ");

export function buildDrill(seed = 32): DrillPrompt[] {
  const random = seeded(seed);
  return FULL_MOUTH_ORDER.map(({ tooth, surface }) => {
    const depths = range(1, GROUP).map(() => depthFrom(random(), random()));
    const bleed = depths.map((d) => random() < (d >= 5 ? 0.5 : 0.08));
    return { tooth, surface, depths, bleed, say: sayFrom(depths, bleed, 0) };
  });
}

export type DrillStatus = {
  prompt: DrillPrompt | null;
  say: string;
  step: number;
  steps: number;
  sitesDone: number;
  checked: number;
  correct: number;
  mismatches: number[];
  accuracy: number;
  elapsedMs: number;
  done: boolean;
};

export type Drill = {
  chart: Chart;
  prompts: DrillPrompt[];
  apply(actions: Action[]): string;
  status(): DrillStatus;
};

// why: now is passed in so tests pin the timing; the drill holds made-up numbers only, never patient data.
export function createDrill(now: () => number = Date.now): Drill {
  const chart = emptyChart(FULL_MOUTH_TEETH);
  const prompts = buildDrill();
  const expected = prompts.flatMap((p) =>
    p.depths.map((d, i) => ({ value: String(d), bleed: p.bleed[i] })),
  );
  let startedAt: number | null = null;
  let finishedAt: number | null = null;

  function status(): DrillStatus {
    const mismatches: number[] = [];
    for (let step = 0; step < chart.cursor; step += 1) {
      const site = chart.path[step] ?? 0;
      const want = expected[step];
      if (
        chart.values[site] !== want?.value ||
        chart.bleed.has(site) !== want?.bleed
      )
        mismatches.push(site);
    }
    const checked = chart.cursor;
    const correct = checked - mismatches.length;
    const step = Math.floor(chart.cursor / GROUP);
    const done = chart.cursor >= chart.path.length;
    const prompt = prompts[step] ?? null;
    return {
      prompt,
      // why: after back or a partial phrase, only the sites still empty in this group are said, so extra numbers never spill onto the next tooth.
      say: prompt
        ? sayFrom(prompt.depths, prompt.bleed, chart.cursor % GROUP)
        : "",
      step,
      steps: prompts.length,
      sitesDone: chart.cursor,
      checked,
      correct,
      mismatches,
      accuracy: checked ? Math.round((correct * 100) / checked) : 100,
      elapsedMs: startedAt === null ? 0 : (finishedAt ?? now()) - startedAt,
      done,
    };
  }

  return {
    chart,
    prompts,
    apply(actions) {
      const note = applyToChart(chart, actions);
      if (startedAt === null && chart.cursor > 0) startedAt = now();
      // why: going back after the last site reopens the drill, so the clock runs again until it is finished.
      const done = chart.cursor >= chart.path.length;
      finishedAt = done ? (finishedAt ?? now()) : null;
      return note;
    },
    status,
  };
}

const clock = (ms: number): string => {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

export function drillLine(s: DrillStatus): string {
  const score = `${s.accuracy}% right (${s.correct} of ${s.checked} sites)`;
  if (s.done)
    return `Full mouth done in ${clock(s.elapsedMs)}: ${score}, ${s.mismatches.length} to check.`;
  const p = s.prompt;
  const where = p ? `Tooth ${p.tooth} ${p.surface}: say "${s.say}"` : "";
  return `${where} · site ${s.sitesDone + 1} of ${FULL_MOUTH_SITES}, prompt ${s.step + 1} of ${s.steps} · ${score} · ${clock(s.elapsedMs)}`;
}
