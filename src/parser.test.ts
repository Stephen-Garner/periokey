import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePhrase, type Action } from "./parser.ts";

function depths(...values: number[]): Action[] {
  return values.map((value) => ({ type: "depth", value }));
}

function accepted(text: string): Action[] {
  const result = parsePhrase(text);
  assert.equal(
    result.status,
    "accept",
    `expected "${text}" to be accepted, got ${JSON.stringify(result)}`,
  );
  return result.status === "accept" ? result.actions : [];
}

function assertStatus(text: string, status: "reject" | "ignore"): void {
  assert.equal(
    parsePhrase(text).status,
    status,
    `"${text}" should be ${status}`,
  );
}

test("plain number words become depths", () => {
  assert.deepEqual(accepted("three two three"), depths(3, 2, 3));
  assert.deepEqual(accepted("one five nine"), depths(1, 5, 9));
});

test("noisy-room homophones map to digits", () => {
  assert.deepEqual(accepted("to too"), depths(2, 2));
  assert.deepEqual(accepted("for fore"), depths(4, 4));
  assert.deepEqual(accepted("ate won tree"), depths(8, 1, 3));
  assert.deepEqual(accepted("three to four"), depths(3, 2, 4));
});

test("oh maps to zero, which is out of range, so the phrase is rejected", () => {
  assertStatus("three oh two", "reject");
  assertStatus("zero", "reject");
  assertStatus("0", "reject");
});

test("ten to fifteen stay whole, as words or digits", () => {
  assert.deepEqual(
    accepted("ten eleven twelve thirteen fourteen fifteen"),
    depths(10, 11, 12, 13, 14, 15),
  );
  assert.deepEqual(accepted("12 3"), depths(12, 3));
  assert.deepEqual(accepted("15"), depths(15));
});

test("glued digits split into single depths", () => {
  assert.deepEqual(accepted("323"), depths(3, 2, 3));
  assert.deepEqual(accepted("23"), depths(2, 3));
  assert.deepEqual(accepted("34"), depths(3, 4));
  assert.deepEqual(accepted("123"), depths(1, 2, 3));
  assert.deepEqual(accepted("321"), depths(3, 2, 1));
  assert.deepEqual(accepted("323432"), depths(3, 2, 3, 4, 3, 2));
  assert.deepEqual(accepted("323 432 321"), depths(3, 2, 3, 4, 3, 2, 3, 2, 1));
});

test("glued digits containing 0, other than 10, are rejected", () => {
  assertStatus("302", "reject");
  assertStatus("05", "reject");
  assertStatus("20", "reject");
  assertStatus("30", "reject");
  assertStatus("100", "reject");
  assertStatus("2150", "reject");
});

test("compound tens followed by one to nine split into two digits", () => {
  assert.deepEqual(accepted("three twenty-three"), depths(3, 2, 3));
  assert.deepEqual(accepted("three twenty three"), depths(3, 2, 3));
  assert.deepEqual(accepted("thirty-two four"), depths(3, 2, 4));
});

test("numbers above 15 that cannot split reject the phrase", () => {
  assertStatus("twenty", "reject");
  assertStatus("three twenty", "reject");
  assertStatus("sixteen", "reject");
  assertStatus("hundred", "reject");
  assertStatus("two hundred", "reject");
});

test("ten to fifteen stay whole next to single digits", () => {
  assert.deepEqual(accepted("ten"), depths(10));
  assert.deepEqual(accepted("12"), depths(12));
  assert.deepEqual(accepted("three twelve three"), depths(3, 12, 3));
});

test("rapid runs across many teeth are accepted up to 48 depths", () => {
  assert.deepEqual(
    accepted("3 2 3 4 3 2 2 1 3"),
    depths(3, 2, 3, 4, 3, 2, 2, 1, 3),
  );
  assert.equal(accepted("323 ".repeat(16)).length, 48);
  assertStatus("323 ".repeat(16) + "3", "reject");
});

test("bleeding attaches to the depth before it", () => {
  assert.deepEqual(accepted("three bleeding two"), [
    { type: "depth", value: 3 },
    { type: "bleeding" },
    { type: "depth", value: 2 },
  ]);
  assert.deepEqual(accepted("four bleed"), [
    { type: "depth", value: 4 },
    { type: "bleeding" },
  ]);
});

test("bleeding said alone marks the last site", () => {
  assert.deepEqual(accepted("bleeding"), [{ type: "bleeding" }]);
});

test("bleeding twice in a row, or before any depth in a longer phrase, is rejected", () => {
  assertStatus("three bleeding bleeding", "reject");
  assertStatus("bleeding three two", "reject");
  assertStatus("buccal bleeding three two three", "reject");
  assertStatus("open wider bleeding, three two three", "reject");
});

test("bleeding does not count toward the depth limit", () => {
  const actions = accepted("323 ".repeat(16) + "bleeding");
  assert.equal(actions.filter((action) => action.type === "depth").length, 48);
  assert.deepEqual(actions.at(-1), { type: "bleeding" });
});

test("standalone commands", () => {
  assert.deepEqual(accepted("back"), [{ type: "back" }]);
  assert.deepEqual(accepted("undo"), [{ type: "back" }]);
  assert.deepEqual(accepted("skip"), [{ type: "skip" }]);
  assert.deepEqual(accepted("pause"), [{ type: "pause" }]);
  assert.deepEqual(accepted("Stop."), [{ type: "pause" }]);
});

test("back, skip, and pause mixed with depths reject the phrase", () => {
  assertStatus("three back", "reject");
  assertStatus("skip two", "reject");
  assertStatus("back back", "reject");
});

test("fillers and lead-ins are dropped", () => {
  assert.deepEqual(accepted("um three, uh, two and four"), depths(3, 2, 4));
  assert.deepEqual(accepted("okay three two three"), depths(3, 2, 3));
  assert.deepEqual(accepted("next, good, two"), depths(2));
  assert.deepEqual(accepted("alright moving on bleeding"), [
    { type: "bleeding" },
  ]);
});

test("pure chatter is ignored silently", () => {
  assertStatus("", "ignore");
  assertStatus("um", "ignore");
  assertStatus("okay great", "ignore");
  assertStatus("open wide", "ignore");
  assertStatus("open a little wider", "ignore");
  assertStatus("you're doing great", "ignore");
  assertStatus("how was your weekend", "ignore");
  assertStatus("I'm going to get that for you", "ignore");
  assertStatus("lean back for me", "ignore");
});

test("chatter with one or two stray numbers is ignored, never typed", () => {
  assertStatus("see you in six months", "ignore");
  assertStatus("I have two kids", "ignore");
  assertStatus("your two kids", "ignore");
  assertStatus("maybe three or four weeks", "ignore");
  assertStatus("three or four weeks", "ignore");
  assertStatus("three to four weeks", "ignore");
  assertStatus("three two hold on", "ignore");
  assertStatus("twenty minutes", "ignore");
});

test("a run of three or more depths is pulled out of chatter", () => {
  assert.deepEqual(
    accepted("open wider, three two three four three two"),
    depths(3, 2, 3, 4, 3, 2),
  );
  assert.deepEqual(
    accepted("open wider three two three four three two bleeding"),
    [...depths(3, 2, 3, 4, 3, 2), { type: "bleeding" }],
  );
  assert.deepEqual(accepted("looks good three two three bleeding"), [
    ...depths(3, 2, 3),
    { type: "bleeding" },
  ]);
  assert.deepEqual(accepted("hold on 323 432"), depths(3, 2, 3, 4, 3, 2));
  assert.deepEqual(accepted("wow 2 3 then later 4 3 2 1"), depths(4, 3, 2, 1));
});

test("punctuation and case do not matter", () => {
  assert.deepEqual(accepted("Three, two. THREE!"), depths(3, 2, 3));
});

test("built-in object property names are unknown words, never numbers or commands", () => {
  for (const word of [
    "constructor",
    "toString",
    "valueOf",
    "__proto__",
    "hasOwnProperty",
  ]) {
    assertStatus(word, "ignore");
    assertStatus(`three two ${word}`, "ignore");
  }
  assert.deepEqual(accepted("three two three constructor"), depths(3, 2, 3));
  assertStatus("twenty constructor", "ignore");
});

test("signed and decimal numbers are rejected, never read as their digits", () => {
  for (const text of [
    "-2",
    "+2",
    "3.5",
    ".5",
    "three 3.5 two",
    "three -2 three",
    "2.0",
  ])
    assertStatus(text, "reject");
  assert.deepEqual(accepted("3-2-3"), depths(3, 2, 3));
  assert.deepEqual(accepted("three, two. 3"), depths(3, 2, 3));
});

test("a depth run in chatter is rejected whole when the phrase also holds a bad number, a command, or a correction", () => {
  for (const text of [
    "open wider, three two three sixteen",
    "buccal three two three 302 four three two",
    "buccal three two three zero",
    "buccal three two three back",
    "buccal three two three pause",
    "buccal three two three skip",
    "buccal three two three bleeding bleeding",
    "three two three, actually make that four",
    "buccal three two three sorry four",
    "buccal three two three, change that to four",
    "buccal three two three 3.5",
    "buccal three two three -2",
    "Three two three, no, four",
    "three two three not four",
  ])
    assertStatus(text, "reject");
});

test("chatter with no depth run stays ignored, and a clean run in chatter still types", () => {
  assertStatus("how was your weekend", "ignore");
  assertStatus("see you in twenty minutes", "ignore");
  assertStatus("sorry about that", "ignore");
  assert.deepEqual(accepted("open wider three two three"), depths(3, 2, 3));
  assert.deepEqual(accepted("buccal three two three"), depths(3, 2, 3));
});

test("a tooth number is read whole, so a bad one rejects the phrase instead of typing its digits", () => {
  for (const text of [
    "tooth 33 buccal three two three",
    "tooth thirty-three buccal three two three",
    "tooth thirty three buccal three two three",
    "teeth 40 buccal three two three",
    "tooth 0 buccal three two three",
    "tooth 323 buccal three two three",
  ])
    assertStatus(text, "reject");
  // why: a small tooth number is still a depth-sized word, so the run after it types as before.
  assert.deepEqual(accepted("tooth 5 buccal three two three"), depths(3, 2, 3));
  // why: away from "tooth", "33" and "thirty three" still split into depths.
  assert.deepEqual(accepted("33 2"), depths(3, 3, 2));
  assert.deepEqual(accepted("thirty three two"), depths(3, 3, 2));
});

test("a spoken signed or decimal tooth number rejects the phrase instead of typing the depths after it", () => {
  for (const text of [
    "tooth three point five buccal three two three",
    "tooth zero point five buccal three two three",
    "tooth 3 point 5 buccal three two three",
    "tooth minus two buccal three two three",
    "tooth negative three buccal three two three",
    "teeth minus 2 buccal three two three",
  ])
    assertStatus(text, "reject");
  // why: "point" and "minus" with no number after them are ordinary words, so the run still types.
  assert.deepEqual(accepted("good point three two three"), depths(3, 2, 3));
  assert.deepEqual(
    accepted("tooth minus buccal three two three"),
    depths(3, 2, 3),
  );
  assert.deepEqual(
    accepted("tooth three buccal four three four"),
    depths(4, 3, 4),
  );
});

test("a spoken signed or decimal tooth number with a sound-alike rejects the phrase (R1.1)", () => {
  for (const text of [
    "tooth minus too buccal three two three",
    "tooth three point too buccal three two three",
    "tooth negative to buccal three two three",
    "tooth for point five buccal three two three",
  ])
    assertStatus(text, "reject");
});

test("'tooth number' reads the tooth number the same as 'tooth' alone, so a bad one rejects the phrase (R2.2)", () => {
  for (const text of [
    "tooth number minus two buccal three two three",
    "tooth number minus too buccal three two three",
    "tooth number three point five buccal three two three",
    "tooth number 33 buccal three two three",
    "teeth um number thirty three buccal three two three",
    "tooth number sixteen buccal three two three",
  ])
    assertStatus(text, "reject");
  assert.deepEqual(
    accepted("tooth number three buccal four three four"),
    depths(4, 3, 4),
  );
  assert.equal(parsePhrase("My teeth hurt for three days").status, "ignore");
});

test("navigation or an edit cancels every run in the phrase", () => {
  for (const text of [
    "go to three two three",
    "go too 323",
    "go two 3 2 3",
    "go 2 323",
    "go to323 then later 434",
    "goto 323",
    "go to tooth 5 buccal 323",
    "pick up from tooth 5 buccal 323",
    "move to 323",
    "jump to 323",
    "change the last three to four three four",
    "change tooth fourteen to 323",
    "change tooth three lingual four three four",
    "323 fix the last one",
    "323 was wrong",
    "delete 323",
    "remove three two three",
    "323 then go to five then later 434",
    "323 change the last one then later 434",
  ])
    assertStatus(text, "reject");
});

test("a number label without a clear surface must never become a depth", () => {
  for (const text of [
    "tooth three two three",
    "tooth three three two three",
    "teeth 5 323",
    "tooth number fourteen 323",
    "teeth um number for three two three",
    "number 5 three two three",
    "#5 323",
    "# 14 323",
    "tooth #3 323",
    "tooth is five three two three",
    "tooth 5 is 323",
    "tooth too 323",
    "tooth for 323",
    "tooth 5323",
    "tooth5 323",
    "teeth5 323",
    "number5 323",
    "tooth number #33 buccal 323",
    "number 5323",
    "#5323",
    "next tooth number 5 323",
    "next tooth 5 323",
    "323 tooth 5",
    "323 tooth 5 then later 434",
    "323 tooth 5 buccal 434 number 6 323",
  ])
    assertStatus(text, "reject");
});

test("a next-tooth triplet, separated labels and internal sound-alikes stay measurements", () => {
  assert.deepEqual(accepted("next tooth three two three"), depths(3, 2, 3));
  assert.deepEqual(accepted("Next tooth, 4 3 4."), depths(4, 3, 4));
  assert.deepEqual(accepted("teeth 5 lingual 323"), depths(3, 2, 3));
  assert.deepEqual(accepted("tooth #5 buccal 323"), depths(3, 2, 3));
  assert.deepEqual(accepted("three for three to four"), depths(3, 4, 3, 2, 4));
});

test("navigation cannot turn a direction into a depth or leave a later run", () => {
  for (const text of [
    "moving to three two three",
    "moving on to 323",
    "moving on um to 323",
    "moving on to323 then later 434",
    "goto323 then later 434",
    "next uh to 323",
    "323 moving um too 434",
    "switch to three two three",
    "return to three two three",
    "going to 323",
    "next to 323",
    "on to 323",
    "resume at tooth 3 buccal three two three",
    "323 continue from tooth 4 lingual 434",
    "start at tooth 5 facial 323",
    "move to the next tooth three two three",
  ])
    assertStatus(text, "reject");
  assertStatus("I'm moving to a new place", "ignore");
  assert.deepEqual(accepted("moving on three to four"), depths(3, 2, 4));
  assert.deepEqual(accepted("okay next two three two"), depths(2, 3, 2));
});

test("a spoken replacement or erasure cancels every run", () => {
  for (const text of [
    "replace that three two three",
    "correct that three two three",
    "erase that three two three",
    "323 put four three four",
    "323 make the last one 434",
  ])
    assertStatus(text, "reject");
});

test("next tooth allows complete groups with fillers and bleeding, never an extra label", () => {
  assert.deepEqual(
    accepted("okay next tooth three two three"),
    depths(3, 2, 3),
  );
  assert.deepEqual(
    accepted("okay next uh tooth three two three"),
    depths(3, 2, 3),
  );
  assert.deepEqual(accepted("next tooth three two three bleeding"), [
    ...depths(3, 2, 3),
    { type: "bleeding" },
  ]);
  assert.deepEqual(
    accepted("next tooth three two three, four three two"),
    depths(3, 2, 3, 4, 3, 2),
  );
  assert.deepEqual(accepted("um next tooth 3 bleed 2 and 3 then 434"), [
    ...depths(3),
    { type: "bleeding" },
    ...depths(2, 3, 4, 3, 4),
  ]);
  for (const text of [
    "okay next tooth 5 323 bleeding",
    "next tooth 5 323 434",
    "next tooth number 3 2 3",
    "next tooth #3 2 3",
    "next tooth 33 2 3",
    "next tooth three bleeding bleeding two three",
    "next tooth three two three correct that four three two",
  ])
    assertStatus(text, "reject");
});

test("R1.1 other forms of instructions cancel the whole phrase", () => {
  for (const text of [
    "jumping to 323",
    "jumped to 323",
    "moved to 323",
    "switched to 323",
    "returned to 323",
    "starting at tooth 5 buccal 323",
    "resuming at tooth 3 buccal 323",
    "continuing from tooth 4 lingual 434",
    "picking up from tooth 5 buccal 323",
    "323 picked up from tooth 5 buccal 434",
    "onto 323",
    "went to 323",
    "goes to 323",
    "changing the last one to 323",
    "changed the last one to 323",
    "changing tooth 5 buccal to 323",
    "fixing the last one 323",
    "323 fixed that then later 434",
    "making that 323",
    "putting in 323",
    "undoing that 323",
    "redid that 323",
  ])
    assertStatus(text, "reject");
  for (const verb of [
    "delete",
    "remove",
    "replace",
    "correct",
    "erase",
    "scratch",
    "start",
    "resume",
    "continue",
    "jump",
    "pick",
    "switch",
    "return",
  ]) {
    const stem = verb.replace(/e$/, "");
    for (const ending of ["ing", "ed"])
      assertStatus(`323 ${stem}${ending} tooth 5 buccal 434`, "reject");
  }
});

test("R1.2 contractions, past tense and abbreviations can introduce a label", () => {
  for (const text of [
    "tooth's 5 323",
    "tooth’s five 323",
    "tooth’s5 323",
    "teeth were5 323",
    "No. minus two buccal 323",
    "No. three point five buccal 323",
    "No. 33 buccal 323",
    "323, no. four buccal 434",
    "teeth’re 5 323",
    "teeth's 5 323",
    "tooth was 5 323",
    "teeth were 5 323",
    "No. 5 323",
    "no 5 323",
    "No.5 323",
    "No5 323",
    "Nos. 5 6 323",
    "323 then tooth No. 5 434",
    "tooth No. 33 buccal 323",
    "tooth No. minus two buccal 323",
    "tooth No. three point five buccal 323",
    "No. -5 323",
    "No. 3.5 323",
    "323, no, four",
  ])
    assertStatus(text, "reject");
  assert.deepEqual(accepted("tooth No. 5 buccal 323"), depths(3, 2, 3));
  assert.deepEqual(accepted("No. 5 lingual 434"), depths(4, 3, 4));
  assertStatus("no problem", "ignore");
});

test("R1.3 joined directions and tooth labels stay distinct from lead-ins", () => {
  for (const text of [
    "go2 323",
    "323 go2 434",
    "jump2 323",
    "changing5 323",
    "onto323 then later 434",
    "next tooth5 2 3",
    "okay next tooth12 2 3 then 434",
  ])
    assertStatus(text, "reject");
  assert.deepEqual(accepted("tooth5 buccal 323"), depths(3, 2, 3));
});

test("R1.4 next tooth needs a clear first depth even for complete groups", () => {
  for (const word of ["to", "too", "for", "fore", "won", "ate", "tree"])
    assertStatus(`next tooth ${word} three two three four five`, "reject");
  assert.deepEqual(
    accepted("next tooth three to three four for five"),
    depths(3, 2, 3, 4, 4, 5),
  );
});

test("R2.2 ordinary talk about no one stays quiet without hiding chart instructions", () => {
  for (const text of [
    "no one is here",
    "no one told me",
    "there is no one waiting",
  ])
    assertStatus(text, "ignore");
  for (const text of [
    "no one point five",
    "no one 323",
    "323 no one is here",
    "there is no one waiting 434",
    "waiting 323",
    "change tooth no one",
    "no 1",
  ])
    assertStatus(text, "reject");
});

test("R2.1 a joined abbreviation between readings stays ambiguous", () => {
  assertStatus("323 No5 buccal 434", "reject");
  assertStatus("323 No.5 buccal 434", "reject");
  assertStatus("oh, no, 434", "reject");
  assert.deepEqual(accepted("tooth um No.5 buccal 323"), depths(3, 2, 3));
});
