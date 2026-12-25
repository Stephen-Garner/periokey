import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { parsePhrase } from "./parser.ts";
import { filterWithNano, needsAiFilter, readNanoReply } from "./ai-filter.ts";

const routes = (text: string): boolean =>
  needsAiFilter(text, parsePhrase(text));

test("clean runs, lone depths, and lone commands take the instant path, with no AI call", () => {
  for (const text of ["3 2 3", "three two three bleeding", "4 4", "back"])
    assert.equal(routes(text), false, text);
  for (const text of ["three", "10", "12", "okay ten"])
    assert.equal(routes(text), false, text);
  for (const text of ["undo", "skip", "pause", "bleeding"])
    assert.equal(routes(text), false, text);
});

test("pure chatter with no numbers or chart words skips the AI too", () => {
  assert.equal(routes("how's your dog doing"), false);
  assert.equal(routes("open a little wider please"), false);
});

test("a lone sound-alike, spoken corrections, and tooth edits go to the AI", () => {
  for (const text of [
    "to",
    "for",
    "actually scratch the last three, make it 3 3 2",
    "wait that was wrong",
    "go back",
    "3 2 3 instead",
    "three two three, actually make that four",
    "buccal three two three",
    "tooth 16 should be 3 3 2",
    "let's pick up from tooth 5",
    "oh undo that and put four",
    "actually make that 4",
    "redo that tooth as 3 3 2",
    "redo previous tooth as 3 3 2",
    "Three two three, no, four",
    "change tooth 3 to four",
    "tooth sixteen should be three three two",
  ])
    assert.equal(routes(text), true, text);
});

test("ordinary conversation, clean fixed-rule runs, and plain rejected numbers never call the AI", () => {
  for (const text of [
    "see you in six months",
    "see you in three months",
    "the last appointment was on Monday",
    "my son is two and my daughter is four and six",
    "open wider three two three",
    "twenty",
    "302",
    "sixteen",
    "what's wrong",
    "wait, what time is it",
    "sorry about that",
    "put your head back",
    "I need to change my appointment",
    "I need to fix my car for work",
  ])
    assert.equal(routes(text), false, text);
});

test("a phrase holding a depth the fixed rules refused never calls the AI, even with a tooth word or correction cue", () => {
  for (const text of [
    "buccal three two three sixteen",
    "buccal three two three zero",
    "buccal three two three -2",
    "buccal three two three 3.5",
    "actually make that sixteen",
    "lingual 3 2 302",
    "buccal three two three oh",
    "buccal three two three, um, o",
    "tooth -2 buccal three two three",
    "tooth 0 buccal three two three",
    "tooth 3.5 buccal three two three",
    "tooth forty buccal three two three",
    "tooth 33 buccal three two three",
    "tooth thirty-three buccal three two three",
    "tooth thirty three buccal three two three",
    "teeth 99 buccal three two three",
  ])
    assert.equal(routes(text), false, text);
  // why: the tooth exception and a leading "oh" still reach the AI.
  for (const text of [
    "tooth 16 buccal three two three",
    "tooth thirty two buccal three two three",
    "tooth thirty-two buccal three two three",
    "tooth 32 buccal three two three",
    "tooth 1 buccal three two three",
    "oh undo that and put four",
  ])
    assert.equal(routes(text), true, text);
});

test("sound-alikes around no or not in ordinary talk never call the AI; a clear spoken 'no' edit still does", () => {
  for (const text of [
    "I have to leave, not stay for lunch",
    "try to not open too wide",
    "remember to not rinse for an hour",
    "My front teeth do not touch my back teeth",
    "my tooth is not sore",
  ])
    assert.equal(routes(text), false, text);
  for (const text of [
    "Three two three, no, four",
    "three, no, four",
    "buccal no four",
  ])
    assert.equal(routes(text), true, text);
});

test("a spoken signed or decimal tooth number never calls the AI (R4.1)", () => {
  for (const text of [
    "tooth three point five buccal three two three",
    "tooth 3 point 5 buccal three two three",
    "tooth minus two buccal three two three",
    "tooth negative three buccal three two three",
  ])
    assert.equal(routes(text), false, text);
});

test("talk about teeth with only sound-alike numbers never calls the AI; real tooth edits still do (R4.2)", () => {
  for (const text of [
    "My teeth are not too sensitive",
    "my teeth hurt too",
    "I want my teeth to look white",
  ])
    assert.equal(routes(text), false, text);
  for (const text of [
    "tooth 16 buccal three two three",
    "tooth three buccal four three four",
  ])
    assert.equal(routes(text), true, text);
});

test("a spoken signed or decimal tooth number with a sound-alike never calls the AI (R1.1)", () => {
  for (const text of [
    "tooth minus too buccal three two three",
    "tooth three point too buccal three two three",
  ])
    assert.equal(routes(text), false, text);
});

test("patient talk with 'teeth' and an unrelated number never calls the AI; a number that names the tooth still does (R1.3)", () => {
  for (const text of [
    "My teeth hurt for three days",
    "my tooth has hurt since 2 weeks ago",
  ])
    assert.equal(routes(text), false, text);
  for (const text of [
    "tooth 16 buccal three two three",
    "tooth three buccal four three four",
    "tooth 14 three two three",
    "tooth number 14 three two three",
  ])
    assert.equal(routes(text), true, text);
});

test("'tooth number' names the tooth the same way in the parser and the AI filter (R2.2)", () => {
  for (const text of [
    "tooth number sixteen buccal three two three",
    "tooth 16 buccal three two three",
    "tooth three buccal four three four",
    "tooth 14 three two three",
  ])
    assert.equal(routes(text), true, text);
  for (const text of [
    "tooth number minus two buccal three two three",
    "tooth number minus too buccal three two three",
    "tooth number three point five buccal three two three",
    "tooth number 33 buccal three two three",
    "My teeth hurt for three days",
    "My teeth are not too sensitive",
  ])
    assert.equal(routes(text), false, text);
});

test("a filter input longer than the cap is dropped without calling OpenAI", async () => {
  let calls = 0;
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    calls += 1;
    throw new Error("must not be called");
  };
  try {
    assert.deepEqual(
      await filterWithNano(
        "k",
        "m",
        "3 ".repeat(1001),
        [],
        "http://127.0.0.1:9/x",
      ),
      { status: "ignore", reason: "too long" },
    );
    assert.deepEqual(
      await filterWithNano(
        "k",
        "m",
        "actually make that 4",
        ["x".repeat(700), "y".repeat(700), "z".repeat(700)],
        "http://127.0.0.1:9/x",
      ),
      { status: "ignore", reason: "too long" },
    );
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = original;
  }
});

type Reply = {
  status?: number;
  content?: unknown;
  hang?: boolean;
  finish?: string;
};

async function withNano(
  reply: Reply,
  run: (
    url: string,
    bodies: unknown[],
    heads: IncomingMessage[],
  ) => Promise<void>,
): Promise<void> {
  const bodies: unknown[] = [];
  const heads: IncomingMessage[] = [];
  const server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk: Buffer) => (raw += String(chunk)));
    request.on("end", () => {
      bodies.push(JSON.parse(raw));
      heads.push(request);
      if (reply.hang) return;
      response
        .writeHead(reply.status ?? 200, { "content-type": "application/json" })
        .end(
          JSON.stringify({
            choices: [
              {
                finish_reason: reply.finish ?? "stop",
                message: { content: reply.content },
              },
            ],
          }),
        );
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${port}/v1/chat/completions`, bodies, heads);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

const correction = JSON.stringify({
  intent: "actions",
  actions: [
    { type: "back" },
    { type: "back" },
    { type: "back" },
    { type: "depth", value: 3 },
    { type: "depth", value: 3 },
    { type: "depth", value: 2 },
  ],
});

test("a natural correction becomes three backs, then 3 3 2, from one nano call", async () => {
  await withNano({ content: correction }, async (url, bodies, heads) => {
    const result = await filterWithNano(
      "key-1",
      "gpt-5-nano",
      "actually scratch the last three, make it 3 3 2",
      ["a", "b", "3 2 3", "4 3 3"],
      url,
    );
    assert.deepEqual(result, {
      status: "accept",
      actions: [
        { type: "back" },
        { type: "back" },
        { type: "back" },
        { type: "depth", value: 3 },
        { type: "depth", value: 3 },
        { type: "depth", value: 2 },
      ],
    });
    const body = bodies[0] as {
      model: string;
      reasoning_effort: string;
      max_completion_tokens: number;
      response_format: { type: string };
      messages: { role: string; content: string }[];
    };
    assert.equal(body.model, "gpt-5-nano");
    assert.equal(body.reasoning_effort, "minimal");
    assert.equal(body.max_completion_tokens, 512);
    assert.equal(body.response_format.type, "json_object");
    assert.deepEqual(JSON.parse(body.messages[1]?.content ?? ""), {
      recent: ["b", "3 2 3", "4 3 3"],
      phrase: "actually scratch the last three, make it 3 3 2",
    });
    assert.equal(heads[0]?.headers.authorization, "Bearer key-1");
  });
});

test("chatter the model marks as ignore types nothing", async () => {
  await withNano({ content: '{"intent":"ignore"}' }, async (url) => {
    assert.deepEqual(
      await filterWithNano("k", "m", "is it 10 or 12 today", [], url),
      { status: "ignore", reason: "conversation" },
    );
  });
});

test("an HTTP error, a timeout, or a cut-off reply is dropped as ignore, with the reason", async () => {
  await withNano({ status: 500, content: correction }, async (url) => {
    assert.deepEqual(await filterWithNano("k", "m", "10", [], url), {
      status: "ignore",
      reason: "http 500",
    });
  });
  await withNano({ hang: true }, async (url) => {
    assert.deepEqual(await filterWithNano("k", "m", "10", [], url, 50), {
      status: "ignore",
      reason: "timeout",
    });
  });
  await withNano({ content: correction, finish: "length" }, async (url) => {
    assert.deepEqual(await filterWithNano("k", "m", "10", [], url), {
      status: "ignore",
      reason: "truncated",
    });
  });
});

test("any bad reply is ignored whole, so nothing half-typed reaches the chart", () => {
  const bad = [
    "not json",
    '{"intent":"actions"}',
    '{"intent":"actions","actions":[]}',
    '{"intent":"actions","actions":[{"type":"depth","value":16}]}',
    '{"intent":"actions","actions":[{"type":"depth","value":2.5}]}',
    '{"intent":"actions","actions":[{"type":"depth","value":3},{"type":"enter"}]}',
    JSON.stringify({
      intent: "actions",
      actions: Array.from({ length: 13 }, () => ({ type: "back" })),
    }),
    JSON.stringify({
      intent: "actions",
      actions: Array.from({ length: 49 }, () => ({ type: "depth", value: 3 })),
    }),
  ];
  for (const content of bad)
    assert.equal(readNanoReply(content).status, "ignore", content);
  assert.deepEqual(readNanoReply("not json"), {
    status: "ignore",
    reason: "invalid json",
  });
  assert.deepEqual(
    readNanoReply('{"intent":"actions","actions":[{"type":"enter"}]}'),
    { status: "ignore", reason: "invalid actions" },
  );
  assert.deepEqual(
    readNanoReply(
      '{"intent":"actions","actions":[{"type":"depth","value":10},{"type":"bleeding"}]}',
    ),
    {
      status: "accept",
      actions: [{ type: "depth", value: 10 }, { type: "bleeding" }],
    },
  );
});

const many = (n: number, action: object): object[] =>
  Array.from({ length: n }, () => action);

const reply = (actions: unknown[]): string =>
  JSON.stringify({ intent: "actions", actions });

test("a named-tooth edit and a resume both come through, alone or in one phrase", () => {
  const edit = {
    type: "set_tooth",
    tooth: 16,
    surface: "lingual",
    depths: [3, 3, 2],
  };
  const jump = { type: "goto_tooth", tooth: 5, surface: "buccal" };
  assert.deepEqual(readNanoReply(reply([edit])), {
    status: "accept",
    actions: [edit],
  });
  assert.deepEqual(readNanoReply(reply([jump])), {
    status: "accept",
    actions: [jump],
  });
  assert.deepEqual(readNanoReply(reply([edit, jump])), {
    status: "accept",
    actions: [edit, jump],
  });
});

test("a bad tooth, surface, or depth list throws out the whole reply", () => {
  const bad = [
    { type: "set_tooth", tooth: 0, surface: "buccal", depths: [3] },
    { type: "set_tooth", tooth: 33, surface: "buccal", depths: [3] },
    { type: "set_tooth", tooth: 4.5, surface: "buccal", depths: [3] },
    { type: "set_tooth", tooth: 4, surface: "mesial", depths: [3] },
    { type: "set_tooth", tooth: 4, depths: [3] },
    { type: "set_tooth", tooth: 4, surface: "buccal", depths: [] },
    { type: "set_tooth", tooth: 4, surface: "buccal", depths: [3, 16] },
    {
      type: "set_tooth",
      tooth: 4,
      surface: "buccal",
      depths: [1, 2, 3, 1, 2, 3, 1],
    },
    { type: "set_tooth", tooth: 4, surface: "buccal", depths: [1, 2, 3, 1] },
    {
      type: "set_tooth",
      tooth: 4,
      surface: "lingual",
      depths: [1, 2, 3, 1, 2, 3],
    },
    { type: "set_tooth", tooth: 4, surface: "buccal" },
    { type: "goto_tooth", tooth: 40, surface: "buccal" },
    { type: "goto_tooth", tooth: 4, surface: "top" },
  ];
  for (const action of bad)
    assert.deepEqual(
      readNanoReply(reply([{ type: "depth", value: 3 }, action])),
      { status: "ignore", reason: "invalid actions" },
      JSON.stringify(action),
    );
});

test("a whole-tooth redo comes back as prev_tooth, then the new depths", () => {
  assert.deepEqual(
    readNanoReply(
      JSON.stringify({
        intent: "actions",
        actions: [
          { type: "prev_tooth" },
          { type: "depth", value: 3 },
          { type: "depth", value: 3 },
          { type: "depth", value: 2 },
        ],
      }),
    ),
    {
      status: "accept",
      actions: [
        { type: "prev_tooth" },
        { type: "depth", value: 3 },
        { type: "depth", value: 3 },
        { type: "depth", value: 2 },
      ],
    },
  );
});

test("a reply over any per-type or total action limit, or with bleeding twice in a row, is ignored whole", () => {
  const bad = [
    many(13, { type: "skip" }),
    many(7, { type: "prev_tooth" }),
    [{ type: "depth", value: 3 }, ...many(49, { type: "bleeding" })],
    [
      ...many(12, { type: "back" }),
      ...many(48, { type: "depth", value: 3 }),
      ...many(5, { type: "skip" }),
    ],
    [{ type: "depth", value: 3 }, { type: "bleeding" }, { type: "bleeding" }],
  ];
  for (const actions of bad)
    assert.deepEqual(readNanoReply(reply(actions)), {
      status: "ignore",
      reason: "invalid actions",
    });
  const ok = [
    ...many(12, { type: "skip" }),
    ...many(6, { type: "prev_tooth" }),
  ];
  assert.equal(readNanoReply(reply(ok)).status, "accept");
  assert.equal(
    readNanoReply(
      reply([
        ...many(12, { type: "back" }),
        ...many(48, { type: "depth", value: 3 }),
        ...many(4, { type: "skip" }),
      ]),
    ).status,
    "accept",
  );
});

test("refusing labels and edits in the fixed rules preserves valid AI routing", () => {
  for (const text of [
    "tooth number #33 buccal 323",
    "tooth #33 buccal 323",
    "tooth33 buccal 323",
    "tooth #323",
    "replace tooth 33 buccal 323",
    "correct that sixteen",
    "erase that zero",
    "go to 323",
    "123",
    "three to four",
  ])
    assert.equal(routes(text), false, text);
  for (const text of [
    "tooth number #16 buccal 323",
    "go to tooth #5 lingual",
    "change the last three to four three four",
    "change tooth 5 to 323",
    "fix the last three",
    "delete that last 3",
    "remove the previous 3",
    "replace that three two three",
    "correct that three two three",
    "erase that three two three",
    "resume at tooth 3 buccal three two three",
  ])
    assert.equal(routes(text), true, text);
});

test("refusing extra instruction forms does not widen the optional check", () => {
  for (const text of [
    "jumping to 323",
    "changing the last one to 323",
    "fixed that 323",
    "go2 323",
    "No. 5 323",
    "No. minus two buccal 323",
    "No. three point five buccal 323",
    "tooth’s 33 buccal 323",
    "tooth number number 16 buccal 323",
    "tooth No. 33 buccal 323",
    "tooth No. minus two buccal 323",
    "tooth No. three point five buccal 323",
  ])
    assert.equal(routes(text), false, text);
  for (const text of [
    "three two three, no, four",
    "three two three, no. four",
    "323, no, 434",
    "tooth No. 16 buccal 323",
    "pick up from tooth 5",
    "change tooth 5 to 323",
  ])
    assert.equal(routes(text), true, text);
});

test("R2.1 spoken no keeps replacement digits available only for clear corrections", () => {
  for (const text of [
    "actually, no, 434",
    "wait, no, 434",
    "sorry, no, 323",
    "323, um, no, 434",
    "323 bleeding, no, 434",
    "buccal, no, 434",
    "tooth 5 buccal, no, 434",
    "323, wait, no, 434",
    "actually, no, 23",
    "323, no, 434",
    "three two three, no. four",
  ]) {
    const parsed = parsePhrase(text);
    assert.equal(parsed.status, "reject", text);
    assert.equal(needsAiFilter(text, parsed), true, text);
  }
  for (const text of [
    "oh, no, 434",
    "no, 434",
    "No. 33 buccal 323",
    "actually tooth um No. 33 buccal 323",
    "actually No. 33 buccal 323",
    "actually No. 33 um buccal 323",
    "actually No. thirty three buccal 323",
    "actually No.33 323",
    "actually No33 323",
    "actually no minus two buccal 323",
    "actually no three point five buccal 323",
    "actually, no, 304",
  ])
    assert.equal(routes(text), false, text);
});

test("R2.2 ordinary talk about no one skips the optional check", () => {
  for (const text of [
    "no one is here",
    "no one told me",
    "there is no one waiting",
  ])
    assert.equal(routes(text), false, text);
});

test("R3.1 a pointer after an edit cue keeps joined and spaced corrections alike", () => {
  for (const edit of [
    "change that",
    "scratch that",
    "undo that",
    "change it",
    "fix those",
    "redo previous",
    "undo last",
  ]) {
    for (const depths of ["434", "4 3 4"]) {
      const text = `${edit}, no, ${depths}`;
      const parsed = parsePhrase(text);
      assert.equal(parsed.status, "reject", text);
      assert.equal(needsAiFilter(text, parsed), true, text);
    }
  }
  for (const text of [
    "that, no, 434",
    "323 that, no, 434",
    "buccal it, no, 434",
    "change that tooth No. 33",
    "change that No.33",
    "change that No. 33 um buccal 323",
    "change that, no, minus two",
    "fix those, no, three point five",
    "undo that, no, 304",
  ])
    assert.equal(routes(text), false, text);
});
