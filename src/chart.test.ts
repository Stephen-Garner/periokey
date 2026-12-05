import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FULL_MOUTH_SITES,
  FULL_MOUTH_TEETH,
  applyToChart,
  buildDrill,
  createDrill,
  drillLine,
  emptyChart,
  teethIn,
} from "./chart.ts";
import { parsePhrase, type Action } from "./parser.ts";

const d = (value: number) => ({ type: "depth", value }) as const;

test("depths fill sites in order and back erases the last one", () => {
  const chart = emptyChart();
  applyToChart(chart, [d(3), d(2), d(4), { type: "back" }]);
  assert.deepEqual(chart.values.slice(0, 3), ["3", "2", ""]);
  assert.equal(chart.cursor, 2);
});

test("redo that tooth moves back to the start of the group just finished", () => {
  const chart = emptyChart();
  applyToChart(chart, [d(3), d(3), d(3)]);
  applyToChart(chart, [{ type: "prev_tooth" }, d(3), d(3), d(2)]);
  assert.deepEqual(chart.values.slice(0, 4), ["3", "3", "2", ""]);
  assert.equal(chart.cursor, 3);
});

test("prev_tooth never moves before the first site", () => {
  const chart = emptyChart();
  applyToChart(chart, [{ type: "prev_tooth" }]);
  assert.equal(chart.cursor, 0);
});

test("a tooth outside the chart leaves a note and changes nothing", () => {
  const chart = emptyChart();
  const note = applyToChart(chart, [
    { type: "goto_tooth", tooth: 30, surface: "buccal" },
  ]);
  assert.match(note, /outside/);
  assert.equal(chart.cursor, 0);
});

const spoken = (text: string): Action[] => {
  const result = parsePhrase(text);
  assert.equal(result.status, "accept", text);
  return result.status === "accept" ? result.actions : [];
};

test("the default chart stays 16 teeth, and the full-mouth chart has 32 teeth and 192 sites", () => {
  assert.equal(teethIn(emptyChart()), 16);
  assert.equal(emptyChart().values.length, 96);
  const full = emptyChart(FULL_MOUTH_TEETH);
  assert.equal(full.values.length, FULL_MOUTH_SITES);
  assert.equal(FULL_MOUTH_SITES, 192);
  assert.equal(new Set(full.path).size, 192);
});

// why: real charting walks upper buccal 1-16, upper lingual 16-1, lower lingual 32-17, lower buccal 17-32.
test("the full-mouth chart walks 1-16 B, 16-1 L, 32-17 L, then 17-32 B", () => {
  const { path } = emptyChart(FULL_MOUTH_TEETH);
  const groupAt = (step: number) => path.slice(step, step + 3);
  assert.deepEqual(groupAt(0), [0, 1, 2]);
  assert.deepEqual(groupAt(3), [6, 7, 8]);
  assert.deepEqual(groupAt(45), [90, 91, 92]);
  assert.deepEqual(groupAt(48), [93, 94, 95]);
  assert.deepEqual(groupAt(93), [3, 4, 5]);
  assert.deepEqual(groupAt(96), [189, 190, 191]);
  assert.deepEqual(groupAt(141), [99, 100, 101]);
  assert.deepEqual(groupAt(144), [96, 97, 98]);
  assert.deepEqual(groupAt(189), [186, 187, 188]);
});

test("on the full-mouth chart, depths after tooth 1 buccal go to tooth 2 buccal, and back erases along the walk", () => {
  const chart = emptyChart(FULL_MOUTH_TEETH);
  applyToChart(chart, [d(3), d(2), d(4), d(5), { type: "bleeding" }]);
  assert.equal(chart.values[6], "5");
  assert.equal(chart.values[3], "");
  assert.ok(chart.bleed.has(6));
  applyToChart(chart, [{ type: "back" }]);
  assert.equal(chart.values[6], "");
  assert.equal(chart.bleed.has(6), false);
  assert.equal(chart.cursor, 3);
});

test("tooth 30 is on the full-mouth chart but outside the 16-tooth chart", () => {
  const full = emptyChart(FULL_MOUTH_TEETH);
  const note = applyToChart(full, [
    { type: "goto_tooth", tooth: 30, surface: "lingual" },
  ]);
  assert.equal(note, "");
  assert.equal(full.path[full.cursor], 29 * 6 + 3);
  applyToChart(full, [d(7)]);
  assert.equal(full.values[177], "7");
  assert.match(
    applyToChart(emptyChart(), [
      { type: "goto_tooth", tooth: 30, surface: "lingual" },
    ]),
    /outside the 1-16/,
  );
});

test("the drill is the same 64 three-site prompts every time, with 1 to 12 mm depths in charting order", () => {
  const drill = buildDrill();
  assert.deepEqual(drill, buildDrill());
  assert.equal(drill.length, 64);
  assert.deepEqual(
    drill.slice(0, 2).map((p) => [p.tooth, p.surface]),
    [
      [1, "buccal"],
      [2, "buccal"],
    ],
  );
  assert.deepEqual([drill[16]?.tooth, drill[16]?.surface], [16, "lingual"]);
  assert.deepEqual([drill[32]?.tooth, drill[32]?.surface], [32, "lingual"]);
  assert.deepEqual([drill[48]?.tooth, drill[48]?.surface], [17, "buccal"]);
  const depths = drill.flatMap((p) => p.depths);
  assert.ok(depths.every((x) => x >= 1 && x <= 12));
  assert.ok(depths.some((x) => x >= 10));
  assert.ok(drill.some((p) => p.bleed.some(Boolean)));
  for (const p of drill) {
    assert.equal(p.depths.length, 3);
    const actions = spoken(p.say);
    assert.deepEqual(
      actions.filter((a) => a.type === "depth").map((a) => a.value),
      p.depths,
    );
  }
});

test("saying every prompt right finishes the drill at 100% with the pinned time", () => {
  let now = 1_000;
  const drill = createDrill(() => now);
  assert.match(drillLine(drill.status()), /^Tooth 1 buccal: say "/);
  for (const prompt of drill.prompts) {
    now += 2_000;
    drill.apply(spoken(prompt.say));
  }
  now += 60_000;
  const s = drill.status();
  assert.equal(s.done, true);
  assert.equal(s.checked, 192);
  assert.equal(s.accuracy, 100);
  assert.deepEqual(s.mismatches, []);
  assert.equal(s.elapsedMs, 126_000);
  assert.equal(
    drillLine(s),
    "Full mouth done in 2:06: 100% right (192 of 192 sites), 0 to check.",
  );
});

test("a wrong number or a missed bleed is a mismatch, and redo that tooth or back fixes it", () => {
  const drill = createDrill(() => 0);
  const [first, second] = drill.prompts;
  assert.equal(first?.say, "three bleeding three four");
  assert.equal(second?.say, "five bleeding two four");
  drill.apply(spoken("three three four"));
  let s = drill.status();
  assert.deepEqual(s.mismatches, [0]);
  assert.equal(s.accuracy, 67);
  assert.equal(s.step, 1);
  drill.apply([{ type: "prev_tooth" }]);
  assert.equal(drill.status().step, 0);
  drill.apply(spoken("three bleeding three four"));
  assert.deepEqual(drill.status().mismatches, []);
  drill.apply(spoken("six"));
  s = drill.status();
  assert.deepEqual(s.mismatches, [6]);
  assert.equal(s.correct, 3);
  assert.match(drillLine(s), /Tooth 2 buccal: say "two four"/);
  drill.apply([{ type: "back" }]);
  s = drill.status();
  assert.deepEqual(s.mismatches, []);
  assert.equal(s.accuracy, 100);
});

test("going back after the last site reopens the drill and its clock", () => {
  let now = 0;
  const drill = createDrill(() => now);
  for (const prompt of drill.prompts) drill.apply(spoken(prompt.say));
  now = 10_000;
  assert.equal(drill.status().elapsedMs, 0);
  drill.apply([{ type: "back" }]);
  now = 15_000;
  const s = drill.status();
  assert.equal(s.done, false);
  assert.equal(s.elapsedMs, 15_000);
  assert.equal(s.prompt?.tooth, 32);
});

test("after back, the shown prompt asks only for the sites left, and saying it keeps the drill at 100%", () => {
  const drill = createDrill(() => 0);
  const shown = () => {
    const said = /say "([^"]*)"/.exec(drillLine(drill.status()))?.[1];
    assert.ok(said);
    return said;
  };
  drill.apply(spoken(shown()));
  drill.apply([{ type: "back" }]);
  assert.equal(shown(), "four");
  drill.apply(spoken(shown()));
  drill.apply(spoken("five bleeding"));
  assert.equal(shown(), "two four");
  while (!drill.status().done) drill.apply(spoken(shown()));
  const s = drill.status();
  assert.equal(s.done, true);
  assert.equal(s.accuracy, 100);
  assert.deepEqual(s.mismatches, []);
});

test("a named-tooth edit writes only its own side, and an edit with too many or bad depths changes nothing", () => {
  const chart = emptyChart();
  applyToChart(chart, [
    { type: "set_tooth", tooth: 2, surface: "buccal", depths: [4, 5, 6] },
  ]);
  assert.deepEqual(chart.values.slice(6, 12), ["4", "5", "6", "", "", ""]);
  for (const depths of [[1, 2, 3, 4], [1, 2, 3, 1, 2, 3], [], [3, 16], [2.5]]) {
    const before = [...chart.values];
    const note = applyToChart(chart, [
      { type: "set_tooth", tooth: 2, surface: "buccal", depths },
    ]);
    assert.match(note, /1 to 3 whole depths/, JSON.stringify(depths));
    assert.deepEqual(chart.values, before, JSON.stringify(depths));
  }
});
