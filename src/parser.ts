export type Action =
  | { type: "depth"; value: number }
  | { type: "bleeding" }
  | { type: "back" }
  | { type: "skip" }
  | { type: "pause" }
  | { type: "prev_tooth" }
  | { type: "set_tooth"; tooth: number; surface: Surface; depths: number[] }
  | { type: "goto_tooth"; tooth: number; surface: Surface };

export type Surface = "buccal" | "lingual";

export type ParseResult =
  | { status: "accept"; actions: Action[] }
  | { status: "reject"; reason: string }
  | { status: "ignore"; reason?: string };

export const MIN_DEPTH = 1;
export const MAX_DEPTH = 15;
export const MAX_DEPTHS_PER_PHRASE = 48;
export const MAX_TOOTH = 32;
// why: inside chatter, only a run this long counts, so "I have two kids" never types.
export const MIN_RUN_IN_CHATTER = 3;

type Token =
  | { kind: "number"; value: number; strong: boolean; tooth?: true }
  | {
      kind: "command";
      command: "bleeding" | "back" | "skip" | "pause";
      strong: boolean;
    }
  | { kind: "out_of_range"; word: string }
  | { kind: "filler"; word: string }
  | { kind: "unknown"; word: string };

const NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
};

const HOMOPHONES: Record<string, number> = {
  oh: 0,
  o: 0,
  won: 1,
  to: 2,
  too: 2,
  tree: 3,
  for: 4,
  fore: 4,
  ate: 8,
};

const TENS: Record<string, number> = {
  twenty: 2,
  thirty: 3,
  forty: 4,
  fifty: 5,
  sixty: 6,
  seventy: 7,
  eighty: 8,
  ninety: 9,
};

const OUT_OF_RANGE_WORDS = new Set([
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
  "hundred",
  "thousand",
]);

const COMMANDS: Record<
  string,
  { command: "bleeding" | "back" | "skip" | "pause"; strong: boolean }
> = {
  bleed: { command: "bleeding", strong: true },
  bleeding: { command: "bleeding", strong: true },
  back: { command: "back", strong: false },
  undo: { command: "back", strong: true },
  skip: { command: "skip", strong: true },
  pause: { command: "pause", strong: true },
  stop: { command: "pause", strong: false },
};

const FILLERS = new Set([
  "um",
  "uh",
  "umm",
  "uhh",
  "hmm",
  "er",
  "ah",
  "and",
  "okay",
  "ok",
  "alright",
  "next",
  "good",
  "great",
  "nice",
  "yep",
  "yeah",
  "yes",
  "now",
  "then",
  "so",
  "here",
  "moving",
  "on",
]);

// why: plain objects inherit names like "constructor", so only a table's own words count.
function lookup<T>(table: Record<string, T>, word: string): T | undefined {
  return Object.hasOwn(table, word) ? table[word] : undefined;
}

// why: "-2" and "3.5" are not depths; caught before punctuation is stripped so they never read as 2 or 3 5.
const SIGNED_OR_DECIMAL = /((?<![a-z0-9])[-+\u2212]\d+(?:\.\d+)?|\d*\.\d+)/;

// why: these words change something already charted, but only count with a number or tooth word nearby, so "see you in three months" never calls the AI.
export const CORRECTION_CUES = new Set([
  "actually",
  "change",
  "instead",
  "make",
  "wait",
  "sorry",
  "meant",
  "mean",
  "put",
  "pick",
]);
// why: these words name a chart edit outright, so "that" or "last" is enough chart context.
export const EDIT_CUES = new Set([
  "scratch",
  "undo",
  "redo",
  "wrong",
  "correction",
  "fix",
  "delete",
  "remove",
  "replace",
  "correct",
  "erase",
]);
export const POINTER_WORDS = new Set([
  "that",
  "last",
  "it",
  "previous",
  "those",
]);
// why: a past or ongoing instruction makes the readings unsafe, but does not by itself warrant sending speech to the optional AI check.
const INSTRUCTION_WORDS = new Set([
  ...CORRECTION_CUES,
  ...EDIT_CUES,
  "oops",
  "go",
  "goes",
  "going",
  "gone",
  "went",
  "goto",
  "onto",
  "makes",
  "making",
  "made",
  "puts",
  "putting",
  "means",
  "meaning",
  "undoes",
  "undoing",
  "undid",
  "undone",
  "redoes",
  "redoing",
  "redid",
  "redone",
]);
for (const verb of [
  "move",
  "jump",
  "switch",
  "return",
  "resume",
  "continue",
  "start",
  "pick",
  "change",
  "fix",
  "delete",
  "remove",
  "replace",
  "correct",
  "erase",
  "scratch",
  "wait",
]) {
  const stem = verb.replace(/e$/, "");
  INSTRUCTION_WORDS.add(verb);
  INSTRUCTION_WORDS.add(verb + (/(ch|x)$/.test(verb) ? "es" : "s"));
  INSTRUCTION_WORDS.add(stem + "ed");
  INSTRUCTION_WORDS.add(stem + "ing");
}
const NUMBER_LABELS = new Set(["number", "numbers", "no", "nos"]);
const LABEL_LINKS = new Set(["is", "are", "was", "were", "s", "re"]);
const NEGATIONS = new Set(["no", "not"]);

// why: "three two three, no, four" changes the depths just said, so typing any part of it would chart the wrong number.
export function negatedDepths(tokens: Token[]): boolean {
  return tokens.some(
    (token, i) =>
      token.kind === "unknown" &&
      NEGATIONS.has(token.word) &&
      tokens.slice(0, i).some(isDepth) &&
      tokens.slice(i + 1).some((later) => later.kind === "number"),
  );
}

// why: fast speech glues "2 3" into "23"; real 10 to 15 readings come out alone.
function splitGluedDigits(digits: string): number[] | null {
  if (digits.length === 1) return [Number(digits)];
  const value = Number(digits);
  if (!digits.startsWith("0") && value >= 10 && value <= MAX_DEPTH)
    return [value];
  if (!/^[1-9]+$/.test(digits)) return null;
  return [...digits].map(Number);
}

function tokenizeWord(word: string): Token[] {
  if (/^\d+$/.test(word)) {
    const values = splitGluedDigits(word);
    if (values === null) return [{ kind: "out_of_range", word }];
    return values.map((value) => ({ kind: "number", value, strong: true }));
  }
  const number = lookup(NUMBER_WORDS, word);
  if (number !== undefined)
    return [{ kind: "number", value: number, strong: true }];
  const homophone = lookup(HOMOPHONES, word);
  if (homophone !== undefined)
    return [{ kind: "number", value: homophone, strong: false }];
  if (OUT_OF_RANGE_WORDS.has(word)) return [{ kind: "out_of_range", word }];
  const command = lookup(COMMANDS, word);
  if (command) return [{ kind: "command", ...command }];
  if (FILLERS.has(word)) return [{ kind: "filler", word }];
  return [{ kind: "unknown", word }];
}

type Word = { text: string; signedOrDecimal: boolean };

const TOOTH_NAMES = new Set(["tooth", "teeth"]);
export const SURFACE_WORDS = new Set([
  "buccal",
  "lingual",
  "facial",
  "palatal",
  "mesial",
  "distal",
]);
const TEENS: Record<string, number> = {
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};

// why: the whole number said at words[i] ("33", "thirty three", "forty"), read before any digit or tens split; null when no number starts there.
function wholeNumberAt(
  words: Word[],
  i: number,
): { value: number; text: string; length: number } | null {
  const word = words[i];
  if (!word || word.signedOrDecimal) return null;
  if (/^\d+$/.test(word.text))
    return { value: Number(word.text), text: word.text, length: 1 };
  const tens = lookup(TENS, word.text);
  if (tens !== undefined) {
    const next = words[i + 1];
    const ones =
      next && !next.signedOrDecimal
        ? lookup(NUMBER_WORDS, next.text)
        : undefined;
    if (ones !== undefined && ones >= 1 && ones <= 9)
      return {
        value: tens * 10 + ones,
        text: `${word.text} ${next?.text}`,
        length: 2,
      };
    return { value: tens * 10, text: word.text, length: 1 };
  }
  const value = lookup(NUMBER_WORDS, word.text) ?? lookup(TEENS, word.text);
  return value === undefined ? null : { value, text: word.text, length: 1 };
}

// why: a filler or a bleeding mark can separate the reading from "no". A surface or an edit word can also introduce a correction.
function spokenCorrection(words: Word[], no: number, start: number): boolean {
  const replacement = wholeNumberAt(words, start);
  if (!replacement) return false;
  let end = start + replacement.length;
  while (FILLERS.has(words[end]?.text ?? "")) end++;
  const next = words[end]?.text ?? "";
  if (next === "point" || SURFACE_WORDS.has(next)) return false;

  for (let i = no - 1; i >= 0; i--) {
    const word = words[i]?.text ?? "";
    if (FILLERS.has(word) || lookup(COMMANDS, word)?.command === "bleeding")
      continue;
    // why: "change that, no, 434" is an edit, but "that" alone cannot introduce replacement depths.
    const cue = POINTER_WORDS.has(word) ? (words[i - 1]?.text ?? "") : word;
    return (
      wholeNumberAt(words, i) !== null ||
      SURFACE_WORDS.has(word) ||
      CORRECTION_CUES.has(cue) ||
      EDIT_CUES.has(cue)
    );
  }
  return false;
}

// why: a bare label or contraction needs the same range and sign checks as a named tooth, but only an explicit tooth number can trigger an AI tooth edit.
function labelBefore(words: Word[], i: number): "tooth" | "label" | null {
  let label: "#" | "number" | null = null;
  let link = false;
  for (let j = i - 1; j >= 0; j--) {
    const word = words[j];
    if (!word || word.signedOrDecimal) break;
    if (FILLERS.has(word.text)) continue;
    if (word.text === "#") {
      label ??= "#";
      continue;
    }
    // why: "actually, no, 434" replaces depths. Keep checking signs, decimals and numbers before a surface as whole labels.
    if (word.text === "no" && !link && !label && spokenCorrection(words, j, i))
      break;
    if (NUMBER_LABELS.has(word.text) && label !== "number") {
      label = "number";
      continue;
    }
    if (LABEL_LINKS.has(word.text)) {
      link = true;
      continue;
    }
    if (TOOTH_NAMES.has(word.text)) return link ? "label" : "tooth";
    break;
  }
  return label ? "label" : null;
}

const SPOKEN_SIGNS = new Set(["minus", "negative"]);

// why: speech-to-text writes "two" as "too" or "to", so inside a signed or decimal tooth number a sound-alike counts as a number too.
function numberOrSoundAlikeAt(
  words: Word[],
  i: number,
): { text: string; length: number } | null {
  const whole = wholeNumberAt(words, i);
  if (whole) return whole;
  const word = words[i];
  if (!word || word.signedOrDecimal) return null;
  return lookup(HOMOPHONES, word.text) === undefined
    ? null
    : { text: word.text, length: 1 };
}

// why: "minus two" or "three point five" after "tooth" names no tooth; the whole span is read as one bad number. null when words[i] starts no such number.
function spokenSignedOrDecimalAt(
  words: Word[],
  i: number,
): { text: string; length: number } | null {
  const word = words[i];
  if (!word || word.signedOrDecimal) return null;
  if (SPOKEN_SIGNS.has(word.text)) {
    const number = numberOrSoundAlikeAt(words, i + 1);
    return number
      ? { text: `${word.text} ${number.text}`, length: 1 + number.length }
      : null;
  }
  const whole = numberOrSoundAlikeAt(words, i);
  if (!whole || words[i + whole.length]?.text !== "point") return null;
  const fraction = numberOrSoundAlikeAt(words, i + whole.length + 1);
  if (!fraction) return null;
  return {
    text: `${whole.text} point ${fraction.text}`,
    length: whole.length + 1 + fraction.length,
  };
}

function splitWords(text: string): Word[] {
  const words: Word[] = [];
  text
    .toLowerCase()
    .replace(/\b(nos?)\.?(?=\d)/g, "$1 # ")
    .split(SIGNED_OR_DECIMAL)
    .forEach((part, index) => {
      // why: split with a capture group puts each signed or decimal number at an odd index.
      if (index % 2 === 1) {
        words.push({ text: part, signedOrDecimal: true });
        return;
      }
      for (const word of part
        .replace(/#/g, " # ")
        .replace(/\b(?:go|on|next)\s+to(?=\d)/g, "$& ")
        .replace(/\b[a-z]+(?=\d)/g, (prefix) => {
          // why: "tooth5" is an explicit label, just like "tooth #5", even after "next".
          if (TOOTH_NAMES.has(prefix)) return prefix + " # ";
          if (
            INSTRUCTION_WORDS.has(prefix) ||
            NUMBER_LABELS.has(prefix) ||
            LABEL_LINKS.has(prefix)
          )
            return prefix + " ";
          return prefix;
        })
        .replace(/[^a-z0-9#\s]/g, " ")
        .split(/\s+/))
        if (word.length > 0) words.push({ text: word, signedOrDecimal: false });
    });
  return words;
}

export function tokenize(text: string): Token[] {
  const words = splitWords(text);
  const tokens: Token[] = [];
  for (let i = 0; i < words.length; i++) {
    const current = words[i];
    if (current?.signedOrDecimal) {
      tokens.push({ kind: "out_of_range", word: current.text });
      continue;
    }
    const label = labelBefore(words, i);
    const signedOrDecimal = label ? spokenSignedOrDecimalAt(words, i) : null;
    if (signedOrDecimal) {
      tokens.push({ kind: "out_of_range", word: signedOrDecimal.text });
      i += signedOrDecimal.length - 1;
      continue;
    }
    // why: "tooth 33" or "tooth thirty-three" names no tooth; read whole, it is never split into the depths 3 and 3.
    const whole = label ? wholeNumberAt(words, i) : null;
    if (whole) {
      tokens.push(
        whole.value >= 1 && whole.value <= MAX_TOOTH
          ? {
              kind: "number",
              value: whole.value,
              strong: true,
              ...(label === "tooth" ? { tooth: true } : {}),
            }
          : { kind: "out_of_range", word: whole.text },
      );
      i += whole.length - 1;
      continue;
    }
    const word = current?.text ?? "";
    const next = words[i + 1];
    const tens = lookup(TENS, word);
    const ones =
      next && !next.signedOrDecimal
        ? lookup(NUMBER_WORDS, next.text)
        : undefined;
    // why: "three two three" said fast often comes back as "three twenty-three".
    if (tens !== undefined && ones !== undefined && ones >= 1 && ones <= 9) {
      tokens.push(
        { kind: "number", value: tens, strong: true },
        { kind: "number", value: ones, strong: true },
      );
      i++;
    } else tokens.push(...tokenizeWord(word));
  }
  return tokens;
}

function isDepth(token: Token): token is Token & { kind: "number" } {
  return (
    token.kind === "number" &&
    token.value >= MIN_DEPTH &&
    token.value <= MAX_DEPTH
  );
}

// why: keep only runs of 3+ spoken depths from chatter; stray numbers in talk never type.
function extractRuns(tokens: Token[]): Action[] {
  const actions: Action[] = [];
  let run: Action[] = [];
  let strongCount = 0;
  const flush = (): void => {
    if (strongCount >= MIN_RUN_IN_CHATTER) actions.push(...run);
    run = [];
    strongCount = 0;
  };
  for (const token of tokens) {
    if (isDepth(token)) {
      run.push({ type: "depth", value: token.value });
      if (token.strong) strongCount++;
    } else if (
      token.kind === "command" &&
      token.command === "bleeding" &&
      run.at(-1)?.type === "depth"
    ) {
      run.push({ type: "bleeding" });
    } else flush();
  }
  flush();
  return actions;
}

// why: "moving on" can introduce readings, but in "moving on to", "to" is a direction. Check before dropping fillers or reading "to" as 2.
function directionInFillers(spoken: Token[]): boolean {
  let afterNextOrOn = false;
  for (const [i, token] of spoken.entries()) {
    if (token.kind === "filler") {
      if (token.word === "moving") {
        const next = spoken[i + 1];
        if (next?.kind !== "filler" || next.word !== "on") return true;
      }
      if (token.word === "next" || token.word === "on") afterNextOrOn = true;
      continue;
    }
    if (
      afterNextOrOn &&
      token.kind === "number" &&
      !token.strong &&
      token.value === 2
    )
      return true;
    afterNextOrOn = false;
  }
  return false;
}

// why: a tooth label can look like a depth even after digit splitting. Only a surface clearly separates the label from the readings.
function ambiguousInstruction(tokens: Token[]): boolean {
  return tokens.some((token, i) => {
    if (token.kind !== "unknown") return false;
    const next = tokens[i + 1];
    if (INSTRUCTION_WORDS.has(token.word)) return true;
    if (
      !TOOTH_NAMES.has(token.word) &&
      !NUMBER_LABELS.has(token.word) &&
      token.word !== "#"
    )
      return false;
    if (next?.kind === "unknown") return LABEL_LINKS.has(next.word);
    if (next?.kind === "out_of_range") return true;
    if (next?.kind !== "number") return false;
    const separator = tokens[i + 2];
    return separator?.kind !== "unknown" || !SURFACE_WORDS.has(separator.word);
  });
}

// why: a depth run inside chatter types only when nothing else in the phrase could change its meaning (INV-1).
function chatterHazard(tokens: Token[]): string | null {
  if (negatedDepths(tokens)) return "a correction must be said again plainly";
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const next = tokens[i + 1];
    const previous = tokens[i - 1];
    if (token?.kind === "out_of_range")
      return `"${token.word}" is not a depth from 1 to 15`;
    if (
      token?.kind === "number" &&
      (token.value < MIN_DEPTH || token.value > MAX_DEPTH)
    )
      return `${token.value} is not a depth from 1 to 15`;
    if (token?.kind === "command" && token.command !== "bleeding")
      return "back, skip, and pause must be said alone";
    // why: matches the plain path, so "buccal bleeding three two three" never drops the bleeding mark silently.
    if (
      token?.kind === "command" &&
      token.command === "bleeding" &&
      !(previous && isDepth(previous))
    )
      return "bleeding must follow a depth";
    if (
      token?.kind === "command" &&
      next?.kind === "command" &&
      next.command === "bleeding"
    )
      return "bleeding said twice in a row";
  }
  return null;
}

function tooManyDepths(actions: Action[]): ParseResult | null {
  const depthCount = actions.filter((action) => action.type === "depth").length;
  if (depthCount <= MAX_DEPTHS_PER_PHRASE) return null;
  return {
    status: "reject",
    reason: `${depthCount} depths in one phrase; the limit is ${MAX_DEPTHS_PER_PHRASE}`,
  };
}

// why: "next tooth" introduces complete three-site groups. An extra number could be a tooth label. Bleeding marks do not count as sites.
function nextToothGroups(spoken: Token[], tokens: Token[]): boolean {
  const first = tokens[0];
  if (first?.kind !== "unknown" || first.word !== "tooth") return false;
  const firstDepth = tokens[1];
  if (firstDepth?.kind !== "number" || !firstDepth.strong) return false;
  const leadIn = spoken.slice(0, spoken.indexOf(first));
  if (!leadIn.some((token) => token.kind === "filler" && token.word === "next"))
    return false;
  let depths = 0;
  let strong = 0;
  for (const token of tokens.slice(1)) {
    if (isDepth(token)) {
      depths++;
      if (token.strong) strong++;
    } else if (token.kind !== "command" || token.command !== "bleeding")
      return false;
  }
  return strong >= MIN_RUN_IN_CHATTER && depths % 3 === 0;
}

export function parsePhrase(text: string): ParseResult {
  const spoken = tokenize(text);
  const tokens = spoken.filter((token) => token.kind !== "filler");
  if (tokens.length === 0) return { status: "ignore" };

  // why: "no one" can mean nobody, even with "waiting". Keep extra numbers, commands and chart words visible.
  const direction = directionInFillers(spoken);
  if (/\bno\s+one\b/i.test(text) && !direction) {
    const cues = tokens.filter(
      (token) =>
        token.kind !== "unknown" ||
        TOOTH_NAMES.has(token.word) ||
        SURFACE_WORDS.has(token.word) ||
        (token.word !== "waiting" && INSTRUCTION_WORDS.has(token.word)),
    );
    if (cues.length === 1 && cues[0]?.kind === "number" && cues[0].value === 1)
      return { status: "ignore" };
  }

  if (nextToothGroups(spoken, tokens)) tokens.shift();
  const hasNumber = tokens.some(
    (t) => t.kind === "out_of_range" || (t.kind === "number" && t.strong),
  );
  if (direction || (hasNumber && ambiguousInstruction(tokens))) {
    if (!hasNumber) return { status: "ignore" };
    return {
      status: "reject",
      reason: "say the depths again without instructions or labels",
    };
  }

  if (tokens.some((token) => token.kind === "unknown")) {
    const actions = extractRuns(tokens);
    if (actions.length === 0) return { status: "ignore" };
    const hazard = chatterHazard(tokens);
    if (hazard) return { status: "reject", reason: hazard };
    return tooManyDepths(actions) ?? { status: "accept", actions };
  }

  const outOfRange = tokens.find((token) => token.kind === "out_of_range");
  if (outOfRange)
    return {
      status: "reject",
      reason: `"${outOfRange.word}" is not a depth from 1 to 15`,
    };

  const first = tokens[0];
  if (
    tokens.length === 1 &&
    first?.kind === "command" &&
    first.command !== "bleeding"
  ) {
    return { status: "accept", actions: [{ type: first.command }] };
  }

  const actions: Action[] = [];
  for (const token of tokens) {
    if (token.kind === "number") {
      if (token.value < MIN_DEPTH || token.value > MAX_DEPTH) {
        return {
          status: "reject",
          reason: `${token.value} is not a depth from 1 to 15`,
        };
      }
      actions.push({ type: "depth", value: token.value });
    } else if (token.kind === "command" && token.command === "bleeding") {
      const previous = actions.at(-1);
      if (previous?.type === "bleeding")
        return { status: "reject", reason: "bleeding said twice in a row" };
      if (previous === undefined && tokens.length > 1) {
        return { status: "reject", reason: "bleeding must follow a depth" };
      }
      actions.push({ type: "bleeding" });
    } else {
      return {
        status: "reject",
        reason: "back, skip, and pause must be said alone",
      };
    }
  }

  return tooManyDepths(actions) ?? { status: "accept", actions };
}
