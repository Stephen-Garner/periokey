import {
  MAX_DEPTH,
  MAX_DEPTHS_PER_PHRASE,
  MAX_TOOTH,
  MIN_DEPTH,
  tokenize,
  type Action,
  type ParseResult,
  type Surface,
} from "./parser.ts";

// why: these words change something already charted, but only count with a number or tooth word nearby, so "see you in three months" never calls the AI.
const CORRECTION_CUES = new Set([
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
const EDIT_CUES = new Set([
  "scratch",
  "undo",
  "redo",
  "wrong",
  "correction",
  "fix",
  "delete",
  "remove",
]);
const POINTER_WORDS = new Set(["that", "last", "it", "previous", "those"]);
const TOOTH_WORDS = new Set([
  "tooth",
  "teeth",
  "buccal",
  "lingual",
  "facial",
  "palatal",
  "mesial",
  "distal",
]);
const SURFACE_WORDS = new Set(
  [...TOOTH_WORDS].filter((word) => word !== "tooth" && word !== "teeth"),
);
// why: the request holds the phrase and up to 3 recent phrases; anything longer is not a spoken chart edit.
export const MAX_FILTER_INPUT_CHARS = 2000;
const MAX_BACKS = 12;
// why: each side of a tooth has 3 sites, so a named-tooth edit holds 1 to 3 depths and never spills onto the other side.
const SITES_PER_SURFACE = 3;
const MAX_COUNTS: Partial<Record<Action["type"], number>> = {
  back: MAX_BACKS,
  depth: MAX_DEPTHS_PER_PHRASE,
  skip: 12,
  prev_tooth: 6,
  bleeding: MAX_DEPTHS_PER_PHRASE,
};
const MAX_ACTIONS = 64;
const SIMPLE_TYPES = new Set([
  "bleeding",
  "back",
  "skip",
  "pause",
  "prev_tooth",
]);

const SYSTEM_PROMPT = `You filter speech heard while a dental hygienist charts periodontal pocket depths by voice.
You get JSON: {"recent": [the last few phrases, oldest first], "phrase": the new phrase}.
Reply with strict JSON only, one of:
{"intent":"ignore"} when the phrase is casual conversation, even if it holds numbers such as ages, months, times, prices, or "10 or 12".
{"intent":"actions","actions":[...]} when the hygienist is charting or correcting the chart. Action items:
{"type":"depth","value":N} with N a whole number from 1 to 15, {"type":"bleeding"}, {"type":"back"} (erase the last entry), {"type":"skip"}, {"type":"pause"}, {"type":"prev_tooth"} (move back to the start of the previous tooth).
{"type":"set_tooth","tooth":16,"surface":"buccal","depths":[3,3,2]} to correct one side of a named tooth (tooth 1 to 32, 1 to 3 depths, one per site on that side).
{"type":"goto_tooth","tooth":5,"surface":"buccal"} to resume at or jump to a named tooth, as in "let's pick up from tooth 5" or "go to tooth 4 lingual".
Surface is "lingual" for lingual, palatal, tongue, or inside; "buccal" for buccal, facial, cheek, or outside; "buccal" when not said.
For a correction, first send one back per entry to erase, then the new depths. Every new number said in a correction must appear as a depth action; never drop it.
Example: "actually scratch the last three, make it 3 3 2" gives three back actions, then depths 3, 3, 2.
Example: "oh undo that and put four" gives back, then depth 4.
Example: "actually make that 4" gives back, then depth 4.
To redo a whole tooth, send prev_tooth, then the new depths. Example: "redo that tooth as 3 3 2" or "redo previous tooth as 3 3 2" gives prev_tooth, then depths 3, 3, 2.
One phrase can hold both a tooth edit and a jump. Example: "actually tooth 16 lingual should be 3 3 2, now pick up from tooth 5" gives set_tooth 16 lingual [3,3,2], then goto_tooth 5 buccal.
When unsure, reply {"intent":"ignore"}.`;

export function needsAiFilter(text: string, parseResult: ParseResult): boolean {
  const tokens = tokenize(text);
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 0);
  const has = (set: Set<string>): boolean => words.some((w) => set.has(w));
  // why: a depth the fixed rules refused (16, 0, -2, 3.5) stays refused; the AI must never turn it into keys. Only a whole tooth number 1 to 32 after "tooth" ("tooth sixteen") is not a depth.
  const badDepth = tokens.some(
    (token, i) =>
      (token.kind === "out_of_range" ||
        (token.kind === "number" &&
          (token.strong || afterNumber(tokens, i)) &&
          (token.value < MIN_DEPTH || token.value > MAX_DEPTH))) &&
      !(
        afterToothWord(tokens[i - 1]) &&
        token.kind === "number" &&
        isTooth(token.value)
      ),
  );
  if (badDepth) return false;
  // why: sound-alikes ("to", "for") fill ordinary talk, so "I need to change my appointment" never counts as a number.
  const hasStrongNumber = tokens.some(
    (token) =>
      (token.kind === "number" && token.strong) ||
      token.kind === "out_of_range",
  );
  const hasTooth = has(TOOTH_WORDS);
  const goBack = words.some((w, i) => w === "go" && words[i + 1] === "back");
  if (goBack) return true;
  if (clearNegation(tokens)) return true;
  if (has(EDIT_CUES) && (hasStrongNumber || hasTooth || has(POINTER_WORDS)))
    return true;
  if (has(CORRECTION_CUES) && (hasStrongNumber || hasTooth)) return true;
  // why: a surface word with a number names a chart spot; bare "tooth" or "teeth" counts only when a number names the tooth, so "my teeth hurt for three days" never calls the AI.
  if (has(SURFACE_WORDS) && hasStrongNumber) return true;
  if (namedTooth(tokens)) return true;
  if (parseResult.status !== "accept") return false;
  // why: decision 002, a clean phrase the fixed rules accept ("three", "10") never calls the AI; a lone sound-alike ("to", "for") may be chatter, so the AI still checks it.
  const depths = parseResult.actions.filter((a) => a.type === "depth").length;
  const weak = tokens.some((t) => t.kind === "number" && !t.strong);
  const unknown = tokens.some((t) => t.kind === "unknown");
  return depths === 1 && parseResult.actions.length === 1 && weak && !unknown;
}

const afterToothWord = (token: Token | undefined): boolean =>
  token?.kind === "unknown" &&
  (token.word === "tooth" || token.word === "teeth");

type Token = ReturnType<typeof tokenize>[number];

// why: "oh" after spoken depths ("three two three oh") is a zero in a depth spot, not the start of a correction like "oh undo that".
const afterNumber = (tokens: Token[], i: number): boolean => {
  for (let j = i - 1; j >= 0; j--) {
    const token = tokens[j];
    if (token?.kind === "filler") continue;
    return token?.kind === "number" || token?.kind === "out_of_range";
  }
  return false;
};

// why: "tooth 16", "tooth number three", or "teeth um fourteen": a strong number right after the tooth word names the tooth.
function namedTooth(tokens: Token[]): boolean {
  return tokens.some((token, i) => {
    if (!afterToothWord(token)) return false;
    const next = tokens
      .slice(i + 1)
      .find(
        (later) =>
          later.kind !== "filler" &&
          !(later.kind === "unknown" && later.word === "number"),
      );
    return next !== undefined && strongNumber(next);
  });
}

const strongNumber = (token: Token): boolean =>
  token.kind === "number" && token.strong;

// why: a surface or edit word names a chart spot; bare "tooth" or "teeth" is everyday talk ("my front teeth do not touch").
const chartCue = (token: Token): boolean =>
  strongNumber(token) ||
  (token.kind === "unknown" &&
    ((TOOTH_WORDS.has(token.word) &&
      token.word !== "tooth" &&
      token.word !== "teeth") ||
      EDIT_CUES.has(token.word)));

// why: "three two three, no, four" is a spoken edit; talk around "not" ("I have to leave, not stay", "my front teeth do not touch my back teeth") is not, so one side needs a strong number and the other a strong number or chart word.
function clearNegation(tokens: Token[]): boolean {
  return tokens.some((token, i) => {
    if (
      token.kind !== "unknown" ||
      (token.word !== "no" && token.word !== "not")
    )
      return false;
    const before = tokens.slice(0, i);
    const after = tokens.slice(i + 1);
    return (
      (before.some(strongNumber) && after.some(chartCue)) ||
      (before.some(chartCue) && after.some(strongNumber))
    );
  });
}

const isDepth = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= MIN_DEPTH &&
  value <= MAX_DEPTH;

const isTooth = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= 1 &&
  value <= MAX_TOOTH;

const isSurface = (value: unknown): value is Surface =>
  value === "buccal" || value === "lingual";

function toAction(item: unknown): Action | null {
  if (typeof item !== "object" || item === null) return null;
  const { type, value, tooth, surface, depths } = item as Record<
    string,
    unknown
  >;
  if (typeof type === "string" && SIMPLE_TYPES.has(type))
    return { type } as Action;
  if (type === "depth") return isDepth(value) ? { type, value } : null;
  if (!isTooth(tooth) || !isSurface(surface)) return null;
  if (type === "goto_tooth") return { type, tooth, surface };
  if (
    type === "set_tooth" &&
    Array.isArray(depths) &&
    depths.length >= 1 &&
    depths.length <= SITES_PER_SURFACE &&
    depths.every(isDepth)
  )
    return { type, tooth, surface, depths: [...depths] };
  return null;
}

export function readNanoReply(content: string): ParseResult {
  let reply: { intent?: unknown; actions?: unknown };
  try {
    reply = JSON.parse(content) as typeof reply;
  } catch {
    return { status: "ignore", reason: "invalid json" };
  }
  if (reply?.intent === "ignore")
    return { status: "ignore", reason: "conversation" };
  if (reply?.intent !== "actions" || !Array.isArray(reply.actions))
    return { status: "ignore", reason: "invalid json" };
  const actions = reply.actions.map(toAction);
  if (actions.length === 0 || actions.includes(null))
    return { status: "ignore", reason: "invalid actions" };
  const valid = actions as Action[];
  const count = (type: Action["type"]): number =>
    valid.filter((action) => action.type === type).length;
  const overLimit = Object.entries(MAX_COUNTS).some(
    ([type, max]) => count(type as Action["type"]) > (max ?? 0),
  );
  // why: matches parsePhrase, which refuses "bleeding bleeding".
  const doubleBleed = valid.some(
    (action, i) =>
      action.type === "bleeding" && valid[i + 1]?.type === "bleeding",
  );
  if (overLimit || doubleBleed || valid.length > MAX_ACTIONS)
    return { status: "ignore", reason: "invalid actions" };
  return { status: "accept", actions: valid };
}

export async function filterWithNano(
  apiKey: string,
  model: string,
  text: string,
  recentContext: string[],
  url = "https://api.openai.com/v1/chat/completions",
  timeoutMs = 5000,
): Promise<ParseResult> {
  const context = recentContext.slice(-3);
  const size = [text, ...context].reduce((sum, part) => sum + part.length, 0);
  if (size > MAX_FILTER_INPUT_CHARS)
    return { status: "ignore", reason: "too long" };
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model,
        reasoning_effort: "minimal",
        max_completion_tokens: 512,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          {
            role: "user",
            content: JSON.stringify({
              recent: context,
              phrase: text,
            }),
          },
        ],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok)
      return { status: "ignore", reason: `http ${response.status}` };
    const data = (await response.json()) as {
      choices?: { finish_reason?: unknown; message?: { content?: unknown } }[];
    };
    const choice = data.choices?.[0];
    if (choice?.finish_reason === "length")
      return { status: "ignore", reason: "truncated" };
    const content = choice?.message?.content;
    return typeof content === "string"
      ? readNanoReply(content)
      : { status: "ignore", reason: "invalid json" };
  } catch (error) {
    // why: a slow or broken filter must never crash or type; dropping the phrase is safe.
    const name = error instanceof Error ? error.name : "";
    return {
      status: "ignore",
      reason:
        name === "TimeoutError" || name === "AbortError"
          ? "timeout"
          : "network error",
    };
  }
}
