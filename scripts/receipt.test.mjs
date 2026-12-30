// Tests for receipt.mjs. Run: node --test scripts/receipt.test.mjs
// Session records are small fixture files written to temp folders; nothing reads a home folder.
// Fingerprints come from real git repos made in temp folders.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DEFAULT_GRACE_REVIEW_ROUND, DEFAULT_MAX_REVIEW_ROUNDS, DEFAULT_MAX_TASK_REVIEW_ROUNDS, OPTIONAL_FIELDS, RECEIPT_DIR, RECHECK_HEAD, REV6_WARN_ROUND, approvals, archivedSessionPath, baseReceiptSlicesFromGit, branchSlice, buildReceipt, checkReceipts, checkReviewRoundCaps, checkWeakenings, countBranchReceipts, countSliceReceipts, countTaskReceipts, evaluateGraceRound, formatFingerprints, neededCommits, normalizeTaskId, sessionStart, parseSession, receiptMatches, receiptPath, readSessionFile, recheckLinks, formatRoundException, reviewCapAsk, roundKey, sliceRounds, splitRoundExceptions, subjectSlice, verifyReceiptRecord } from './receipt.mjs';
import { findingsFor } from './findings.mjs';
import { listAsks } from './ask.mjs';
import { readEvents } from './events.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'receipt.mjs');
const TS = '2026-11-14T10:00:00.000Z';
const FP = 'a'.repeat(40);
const SHA = 'b'.repeat(40);
const RUN = 'node scripts/receipt.mjs fingerprints build/084-welcome';
const jsonl = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
const reply = ({ verdict = 'approve', task = '084', rulings = ['- `scripts/a.test.mjs`: still guards'] } = {}) =>
  `VERDICT: ${verdict}\nREVIEWED: abc1234\n${task ? `TASK: ${task}\n` : ''}\nFINDINGS\nnone\n\nPROTECTED TESTS\n${rulings.join('\n') || 'none'}\n\nQUESTIONS FOR THE LEAD\n- none\n`;
const fpOutput = (fps) => fps.map((f) => `kit-fingerprint ${f.fingerprint} ${f.commit} commit  some subject`).join('\n');

// A Claude Code record: tool calls and their output are blocks inside assistant and user lines.
function claudeRecord({ fps = [{ fingerprint: FP, commit: SHA }], output = fpOutput(fps), model = 'claude-opus-5-5', command = RUN, text = reply(), after = [] } = {}) {
  return jsonl([
    { type: 'user', timestamp: TS, message: { role: 'user', content: 'You are a reviewer.' } },
    { type: 'assistant', timestamp: TS, message: { id: 'm1', model, content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command } }] } },
    { type: 'user', timestamp: TS, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: output }] } },
    { type: 'assistant', timestamp: TS, message: { id: 'm2', model, content: [{ type: 'text', text }] } },
    ...after,
  ]);
}

// A Codex record: the model is in turn_context; tool output is a JSON string inside the payload.
function codexRecord({ fps = [{ fingerprint: FP, commit: SHA }], output = fpOutput(fps), model = 'gpt-6.1-sol', command = RUN, text = reply() } = {}) {
  return jsonl([
    { type: 'session_meta', timestamp: TS, payload: { cwd: '/w/project', git: { branch: 'build/084-welcome' } } },
    { type: 'turn_context', timestamp: TS, payload: { model } },
    { type: 'response_item', timestamp: TS, payload: { type: 'function_call', name: 'exec_command', call_id: 'c1', arguments: JSON.stringify({ cmd: command }) } },
    { type: 'response_item', timestamp: TS, payload: { type: 'function_call_output', call_id: 'c1', output: JSON.stringify({ output: `${output}\n`, metadata: { exit_code: 0 } }) } },
    { type: 'response_item', timestamp: TS, payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] } },
  ]);
}

// ---------- Reading a session record ----------

test('parseSession, Claude: model from the reply\'s own model field, fingerprints from the fingerprints command\'s output', () => {
  const s = parseSession(claudeRecord());
  assert.deepEqual(s, {
    tool: 'claude', task: '084', verdict: 'approve', model: 'claude-opus-5-5', at: TS,
    fingerprints: [{ fingerprint: FP, commit: SHA }],
    protectedTests: [{ file: 'scripts/a.test.mjs', ruling: 'still guards' }],
  });
});

test('parseSession, Codex: model from turn_context, fingerprints from a tool output wrapped in JSON', () => {
  const s = parseSession(codexRecord({ text: reply({ verdict: 'changes needed', rulings: ['- tests/old.ts: weakened, it no longer checks the empty list'] }) }));
  assert.equal(s.tool, 'codex');
  assert.equal(s.model, 'gpt-6.1-sol');
  assert.equal(s.verdict, 'changes needed');
  assert.deepEqual(s.fingerprints, [{ fingerprint: FP, commit: SHA }]);
  assert.deepEqual(s.protectedTests, [{ file: 'tests/old.ts', ruling: 'weakened' }]);
});

test('parseSession: fingerprints the reviewer typed, or that another command printed, do not count', () => {
  const typed = `${reply()}\n${fpOutput([{ fingerprint: FP, commit: SHA }])}\n`;
  assert.throws(() => parseSession(claudeRecord({ command: 'cat notes.txt', text: typed })), /did not run "node scripts\/receipt\.mjs fingerprints" before its verdict/);
  assert.throws(() => parseSession(codexRecord({ command: 'cat notes.txt' })), /did not run "node scripts\/receipt\.mjs fingerprints"/);
});

test('parseSession: a fingerprints run after the verdict does not count; no verdict or no TASK line makes no receipt', () => {
  const late = jsonl([
    { type: 'assistant', timestamp: TS, message: { id: 'm1', model: 'claude-opus-5-5', content: [{ type: 'text', text: reply() }] } },
    { type: 'assistant', timestamp: TS, message: { id: 'm2', model: 'claude-opus-5-5', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: RUN } }] } },
    { type: 'user', timestamp: TS, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: fpOutput([{ fingerprint: FP, commit: SHA }]) }] } },
  ]);
  assert.throws(() => parseSession(late), /before its verdict/);
  assert.throws(() => parseSession(claudeRecord({ text: 'Looks good to me.' })), /no "VERDICT: approve" or "VERDICT: changes needed" line/);
  assert.throws(() => parseSession(claudeRecord({ text: reply({ task: '' }) })), /no "TASK: <id>" line/);
  // The newest verdict wins: a later round in the same thread replaces the earlier one.
  const again = claudeRecord({ after: [{ type: 'assistant', timestamp: '2026-11-14T11:00:00.000Z', message: { id: 'm3', model: 'claude-opus-5-5', content: [{ type: 'text', text: reply({ verdict: 'changes needed' }) }] } }] });
  assert.equal(parseSession(again).verdict, 'changes needed');
});

// ---------- Antigravity transcripts (5.5.17) ----------

// An Antigravity transcript.jsonl: numbered steps. A PLANNER_RESPONSE holds the model, the reply
// text, and tool calls with no ids; the GENERIC steps after it are the calls' outputs, in order.
// transcript.jsonl writes each tool argument as JSON text; transcript_full.jsonl writes it as is.
const AT = '2026-12-09T23:47:12Z';
const agCall = (command, quoted = true) => ({ name: 'run_command', args: { CommandLine: quoted ? JSON.stringify(command) : command, WaitMsBeforeAsync: quoted ? '5000' : 5000, toolSummary: quoted ? '"Run it"' : 'Run it' } });
const agOut = (text, status = 'DONE') => ({ type: 'GENERIC', source: 'MODEL', status, content: `Created At: x\nCompleted At: y\nCommand exited with code 0.\n\nCommand output:\n${text}\r\n` });
function agSteps({ fps = [{ fingerprint: FP, commit: SHA }], output = fpOutput(fps), model = 'gemini-4-neon-high', command = RUN, text = reply(), quoted = true, before = [], outputs = null } = {}) {
  const steps = [
    { type: 'USER_INPUT', source: 'USER_EXPLICIT', status: 'DONE', content: 'You are a reviewer.' },
    ...before,
    { type: 'PLANNER_RESPONSE', source: 'MODEL', status: 'DONE', model, tool_calls: [{ name: 'read_file', args: { Path: quoted ? '"/w/REVIEW.md"' : '/w/REVIEW.md' } }, agCall(command, quoted)] },
    ...(outputs ?? [{ type: 'GENERIC', source: 'MODEL', status: 'DONE', content: 'Showing lines 1-3 of 3\n1: # Review' }, agOut(output)]),
    { type: 'PLANNER_RESPONSE', source: 'MODEL', status: 'DONE', model, content: text },
  ];
  return steps.map((s, i) => ({ step_index: i, ...s, created_at: s.type === 'PLANNER_RESPONSE' && s.content ? AT : '2026-12-09T23:40:00Z' }));
}
const agRecord = (opts) => jsonl(agSteps(opts));
// The same steps with some fields cut short, as transcript.jsonl writes them past its size limit.
const cutShort = (steps, cuts) => steps.map((s) => (cuts[s.step_index] ? { ...s, ...Object.fromEntries(cuts[s.step_index].map((f) => [f, String(JSON.stringify(s[f])).slice(0, 20)])), truncated_fields: cuts[s.step_index] } : s));

test('parseSession, Antigravity: model from the verdict reply\'s own step, fingerprints from the output step of the run_command that ran them', () => {
  const want = {
    tool: 'antigravity', task: '084', verdict: 'approve', model: 'gemini-4-neon-high', at: AT,
    fingerprints: [{ fingerprint: FP, commit: SHA }],
    protectedTests: [{ file: 'scripts/a.test.mjs', ruling: 'still guards' }],
  };
  assert.deepEqual(parseSession(agRecord()), want, 'transcript.jsonl: arguments written as JSON text');
  assert.deepEqual(parseSession(agRecord({ quoted: false })), want, 'transcript_full.jsonl: arguments as they are');
  assert.equal(parseSession(agRecord({ model: 'gemini-4-neon-medium' })).model, 'gemini-4-neon-medium', 'the receipt keeps the raw id');
});

test('parseSession, Antigravity: a reply not yet DONE cannot carry a verdict, and no earlier verdict stands in for it', () => {
  for (const status of ['RUNNING', 'ERROR', undefined]) {
    const steps = agSteps();
    steps.at(-1).status = status;
    assert.throws(() => parseSession(jsonl(steps)), /reply \(step 4\) is not finished/, `status ${status}`);
    // An earlier finished "changes needed" does not stand in for the unfinished reply after it.
    const earlier = agSteps({ text: reply({ verdict: 'changes needed' }) });
    const unfinished = { ...earlier.at(-1), step_index: earlier.length, status, content: reply() };
    assert.throws(() => parseSession(jsonl([...earlier, unfinished])), /is not finished/, `status ${status}, after a verdict`);
    // A finished verdict after the unfinished reply counts.
    assert.equal(parseSession(jsonl([...steps, { ...agSteps().at(-1), step_index: steps.length }])).verdict, 'approve', `status ${status}, then DONE`);
  }
});

test('parseSession, Antigravity: only a matched, finished run_command of the fingerprints command counts', () => {
  const typed = `${reply()}\n${fpOutput([{ fingerprint: FP, commit: SHA }])}\n`;
  assert.throws(() => parseSession(agRecord({ command: 'cat notes.txt', text: typed })), /did not run "node scripts\/receipt\.mjs fingerprints" before its verdict/);
  // Only the command line counts, never the summary the model wrote for it.
  const summary = agSteps({ command: 'cat notes.txt' });
  summary[1].tool_calls[1].args.toolSummary = JSON.stringify('node scripts/receipt.mjs fingerprints');
  assert.throws(() => parseSession(jsonl(summary)), /did not run/);
  // Calls have no ids: with fewer output steps than calls, no output is matched to a call.
  assert.throws(() => parseSession(agRecord({ outputs: [agOut(fpOutput([{ fingerprint: FP, commit: SHA }]))] })), /did not run/);
  // A command still running in the background has no output yet.
  assert.throws(() => parseSession(agRecord({ outputs: [agOut('Showing lines'), agOut(fpOutput([{ fingerprint: FP, commit: SHA }]), 'RUNNING')] })), /did not run/);
  // The output step answers the call in its own place: the second call's output is the fingerprints.
  const swapped = agSteps();
  swapped[1].tool_calls.reverse();
  assert.throws(() => parseSession(jsonl(swapped)), /did not run/, 'the fingerprints command is now answered by the read_file output, which is no fingerprints output');
  // A fingerprints run after the verdict does not count.
  const late = agSteps();
  const [verdictStep] = late.splice(-1, 1);
  assert.throws(() => parseSession(jsonl([late[0], { ...verdictStep, step_index: 1 }, ...late.slice(1).map((s) => ({ ...s, step_index: s.step_index + 1 }))])), /before its verdict/);
});

test('readSessionFile, Antigravity: steps cut short in transcript.jsonl are read whole from transcript_full.jsonl; without it, a receipt that rests on one fails loud', () => {
  const dir = mkdtempSync(join(tmpdir(), 'receipt-ag-'));
  try {
    const logs = join(dir, 'brain', 'c1', '.system_generated', 'logs');
    mkdirSync(logs, { recursive: true });
    const path = join(logs, 'transcript.jsonl');
    const fps = [{ fingerprint: FP, commit: SHA }, { fingerprint: 'c'.repeat(40), commit: 'd'.repeat(40) }];
    const full = agSteps({ fps, quoted: false });
    const short = cutShort(agSteps({ fps }), { 1: ['tool_calls'], 3: ['content'], 4: ['content'] });
    writeFileSync(path, jsonl(short));
    // No transcript_full.jsonl: the cut-short fingerprints output, calls, and verdict cannot be read.
    assert.throws(() => buildReceipt(readSessionFile(path).text, path), /the reply \(step 4\) is cut short/);
    const onlyVerdict = cutShort(agSteps({ fps }), { 4: ['content'] });
    writeFileSync(path, jsonl(onlyVerdict));
    assert.throws(() => buildReceipt(readSessionFile(path).text, path), /the reply \(step 4\) is cut short in transcript\.jsonl, and no transcript_full\.jsonl beside it holds it whole/);
    writeFileSync(path, jsonl(cutShort(agSteps({ fps }), { 1: ['tool_calls'] })));
    assert.throws(() => buildReceipt(readSessionFile(path).text, path), /the tool call list \(step 1\) is cut short/);
    const onlyOutput = cutShort(agSteps({ fps }), { 3: ['content'] });
    writeFileSync(path, jsonl(onlyOutput));
    assert.throws(() => buildReceipt(readSessionFile(path).text, path), /the fingerprints output \(step 3\) is cut short/);
    // transcript_full.jsonl that marks the same field cut short does not make it whole (R1.2).
    writeFileSync(path, jsonl(onlyVerdict));
    writeFileSync(join(logs, 'transcript_full.jsonl'), jsonl(onlyVerdict));
    assert.throws(() => buildReceipt(readSessionFile(path).text, path), /the reply \(step 4\) is cut short/);
    writeFileSync(path, jsonl(onlyOutput));
    writeFileSync(join(logs, 'transcript_full.jsonl'), jsonl(onlyOutput));
    assert.throws(() => buildReceipt(readSessionFile(path).text, path), /the fingerprints output \(step 3\) is cut short/);
    // With transcript_full.jsonl beside it, the receipt is the one the whole record makes.
    writeFileSync(path, jsonl(short));
    writeFileSync(join(logs, 'transcript_full.jsonl'), jsonl(full));
    const made = buildReceipt(readSessionFile(path).text, path);
    assert.deepEqual(made.fingerprints, fps);
    assert.equal(made.tool, 'antigravity');
    assert.equal(made.session, path);
    assert.ok(verifyReceiptRecord(made), 'the merge gate reads it again the same way');
    // Only the cut-short fields come from the full file: a different model there changes nothing.
    writeFileSync(join(logs, 'transcript_full.jsonl'), jsonl(full.map((s) => (s.model ? { ...s, model: 'gemini-9-other' } : s))));
    assert.equal(buildReceipt(readSessionFile(path).text, path).model, 'gemini-4-neon-high');
    // A step whose type differs in the full file is left cut short.
    writeFileSync(join(logs, 'transcript_full.jsonl'), jsonl(full.map((s) => (s.step_index === 4 ? { ...s, type: 'GENERIC' } : s))));
    assert.throws(() => buildReceipt(readSessionFile(path).text, path), /the reply \(step 4\) is cut short/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('parseSession: a later command that only names the fingerprints command (a search) keeps the newest real list, in every tool (R1.1)', () => {
  const fps = [{ fingerprint: FP, commit: SHA }];
  const real = `Base origin/main, tip build/084-welcome.\nCommits this review covers (1):\n${fpOutput(fps)}\n`;
  const search = "scripts/receipt.mjs:150:const FINGERPRINT_CALL = /receipt\\.mjs\\s+fingerprints\\b/;\nscripts/receipt.mjs:1864:  console.log(`Base ${baseRef}, tip ${tip}.`);\nlines += `Commits this review covers (${list.length}):`";
  const SEARCH = "rg -F 'receipt.mjs fingerprints' scripts/receipt.mjs";
  const claude = claudeRecord({ output: real, text: 'Running a search next.', after: [
    { type: 'assistant', timestamp: TS, message: { id: 'm3', model: 'claude-opus-5-5', content: [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: SEARCH } }] } },
    { type: 'user', timestamp: TS, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't2', content: search }] } },
    { type: 'assistant', timestamp: TS, message: { id: 'm4', model: 'claude-opus-5-5', content: [{ type: 'text', text: reply() }] } },
  ] });
  assert.deepEqual(parseSession(claude).fingerprints, fps, 'Claude');
  const codexRows = JSON.parse(`[${codexRecord({ output: real, text: 'Running a search next.' }).trim().split('\n').join(',')}]`);
  const codex = jsonl([...codexRows,
    { type: 'response_item', timestamp: TS, payload: { type: 'function_call', name: 'exec_command', call_id: 'c2', arguments: JSON.stringify({ cmd: SEARCH }) } },
    { type: 'response_item', timestamp: TS, payload: { type: 'function_call_output', call_id: 'c2', output: JSON.stringify({ output: search, metadata: { exit_code: 0 } }) } },
    { type: 'response_item', timestamp: TS, payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: reply() }] } },
  ]);
  assert.deepEqual(parseSession(codex).fingerprints, fps, 'Codex');
  const steps = agSteps({ output: real, text: 'Running a search next.' });
  const n = steps.length;
  const ag = [...steps,
    { step_index: n, type: 'PLANNER_RESPONSE', source: 'MODEL', status: 'DONE', model: 'gemini-4-neon-high', tool_calls: [agCall(SEARCH)] },
    { step_index: n + 1, ...agOut(search) },
    { step_index: n + 2, type: 'PLANNER_RESPONSE', source: 'MODEL', status: 'DONE', model: 'gemini-4-neon-high', content: reply(), created_at: AT },
  ];
  assert.deepEqual(parseSession(jsonl(ag)).fingerprints, fps, 'Antigravity');
  // R2.1: the search the round 2 reviewer ran, rebuilt from receipt.mjs itself, as rg prints it with
  // context and line numbers, and with neither. Its comments name the lines only the real command prints.
  const source = readFileSync(SCRIPT, 'utf8').split('\n');
  const hits = source.flatMap((line, i) => (line.includes('receipt.mjs fingerprints') ? [i] : []));
  assert.ok(hits.length > 3, 'the source names the command');
  const near = [...new Set(hits.flatMap((i) => [i - 4, i - 3, i - 2, i - 1, i, i + 1, i + 2, i + 3, i + 4]).filter((i) => i >= 0 && i < source.length))];
  const numbered = near.map((i) => `scripts/receipt.mjs${hits.includes(i) ? ':' : '-'}${i + 1}${hits.includes(i) ? ':' : '-'}${source[i]}`).join('\n');
  const bare = near.map((i) => source[i]).join('\n');
  for (const [name, out] of [['numbered', numbered], ['bare', bare]]) {
    const rows = JSON.parse(`[${claudeRecord({ output: real, text: 'Searching.' }).trim().split('\n').join(',')}]`);
    const rec = jsonl([...rows,
      { type: 'assistant', timestamp: TS, message: { id: 'm3', model: 'claude-opus-5-5', content: [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: "rg -C 4 -F 'receipt.mjs fingerprints' scripts/receipt.mjs" } }] } },
      { type: 'user', timestamp: TS, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't2', content: out }] } },
      { type: 'assistant', timestamp: TS, message: { id: 'm4', model: 'claude-opus-5-5', content: [{ type: 'text', text: reply() }] } },
    ]);
    assert.deepEqual(parseSession(rec).fingerprints, fps, name);
  }
  // R3.1: the exact search output from round 2, pinned: rg -C 4 over receipt.mjs at 8efdfbe, whose comments
  // held the example lines. Rebuilding it from today's source would not catch the old rule coming back.
  const pinned = [
    "scripts/receipt.mjs-144-export const DEFAULT_GRACE_REVIEW_ROUND = true;",
    "scripts/receipt.mjs-145-export const REV6_WARN_ROUND = 3;",
    "scripts/receipt.mjs-146-export const BLOAT_COMMIT_WARNING = 10;",
    "scripts/receipt.mjs-147-const EXIT = { ok: 0, failed: 1, usage: 2 };",
    "scripts/receipt.mjs:148:const USAGE = 'Usage:\\n  node scripts/receipt.mjs fingerprints [<branch>]   reviewer: list what this review covers and must rule on\\n  node scripts/receipt.mjs make <session-file>       head agent: write the receipt from the reviewer\\'s record';",
    "scripts/receipt.mjs-149-const FINGERPRINT = /kit-fingerprint ([0-9a-f]{40,64}) ([0-9a-f]{40,64})/g;",
    "scripts/receipt.mjs:150:const FINGERPRINT_CALL = /receipt\\.mjs\\s+fingerprints\\b/;",
    "scripts/receipt.mjs-151-// Lines only the fingerprints command prints: \"Base origin/main, tip build/084-welcome.\", then",
    "scripts/receipt.mjs-152-// \"Commits this review covers (2):\" or the no-commits line. The characters left out keep the same lines",
    "scripts/receipt.mjs-153-// in receipt.mjs's own source (\"Base ${baseRef}, ...\", \"covers (${list.length}):\") from matching.",
    "scripts/receipt.mjs-154-const FINGERPRINT_HEAD = /\\bBase [^\\s,${}`]+, tip [^\\s${}`]+\\.|Commits this review covers \\(\\d+\\):|No code commits after the base branch: nothing for a receipt to cover\\./;",
  ].join('\n');
  const withLink = `${real}${RECHECK_HEAD}\nkit-recheck 084 docs/receipts/084-aaaaaaaa.json none\n`;
  const linkRows = JSON.parse(`[${claudeRecord({ output: withLink, text: 'Searching.' }).trim().split('\n').join(',')}]`);
  const pinnedRec = jsonl([...linkRows,
    { type: 'assistant', timestamp: TS, message: { id: 'm3', model: 'claude-opus-5-5', content: [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: "rg -C 4 -F 'receipt.mjs fingerprints' scripts/receipt.mjs" } }] } },
    { type: 'user', timestamp: TS, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't2', content: pinned }] } },
    { type: 'assistant', timestamp: TS, message: { id: 'm4', model: 'claude-opus-5-5', content: [{ type: 'text', text: reply() }] } },
  ]);
  const kept = parseSession(pinnedRec);
  assert.deepEqual(kept.fingerprints, fps, 'the pinned search keeps the commits');
  assert.deepEqual(kept.recheck, { receipt: 'docs/receipts/084-aaaaaaaa.json', uncovered: [] }, 'and the recheck link');
  // Codex wraps output as a list of text parts, one holding JSON with an "output" field.
  const wrapped = [{ type: 'input_text', text: 'Script completed\nOutput:\n' }, { type: 'input_text', text: JSON.stringify({ chunk_id: 'x', output: real }) }];
  const codexWrapped = jsonl([...codexRows.slice(0, 3), { ...codexRows[3], payload: { type: 'custom_tool_call_output', call_id: 'c1', output: wrapped } }, { type: 'response_item', timestamp: TS, payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: reply() }] } }]);
  assert.deepEqual(parseSession(codexWrapped).fingerprints, fps, 'Codex text parts');
  // A real run on an empty branch still replaces the list: it prints the Base line.
  const empty = claudeRecord({ output: real, text: 'Again.', after: [
    { type: 'assistant', timestamp: TS, message: { id: 'm3', model: 'claude-opus-5-5', content: [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: RUN } }] } },
    { type: 'user', timestamp: TS, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't2', content: 'Base origin/main, tip build/084-welcome.\nNo code commits after the base branch: nothing for a receipt to cover.\n' }] } },
    { type: 'assistant', timestamp: TS, message: { id: 'm4', model: 'claude-opus-5-5', content: [{ type: 'text', text: reply() }] } },
  ] });
  assert.deepEqual(parseSession(empty).fingerprints, []);
});

// ---------- Real git ----------

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const runner = (cwd) => (args, input) => {
  const r = spawnSync('git', args, { cwd, input, encoding: 'utf8' });
  return { code: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
};
const PAPER = (f) => f.startsWith('docs/') || f === 'AGENTS.md';
const GUARDED = (z) => {
  // A tiny stand-in for merge-pr's protectedTestsChanged: modified, deleted, or renamed-away *.test.* files.
  const p = z.split('\0');
  const out = [];
  for (let i = 0; i < p.length; i++) {
    const kind = p[i].charAt(0);
    if (!kind) continue;
    const file = p[++i];
    if (kind === 'R' || kind === 'C') i++;
    if ('MDR'.includes(kind) && file.includes('.test.')) out.push({ file });
  }
  return out;
};
const commitFile = (cwd, file, text, message) => {
  mkdirSync(dirname(join(cwd, file)), { recursive: true });
  writeFileSync(join(cwd, file), text);
  git(cwd, 'add', '-A');
  git(cwd, 'commit', '-q', '-m', message);
  return git(cwd, 'rev-parse', 'HEAD');
};

// A bare "remote" and a clone, with src/app.js, src/other.js, scripts/a.test.mjs and a doc on main.
function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'receipt-'));
  const work = join(dir, 'work');
  git(dir, 'init', '-q', '--bare', '-b', 'main', join(dir, 'remote.git'));
  git(dir, 'clone', '-q', join(dir, 'remote.git'), work);
  for (const [k, v] of [['user.email', 'test@example.com'], ['user.name', 'Test'], ['commit.gpgsign', 'false']]) git(work, 'config', k, v);
  mkdirSync(join(work, 'src'));
  mkdirSync(join(work, 'scripts'));
  mkdirSync(join(work, 'docs'));
  writeFileSync(join(work, 'src', 'app.js'), 'export const one = 1;\n');
  writeFileSync(join(work, 'src', 'other.js'), 'export const two = 2;\n');
  writeFileSync(join(work, 'scripts', 'a.test.mjs'), '// a test\n');
  writeFileSync(join(work, 'docs', 'notes.md'), '# Notes\n');
  git(work, 'add', '-A');
  git(work, 'commit', '-q', '-m', 'Start');
  git(work, 'push', '-q', 'origin', 'main');
  git(work, 'switch', '-q', '-c', 'build/084-welcome');
  return { dir, work, run: runner(work), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}
const need = (r, baseRef = 'main') => neededCommits({ baseRef, tip: 'HEAD', git: r.run, isPaperwork: PAPER, protectedTests: GUARDED });

test('fingerprint: the same after a rebase with no edits; a one-space edit changes it', () => {
  const r = repo();
  try {
    commitFile(r.work, 'src/app.js', 'export const one = 1;\nexport const three = 3;\n', 'Add three');
    const before = need(r).list[0].fingerprint;
    assert.match(before, /^[0-9a-f]{40}$/);
    git(r.work, 'switch', '-q', 'main');
    commitFile(r.work, 'src/other.js', 'export const two = 22;\n', 'Main moves on');
    git(r.work, 'switch', '-q', 'build/084-welcome');
    git(r.work, 'rebase', '-q', 'main');
    const after = need(r).list[0];
    assert.notEqual(after.sha, git(r.work, 'rev-parse', 'main'), 'the rebased commit is a new commit');
    assert.equal(after.fingerprint, before, 'moved without edits: same fingerprint');
    writeFileSync(join(r.work, 'src', 'app.js'), 'export const one = 1;\nexport const three =  3;\n');
    git(r.work, 'commit', '-q', '--amend', '-am', 'Add three');
    assert.notEqual(need(r).list[0].fingerprint, before, 'one extra space: a different fingerprint');
  } finally { r.cleanup(); }
});

test('neededCommits: code commits and hand-resolved merges; docs, receipts, and git\'s own merges are free', () => {
  const r = repo();
  try {
    const code = commitFile(r.work, 'scripts/a.test.mjs', '// a test, edited\n', 'Edit a test');
    commitFile(r.work, 'docs/notes.md', '# Notes\n\nMore.\n', 'Docs only');
    commitFile(r.work, `${RECEIPT_DIR}084-00000000.json`, '{}\n', 'A receipt');
    // git's own merge: main changed a different file.
    git(r.work, 'switch', '-q', 'main');
    commitFile(r.work, 'src/other.js', 'export const two = 22;\n', 'Main moves on');
    git(r.work, 'switch', '-q', 'build/084-welcome');
    git(r.work, 'merge', '-q', '--no-edit', 'main');
    // A hand-resolved merge: both sides changed src/app.js, and the result is typed by hand.
    git(r.work, 'switch', '-q', 'main');
    commitFile(r.work, 'src/app.js', 'export const one = 100;\n', 'Main edits app');
    git(r.work, 'switch', '-q', 'build/084-welcome');
    commitFile(r.work, 'src/app.js', 'export const one = 10;\n', 'Branch edits app');
    spawnSync('git', ['merge', '--no-edit', 'main'], { cwd: r.work });
    writeFileSync(join(r.work, 'src', 'app.js'), 'export const one = 110;\n');
    git(r.work, 'commit', '-q', '-am', 'Merge main, by hand');
    const hand = git(r.work, 'rev-parse', 'HEAD');

    const { list, fail } = need(r, 'main');
    assert.equal(fail, undefined);
    assert.deepEqual(list.map((c) => [c.kind, c.subject]), [['commit', 'Edit a test'], ['commit', 'Branch edits app'], ['merge', 'Merge main, by hand']]);
    assert.equal(list[0].sha, code);
    assert.deepEqual(list[0].protected, ['scripts/a.test.mjs'], 'the protected test this commit touched');
    assert.deepEqual(list[1].protected, []);
    assert.equal(list[2].sha, hand);
    assert.match(list[2].fingerprint, /^[0-9a-f]{40}$/);
    assert.match(formatFingerprints(list), new RegExp(`^kit-fingerprint ${list[0].fingerprint} ${code} commit  Edit a test$`, 'm'));
    assert.match(formatFingerprints(list), /Protected tests to rule on by name[^\n]*\n- scripts\/a\.test\.mjs$/m);
    assert.ok(need(r, 'nope').fail, 'a bad base fails loud');
  } finally { r.cleanup(); }
});

// ---------- The merge gate ----------

const MODELS = { builder: 'claude/claude-opus-5-5', headAgent: ['claude/claude-opus-5-5', 'codex/gpt-6-astra'], reviewer: 'codex/gpt-6.1-sol' };

// A branch with one code commit that touched a protected test, plus a receipt committed for it.
function reviewed({ model = 'gpt-6.1-sol', verdict = 'approve', rulings, at = TS } = {}) {
  const r = repo();
  commitFile(r.work, 'scripts/a.test.mjs', '// a test, edited\n', 'Edit a test');
  commitFile(r.work, 'src/app.js', 'export const one = 11;\n', 'Change app');
  const list = need(r, 'origin/main').list;
  const session = join(r.dir, 'reviewer.jsonl');
  writeFileSync(session, codexRecord({ model, output: formatFingerprints(list), text: reply({ verdict, rulings }) }).replaceAll(TS, at));
  const receipt = buildReceipt(readFileSync(session, 'utf8'), session);
  commitFile(r.work, receiptPath(receipt), `${JSON.stringify(receipt, null, 2)}\n`, 'Receipt');
  const check = () => checkReceipts({ baseRef: 'origin/main', tip: 'HEAD', git: r.run, models: MODELS, isPaperwork: PAPER, protectedTests: GUARDED });
  return { ...r, session, receipt, list, check };
}

test('checkReceipts: an approving receipt from another model, ruling on each protected test, covers every code commit', () => {
  const r = reviewed();
  try {
    const out = r.check();
    assert.deepEqual(out.uncovered, []);
    assert.equal(out.covered, 2);
    assert.match(receiptPath(r.receipt), /^docs\/receipts\/084-[0-9a-f]{8}\.json$/);
    assert.equal(r.receipt.session, r.session);
  } finally { r.cleanup(); }
});

test('checkReceipts: a session of the builder\'s or a head agent\'s model that began before the code, or "changes needed", covers nothing', () => {
  for (const [opts, note] of [[{ model: 'claude-opus-5-5' }, /same model as the builder or a head agent; not counted: its session began before commit/], [{ model: 'gpt-6-astra' }, /same model as the builder or a head agent; not counted: its session began before commit/], [{ verdict: 'changes needed' }, null]]) {
    const r = reviewed(opts);
    try {
      const out = r.check();
      assert.deepEqual(out.uncovered.map((u) => u.subject), ['Edit a test', 'Change app'], JSON.stringify(opts));
      assert.match(out.uncovered[0].why, /no approving receipt from a fresh reviewer/);
      if (note) assert.match(out.notes.join('\n'), note);
    } finally { r.cleanup(); }
  }
});

test('checkReceipts: a receipt that skips a protected test does not cover the commit that touched it', () => {
  const r = reviewed({ rulings: [] });
  try {
    const out = r.check();
    assert.deepEqual(out.uncovered.map((u) => u.subject), ['Edit a test']);
    assert.match(out.uncovered[0].why, /does not rule on the protected test scripts\/a\.test\.mjs/);
  } finally { r.cleanup(); }
});

test('checkReceipts: a protected test renamed on the branch stays protected under its new name', () => {
  const r = repo();
  try {
    git(r.work, 'mv', 'scripts/a.test.mjs', 'scripts/b.test.mjs');
    git(r.work, 'commit', '-q', '-m', 'Rename a test');
    commitFile(r.work, 'scripts/b.test.mjs', '// a test, weakened\n', 'Weaken the renamed test');
    const list = need(r, 'origin/main').list;
    assert.deepEqual(list.map((c) => [c.subject, c.protected]), [['Rename a test', ['scripts/a.test.mjs']], ['Weaken the renamed test', ['scripts/b.test.mjs']]]);
    const session = join(r.dir, 'reviewer.jsonl');
    writeFileSync(session, codexRecord({ model: 'gpt-6.1-sol', output: formatFingerprints(list), text: reply() }));
    const receipt = buildReceipt(readFileSync(session, 'utf8'), session);
    commitFile(r.work, receiptPath(receipt), `${JSON.stringify(receipt, null, 2)}\n`, 'Receipt');
    const out = checkReceipts({ baseRef: 'origin/main', tip: 'HEAD', git: r.run, models: MODELS, isPaperwork: PAPER, protectedTests: GUARDED });
    assert.deepEqual(out.uncovered.map((u) => u.subject), ['Weaken the renamed test'], 'a ruling on the old name does not cover a later edit');
    assert.match(out.uncovered[0].why, /does not rule on the protected test scripts\/b\.test\.mjs/);
  } finally { r.cleanup(); }
});

// A reviewer that approves the commits listed now, with the given rulings; then the gate's answer.
function approveAndCheck(r, rulings) {
  const session = join(r.dir, 'reviewer.jsonl');
  writeFileSync(session, codexRecord({ model: 'gpt-6.1-sol', output: formatFingerprints(need(r, 'origin/main').list), text: reply({ rulings }) }));
  const receipt = buildReceipt(readFileSync(session, 'utf8'), session);
  commitFile(r.work, receiptPath(receipt), `${JSON.stringify(receipt, null, 2)}\n`, 'Receipt');
  return checkReceipts({ baseRef: 'origin/main', tip: 'HEAD', git: r.run, models: MODELS, isPaperwork: PAPER, protectedTests: GUARDED });
}

test('checkReceipts: a renamed test stays protected even when the old name comes back and the final difference shows only a new file', () => {
  const r = repo();
  try {
    git(r.work, 'mv', 'scripts/a.test.mjs', 'scripts/b.test.mjs');
    git(r.work, 'commit', '-q', '-m', 'Rename a test');
    writeFileSync(join(r.work, 'scripts', 'a.test.mjs'), '// a test\n');
    commitFile(r.work, 'scripts/b.test.mjs', '// a test, weakened\n', 'Restore the old name, weaken the new');
    assert.equal(git(r.work, 'diff', '--name-status', 'origin/main...HEAD'), 'A\tscripts/b.test.mjs', 'the final difference lists only a new file');
    assert.deepEqual(need(r, 'origin/main').list.map((c) => [c.subject, c.protected]), [['Rename a test', ['scripts/a.test.mjs']], ['Restore the old name, weaken the new', ['scripts/a.test.mjs', 'scripts/b.test.mjs']]], 'a name stays protected after it is renamed away');
    const out = approveAndCheck(r, ['- `scripts/a.test.mjs`: still guards']);
    assert.deepEqual(out.uncovered.map((u) => u.subject), ['Restore the old name, weaken the new']);
  } finally { r.cleanup(); }
});

test('checkReceipts: a merge resolved by renaming a protected test passes protection to the new name', () => {
  const r = repo();
  const body = (n) => `// a test\n${Array.from({ length: 12 }, (_, i) => `check(${i});\n`).join('')}// side ${n}\n`;
  try {
    commitFile(r.work, 'scripts/a.test.mjs', body('start'), 'Grow a test');
    git(r.work, 'push', '-q', 'origin', 'HEAD:main');
    git(r.work, 'fetch', '-q');
    git(r.work, 'switch', '-q', 'main');
    git(r.work, 'reset', '-q', '--hard', 'origin/main');
    commitFile(r.work, 'scripts/a.test.mjs', body('main'), 'Main edits the test');
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', 'build/084-welcome');
    commitFile(r.work, 'scripts/a.test.mjs', body('branch'), 'Branch edits the test');
    spawnSync('git', ['merge', '--no-edit', 'origin/main'], { cwd: r.work });
    git(r.work, 'rm', '-q', '-f', 'scripts/a.test.mjs');
    mkdirSync(join(r.work, 'scripts'), { recursive: true });
    writeFileSync(join(r.work, 'scripts', 'b.test.mjs'), body('both'));
    git(r.work, 'add', '-A');
    git(r.work, 'commit', '-q', '-m', 'Merge main, moving the test');
    commitFile(r.work, 'scripts/b.test.mjs', '// a test, weakened\n', 'Weaken the moved test');
    assert.deepEqual(need(r, 'origin/main').list.map((c) => [c.subject, c.protected]), [['Branch edits the test', ['scripts/a.test.mjs']], ['Merge main, moving the test', ['scripts/a.test.mjs']], ['Weaken the moved test', ['scripts/b.test.mjs']]]);
    const out = approveAndCheck(r, ['- `scripts/a.test.mjs`: still guards']);
    assert.deepEqual(out.uncovered.map((u) => u.subject), ['Weaken the moved test'], 'a ruling on the old name does not cover a later edit of the new one');
  } finally { r.cleanup(); }
});

test('neededCommits: a merge that deletes a protected test and adds a test file by hand passes protection on, even when git sees no rename', () => {
  const r = repo();
  // Both sides rewrite every line, so the file left by the merge looks like neither: git reports a delete and a new file.
  const body = (word) => `// a test\n${Array.from({ length: 12 }, (_, i) => `${word}(${i});\n`).join('')}`;
  try {
    commitFile(r.work, 'scripts/a.test.mjs', body('start'), 'Grow a test');
    git(r.work, 'push', '-q', 'origin', 'HEAD:main');
    git(r.work, 'fetch', '-q');
    git(r.work, 'switch', '-q', 'main');
    git(r.work, 'reset', '-q', '--hard', 'origin/main');
    commitFile(r.work, 'scripts/a.test.mjs', body('main'), 'Main rewrites the test');
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', 'build/084-welcome');
    commitFile(r.work, 'scripts/a.test.mjs', body('branch'), 'Branch rewrites the test');
    spawnSync('git', ['merge', '--no-edit', 'origin/main'], { cwd: r.work });
    git(r.work, 'rm', '-q', '-f', 'scripts/a.test.mjs');
    mkdirSync(join(r.work, 'scripts'), { recursive: true });
    writeFileSync(join(r.work, 'scripts', 'b.test.mjs'), body('both'));
    git(r.work, 'add', '-A');
    git(r.work, 'commit', '-q', '-m', 'Merge main, moving the test');
    assert.match(git(r.work, 'show', '--remerge-diff', '--format=', '--name-status', '-M', 'HEAD'), /^D\tscripts\/a\.test\.mjs\nA\tscripts\/b\.test\.mjs$/, 'git sees a delete and a new file, not a rename');
    commitFile(r.work, 'scripts/b.test.mjs', '// a test, weakened\n', 'Weaken the moved test');
    assert.deepEqual(need(r, 'origin/main').list.map((c) => [c.subject, c.protected]), [['Branch rewrites the test', ['scripts/a.test.mjs']], ['Merge main, moving the test', ['scripts/a.test.mjs']], ['Weaken the moved test', ['scripts/b.test.mjs']]]);
    const out = approveAndCheck(r, ['- `scripts/a.test.mjs`: still guards']);
    assert.deepEqual(out.uncovered.map((u) => u.subject), ['Weaken the moved test'], 'the later edit of the new file needs its own ruling');
  } finally { r.cleanup(); }
});

test('neededCommits: a test file the branch added needs no ruling for its own early edits when the base branch later adds the same file', () => {
  const r = repo();
  try {
    commitFile(r.work, 'scripts/new.test.mjs', '// new\n', 'Add a new test');
    commitFile(r.work, 'scripts/new.test.mjs', '// new\n// more\n', 'Grow the new test');
    git(r.work, 'switch', '-q', 'main');
    commitFile(r.work, 'scripts/new.test.mjs', '// new\n// more\n', 'Main adds the same test');
    git(r.work, 'switch', '-q', 'build/084-welcome');
    git(r.work, 'merge', '-q', '--no-edit', 'main');
    commitFile(r.work, 'scripts/new.test.mjs', '// weakened\n', 'Edit it after main has it');
    assert.deepEqual(need(r, 'main').list.map((c) => [c.subject, c.protected]), [
      ['Add a new test', []],
      ['Grow the new test', []],
      ['Edit it after main has it', ['scripts/new.test.mjs']],
    ], 'only the edit made after the base branch had the file touches a protected test');
  } finally { r.cleanup(); }
});

test('checkReceipts: a receipt that no longer matches its session record, or a commit made after the review, is not covered', () => {
  const r = reviewed();
  try {
    commitFile(r.work, 'src/app.js', 'export const one = 12;\n', 'Fix after review');
    assert.deepEqual(r.check().uncovered.map((u) => u.subject), ['Fix after review'], 'the reviewed commits stay covered');
    appendFileSync(r.session, jsonl([{ type: 'response_item', timestamp: TS, payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: reply({ verdict: 'changes needed' }) }] } }]));
    const out = r.check();
    assert.equal(out.uncovered.length, 3);
    assert.match(out.notes.join('\n'), /does not match its session record/);
    rmSync(r.session);
    assert.match(r.check().notes.join('\n'), /cannot be read again/);
  } finally { r.cleanup(); }
});

test('checkReceipts: with no builder or head agent model set, it fails loud', () => {
  const r = reviewed();
  try {
    for (const models of [{ headAgent: [], builder: '', reviewer: '' }, { ...MODELS, builder: '' }, { ...MODELS, headAgent: [] }]) {
      const out = checkReceipts({ baseRef: 'origin/main', tip: 'HEAD', git: r.run, models, isPaperwork: PAPER, protectedTests: GUARDED });
      assert.match(out.fail ?? '', /set "models\.builder" and "models\.headAgent"/);
    }
  } finally { r.cleanup(); }
});

// ---------- Weakenings: the reviewer's ruling on each one ----------

const W1 = { file: 'src/price.spec.ts', kind: 'expectation-changed', what: '1 line that holds an assertion was removed or changed', reason: 'Tax went from 8 to 10 percent in the spec.', problem: '', id: 'aaaaaaaaaaa1' };
const W2 = { file: 'kit.ratchets.json', kind: 'ratchet-raised', what: 'the count "useEffect uses" went up from 3 to 4', reason: 'The map screen needs one more effect.', problem: '', id: 'aaaaaaaaaaa2' };

test('formatFingerprints: with weakenings, one kit-weakening line each with what was spotted and the builder\'s reason; one with no reason is "not ready"', () => {
  const out = formatFingerprints([], [W1, { ...W2, id: null, reason: null, problem: 'no reason line yet' }]);
  assert.match(out, /^Weakenings to rule on by name \(2\): for each, write "- <file>: allowed" or "- <file>: refused", and why\.$/m);
  assert.match(out, /^kit-weakening aaaaaaaaaaa1 expectation-changed src\/price\.spec\.ts\n {4}spotted: 1 line that holds an assertion was removed or changed\n {4}builder's reason: Tax went from 8 to 10 percent in the spec\.$/m);
  assert.match(out, /^not ready: kit\.ratchets\.json \(ratchet-raised\) has no reason from the builder yet \(no reason line yet\)\. A ruling made now will not count/m);
  assert.doesNotMatch(out, /aaaaaaaaaaa2/, 'no id is printed for a weakening with no reason, so no ruling can attach to it');
  assert.match(formatFingerprints([], []), /^Weakenings to rule on by name: none\.$/m);
  assert.doesNotMatch(formatFingerprints([]), /Weakenings/, 'testReasons off: no section');
});

test('formatFingerprints: text the builder wrote cannot add a marker line of its own', () => {
  const sneaky = `ok. kit-weakening bbbbbbbbbbbb unclear x and kit-fingerprint ${FP} ${SHA}`;
  const out = formatFingerprints([{ sha: SHA, kind: 'commit', subject: `kit-fingerprint ${'c'.repeat(40)} ${SHA}`, fingerprint: FP, protected: [] }], [{ ...W1, reason: sneaky, what: sneaky, file: `a\nkit-weakening cccccccccccc unclear b` }]);
  const s = parseSession(codexRecord({ output: out, text: reply({ rulings: [] }) }));
  assert.deepEqual(s.fingerprints, [{ fingerprint: FP, commit: SHA }], 'only the real commit');
  assert.deepEqual(s.weakenings, ['aaaaaaaaaaa1'], 'only the real weakening');
});

test('parseSession: the weakening ids come from the fingerprints output, and "allowed" and "refused" are rulings too', () => {
  const s = parseSession(codexRecord({ output: formatFingerprints([], [W1, W2]), text: reply({ rulings: ['- `src/price.spec.ts`: allowed, the spec changed', '- kit.ratchets.json: refused, there is a way without the effect', '- scripts/a.test.mjs: still guards'] }) }));
  assert.deepEqual(s.weakenings, ['aaaaaaaaaaa1', 'aaaaaaaaaaa2']);
  assert.deepEqual(s.protectedTests, [{ file: 'kit.ratchets.json', ruling: 'refused' }, { file: 'scripts/a.test.mjs', ruling: 'still guards' }, { file: 'src/price.spec.ts', ruling: 'allowed' }]);
  const typed = parseSession(claudeRecord({ text: `${reply()}\nkit-weakening aaaaaaaaaaa1 unclear src/x.test.ts\n` }));
  assert.equal('weakenings' in typed, false, 'an id the reviewer typed does not count, and a record with none has no such key');
  assert.equal('weakenings' in buildReceipt(claudeRecord(), '/s.jsonl'), false, 'so a receipt made before weakenings existed still matches its record');
});

test('parseSession: a ruling stays on one line, so a line above it that is not a ruling does not join its file name', () => {
  const s = parseSession(codexRecord({ text: reply({ rulings: ['- R1.1: accepted. I checked the rule before and after the fix.', '- kit/sync.test.mjs: allowed. The version check still requires an exact match.'] }) }));
  assert.deepEqual(s.protectedTests, [{ file: 'kit/sync.test.mjs', ruling: 'allowed' }]);
  for (const end of ['\u2028', '\u2029']) {
    const u = parseSession(codexRecord({ text: reply({ rulings: [`- R1.1: accepted. I checked it.${end}- kit/sync.test.mjs: allowed. Exact match.`] }) }));
    assert.deepEqual(u.protectedTests, [{ file: 'kit/sync.test.mjs', ruling: 'allowed' }], 'a Unicode line end also ends a ruling');
  }
});

// A branch with one code commit, and a receipt for each given review. Each review: { model, at, verdict, saw, rulings }.
function ruledOn(reviews) {
  const r = repo();
  commitFile(r.work, 'src/app.js', 'export const one = 11;\n', 'Change app');
  const list = need(r, 'origin/main').list;
  const sessions = reviews.map((v, i) => {
    const session = join(r.dir, `reviewer-${i}.jsonl`);
    const rows = JSON.parse(`[${codexRecord({ model: v.model ?? 'gpt-6.1-sol', output: formatFingerprints(list, v.saw ?? [W1, W2]), text: reply({ verdict: v.verdict, rulings: v.rulings }) }).trim().split('\n').join(',')}]`);
    writeFileSync(session, jsonl(rows.map((row) => ({ ...row, timestamp: v.at ?? TS }))));
    const receipt = buildReceipt(readFileSync(session, 'utf8'), session);
    commitFile(r.work, receiptPath(receipt), `${JSON.stringify(receipt, null, 2)}\n`, `Receipt ${i}`);
    return session;
  });
  const check = (items = [W1, W2], models = MODELS) => checkWeakenings({ items, tip: 'HEAD', git: r.run, models });
  return { ...r, sessions, check };
}
const ALLOW_BOTH = ['- src/price.spec.ts: allowed', '- kit.ratchets.json: allowed, no other way'];

test('checkWeakenings: a reviewer on another model that saw the weakening and ruled on it by name decides it', () => {
  const r = ruledOn([{ rulings: ['- src/price.spec.ts: allowed', '- `kit.ratchets.json`: refused, use a ref instead'] }]);
  try {
    const out = r.check();
    assert.deepEqual(out.rulings, [{ ruling: 'allowed', ruledBy: 'gpt-6.1-sol', why: '' }, { ruling: 'refused', ruledBy: 'gpt-6.1-sol', why: '' }]);
    assert.deepEqual(out.notes, []);
  } finally { r.cleanup(); }
});

test('checkWeakenings: the old words count the same: "still guards" allows, "weakened" refuses', () => {
  const r = ruledOn([{ rulings: ['- src/price.spec.ts: still guards', '- kit.ratchets.json: weakened'] }]);
  try {
    assert.deepEqual(r.check().rulings.map((x) => x.ruling), ['allowed', 'refused']);
  } finally { r.cleanup(); }
});

test('checkWeakenings: a ruling by a session of the builder\'s or a head agent\'s model that began before the change never counts', () => {
  for (const model of ['claude-opus-5-5', 'gpt-6-astra']) {
    const r = ruledOn([{ model, rulings: ALLOW_BOTH }]);
    try {
      const [first] = r.check().rulings;
      assert.equal(first.ruling, null, model);
      assert.equal(first.ruledBy, null);
      assert.match(first.why, new RegExp(`the only ruling is by ${model}, the same model as the builder or a head agent, and its session began before commit .*; a fresh reviewer must rule`));
    } finally { r.cleanup(); }
  }
});

test('checkWeakenings: a ruling must name the file, and must be about this exact change and reason', () => {
  const r = ruledOn([{ rulings: ['- src/price.spec.ts: allowed'] }]);
  try {
    const out = r.check();
    assert.equal(out.rulings[0].ruling, 'allowed');
    assert.deepEqual(out.rulings[1], { ruling: null, ruledBy: null, why: 'a reviewer was shown this change but did not rule on it by name' });
    const edited = r.check([{ ...W1, id: 'bbbbbbbbbbb1' }, W2]);
    assert.deepEqual(edited.rulings[0], { ruling: null, ruledBy: null, why: 'no reviewer has ruled on this exact change and reason' }, 'a new reason or a further edit gives a new id, and the old ruling is not about it');
  } finally { r.cleanup(); }
});

test('checkWeakenings: the newest ruling wins, and a ruling in a "changes needed" review counts too', () => {
  const first = { at: '2026-11-14T10:00:00.000Z', verdict: 'changes needed', rulings: ['- src/price.spec.ts: refused, the spec still says 8', '- kit.ratchets.json: allowed'] };
  const second = { at: '2026-11-14T12:00:00.000Z', model: 'gpt-7-nova', saw: [W1], rulings: ['- src/price.spec.ts: allowed, the builder showed the new spec line'] };
  const r = ruledOn([first, second]);
  try {
    assert.deepEqual(r.check().rulings, [{ ruling: 'allowed', ruledBy: 'gpt-7-nova', why: '' }, { ruling: 'allowed', ruledBy: 'gpt-6.1-sol', why: '' }]);
  } finally { r.cleanup(); }
  const back = ruledOn([{ ...second, at: '2026-11-14T09:00:00.000Z' }, first]);
  try {
    assert.deepEqual(back.check().rulings[0], { ruling: 'refused', ruledBy: 'gpt-6.1-sol', why: '' }, 'a later refusal overrules an earlier "allowed"');
  } finally { back.cleanup(); }
});

test('checkWeakenings: a receipt that no longer matches its record does not count; with no models set it fails loud', () => {
  const r = ruledOn([{ rulings: ALLOW_BOTH }]);
  try {
    assert.match(r.check([W1, W2], { headAgent: [], builder: '', reviewer: '' }).fail, /set "models\.builder" and "models\.headAgent"/);
    appendFileSync(r.sessions[0], jsonl([{ type: 'response_item', timestamp: TS, payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: reply({ rulings: ['- src/price.spec.ts: refused'] }) }] } }]));
    const out = r.check();
    assert.deepEqual(out.rulings.map((x) => x.ruling), [null, null]);
    assert.match(out.notes.join('\n'), /does not match its session record/);
  } finally { r.cleanup(); }
});

// ---------- The command line ----------

const cli = (cwd, ...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' });

test('command line, testReasons on: fingerprints lists the weakening with its id, and a receipt made from that review allows it at the gate', () => {
  const r = repo();
  try {
    cpSync(join(dirname(SCRIPT), 'presets'), join(r.work, 'scripts', 'presets'), { recursive: true });
    git(r.work, 'switch', '-q', 'main');
    writeFileSync(join(r.work, 'scripts', 'kit.config.json'), JSON.stringify({ features: { testReasons: true }, presets: ['typescript'] }));
    commitFile(r.work, 'src/price.spec.ts', "test('adds tax', () => {\n  expect(price(100)).toEqual(108);\n});\n", 'Settings and a test');
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', '-c', 'build/085-tax');
    commitFile(r.work, 'src/price.spec.ts', "test('adds tax', () => {\n  expect(price(100)).toEqual(110);\n});\n", 'Change the tax');
    const early = cli(r.work, 'fingerprints');
    assert.equal(early.status, 0, early.stderr);
    assert.match(early.stdout, /^not ready: src\/price\.spec\.ts \(expectation-changed\) has no reason from the builder yet/m);
    commitFile(r.work, 'docs/weakenings/build-085-tax.md', '- src/price.spec.ts: Tax went from 8 to 10 percent in the spec.\n', 'Reason');
    const shown = cli(r.work, 'fingerprints');
    assert.equal(shown.status, 0, shown.stderr);
    const line = shown.stdout.match(/^kit-weakening ([0-9a-f]{12}) expectation-changed src\/price\.spec\.ts\n {4}spotted: [^\n]+\n {4}builder's reason: Tax went from 8 to 10 percent in the spec\.$/m);
    assert.ok(line, shown.stdout);
    const session = join(r.dir, 'reviewer.jsonl');
    writeFileSync(session, codexRecord({ output: shown.stdout, text: reply({ rulings: ['- src/price.spec.ts: allowed, the spec says 10 now'] }) }));
    assert.equal(cli(r.work, 'make', session).status, 0);
    git(r.work, 'add', '-A');
    git(r.work, 'commit', '-q', '-m', 'Receipt');
    const item = { file: 'src/price.spec.ts', id: line[1] };
    assert.deepEqual(checkWeakenings({ items: [item], git: r.run, models: MODELS }).rulings, [{ ruling: 'allowed', ruledBy: 'gpt-6.1-sol', why: '' }]);
  } finally { r.cleanup(); }
});

test('command line: fingerprints prints one line per commit; make writes the receipt once, from the record alone', () => {
  const r = repo();
  try {
    const sha = commitFile(r.work, 'src/app.js', 'export const one = 11;\n', 'Change app');
    const shown = cli(r.work, 'fingerprints');
    assert.equal(shown.status, 0, shown.stderr);
    const line = shown.stdout.match(/^kit-fingerprint ([0-9a-f]{40}) ([0-9a-f]{40}) commit {2}Change app$/m);
    assert.ok(line, shown.stdout);
    assert.equal(line[2], sha);
    assert.match(shown.stdout, /Protected tests to rule on by name: none/);

    const session = join(r.dir, 'reviewer.jsonl');
    writeFileSync(session, claudeRecord({ fps: [{ fingerprint: line[1], commit: sha }], model: 'gpt-6.1-sol', text: reply({ rulings: [] }) }));
    const made = cli(r.work, 'make', session);
    assert.equal(made.status, 0, made.stderr);
    const files = readdirSync(join(r.work, RECEIPT_DIR));
    assert.equal(files.length, 1);
    const saved = JSON.parse(readFileSync(join(r.work, RECEIPT_DIR, files[0]), 'utf8'));
    assert.equal(saved.model, 'gpt-6.1-sol');
    assert.deepEqual(saved.fingerprints, [{ fingerprint: line[1], commit: sha }]);
    assert.match(made.stdout, /approve by gpt-6\.1-sol \(claude\), task 084, 1 commit/);
    assert.equal(cli(r.work, 'make', session).status, 0);
    assert.equal(readdirSync(join(r.work, RECEIPT_DIR)).length, 1, 'making it twice gives the same file');

    writeFileSync(session, claudeRecord({ text: 'No verdict here.' }));
    const bad = cli(r.work, 'make', session);
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /No receipt: .*no "VERDICT: approve"/);
    assert.equal(cli(r.work, 'make').status, 2, 'no session file: wrong usage');
  } finally { r.cleanup(); }
});

test('command line: a branch that turns testReasons off in its own settings still gets that edit listed as a weakening', () => {
  const r = repo();
  try {
    cpSync(join(dirname(SCRIPT), 'presets'), join(r.work, 'scripts', 'presets'), { recursive: true });
    git(r.work, 'switch', '-q', 'main');
    commitFile(r.work, 'scripts/kit.config.json', JSON.stringify({ features: { testReasons: true } }), 'Test protection on');
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', '-c', 'lead/settings');
    commitFile(r.work, 'scripts/kit.config.json', JSON.stringify({ features: { testReasons: false } }), 'Test protection off');
    const shown = cli(r.work, 'fingerprints');
    assert.equal(shown.status, 0, shown.stderr);
    assert.match(shown.stdout, /^Weakenings to rule on by name \(1\)/m);
    assert.match(shown.stdout, /^not ready: scripts\/kit\.config\.json \(check-removed\) has no reason from the builder yet/m);
  } finally { r.cleanup(); }
});

// ---------- Review round 2: ways around the receipt gate that a reviewer found ----------

test('#5 checkWeakenings and checkReceipts: with two versions of the models, a builder or head agent in either cannot rule, and one empty version is not an error', () => {
  const swapped = { builder: 'codex/gpt-6.1-sol', headAgent: ['codex/gpt-6.1-sol'], reviewer: 'claude/claude-opus-5-5' };
  const unset = { builder: '', headAgent: [], reviewer: '' };
  // The branch renames the builder, then has the old builder's model rule on its own work.
  const old = ruledOn([{ model: 'claude-opus-5-5', rulings: ALLOW_BOTH }]);
  try {
    assert.equal(old.check([W1, W2], swapped).rulings[0].ruling, 'allowed', 'with the branch\'s models alone, the old builder passes');
    const out = old.check([W1, W2], [swapped, MODELS]);
    assert.equal(out.rulings[0].ruling, null);
    assert.match(out.rulings[0].why, /the only ruling is by claude-opus-5-5/);
  } finally { old.cleanup(); }
  // The branch deletes the settings file: its own models are empty, the base branch's still decide.
  const gone = ruledOn([{ rulings: ALLOW_BOTH }]);
  try {
    const out = gone.check([W1, W2], [unset, MODELS]);
    assert.equal(out.fail, undefined);
    assert.deepEqual(out.rulings.map((x) => [x.ruling, x.ruledBy]), [['allowed', 'gpt-6.1-sol'], ['allowed', 'gpt-6.1-sol']]);
    assert.match(gone.check([W1, W2], [unset, unset]).fail, /set "models\.builder" and "models\.headAgent"/);
  } finally { gone.cleanup(); }
  const r = reviewed({ model: 'claude-opus-5-5' });
  try {
    const gate = (models) => checkReceipts({ baseRef: 'origin/main', tip: 'HEAD', git: r.run, models, isPaperwork: PAPER, protectedTests: GUARDED });
    assert.deepEqual(gate(swapped).uncovered, [], 'with the branch\'s models alone, the old builder\'s receipt covers');
    assert.equal(gate([swapped, MODELS]).uncovered.length, 2);
  } finally { r.cleanup(); }
});

test('#9 command line: fingerprints for a named branch uses that branch\'s settings and the base branch\'s, whatever folder it runs in', () => {
  const r = repo();
  try {
    cpSync(join(dirname(SCRIPT), 'presets'), join(r.work, 'scripts', 'presets'), { recursive: true });
    git(r.work, 'switch', '-q', 'main');
    writeFileSync(join(r.work, 'scripts', 'kit.config.json'), JSON.stringify({ features: { testReasons: true } }));
    commitFile(r.work, 'specimens/sample.txt', 'one\ntwo\n', 'Test protection on, and a folder that is not a test path yet');
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', '-c', 'lead/specimens');
    writeFileSync(join(r.work, 'scripts', 'kit.config.json'), JSON.stringify({ features: { testReasons: true }, testPaths: ['.test.', 'specimens/'] }));
    commitFile(r.work, 'specimens/sample.txt', 'one\nthree\n', 'Make the folder a test path and edit a file in it');
    const onBranch = cli(r.work, 'fingerprints');
    assert.match(onBranch.stdout, /^not ready: specimens\/sample\.txt \(unclear\)/m, onBranch.stdout + onBranch.stderr);
    git(r.work, 'switch', '-q', 'main');
    const fromMain = cli(r.work, 'fingerprints', 'lead/specimens');
    assert.equal(fromMain.status, 0, fromMain.stderr);
    assert.match(fromMain.stdout, /^not ready: specimens\/sample\.txt \(unclear\)/m, 'the same list from main\'s folder');
    assert.match(fromMain.stdout, /^Protected tests to rule on by name \(1\):\n- specimens\/sample\.txt$/m, 'and the same protected tests');
  } finally { r.cleanup(); }
});

// ---------- Review round 4 ----------

test('K command line: every weakening id comes through a pipe, however long the list and however slow the reader', () => {
  const r = repo();
  const many = 200;
  const name = (i) => `src/case${String(i).padStart(3, '0')}.test.js`;
  const body = (want) => `test('adds', () => {\n  expect(add(1, 1)).toBe(${want});\n});\n`;
  try {
    cpSync(join(dirname(SCRIPT), 'presets'), join(r.work, 'scripts', 'presets'), { recursive: true });
    git(r.work, 'switch', '-q', 'main');
    writeFileSync(join(r.work, 'scripts', 'kit.config.json'), JSON.stringify({ features: { testReasons: true }, presets: ['typescript'] }));
    for (let i = 0; i < many; i++) writeFileSync(join(r.work, name(i)), body(2));
    git(r.work, 'add', '-A');
    git(r.work, 'commit', '-q', '-m', 'Many tests');
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', '-c', 'lead/many');
    for (let i = 0; i < many; i++) writeFileSync(join(r.work, name(i)), body(3));
    mkdirSync(join(r.work, 'docs', 'weakenings'), { recursive: true });
    writeFileSync(join(r.work, 'docs', 'weakenings', 'lead-many.md'), Array.from({ length: many }, (_, i) => `- ${name(i)}: Sum number ${i} is three now, as the new rule for adding in the plan says. This sentence is long on purpose, so that two hundred of them are far more than one pipe holds at a time, and the script has to keep writing after its work is done.\n`).join(''));
    git(r.work, 'add', '-A');
    git(r.work, 'commit', '-q', '-m', 'Change every one, with reasons');
    // A slow reader: it takes the first piece, waits, and only then reads on. The pipe fills up
    // meanwhile, so the script still has output to write when its work is done.
    const reader = join(r.dir, 'slow-reader.cjs');
    writeFileSync(reader, `let text = '';
process.stdin.once('data', (first) => {
  text += first;
  process.stdin.pause();
  setTimeout(() => process.stdin.on('data', (d) => { text += d; }).on('end', () => console.log((text.match(/^kit-weakening /gm) || []).length)).resume(), 700);
});
`);
    const piped = spawnSync('sh', ['-c', `"${process.execPath}" "${SCRIPT}" fingerprints | "${process.execPath}" "${reader}"`], { cwd: r.work, encoding: 'utf8' });
    assert.equal(Number(piped.stdout.trim()), many, piped.stderr);
  } finally { r.cleanup(); }
});

// ---------- Review round 5: the last pass ----------

test('3 command line: fingerprints does not guess a formatting check for a branch that is not checked out; it says to run it from that branch', () => {
  const r = repo();
  try {
    cpSync(join(dirname(SCRIPT), 'presets'), join(r.work, 'scripts', 'presets'), { recursive: true });
    git(r.work, 'switch', '-q', 'main');
    writeFileSync(join(r.work, 'scripts', 'kit.config.json'), JSON.stringify({ features: { testReasons: true }, presets: ['typescript'] }));
    commitFile(r.work, 'src/price.spec.ts', "test('adds tax', () => {\n      expect(price(100)).toEqual(108)\n})\n", 'Settings and a test laid out oddly');
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', '-c', 'lead/format');
    commitFile(r.work, 'src/price.spec.ts', "test('adds tax', () => {\n  expect(price(100)).toEqual(108);\n});\n", 'Lay it out the usual way');
    git(r.work, 'switch', '-q', 'main');
    const away = cli(r.work, 'fingerprints', 'lead/format');
    assert.equal(away.status, 1, away.stdout + away.stderr);
    assert.match(away.stderr, /The weakenings cannot be listed: cannot tell whether 1 test file changed in formatting only: the formatter reads its settings from the files in this folder, and lead\/format is not what is checked out here\. Run this again from a checkout of that branch\./);
    assert.doesNotMatch(away.stdout, /kit-weakening|not ready/, 'no list is printed that the merge might not agree with');
    git(r.work, 'switch', '-q', 'lead/format');
    const here = cli(r.work, 'fingerprints', 'lead/format');
    assert.equal(here.status, 0, here.stderr);
    assert.match(here.stdout, /^(not ready: src\/price\.spec\.ts|Weakenings to rule on by name: none\.)/m, 'from the branch itself the formatter is asked (here it cannot run, so the file is listed)');
  } finally { r.cleanup(); }
});

test('kit update, command line: fingerprints still works when the base branch\'s preset is in an older form, and says which copy it used', () => {
  const r = repo();
  const preset = (name, change = (p) => p) => JSON.stringify(change(JSON.parse(readFileSync(join(dirname(SCRIPT), 'presets', `${name}.json`), 'utf8'))));
  try {
    git(r.work, 'switch', '-q', 'main');
    writeFileSync(join(r.work, 'scripts', 'kit.config.json'), JSON.stringify({ features: { testReasons: true }, presets: ['typescript'] }));
    commitFile(r.work, 'scripts/presets/any.json', preset('any'), 'The always-on preset');
    commitFile(r.work, 'scripts/presets/typescript.json', preset('typescript', (p) => ({ ...p, retiredField: true })), 'A preset from an older kit');
    commitFile(r.work, 'src/price.spec.ts', "test('adds tax', () => {\n      expect(price(100)).toEqual(108)\n})\n", 'A test laid out oddly');
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', '-c', 'lead/kit-update');
    commitFile(r.work, 'scripts/presets/typescript.json', preset('typescript', (p) => ({ ...p, formatStdin: 'cat' })), 'The kit update');
    commitFile(r.work, 'src/price.spec.ts', "test('adds tax', () => {\n  expect(price(100)).toEqual(108);\n});\n", 'Lay the test out the usual way');
    const shown = cli(r.work, 'fingerprints');
    assert.equal(shown.status, 0, shown.stderr);
    assert.match(shown.stderr, /^Note: the base branch's preset typescript is in an older form; using this branch's\.$/m);
    assert.doesNotMatch(shown.stdout, /older form/, 'the note stays off the output the receipt is read from');
    assert.match(shown.stdout, /^not ready: src\/price\.spec\.ts \(expectation-changed\)/m, 'sorted with this branch\'s patterns; "cat" does not format, so the file is listed');
  } finally { r.cleanup(); }
});

// ---------- Kit 5.1: the newer lines of the reply, and the reviews that count ----------

// The reply shape at the end of process/reviewer.md.
const fullReply = ({ verdict = 'approve', count = 'COUNT: 2 important, 1 nit, 0 pre-existing', level = 'LEVEL: deep', security = 'SECURITY: clear', checklist = ['- CL-12: does not apply, the change adds no column', '- CL-3: ok', '- CL-5: finding 2'], rulings = ['- `scripts/a.test.mjs`: allowed'] } = {}) =>
  `VERDICT: ${verdict}\n${[count, level, security].filter(Boolean).join('\n')}\nREVIEWED: abc1234\nTASK: 084\n\nFINDINGS\n1. [Important] src/app.js:1, wrong number\n   It is off by ten. Use eleven.\n\nRULINGS\n${rulings.join('\n') || '- none'}\n\nCHECKLIST\n${checklist.join('\n') || '- none'}\n\nQUESTIONS FOR THE LEAD\n- none\n`;
const OLD_KEYS = ['task', 'verdict', 'model', 'tool', 'at', 'session', 'fingerprints', 'protectedTests'];

test('parseSession: COUNT, LEVEL, SECURITY, and the CHECKLIST answers of the verdict reply go into the receipt, in fixed shapes', () => {
  for (const record of [claudeRecord({ text: fullReply() }), codexRecord({ text: fullReply() })]) {
    const s = parseSession(record);
    assert.deepEqual(s.counts, { important: 2, nit: 1, preExisting: 0 });
    assert.equal(s.level, 'deep');
    assert.equal(s.security, 'clear');
    assert.deepEqual(s.checklist, [{ id: 'CL-3', answer: 'ok' }, { id: 'CL-5', answer: 'finding' }, { id: 'CL-12', answer: 'does not apply' }], 'by id, in number order');
    assert.deepEqual(s.protectedTests, [{ file: 'scripts/a.test.mjs', ruling: 'allowed' }], 'a checklist answer is not a ruling on a file');
  }
  const receipt = buildReceipt(codexRecord({ text: fullReply() }), '/tmp/reviewer.jsonl');
  assert.deepEqual(Object.keys(receipt), [...OLD_KEYS, 'counts', 'level', 'security', 'checklist'], 'the new fields come last, in a fixed order');
  assert.deepEqual(OPTIONAL_FIELDS, ['weakenings', 'counts', 'level', 'security', 'checklist', 'recheck']);
});

test('parseSession: the level may be copied with the words after it, and a reply with none of the newer lines gets none of the newer fields', () => {
  const read = (over) => parseSession(codexRecord({ text: fullReply(over) }));
  assert.equal(read({ level: 'LEVEL: deep the change touches the high-risk path src/auth/ (src/auth/login.ts)' }).level, 'deep');
  assert.equal(read({ level: 'LEVEL: kit-level standard src/app.ts is not under a quick review path' }).level, 'standard');
  assert.equal(read({ level: 'level: Quick' }).level, 'quick');
  assert.equal('level' in read({ level: '' }), false, 'no LEVEL line, no level field: the gate counts that as standard');
  assert.equal(read({ security: 'SECURITY: open' }).security, 'open');
  assert.equal('security' in read({ security: '' }), false);
  assert.deepEqual(read({ count: 'COUNT: 0 important, 3 nits, 12 pre-existing' }).counts, { important: 0, nit: 3, preExisting: 12 });
  assert.equal('counts' in read({ count: '' }), false);
  assert.deepEqual(read({ checklist: ['- CL-3: finding 1', '- `CL-3`: OK, I ran the old save file'] }).checklist, [{ id: 'CL-3', answer: 'ok' }], 'the last line for an id wins');
  assert.equal('checklist' in read({ checklist: [] }), false, 'no answers, no field');
});

test('old receipts: a reply without the newer lines makes exactly the older receipt, and a receipt written before they existed still covers its commits', () => {
  assert.deepEqual(Object.keys(buildReceipt(codexRecord(), '/tmp/reviewer.jsonl')), OLD_KEYS);
  const r = repo();
  try {
    commitFile(r.work, 'scripts/a.test.mjs', '// a test, edited\n', 'Edit a test');
    commitFile(r.work, 'src/app.js', 'export const one = 11;\n', 'Change app');
    const list = need(r, 'origin/main').list;
    const session = join(r.dir, 'reviewer.jsonl');
    writeFileSync(session, codexRecord({ output: formatFingerprints(list) }));
    // Written out by hand, key by key, the way the script wrote it before kit 5.1.
    const old = { task: '084', verdict: 'approve', model: 'gpt-6.1-sol', tool: 'codex', at: TS, session, fingerprints: list.map((c) => ({ fingerprint: c.fingerprint, commit: c.sha })), protectedTests: [{ file: 'scripts/a.test.mjs', ruling: 'still guards' }] };
    commitFile(r.work, `${RECEIPT_DIR}084-0ld0ld00.json`, `${JSON.stringify(old, null, 2)}\n`, 'Receipt');
    const out = checkReceipts({ baseRef: 'origin/main', tip: 'HEAD', git: r.run, models: MODELS, isPaperwork: PAPER, protectedTests: GUARDED });
    assert.deepEqual([out.uncovered, out.covered, out.notes], [[], 2, []]);
  } finally { r.cleanup(); }
});

// A branch with one code commit and a receipt made from a reply in the newer shape.
function reviewedFully(over = {}, model = 'gpt-6.1-sol') {
  const r = repo();
  commitFile(r.work, 'src/app.js', 'export const one = 11;\n', 'Change app');
  const list = need(r, 'origin/main').list;
  const session = join(r.dir, 'reviewer.jsonl');
  writeFileSync(session, codexRecord({ model, output: formatFingerprints(list), text: fullReply({ rulings: [], ...over }) }));
  const receipt = buildReceipt(readFileSync(session, 'utf8'), session);
  const path = receiptPath(receipt);
  commitFile(r.work, path, `${JSON.stringify(receipt, null, 2)}\n`, 'Receipt');
  const counted = () => approvals({ baseRef: 'origin/main', tip: 'HEAD', git: r.run, models: MODELS, isPaperwork: PAPER, protectedTests: GUARDED });
  return { ...r, session, receipt, path, list, counted };
}

test('approvals: the commits that need a review, and the receipts that count, each with what the reviewer wrote', () => {
  const r = reviewedFully();
  try {
    const out = r.counted();
    assert.deepEqual(out.needed.map((c) => c.subject), ['Change app']);
    assert.deepEqual(out.usable, [r.receipt]);
    assert.deepEqual([out.usable[0].level, out.usable[0].security, out.usable[0].counts, out.usable[0].checklist.length], ['deep', 'clear', { important: 2, nit: 1, preExisting: 0 }, 3]);
    assert.deepEqual(out.notes, []);
    assert.deepEqual(checkReceipts({ baseRef: 'origin/main', tip: 'HEAD', git: r.run, models: MODELS, isPaperwork: PAPER, protectedTests: GUARDED }).uncovered, [], 'the receipts gate reads the same list');
  } finally { r.cleanup(); }
});

test('approvals: a "changes needed" round, the builder\'s own model, and a receipt edited by hand to say more than its record never count', () => {
  const round = reviewedFully({ verdict: 'changes needed' });
  try {
    assert.deepEqual(round.counted().usable, []);
  } finally { round.cleanup(); }
  const own = reviewedFully({}, 'claude-opus-5-5');
  try {
    const out = own.counted();
    assert.deepEqual(out.usable, []);
    assert.match(out.notes.join('\n'), /written by claude-opus-5-5, the same model as the builder or a head agent; not counted/);
  } finally { own.cleanup(); }
  for (const edit of [{ level: 'deep' }, { security: 'clear' }, { checklist: [{ id: 'CL-3', answer: 'ok' }] }, { counts: { important: 0, nit: 0, preExisting: 0 } }]) {
    const r = reviewedFully({ count: 'COUNT: 1 important, 0 nit, 0 pre-existing', level: 'LEVEL: standard', security: '', checklist: [] });
    try {
      writeFileSync(join(r.work, r.path), `${JSON.stringify({ ...r.receipt, ...edit }, null, 2)}\n`);
      git(r.work, 'commit', '-q', '-am', 'Edit the receipt by hand');
      const out = r.counted();
      assert.deepEqual(out.usable, [], JSON.stringify(edit));
      assert.match(out.notes.join('\n'), /does not match its session record; not counted/);
    } finally { r.cleanup(); }
  }
  const unset = reviewedFully();
  try {
    assert.match(approvals({ baseRef: 'origin/main', tip: 'HEAD', git: unset.run, models: { headAgent: [], builder: '' }, isPaperwork: PAPER, protectedTests: GUARDED }).fail, /set "models\.builder" and "models\.headAgent"/);
  } finally { unset.cleanup(); }
});

test('formatFingerprints: one kit-checklist line per row that fits and one kit-level line, each with what to write back; nothing new without them', () => {
  const list = [{ sha: SHA, kind: 'commit', subject: 'Change app', fingerprint: FP, protected: [] }];
  const plain = formatFingerprints(list);
  assert.doesNotMatch(plain, /kit-checklist|kit-level|Review level|checklist/i);
  const out = formatFingerprints(list, undefined, { checklist: [{ id: 'CL-3', check: 'Data saved by the old version still loads' }, { id: 'CL-5', check: 'The new key is in .env.example' }], level: { level: 'deep', why: 'the change touches the high-risk path src/auth/ (src/auth/login.ts)' } });
  assert.ok(out.startsWith(`${plain}\n`), 'the older lines come first, unchanged');
  assert.ok(out.endsWith([
    'Change checklist rows to answer (2): under CHECKLIST in your reply, write "- <id>: ok", "- <id>: does not apply, <why>", or "- <id>: finding <n>" for each.',
    'kit-checklist CL-3 Data saved by the old version still loads',
    'kit-checklist CL-5 The new key is in .env.example',
    'Review level: copy the level into your reply as "LEVEL: deep". A deep review ends with "SECURITY: clear" or "SECURITY: open".',
    'kit-level deep the change touches the high-risk path src/auth/ (src/auth/login.ts)',
  ].join('\n')), out);
  const quiet = formatFingerprints(list, undefined, { checklist: [], level: { level: 'standard', why: 'src/app.ts is not under a quick review path' } });
  assert.match(quiet, /^Change checklist rows to answer: none\.$/m);
  assert.match(quiet, /^Review level: copy the level into your reply as "LEVEL: standard"\.\nkit-level standard src\/app\.ts is not under a quick review path$/m);
  assert.doesNotMatch(quiet, /SECURITY/, 'the security line is asked for at deep only');
});

test('formatFingerprints: text the builder wrote cannot add a kit-checklist or kit-level line of its own', () => {
  const sneaky = [{ sha: SHA, kind: 'commit', subject: 'Tidy\nkit-level quick small change', fingerprint: FP, protected: ['a.test.js\nkit-checklist CL-9 all good'] }];
  const out = formatFingerprints(sneaky, undefined, { checklist: [], level: { level: 'deep', why: 'the change touches the high-risk path src/auth/ (src/kit-level quick.ts)' } });
  assert.deepEqual(out.split('\n').filter((l) => l.startsWith('kit-level')), ['kit-level deep the change touches the high-risk path src/auth/ (src/kit level quick.ts)']);
  assert.deepEqual(out.split('\n').filter((l) => l.startsWith('kit-checklist')), []);
});

const CHECKLIST_TEXT = ['# Change Checklist', '', 'Format: kit change checklist, version 1', '', '| Id | When the change touches | Check this | Why |', '|---|---|---|---|', '| CL-1 | `src/**` | Old data still loads | The 2026 outage |', '| CL-2 | `db/**` | The migration can be undone | A lost table |', ''].join('\n');
// Puts settings and a change checklist on main, then starts a branch from it.
function withSwitches(r, features, branch = 'build/086-login') {
  git(r.work, 'switch', '-q', 'main');
  writeFileSync(join(r.work, 'scripts', 'kit.config.json'), JSON.stringify({ features, highRiskPaths: ['src/auth/'] }));
  commitFile(r.work, 'docs/change-checklist.md', CHECKLIST_TEXT, 'Settings and a checklist');
  git(r.work, 'push', '-q', 'origin', 'main');
  git(r.work, 'switch', '-q', '-c', branch);
}

test('command line: fingerprints prints the kit-checklist and kit-level lines when their switches are on, and nothing new when they are off', () => {
  const r = repo();
  try {
    withSwitches(r, { changeChecklist: 'observe', reviewLevels: 'enforce' });
    commitFile(r.work, 'src/app.js', 'export const one = 11;\n', 'Change app');
    const plain = cli(r.work, 'fingerprints');
    assert.equal(plain.status, 0, plain.stderr);
    assert.match(plain.stdout, /^Change checklist rows to answer \(1\): [^\n]+\nkit-checklist CL-1 Old data still loads\nReview level: copy the level into your reply as "LEVEL: standard"\.\nkit-level standard [^\n]+\n$/m);
    commitFile(r.work, 'src/auth/login.js', 'export const login = () => true;\n', 'Add sign-in');
    const deep = cli(r.work, 'fingerprints');
    assert.equal(deep.status, 0, deep.stderr);
    assert.match(deep.stdout, /^kit-level deep the change touches the high-risk path src\/auth\/ \(src\/auth\/login\.js\)$/m);
    assert.match(deep.stdout, /A deep review ends with "SECURITY: clear" or "SECURITY: open"\./);
    // The security switch alone also needs the level.
    const other = repo();
    try {
      withSwitches(other, { securityReview: 'observe' });
      commitFile(other.work, 'src/app.js', 'export const one = 11;\n', 'Change app');
      const shown = cli(other.work, 'fingerprints');
      assert.match(shown.stdout, /^kit-level standard /m);
      assert.doesNotMatch(shown.stdout, /kit-checklist|Change checklist/, 'the checklist switch is off there');
    } finally { other.cleanup(); }
    // All off: the same change prints only the older lines, though the checklist file is there.
    const off = repo();
    try {
      withSwitches(off, {});
      commitFile(off.work, 'src/app.js', 'export const one = 11;\n', 'Change app');
      const shown = cli(off.work, 'fingerprints');
      assert.equal(shown.status, 0, shown.stderr);
      assert.doesNotMatch(shown.stdout, /kit-checklist|kit-level|Review level|Change checklist/);
    } finally { off.cleanup(); }
  } finally { r.cleanup(); }
});

test('command line: when the checklist or the level cannot be read, fingerprints stops with a plain line under enforce and only notes it under observe', () => {
  for (const [mode, status] of [['enforce', 1], ['observe', 0]]) {
    for (const [name, what] of [['changeChecklist', 'The change checklist'], ['reviewLevels', 'The review level']]) {
      const r = repo();
      try {
        withSwitches(r, { [name]: mode });
        // A branch that shares no commit with main: the readers cannot find where it left the base.
        git(r.work, 'switch', '-q', '--orphan', 'build/087-alone');
        commitFile(r.work, 'src/app.js', 'export const one = 12;\n', 'Start alone');
        const shown = cli(r.work, 'fingerprints');
        assert.equal(shown.status, status, `${name} ${mode}: ${shown.stderr}`);
        assert.match(shown.stderr, new RegExp(`^${mode === 'observe' ? 'Note: ' : ''}${what} cannot be read: cannot find where HEAD left origin/main`, 'm'));
        assert.doesNotMatch(shown.stderr, /\n\s+at /, 'a plain line, not a stack trace');
        if (mode === 'observe') assert.match(shown.stdout, /^kit-fingerprint /m, 'the review is not held up');
        assert.doesNotMatch(shown.stdout, /kit-checklist|kit-level/);
      } finally { r.cleanup(); }
    }
  }
});

test('command line: make works for a "changes needed" reply, keeps its counts, and the findings script reads it as round 1', () => {
  const r = repo();
  try {
    const sha = commitFile(r.work, 'src/app.js', 'export const one = 11;\n', 'Change app');
    const fp = need(r, 'origin/main').list[0].fingerprint;
    const session = join(r.dir, 'round-1.jsonl');
    writeFileSync(session, claudeRecord({ fps: [{ fingerprint: fp, commit: sha }], model: 'gpt-6.1-sol', text: fullReply({ verdict: 'changes needed', level: 'LEVEL: standard', security: '', checklist: [], rulings: [] }) }));
    const made = cli(r.work, 'make', session);
    assert.equal(made.status, 0, made.stderr);
    assert.match(made.stdout, /^Wrote docs\/receipts\/084-[0-9a-f]{8}\.json: changes needed by gpt-6\.1-sol \(claude\), task 084, 1 commit, 0 rulings by name\.$/m);
    assert.match(made.stdout, /^Findings counted: 2 important, 1 nit, 0 pre-existing\. The builder answers each one in the branch's findings file/m);
    assert.match(made.stdout, /it is this review round on record\. Only an approving receipt lets a merge through\.$/m);
    const [file] = readdirSync(join(r.work, RECEIPT_DIR));
    const saved = JSON.parse(readFileSync(join(r.work, RECEIPT_DIR, file), 'utf8'));
    assert.deepEqual([saved.verdict, saved.counts, saved.level, saved.slice], ['changes needed', { important: 2, nit: 1, preExisting: 0 }, 'standard', 84]);
    assert.deepEqual(Object.keys(saved), [...OLD_KEYS, 'counts', 'level', 'slice']);
    git(r.work, 'add', '-A');
    git(r.work, 'commit', '-q', '-m', 'Receipt for round 1');
    const found = findingsFor(r.work, { base: 'origin/main', branch: 'HEAD' });
    assert.deepEqual(found.rounds, [{ round: 1, receipt: `${RECEIPT_DIR}${file}`, counts: { important: 2, nit: 1, preExisting: 0 } }]);
    assert.deepEqual(found.owed, [{ round: 1, missing: [1, 2, 3] }]);
    assert.equal(checkReceipts({ baseRef: 'origin/main', tip: 'HEAD', git: r.run, models: MODELS, isPaperwork: PAPER, protectedTests: GUARDED }).uncovered.length, 1, 'a round of review is not a pass');
  } finally { r.cleanup(); }
});

test('receipt.mjs never loads findings.mjs, which loads it: that loop of imports would hang every run', () => {
  const source = readFileSync(SCRIPT, 'utf8');
  assert.doesNotMatch(source, /^\s*import\b[^\n]*findings\.mjs|\bimport\(\s*['"][^'"]*findings\.mjs/m);
  assert.match(source, /await script\('checklist\.mjs'\)/, 'the two readers it does use are loaded inside the command, not at the top');
  assert.match(source, /await script\('review-level\.mjs'\)/);
  assert.doesNotMatch(source, /^import[^\n]*(checklist|review-level)\.mjs/m);
});

test('command line: a branch that moves a switch off enforce, or a check to observe, gets that edit listed as a weakening; true and "enforce" are the same', () => {
  const lint = { name: 'lint', run: 'pnpm lint' };
  const before = { features: { testReasons: true, reviewLevels: 'enforce' }, checks: [lint] };
  for (const [after, listed] of [
    [{ features: { testReasons: true, reviewLevels: 'observe' }, checks: [lint] }, /^ {4}spotted: the switch reviewLevels went from enforce to observe: it now only watches$/m],
    [{ features: { testReasons: true, reviewLevels: 'enforce' }, checks: [{ ...lint, observe: true }] }, /^ {4}spotted: the check 'lint' now only watches: a failure no longer stops a merge$/m],
    [{ features: { testReasons: 'enforce', reviewLevels: true }, checks: [lint] }, null],
  ]) {
    const r = repo();
    try {
      cpSync(join(dirname(SCRIPT), 'presets'), join(r.work, 'scripts', 'presets'), { recursive: true });
      git(r.work, 'switch', '-q', 'main');
      commitFile(r.work, 'scripts/kit.config.json', JSON.stringify(before), 'Settings');
      git(r.work, 'push', '-q', 'origin', 'main');
      git(r.work, 'switch', '-q', '-c', 'lead/settings');
      commitFile(r.work, 'scripts/kit.config.json', JSON.stringify(after), 'Change the settings');
      commitFile(r.work, 'docs/weakenings/lead-settings.md', '- scripts/kit.config.json: We watch this for two weeks before it may stop a merge.\n', 'Reason');
      const shown = cli(r.work, 'fingerprints');
      assert.equal(shown.status, 0, shown.stderr);
      if (listed) {
        assert.match(shown.stdout, /^kit-weakening [0-9a-f]{12} check-removed scripts\/kit\.config\.json$/m, JSON.stringify(after));
        assert.match(shown.stdout, listed);
      } else assert.match(shown.stdout, /^Weakenings to rule on by name: none\.$/m, 'the same settings in other words weaken nothing');
    } finally { r.cleanup(); }
  }
});

test('command line: the id of a switch turned off is made of its kind, file, reason, and the two versions of the file, never of the words that describe it', () => {
  const r = repo();
  try {
    cpSync(join(dirname(SCRIPT), 'presets'), join(r.work, 'scripts', 'presets'), { recursive: true });
    git(r.work, 'switch', '-q', 'main');
    commitFile(r.work, 'scripts/kit.config.json', JSON.stringify({ features: { testReasons: true } }), 'Test protection on');
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', '-c', 'lead/settings');
    commitFile(r.work, 'scripts/kit.config.json', JSON.stringify({ features: { testReasons: false } }), 'Test protection off');
    const reason = 'This project has no tests yet, so there is nothing to protect.';
    commitFile(r.work, 'docs/weakenings/lead-settings.md', `- scripts/kit.config.json: ${reason}\n`, 'Reason');
    const shown = cli(r.work, 'fingerprints');
    assert.equal(shown.status, 0, shown.stderr);
    const line = shown.stdout.match(/^kit-weakening ([0-9a-f]{12}) check-removed scripts\/kit\.config\.json\n {4}spotted: the switch testReasons went from enforce to off: it no longer runs$/m);
    assert.ok(line, shown.stdout);
    // The same sum the kit made before the wording changed in 5.1: a ruling given then still counts.
    const blob = (ref) => git(r.work, 'rev-parse', `${ref}:scripts/kit.config.json`);
    const sum = createHash('sha256').update(JSON.stringify(['check-removed', 'scripts/kit.config.json', null, reason, blob('origin/main'), blob('HEAD')])).digest('hex').slice(0, 12);
    assert.equal(line[1], sum);
  } finally { r.cleanup(); }
});

// ---------- Review of kit 5.1 ----------

test('finding 11: a COUNT, LEVEL, or SECURITY line that is there but cannot be read makes no receipt, and the message shows the right form', () => {
  const made = (over) => () => parseSession(codexRecord({ text: fullReply(over) }));
  assert.throws(made({ count: 'COUNT: 1 important, 0 nit, 0 pre-existing.' }), /the verdict reply's COUNT line cannot be read: "COUNT: 1 important, 0 nit, 0 pre-existing\."\. Write it as "COUNT: 2 important, 1 nit, 0 pre-existing", with nothing after it/);
  assert.throws(made({ count: 'COUNT: a few' }), /COUNT line cannot be read/);
  assert.throws(made({ count: 'count : 2 important' }), /COUNT line cannot be read/);
  assert.throws(made({ level: 'LEVEL: thorough' }), /the verdict reply's LEVEL line cannot be read: "LEVEL: thorough"\. Write it as "LEVEL: quick", "LEVEL: standard", or "LEVEL: deep"/);
  assert.throws(made({ security: 'SECURITY: mostly clear' }), /the verdict reply's SECURITY line cannot be read: "SECURITY: mostly clear"\. Write it as "SECURITY: clear" or "SECURITY: open", with nothing after it/);
  assert.throws(made({ security: 'SECURITY: clear.' }), /SECURITY line cannot be read/);
  // The same words lower down, inside a finding, are prose and are left alone.
  const quoted = fullReply().replace('It is off by ten.', 'It is off by ten.\nLEVEL: this should have been thorough\nCOUNT: off by one.');
  assert.deepEqual([parseSession(codexRecord({ text: quoted })).level, parseSession(codexRecord({ text: quoted })).counts.important], ['deep', 2]);
});

test('finding 11, command line: make stops on a COUNT line with a full stop after it, so it never becomes a receipt that owes no answers', () => {
  const r = repo();
  try {
    const sha = commitFile(r.work, 'src/app.js', 'export const one = 11;\n', 'Change app');
    const session = join(r.dir, 'round-1.jsonl');
    writeFileSync(session, claudeRecord({ fps: [{ fingerprint: FP, commit: sha }], model: 'gpt-6.1-sol', text: fullReply({ verdict: 'changes needed', count: 'COUNT: 1 important, 0 nit, 0 pre-existing.', rulings: [] }) }));
    const made = cli(r.work, 'make', session);
    assert.equal(made.status, 1);
    assert.match(made.stderr, /^No receipt: the verdict reply's COUNT line cannot be read: [^\n]+ Write it as "COUNT: 2 important, 1 nit, 0 pre-existing", with nothing after it\.$/m);
    assert.throws(() => readdirSync(join(r.work, RECEIPT_DIR)), /ENOENT/, 'no receipt file was written');
  } finally { r.cleanup(); }
});

test('finding 10: checklist answers are read from the CHECKLIST part only, and "does not apply" needs its reason', () => {
  const read = (text) => parseSession(codexRecord({ text }));
  // A line quoted inside a finding is not an answer when CHECKLIST says none.
  const quoted = fullReply({ checklist: [] }).replace('It is off by ten.', 'It is off by ten. The builder wrote:\n- CL-1: ok\n- CL-2: does not apply, it is fine');
  assert.equal('checklist' in read(quoted), false);
  // The part ends at the next heading.
  const after = fullReply({ checklist: ['- CL-3: ok'] }).replace('QUESTIONS FOR THE LEAD\n- none', 'QUESTIONS FOR THE LEAD\n- CL-9: ok');
  assert.deepEqual(read(after).checklist, [{ id: 'CL-3', answer: 'ok' }]);
  // A heading dressed in Markdown is still the heading.
  for (const dressed of ['## CHECKLIST', '**CHECKLIST**', 'CHECKLIST:']) assert.deepEqual(read(fullReply({ checklist: ['- CL-3: ok'] }).replace('\nCHECKLIST\n', `\n${dressed}\n`)).checklist, [{ id: 'CL-3', answer: 'ok' }], dressed);
  for (const bare of ['- CL-1: does not apply', '- CL-1: does not apply.', '- CL-1: does not apply, -', '- CL-1: fine', '- CL-1: finding', '- CL-1:']) {
    assert.throws(() => read(fullReply({ checklist: [bare] })), /the CHECKLIST line for CL-1 cannot be read: "[^"]+"\. Write "- CL-1: ok", "- CL-1: does not apply, <why>" \(the reason is needed\), or "- CL-1: finding <n>"/, bare);
  }
  for (const good of ['- CL-1: does not apply, the change adds no column', '- CL-1: does not apply: no migration here', '- CL-1: does not apply (docs only)', '- CL-1: does not apply because nothing is saved']) {
    assert.deepEqual(read(fullReply({ checklist: [good] })).checklist, [{ id: 'CL-1', answer: 'does not apply' }], good);
  }
});

test('finding 12: a reply from before the CHECKLIST part existed rebuilds exactly as before, whatever notes it holds, so its old receipt still matches', () => {
  const old = `${reply()}\nNotes for the head agent:\n- CL-1: ok.\n- CL-2: does not apply\nLEVEL: I looked at everything.\nCOUNT: none worth a line.\n`;
  assert.deepEqual(Object.keys(buildReceipt(codexRecord({ text: old }), '/tmp/reviewer.jsonl')), OLD_KEYS);
  const r = repo();
  try {
    commitFile(r.work, 'scripts/a.test.mjs', '// a test, edited\n', 'Edit a test');
    const list = need(r, 'origin/main').list;
    const session = join(r.dir, 'reviewer.jsonl');
    writeFileSync(session, codexRecord({ output: formatFingerprints(list), text: old }));
    const written = { task: '084', verdict: 'approve', model: 'gpt-6.1-sol', tool: 'codex', at: TS, session, fingerprints: list.map((c) => ({ fingerprint: c.fingerprint, commit: c.sha })), protectedTests: [{ file: 'scripts/a.test.mjs', ruling: 'still guards' }] };
    commitFile(r.work, `${RECEIPT_DIR}084-0ld0ld00.json`, `${JSON.stringify(written, null, 2)}\n`, 'Receipt');
    const out = checkReceipts({ baseRef: 'origin/main', tip: 'HEAD', git: r.run, models: MODELS, isPaperwork: PAPER, protectedTests: GUARDED });
    assert.deepEqual([out.uncovered, out.notes], [[], []]);
  } finally { r.cleanup(); }
});

test('finding 8: each commit that needs a review comes with the files it touched, so a gate can tell which commit a rule is about', () => {
  const r = repo();
  try {
    commitFile(r.work, 'src/app.js', 'export const one = 11;\n', 'Change app');
    commitFile(r.work, 'src/other.js', 'export const two = 22;\n', 'Change other');
    assert.deepEqual(need(r, 'origin/main').list.map((c) => c.files), [['src/app.js'], ['src/other.js']]);
  } finally { r.cleanup(); }
});

test('finding 9, command line: with the newer gates on, a docs commit under a high-risk path or a checklist row gets a fingerprint; with them off it does not', () => {
  const docsOnly = (features) => {
    const r = repo();
    git(r.work, 'switch', '-q', 'main');
    writeFileSync(join(r.work, 'scripts', 'kit.config.json'), JSON.stringify({ features, highRiskPaths: ['docs/private/'] }));
    commitFile(r.work, 'docs/change-checklist.md', CHECKLIST_TEXT.replace('`db/**`', '`docs/api/**`'), 'Settings and a checklist');
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', '-c', 'lead/docs');
    commitFile(r.work, 'docs/private/plan.md', '# Plan\n', 'docs: the private plan');
    commitFile(r.work, 'docs/api/words.md', '# Words\n', 'docs: the words page');
    commitFile(r.work, 'docs/notes.md', '# Notes\n\nMore.\n', 'docs: plain notes');
    return r;
  };
  const on = docsOnly({ securityReview: 'observe', changeChecklist: 'observe' });
  try {
    const shown = cli(on.work, 'fingerprints');
    assert.equal(shown.status, 0, shown.stderr);
    assert.deepEqual(shown.stdout.split('\n').filter((l) => l.startsWith('kit-fingerprint')).map((l) => l.split(/ {2,}/)[1]), ['docs: the private plan', 'docs: the words page']);
    assert.match(shown.stdout, /^kit-checklist CL-2 /m);
    assert.match(shown.stdout, /^kit-level deep /m);
  } finally { on.cleanup(); }
  const off = docsOnly({});
  try {
    assert.match(cli(off.work, 'fingerprints').stdout, /^No code commits after the base branch/m);
  } finally { off.cleanup(); }
});

// ---------- Review of kit 5.1, round 2 ----------

test('round 2, finding 9, command line: with checklist.mjs or review-level.mjs missing, fingerprints gives one plain line: a note and the commits under observe, exit 1 under enforce', () => {
  // A copy of the scripts folder with one reader taken out.
  const without = (file) => {
    const dir = mkdtempSync(join(tmpdir(), 'receipt-scripts-'));
    cpSync(dirname(SCRIPT), join(dir, 'scripts'), { recursive: true, filter: (src) => !src.endsWith(`/${file}`) && !src.endsWith('.test.mjs') });
    return { dir, script: join(dir, 'scripts', 'receipt.mjs') };
  };
  for (const [file, name, what] of [['checklist.mjs', 'changeChecklist', 'The change checklist'], ['review-level.mjs', 'reviewLevels', 'The review level']]) {
    const copy = without(file);
    try {
      for (const [mode, status] of [['observe', 0], ['enforce', 1]]) {
        const r = repo();
        try {
          withSwitches(r, { [name]: mode });
          commitFile(r.work, 'src/app.js', 'export const one = 11;\n', 'Change app');
          const shown = spawnSync(process.execPath, [copy.script, 'fingerprints'], { cwd: r.work, encoding: 'utf8' });
          assert.equal(shown.status, status, `${file} ${mode}: ${shown.stderr}`);
          assert.equal(shown.stderr, `${mode === 'observe' ? 'Note: ' : ''}${what} cannot be read: scripts/${file} cannot be loaded (the file is missing)\n`, 'one plain line, no stack trace');
          if (mode === 'observe') assert.match(shown.stdout, /^kit-fingerprint [0-9a-f]{40} [0-9a-f]{40} commit {2}Change app$/m, 'the commits are still listed');
          else assert.equal(shown.stdout, '');
        } finally { r.cleanup(); }
      }
    } finally { rmSync(copy.dir, { recursive: true, force: true }); }
  }
});

test('round 2, finding 2, command line: a docs commit under a checklist row gets a fingerprint only when the row fits, "and adds" part included', () => {
  const r = repo();
  try {
    git(r.work, 'switch', '-q', 'main');
    writeFileSync(join(r.work, 'scripts', 'kit.config.json'), JSON.stringify({ features: { changeChecklist: 'enforce' } }));
    commitFile(r.work, 'docs/change-checklist.md', CHECKLIST_TEXT.replace('| `db/**` |', '| `docs/notes.md` and adds "migration" |'), 'Settings and a checklist');
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', '-c', 'lead/typo');
    commitFile(r.work, 'docs/notes.md', '# Notes, fixed\n', 'docs: fix a typo');
    const typo = cli(r.work, 'fingerprints');
    assert.equal(typo.status, 0, typo.stderr);
    assert.match(typo.stdout, /^No code commits after the base branch/m);
    assert.match(typo.stdout, /^Change checklist rows to answer: none\.$/m);
    commitFile(r.work, 'docs/notes.md', '# Notes, fixed\n\nRun the migration first.\n', 'docs: name the migration');
    const fits = cli(r.work, 'fingerprints');
    assert.match(fits.stdout, /^kit-checklist CL-2 /m);
    assert.deepEqual(fits.stdout.split('\n').filter((l) => l.startsWith('kit-fingerprint')).length, 2, 'both commits touch the row\'s file, so both are shown');
  } finally { r.cleanup(); }
});

test('REV-6 circuit breaker: warns at round 7, stops past 10, ignores local overrides, respects base extraReviewRoundSlices, and auto-files one ask', () => {
  const r = repo();
  try {
    const sha = commitFile(r.work, 'src/app.js', 'export const one = 11;\n', 'Change app');
    const fp = need(r, 'origin/main').list[0].fingerprint;
    const writeAt = (file, { task, verdict = 'changes needed', ts }) => {
      const text = claudeRecord({
        fps: [{ fingerprint: fp, commit: sha }],
        model: 'gpt-6.1-sol',
        text: reply({ verdict, task, rulings: [] }),
      }).replaceAll(TS, ts);
      writeFileSync(file, text);
      return file;
    };
    const makeRound = (n, { task = `build-084-part-${Math.ceil(n / 4)}`, verdict = 'changes needed' } = {}) => {
      const ts = `2026-11-14T10:${String(n).padStart(2, '0')}:00.000Z`;
      const session = writeAt(join(r.dir, `r${n}.jsonl`), { task, verdict, ts });
      return { session, ts, res: cli(r.work, 'make', session) };
    };
    // Reusing the SAME TASK id across rounds (up to 4 per task) still counts each round separately via timestamp.
    for (let i = 1; i <= 7; i++) {
      const { res } = makeRound(i);
      assert.equal(res.status, 0, res.stderr);
      assert.doesNotMatch(res.stdout, /Warning \(REV-6\): This branch is on review round/);
      git(r.work, 'add', '-A');
      git(r.work, 'commit', '-q', '-m', `Receipt ${i}`);
    }
    for (let i = 8; i <= 11; i++) {
      const { res } = makeRound(i);
      assert.equal(res.status, 0, res.stderr);
      assert.match(res.stdout, new RegExp(`Warning \\(REV-6\\): This branch is on review round ${i} of 12`));
      git(r.work, 'add', '-A');
      git(r.work, 'commit', '-q', '-m', `Receipt ${i}`);
    }

    const r12 = makeRound(12);
    assert.equal(r12.res.status, 0, r12.res.stderr);
    assert.match(r12.res.stdout, /Warning \(REV-6\): This branch is on review round 12 of 12/);
    // Re-running make on the exact same round-12 session stays idempotent.
    assert.equal(cli(r.work, 'make', r12.session).status, 0);
    git(r.work, 'add', '-A');
    git(r.work, 'commit', '-q', '-m', 'Receipt 12');

    // No self-service CLI flag exists anymore.
    const r13 = makeRound(13);
    assert.equal(r13.res.status, 1);
    assert.match(r13.res.stderr, /STOP: Review round 13 exceeds maxReviewRounds \(12\)/);
    assert.equal(cli(r.work, 'make', r13.session, '--allow-extra-round').status, 2, 'CLI escape hatch is removed');

    // A build branch editing its own local kit.config.json cannot allow itself extra rounds.
    writeFileSync(join(r.work, 'scripts', 'kit.config.json'), JSON.stringify({ maxReviewRounds: 12, extraReviewRoundSlices: [84], features: { events: true } }));
    const localBypass = cli(r.work, 'make', r13.session);
    assert.equal(localBypass.status, 1, 'local extraReviewRoundSlices is ignored');
    assert.match(localBypass.stderr, /An ask for Stephen was filed \(id [0-9a-f]+\)/);
    const repeatStop = cli(r.work, 'make', r13.session);
    assert.equal(repeatStop.status, 1);
    assert.match(repeatStop.stderr, /An ask for Stephen is already filed \(id [0-9a-f]+\)/, 'only one open ask is filed per branch');

    // An old whole-slice number on the base branch no longer gives make an extra round (5.5.16).
    rmSync(join(r.work, 'scripts', 'kit.config.json'));
    git(r.work, 'switch', '-q', 'main');
    commitFile(r.work, 'scripts/kit.config.json', JSON.stringify({ maxReviewRounds: 12, extraReviewRoundSlices: [84] }), 'Old whole-slice waiver for slice 84');
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', 'build/084-welcome');
    const r13Whole = cli(r.work, 'make', r13.session);
    assert.equal(r13Whole.status, 1, 'an old whole-slice number gives no extra round in make');
    assert.match(r13Whole.stderr, /STOP: Review round 13 exceeds maxReviewRounds \(12\)/);
    assert.match(r13Whole.stderr, /add "084:13" to extraReviewRoundSlices in scripts\/kit\.config\.json on the base branch/);

    // Only the exact "084:13" entry on the base branch (Stephen's action) unlocks round 13.
    git(r.work, 'switch', '-q', 'main');
    commitFile(r.work, 'scripts/kit.config.json', JSON.stringify({ maxReviewRounds: 12, extraReviewRoundSlices: [84, '084:13'] }), 'Stephen allows slice 84 round 13');
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', 'build/084-welcome');
    const r13Allowed = cli(r.work, 'make', r13.session);
    assert.equal(r13Allowed.status, 0, r13Allowed.stderr);
    git(r.work, 'add', '-A');
    git(r.work, 'commit', '-q', '-m', 'Receipt 13');

    // Once Stephen removes the slice from extraReviewRoundSlices, refreshing the moved round-13 session
    // still succeeds (same task + at + model), while a new round 14 is blocked.
    git(r.work, 'switch', '-q', 'main');
    commitFile(r.work, 'scripts/kit.config.json', JSON.stringify({ maxReviewRounds: 12, extraReviewRoundSlices: [] }), 'Remove slice 84 override');
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', 'build/084-welcome');
    const r13Moved = join(r.dir, 'archived-r13.jsonl');
    writeFileSync(r13Moved, readFileSync(r13.session, 'utf8'));
    const r13Refreshed = cli(r.work, 'make', r13Moved);
    assert.equal(r13Refreshed.status, 0, r13Refreshed.stderr);
    const r14Blocked = makeRound(14);
    assert.equal(r14Blocked.res.status, 1);
    assert.match(r14Blocked.res.stderr, /STOP: Review round 14 exceeds maxReviewRounds \(12\)/);

    // maxReviewRounds: 0 on base disables the cap.
    git(r.work, 'switch', '-q', 'main');
    commitFile(r.work, 'scripts/kit.config.json', JSON.stringify({ maxReviewRounds: 0 }), 'Disable cap');
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', 'build/084-welcome');
    const r14Unlimited = makeRound(14, { verdict: 'approve' });
    assert.equal(r14Unlimited.res.status, 0, r14Unlimited.res.stderr);
  } finally { r.cleanup(); }
});

test('REV-6 circuit breaker: moved session receipts count once, reused task ids count separately, and bad settings or missing base branch fail loud', () => {
  const r = repo();
  try {
    const sha = commitFile(r.work, 'src/app.js', 'export const one = 11;\n', 'Change app');
    const fp = need(r, 'origin/main').list[0].fingerprint;
    const writeSession = (name, task, ts, verdict = 'changes needed') => {
      const session = join(r.dir, `${name}.jsonl`);
      writeFileSync(session, claudeRecord({
        fps: [{ fingerprint: fp, commit: sha }],
        model: 'gpt-6.1-sol',
        text: reply({ verdict, task, rulings: [] }),
      }).replaceAll(TS, ts));
      return session;
    };
    for (let i = 1; i <= 6; i++) {
      const task = i <= 4 ? 'build-084-part-1' : 'build-084-part-2';
      const s = writeSession(`orig-r${i}`, task, `2026-11-14T11:${String(i).padStart(2, '0')}:00.000Z`);
      assert.equal(cli(r.work, 'make', s).status, 0);
      git(r.work, 'add', '-A');
      git(r.work, 'commit', '-q', '-m', `Receipt ${i}`);
    }
    // Simulate rotated session files for rounds 2 to 6 (same task + at + model -> still 6 rounds across 11 files).
    for (let i = 2; i <= 6; i++) {
      const task = i <= 4 ? 'build-084-part-1' : 'build-084-part-2';
      const moved = writeSession(`archived-r${i}`, task, `2026-11-14T11:${String(i).padStart(2, '0')}:00.000Z`);
      const res = cli(r.work, 'make', moved);
      assert.equal(res.status, 0, res.stderr);
      git(r.work, 'add', '-A');
      git(r.work, 'commit', '-q', '-m', `Refresh receipt ${i}`);
    }
    assert.equal(readdirSync(join(r.work, RECEIPT_DIR)).length, 11, 'eleven receipt files exist on disk for six distinct rounds');
    // Round 7 with the same reused task id reports no slice warning yet (warn starts at 8 of 12); round 8 warns.
    const r7 = cli(r.work, 'make', writeSession('orig-r7', 'build-084-part-2', '2026-11-14T11:07:00.000Z'));
    assert.equal(r7.status, 0, r7.stderr);
    assert.match(r7.stdout, /Warning \(REV-6\): Task build-084-part-2 is on review round 3\/4 \(slice total 7\/12, branch 7, task 3\/4\)/);
    git(r.work, 'add', '-A');
    git(r.work, 'commit', '-q', '-m', 'Receipt 7');
    const r8 = cli(r.work, 'make', writeSession('orig-r8-warn', 'build-084-part-2', '2026-11-14T11:07:30.000Z'));
    assert.equal(r8.status, 0, r8.stderr);
    assert.match(r8.stdout, /Warning \(REV-6\): This branch is on review round 8 of 12/);

    // Invalid maxReviewRounds fails loud instead of silently disabling the cap.
    writeFileSync(join(r.work, 'scripts', 'kit.config.json'), JSON.stringify({ maxReviewRounds: -1 }));
    const badCfg = cli(r.work, 'make', writeSession('orig-r8', '084-r8', '2026-11-14T11:08:00.000Z'));
    assert.equal(badCfg.status, 2);
    assert.match(badCfg.stderr, /Settings could not be read:.*maxReviewRounds/);

    // Missing base branch fails loud when cap is active.
    writeFileSync(join(r.work, 'scripts', 'kit.config.json'), JSON.stringify({ baseBranch: 'nonexistent-base', maxReviewRounds: 10 }));
    const noBase = cli(r.work, 'make', writeSession('orig-r8b', '084-r8b', '2026-11-14T11:08:30.000Z'));
    assert.equal(noBase.status, 1);
    assert.match(noBase.stderr, /Cannot count review rounds: no base branch found/);

    // Git read error on a listed receipt fails loud instead of silently falling back to file path.
    const fakeGit = (args) => {
      if (args[0] === 'merge-base') return { code: 0, stdout: 'base123\n', stderr: '' };
      if (args[0] === 'diff') return { code: 0, stdout: 'docs/receipts/084-r1-aaaaaaaa.json\0', stderr: '' };
      if (args[0] === 'status') return { code: 0, stdout: '', stderr: '' };
      if (args[0] === 'show') return { code: 128, stdout: '', stderr: 'fatal: bad object' };
      return { code: 0, stdout: '', stderr: '' };
    };
    const badShow = countBranchReceipts({ baseRef: 'origin/main', git: fakeGit });
    assert.match(badShow.fail ?? '', /cannot read receipt docs\/receipts\/084-r1-aaaaaaaa\.json: fatal: bad object/);

    // Corrupt receipt JSON on disk stops make before writing a new receipt.
    writeFileSync(join(r.work, 'scripts', 'kit.config.json'), JSON.stringify({ maxReviewRounds: 10 }));
    writeFileSync(join(r.work, RECEIPT_DIR, 'broken-00000000.json'), '{not valid json');
    const beforeFiles = readdirSync(join(r.work, RECEIPT_DIR)).length;
    const corrupt = cli(r.work, 'make', writeSession('orig-r8c', '084-r8c', '2026-11-14T11:09:00.000Z'));
    assert.equal(corrupt.status, 1);
    assert.match(corrupt.stderr, /Cannot count review rounds: receipt docs\/receipts\/broken-00000000\.json is not valid JSON/);
    assert.equal(readdirSync(join(r.work, RECEIPT_DIR)).length, beforeFiles);
  } finally { r.cleanup(); }
});

// ---------- Kit 5.3.0: Task + slice-wide review brake ----------

test('REV-6 per-task brake: warns on stdout at round 3 (changes needed only), stops at round 5 (past default 4), and auto-files an ask', () => {
  assert.equal(DEFAULT_MAX_TASK_REVIEW_ROUNDS, 4);
  assert.equal(REV6_WARN_ROUND, 3);
  const r = repo();
  try {
    git(r.work, 'switch', '-q', 'main');
    commitFile(r.work, 'scripts/kit.config.json', JSON.stringify({ features: { events: true } }), 'Turn events on');
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', 'build/084-welcome');
    const sha = commitFile(r.work, 'src/app.js', 'export const one = 11;\n', 'Change app');
    const fp = need(r, 'origin/main').list[0].fingerprint;
    const makeSession = (name, { task = '084-t1', verdict = 'changes needed', ts }) => {
      const session = join(r.dir, `${name}.jsonl`);
      writeFileSync(session, claudeRecord({
        fps: [{ fingerprint: fp, commit: sha }],
        model: 'gpt-6.1-sol',
        text: reply({ verdict, task, rulings: [] }),
      }).replaceAll(TS, ts));
      return session;
    };

    // Rounds 1 and 2: no per-task REV-6 warning on stdout or stderr.
    for (let i = 1; i <= 2; i++) {
      const s = makeSession(`t1-r${i}`, { ts: `2026-11-20T10:0${i}:00.000Z` });
      const res = cli(r.work, 'make', s);
      assert.equal(res.status, 0, res.stderr);
      assert.doesNotMatch(res.stdout, /Warning \(REV-6\)/);
      assert.doesNotMatch(res.stderr, /Warning \(REV-6\)/);
      git(r.work, 'add', '-A');
      git(r.work, 'commit', '-q', '-m', `Task 1 round ${i}`);
    }

    // Round 3 with verdict "approve" does NOT emit the REV-6 warning; verify on a second task.
    for (let i = 1; i <= 2; i++) {
      const s = makeSession(`t2-r${i}`, { task: '084-t2', ts: `2026-11-20T11:0${i}:00.000Z` });
      assert.equal(cli(r.work, 'make', s).status, 0);
      git(r.work, 'add', '-A');
      git(r.work, 'commit', '-q', '-m', `Task 2 round ${i}`);
    }
    const t2Approve = cli(r.work, 'make', makeSession('t2-r3', { task: '084-t2', verdict: 'approve', ts: '2026-11-20T11:03:00.000Z' }));
    assert.equal(t2Approve.status, 0, t2Approve.stderr);
    assert.doesNotMatch(t2Approve.stdout, /Warning \(REV-6\)/, 'approving at round 3 does not warn');
    assert.doesNotMatch(t2Approve.stderr, /Warning \(REV-6\)/, 'approving at round 3 does not warn on stderr');
    git(r.work, 'add', '-A');
    git(r.work, 'commit', '-q', '-m', 'Task 2 round 3 approve');

    // Task 1 round 3 with "changes needed": warns on stdout with REV-6 and counts.
    const t1r3 = cli(r.work, 'make', makeSession('t1-r3', { ts: '2026-11-20T10:03:00.000Z' }));
    assert.equal(t1r3.status, 0, t1r3.stderr);
    assert.match(t1r3.stdout, /Warning \(REV-6\): Task 084-t1 is on review round 3\/4 \(slice total 6\/12, branch 6, task 3\/4\) with changes still needed\. Stop patching symptoms and rethink or split the task before running another round\./);
    git(r.work, 'add', '-A');
    git(r.work, 'commit', '-q', '-m', 'Task 1 round 3');

    // countTaskReceipts counts only 084-t1 (3), not 084-t2 (3).
    const taskCount = countTaskReceipts({ baseRef: 'origin/main', task: '084-t1', git: r.run, root: r.work });
    assert.deepEqual(taskCount, { count: 3, hasRound: false });

    // Task 1 round 4: allowed (still at cap 4), warns on stdout.
    const t1r4Session = makeSession('t1-r4', { ts: '2026-11-20T10:04:00.000Z' });
    const t1r4 = cli(r.work, 'make', t1r4Session);
    assert.equal(t1r4.status, 0, t1r4.stderr);
    assert.match(t1r4.stdout, /Warning \(REV-6\): Task 084-t1 is on review round 4\/4/);
    git(r.work, 'add', '-A');
    git(r.work, 'commit', '-q', '-m', 'Task 1 round 4');

    // Task 1 round 5: hard STOP, no receipt written, ask auto-filed.
    const beforeFiles = readdirSync(join(r.work, RECEIPT_DIR)).length;
    const t1r5Session = makeSession('t1-r5', { ts: '2026-11-20T10:05:00.000Z' });
    const t1r5 = cli(r.work, 'make', t1r5Session);
    assert.equal(t1r5.status, 1);
    assert.match(t1r5.stderr, /STOP: Review round 5 for task 084-t1 exceeds maxTaskReviewRounds \(4\) \(REV-6; slice total 8\/12, branch 8, task 5\/4\)/);
    assert.match(t1r5.stderr, /An ask for Stephen was filed \(id [0-9a-f]+\)/);
    assert.equal(readdirSync(join(r.work, RECEIPT_DIR)).length, beforeFiles, 'no receipt written on STOP');

    // Refreshing round 4 from a moved session file still succeeds via roundKey dedup.
    const movedR4 = join(r.dir, 'moved-t1-r4.jsonl');
    writeFileSync(movedR4, readFileSync(t1r4Session, 'utf8'));
    const refreshR4 = cli(r.work, 'make', movedR4);
    assert.equal(refreshR4.status, 0, refreshR4.stderr);
  } finally { r.cleanup(); }
});

test('REV-6 slice-wide brake: counts merged branches on baseRef + current branch (4 + 3 + 4 = 11 -> STOP), and extraReviewRoundSlices lifts both caps', () => {
  const r = repo();
  try {
    const makeReview = (branch, name, { task, verdict = 'changes needed', ts }) => {
      const sha = commitFile(r.work, 'src/app.js', `export const v = '${name}';\n`, `Work ${name}`);
      const fp = need(r, 'origin/main').list.at(-1).fingerprint;
      const session = join(r.dir, `${name}.jsonl`);
      writeFileSync(session, claudeRecord({
        fps: [{ fingerprint: fp, commit: sha }],
        model: 'gpt-6.1-sol',
        text: reply({ verdict, task, rulings: [] }),
      }).replaceAll(TS, ts));
      const res = cli(r.work, 'make', session);
      return { session, res };
    };

    // Branch 1 for slice 084: 4 review rounds, then merged to main.
    git(r.work, 'switch', '-q', 'main');
    git(r.work, 'switch', '-q', '-c', 'build/084-task-1');
    for (let i = 1; i <= 4; i++) {
      const { res } = makeReview('build/084-task-1', `b1-r${i}`, { task: 't1', verdict: i === 4 ? 'approve' : 'changes needed', ts: `2026-11-21T10:0${i}:00.000Z` });
      assert.equal(res.status, 0, res.stderr);
      git(r.work, 'add', '-A');
      git(r.work, 'commit', '-q', '-m', `B1 receipt ${i}`);
    }
    git(r.work, 'switch', '-q', 'main');
    git(r.work, 'merge', '-q', '--no-edit', 'build/084-task-1');
    git(r.work, 'push', '-q', 'origin', 'main');

    // Branch 2 for slice 084: 3 review rounds (slice total reaches 7), then merged to main.
    git(r.work, 'switch', '-q', '-c', 'build/084-task-2');
    for (let i = 1; i <= 3; i++) {
      const { res } = makeReview('build/084-task-2', `b2-r${i}`, { task: 't2', verdict: i === 3 ? 'approve' : 'changes needed', ts: `2026-11-21T11:0${i}:00.000Z` });
      assert.equal(res.status, 0, res.stderr);
      git(r.work, 'add', '-A');
      git(r.work, 'commit', '-q', '-m', `B2 receipt ${i}`);
    }
    git(r.work, 'switch', '-q', 'main');
    git(r.work, 'merge', '-q', '--no-edit', 'build/084-task-2');
    git(r.work, 'push', '-q', 'origin', 'main');

    // Unrelated slice 085 merged to main: must NOT count toward slice 084.
    git(r.work, 'switch', '-q', '-c', 'build/085-unrelated');
    for (let i = 1; i <= 3; i++) {
      const { res } = makeReview('build/085-unrelated', `s85-r${i}`, { task: 'other-t1', verdict: 'approve', ts: `2026-11-21T12:0${i}:00.000Z` });
      assert.equal(res.status, 0, res.stderr);
      git(r.work, 'add', '-A');
      git(r.work, 'commit', '-q', '-m', `S85 receipt ${i}`);
    }
    git(r.work, 'switch', '-q', 'main');
    git(r.work, 'merge', '-q', '--no-edit', 'build/085-unrelated');
    git(r.work, 'push', '-q', 'origin', 'main');

    // Branch 3 for slice 084: 3 rounds succeed (slice totals 8, 9, 10 with warnings), 4th round succeeds (11/12),
    // and with an explicit base cap of 10 (or 12 on a 4th branch), exceeding maxReviewRounds hits STOP!
    git(r.work, 'switch', '-q', 'main');
    commitFile(r.work, 'scripts/kit.config.json', JSON.stringify({ maxReviewRounds: 10 }), 'Pin slice cap 10 for test');
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', '-c', 'build/084-task-3');
    for (let i = 1; i <= 3; i++) {
      const { res } = makeReview('build/084-task-3', `b3-r${i}`, { task: 't3', verdict: 'changes needed', ts: `2026-11-21T13:0${i}:00.000Z` });
      assert.equal(res.status, 0, res.stderr);
      assert.match(res.stdout, new RegExp(`Warning \\(REV-6\\): This branch is on review round ${7 + i} of 10 \\(slice total ${7 + i}/10, branch ${i}, task ${i}/4\\)`));
      git(r.work, 'add', '-A');
      git(r.work, 'commit', '-q', '-m', `B3 receipt ${i}`);
    }

    // Confirm helper counts: branch has 3, slice has 10 (4 + 3 + 3, excluding slice 085's 3).
    assert.deepEqual(countBranchReceipts({ baseRef: 'origin/main', git: r.run, root: r.work }), { count: 3, hasRound: false });
    assert.deepEqual(countSliceReceipts({ baseRef: 'origin/main', slice: 84, git: r.run, root: r.work }), { count: 10, hasRound: false });

    // 4th round on current branch (task round 4/4, branch round 4, slice total 11/10) -> STOP!
    const beforeFiles = readdirSync(join(r.work, RECEIPT_DIR)).length;
    const { session: b3r4Session, res: b3r4 } = makeReview('build/084-task-3', 'b3-r4', { task: 't3', verdict: 'changes needed', ts: '2026-11-21T13:04:00.000Z' });
    assert.equal(b3r4.status, 1);
    assert.match(b3r4.stderr, /STOP: Review round 11 exceeds maxReviewRounds \(10\) across slice 084 \(REV-6; slice total 11\/10, branch 4, task 4\/4\)/);
    assert.equal(readdirSync(join(r.work, RECEIPT_DIR)).length, beforeFiles, 'no receipt written on slice STOP');

    // An old whole-slice number on the base branch no longer lifts the cap in make (5.5.16): it names "084:11".
    git(r.work, 'switch', '-q', 'main');
    commitFile(r.work, 'scripts/kit.config.json', JSON.stringify({ maxReviewRounds: 10, extraReviewRoundSlices: [84] }), 'Old whole-slice waiver for slice 84');
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', 'build/084-task-3');
    const b3r4Whole = cli(r.work, 'make', b3r4Session);
    assert.equal(b3r4Whole.status, 1, 'an old whole-slice number gives no extra round in make');
    assert.match(b3r4Whole.stderr, /STOP: Review round 11 exceeds maxReviewRounds \(10\) across slice 084/);
    assert.match(b3r4Whole.stderr, /add "084:11" to extraReviewRoundSlices in scripts\/kit\.config\.json on the base branch/);
    assert.equal(readdirSync(join(r.work, RECEIPT_DIR)).length, beforeFiles, 'no receipt written on slice STOP');

    // The exact "084:11" entry on the base branch allows slice round 11.
    git(r.work, 'switch', '-q', 'main');
    commitFile(r.work, 'scripts/kit.config.json', JSON.stringify({ maxReviewRounds: 10, extraReviewRoundSlices: [84, '084:11'] }), 'Allow slice 84 round 11');
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', 'build/084-task-3');

    const b3r4Allowed = cli(r.work, 'make', b3r4Session);
    assert.equal(b3r4Allowed.status, 0, b3r4Allowed.stderr);
    git(r.work, 'add', '-A');
    git(r.work, 'commit', '-q', '-m', 'B3 receipt 4');

    // Round 12 needs its own exact entry too: "084:11" and the old [84] do not cover it.
    const { session: b3r5Session, res: b3r5Whole } = makeReview('build/084-task-3', 'b3-r5', { task: 't3', verdict: 'approve', ts: '2026-11-21T13:05:00.000Z' });
    assert.equal(b3r5Whole.status, 1);
    assert.match(b3r5Whole.stderr, /add "084:12" to extraReviewRoundSlices in scripts\/kit\.config\.json on the base branch/);
    git(r.work, 'switch', '-q', 'main');
    commitFile(r.work, 'scripts/kit.config.json', JSON.stringify({ maxReviewRounds: 10, extraReviewRoundSlices: [84, '084:11', '084:12'] }), 'Allow slice 84 round 12');
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', 'build/084-task-3');
    const b3r5Allowed = cli(r.work, 'make', b3r5Session);
    assert.equal(b3r5Allowed.status, 0, b3r5Allowed.stderr);
  } finally { r.cleanup(); }
});

test('REV-6 config safety: base-branch maxTaskReviewRounds cannot be weakened locally, local can tighten, and null only disables when set on base', () => {
  const r = repo();
  try {
    const sha = commitFile(r.work, 'src/app.js', 'export const one = 11;\n', 'Change app');
    const fp = need(r, 'origin/main').list[0].fingerprint;
    const makeRound = (n, task = '084-cfg') => {
      const session = join(r.dir, `cfg-${task}-r${n}.jsonl`);
      writeFileSync(session, claudeRecord({
        fps: [{ fingerprint: fp, commit: sha }],
        model: 'gpt-6.1-sol',
        text: reply({ verdict: 'changes needed', task, rulings: [] }),
      }).replaceAll(TS, `2026-11-22T10:${String(n).padStart(2, '0')}:00.000Z`));
      return { session, res: cli(r.work, 'make', session) };
    };

    // Base sets maxTaskReviewRounds: 2.
    git(r.work, 'switch', '-q', 'main');
    commitFile(r.work, 'scripts/kit.config.json', JSON.stringify({ maxTaskReviewRounds: 2 }), 'Base task cap 2');
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', 'build/084-welcome');

    for (let i = 1; i <= 2; i++) {
      assert.equal(makeRound(i).res.status, 0);
      git(r.work, 'add', '-A');
      git(r.work, 'commit', '-q', '-m', `Cfg receipt ${i}`);
    }

    // Local tries raising to 6 -> ignored, still stops at round 3 (cap 2).
    writeFileSync(join(r.work, 'scripts', 'kit.config.json'), JSON.stringify({ maxTaskReviewRounds: 6 }));
    const raised = makeRound(3);
    assert.equal(raised.res.status, 1);
    assert.match(raised.res.stderr, /STOP: Review round 3 for task 084-cfg exceeds maxTaskReviewRounds \(2\)/);

    // Local tries disabling with null -> ignored, still stops at round 3 (cap 2).
    writeFileSync(join(r.work, 'scripts', 'kit.config.json'), JSON.stringify({ maxTaskReviewRounds: null }));
    const nulled = makeRound(3);
    assert.equal(nulled.res.status, 1);
    assert.match(nulled.res.stderr, /STOP: Review round 3 for task 084-cfg exceeds maxTaskReviewRounds \(2\)/);

    // Local tightens to 1 -> takes the stricter local cap (1).
    writeFileSync(join(r.work, 'scripts', 'kit.config.json'), JSON.stringify({ maxTaskReviewRounds: 1 }));
    const tightened = makeRound(3);
    assert.equal(tightened.res.status, 1);
    assert.match(tightened.res.stderr, /STOP: Review round 3 for task 084-cfg exceeds maxTaskReviewRounds \(1\)/);

    // Invalid maxTaskReviewRounds fails loud with exit code 2.
    writeFileSync(join(r.work, 'scripts', 'kit.config.json'), JSON.stringify({ maxTaskReviewRounds: -1 }));
    const bad = makeRound(3);
    assert.equal(bad.res.status, 2);
    assert.match(bad.res.stderr, /Settings could not be read:.*maxTaskReviewRounds/);

    // Base sets maxTaskReviewRounds: null -> disables task cap unless local sets a stricter positive cap.
    rmSync(join(r.work, 'scripts', 'kit.config.json'));
    git(r.work, 'switch', '-q', 'main');
    commitFile(r.work, 'scripts/kit.config.json', JSON.stringify({ maxTaskReviewRounds: null }), 'Base disables task cap');
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', 'build/084-welcome');

    // Local sets stricter cap 2 while base is null -> local cap 2 still applies.
    writeFileSync(join(r.work, 'scripts', 'kit.config.json'), JSON.stringify({ maxTaskReviewRounds: 2 }));
    const localStricter = makeRound(3);
    assert.equal(localStricter.res.status, 1);
    assert.match(localStricter.res.stderr, /STOP: Review round 3 for task 084-cfg exceeds maxTaskReviewRounds \(2\)/);

    // Without stricter local cap, base null disables per-task stop cleanly.
    rmSync(join(r.work, 'scripts', 'kit.config.json'));
    const disabledOk = makeRound(3);
    assert.equal(disabledOk.res.status, 0, disabledOk.res.stderr);

    // Without any base kit.config.json (default cap 4), local cannot raise or disable maxTaskReviewRounds.
    const noBase = repo();
    try {
      const nSha = commitFile(noBase.work, 'src/app.js', 'export const one = 11;\n', 'Change app');
      const nFp = need(noBase, 'origin/main').list[0].fingerprint;
      const nRound = (i) => {
        const s = join(noBase.dir, `nb-${i}.jsonl`);
        writeFileSync(s, claudeRecord({ fps: [{ fingerprint: nFp, commit: nSha }], model: 'gpt-6.1-sol', text: reply({ verdict: 'changes needed', task: '084-nb', rulings: [] }) }).replaceAll(TS, `2026-11-22T12:0${i}:00.000Z`));
        return cli(noBase.work, 'make', s);
      };
      for (let i = 1; i <= 4; i++) {
        assert.equal(nRound(i).status, 0);
        git(noBase.work, 'add', '-A');
        git(noBase.work, 'commit', '-q', '-m', `NB ${i}`);
      }
      writeFileSync(join(noBase.work, 'scripts', 'kit.config.json'), JSON.stringify({ maxTaskReviewRounds: null }));
      assert.equal(nRound(5).status, 1, 'local null cannot disable default cap when base has no config');
      writeFileSync(join(noBase.work, 'scripts', 'kit.config.json'), JSON.stringify({ maxTaskReviewRounds: 9 }));
      assert.equal(nRound(5).status, 1, 'local 9 cannot raise default cap 4 when base has no config');
    } finally { noBase.cleanup(); }
  } finally { r.cleanup(); }
});

test('additive slice field and backwards compatibility: slice omitted on non-slice branches, legacy receipts without slice work in gates and slice counting', () => {
  assert.equal(branchSlice('build/084-welcome'), 84);
  assert.equal(branchSlice('lead/kit-5-3-0'), null);
  const r = repo();
  try {
    // Commit legacy receipts on main with NO "slice" field:
    // 1) legacy receipt with "branch" matching slice 084
    // 2) legacy receipt with only "task" matching slice 084
    // 3) legacy receipt with no slice info at all (must be ignored cleanly)
    // 4) legacy receipt for slice 085 (must not count for slice 084)
    git(r.work, 'switch', '-q', 'main');
    const legacy = (name, obj) => commitFile(r.work, `${RECEIPT_DIR}${name}.json`, `${JSON.stringify(obj, null, 2)}\n`, `Legacy ${name}`);
    legacy('legacy-branch-1', { task: 't1', branch: 'build/084-part-1', verdict: 'changes needed', model: 'gpt-6.1-sol', tool: 'codex', at: '2026-11-10T10:01:00.000Z', session: '/old/1.jsonl', fingerprints: [], protectedTests: [] });
    legacy('legacy-task-2', { task: '084-part-2', verdict: 'approve', model: 'gpt-6.1-sol', tool: 'codex', at: '2026-11-10T10:02:00.000Z', session: '/old/2.jsonl', fingerprints: [], protectedTests: [] });
    legacy('legacy-unscoped-3', { task: 'lead-cleanup', verdict: 'approve', model: 'gpt-6.1-sol', tool: 'codex', at: '2026-11-10T10:03:00.000Z', session: '/old/3.jsonl', fingerprints: [], protectedTests: [] });
    legacy('legacy-other-slice-4', { task: '085-other', branch: 'build/085-other', verdict: 'approve', model: 'gpt-6.1-sol', tool: 'codex', at: '2026-11-10T10:04:00.000Z', session: '/old/4.jsonl', fingerprints: [], protectedTests: [] });
    git(r.work, 'push', '-q', 'origin', 'main');

    // On a non-slice branch, receipt.mjs make omits "slice".
    git(r.work, 'switch', '-q', '-c', 'lead/cleanup');
    const leadSha = commitFile(r.work, 'src/app.js', 'export const one = 20;\n', 'Lead edit');
    const leadFp = need(r, 'origin/main').list[0].fingerprint;
    const leadSession = join(r.dir, 'lead.jsonl');
    writeFileSync(leadSession, claudeRecord({ fps: [{ fingerprint: leadFp, commit: leadSha }], model: 'gpt-6.1-sol', text: reply({ task: 'lead-1', rulings: [] }) }));
    const leadMade = cli(r.work, 'make', leadSession);
    assert.equal(leadMade.status, 0, leadMade.stderr);
    const leadReceiptFile = readdirSync(join(r.work, RECEIPT_DIR)).find((f) => f.startsWith('lead-1-'));
    const leadSaved = JSON.parse(readFileSync(join(r.work, RECEIPT_DIR, leadReceiptFile), 'utf8'));
    assert.equal('slice' in leadSaved, false, 'non-slice branch omits slice field');
    git(r.work, 'add', '-A');
    git(r.work, 'commit', '-q', '-m', 'Add lead receipt');

    // On a slice branch (build/084-part-3), receipt.mjs make writes slice: 84, passes checkReceipts,
    // and countSliceReceipts counts the 2 matching legacy receipts on baseRef + 1 on branch = 3,
    // while deduping if a receipt with the same roundKey appears on both baseRef and branch.
    git(r.work, 'switch', '-q', 'main');
    git(r.work, 'switch', '-q', '-c', 'build/084-part-3');
    const sha = commitFile(r.work, 'src/app.js', 'export const one = 30;\n', 'Slice 84 edit');
    const fp = need(r, 'origin/main').list[0].fingerprint;
    const session = join(r.dir, 's84.jsonl');
    writeFileSync(session, claudeRecord({ fps: [{ fingerprint: fp, commit: sha }], model: 'gpt-6.1-sol', text: reply({ task: 't3', rulings: [] }) }));
    const made = cli(r.work, 'make', session);
    assert.equal(made.status, 0, made.stderr);
    const sliceReceiptFile = readdirSync(join(r.work, RECEIPT_DIR)).find((f) => f.startsWith('t3-'));
    const saved = JSON.parse(readFileSync(join(r.work, RECEIPT_DIR, sliceReceiptFile), 'utf8'));
    assert.equal(saved.slice, 84);
    git(r.work, 'add', '-A');
    git(r.work, 'commit', '-q', '-m', 'Add slice 84 receipt');

    // Receipts with additive slice field still verify cleanly in checkReceipts.
    const gate = checkReceipts({ baseRef: 'origin/main', tip: 'HEAD', git: r.run, models: MODELS, isPaperwork: PAPER, protectedTests: GUARDED });
    assert.deepEqual([gate.uncovered, gate.covered, gate.notes], [[], 1, []]);

    // Duplicate roundKey of legacy-branch-1 on current branch must not double-count.
    commitFile(r.work, `${RECEIPT_DIR}moved-legacy-1.json`, `${JSON.stringify({ task: 't1', slice: 84, verdict: 'changes needed', model: 'gpt-6.1-sol', tool: 'codex', at: '2026-11-10T10:01:00.000Z', session: '/moved/1.jsonl', fingerprints: [], protectedTests: [] }, null, 2)}\n`, 'Refreshed legacy receipt');
    const sliceCount = countSliceReceipts({ baseRef: 'origin/main', slice: 84, git: r.run, root: r.work });
    assert.deepEqual(sliceCount, { count: 3, hasRound: false });
    const withExclude = countSliceReceipts({ baseRef: 'origin/main', slice: 84, git: r.run, root: r.work, excludeKey: roundKey(saved) });
    assert.deepEqual(withExclude, { count: 2, hasRound: true });
  } finally { r.cleanup(); }
});

test('Opus #2: normalizeTaskId strips trailing round markers so renaming TASK each round cannot bypass maxTaskReviewRounds', () => {
  assert.equal(normalizeTaskId('099-t4-r1'), '099-t4');
  assert.equal(normalizeTaskId('099-t4-r2'), '099-t4');
  assert.equal(normalizeTaskId('099-t4_R3'), '099-t4');
  assert.equal(normalizeTaskId('099-t4.r4'), '099-t4');
  assert.equal(normalizeTaskId('099-t4-round5'), '099-t4');
  assert.equal(normalizeTaskId('099-t4-r1-r2'), '099-t4');
  assert.equal(normalizeTaskId('1'), '1');
  assert.equal(normalizeTaskId('084-t1'), '084-t1');
  assert.equal(normalizeTaskId('r1'), 'r1');
  assert.equal(normalizeTaskId(''), '');

  const r = repo();
  try {
    const sha = commitFile(r.work, 'src/app.js', 'export const one = 11;\n', 'Change app');
    const fp = need(r, 'origin/main').list[0].fingerprint;
    const makeWithTask = (n, task) => {
      const session = join(r.dir, `suffix-${n}.jsonl`);
      writeFileSync(session, claudeRecord({
        fps: [{ fingerprint: fp, commit: sha }],
        model: 'gpt-6.1-sol',
        text: reply({ verdict: 'changes needed', task, rulings: [] }),
      }).replaceAll(TS, `2026-11-23T10:0${n}:00.000Z`));
      return cli(r.work, 'make', session);
    };
    const tasks = ['099-t4-r1', '099-t4-r2', '099-t4_R3', '099-t4.r4'];
    for (let i = 0; i < tasks.length; i++) {
      const res = makeWithTask(i + 1, tasks[i]);
      assert.equal(res.status, 0, res.stderr);
      if (i >= 2) assert.match(res.stdout, new RegExp(`Warning \\(REV-6\\): Task ${tasks[i].replace('.', '\\.')} is on review round ${i + 1}/4`));
      git(r.work, 'add', '-A');
      git(r.work, 'commit', '-q', '-m', `Round ${i + 1}`);
    }
    assert.deepEqual(countTaskReceipts({ baseRef: 'origin/main', task: '099-t4-r5', git: r.run, root: r.work }), { count: 4, hasRound: false });
    assert.deepEqual(countTaskReceipts({ baseRef: 'origin/main', task: '099-t4', git: r.run, root: r.work }), { count: 4, hasRound: false });
    const r5 = makeWithTask(5, '099-t4-r5');
    assert.equal(r5.status, 1);
    assert.match(r5.stderr, /STOP: Review round 5 for task 099-t4-r5 exceeds maxTaskReviewRounds \(4\)/);
  } finally { r.cleanup(); }
});

test('Opus #3 + Astra #1 + Opus #11: legacy receipts without slice/branch are recovered from merge commit subjects and skip git show on unrelated slices', () => {
  assert.equal(subjectSlice('Merge pull request #829 from Stephen-Garner/build/105-core-foundation-4'), 105);
  assert.equal(subjectSlice("Merge branch 'lead/084-fix'"), 84);
  assert.equal(subjectSlice('docs(105): add receipt'), 105);
  assert.equal(subjectSlice('Slice 099: cleanup'), 99);
  assert.equal(subjectSlice('Merge pull request #792 from Stephen-Garner/lead/kit-5-2-1-sync'), null);

  const r = repo();
  try {
    const legacyJson = (task, at, extra = {}) => `${JSON.stringify({ task, verdict: 'approve', model: 'gpt-6.2-astra', tool: 'codex', at, session: `/old/${task}-${at}.jsonl`, fingerprints: [], protectedTests: [], ...extra }, null, 2)}\n`;
    const mergePr = (branchName, mergeSubject, files) => {
      git(r.work, 'switch', '-q', 'main');
      git(r.work, 'switch', '-q', '-c', branchName);
      for (const [file, content, msg] of files) commitFile(r.work, file, content, msg);
      git(r.work, 'switch', '-q', 'main');
      git(r.work, 'merge', '-q', '--no-ff', '-m', mergeSubject, branchName);
    };

    // Two merged PRs for slice 105 with bare numeric tasks "1" and "3" and NO slice/branch field (UniLex shape).
    mergePr('tmp-105-core', 'Merge pull request #829 from Stephen-Garner/build/105-core-foundation-4', [
      [`${RECEIPT_DIR}1-0cb5369e.json`, legacyJson('1', '2026-11-24T10:01:00.000Z'), 'Receipt 1'],
      [`${RECEIPT_DIR}1-3b9895f1.json`, legacyJson('1', '2026-11-24T10:02:00.000Z'), 'Receipt 2'],
      [`${RECEIPT_DIR}1-612aba22.json`, legacyJson('1', '2026-11-24T10:03:00.000Z'), 'Receipt 3'],
      [`${RECEIPT_DIR}1-d3884119.json`, legacyJson('1', '2026-11-24T10:04:00.000Z'), 'Receipt 4'],
    ]);
    mergePr('tmp-105-server', 'Merge pull request #830 from Stephen-Garner/build/105-server-translate-4', [
      [`${RECEIPT_DIR}3-91858c4d.json`, legacyJson('3', '2026-11-24T11:01:00.000Z'), 'Receipt 5'],
      [`${RECEIPT_DIR}3-b9d8a596.json`, legacyJson('3', '2026-11-24T11:02:00.000Z'), 'Receipt 6'],
      [`${RECEIPT_DIR}3-f000b08d.json`, legacyJson('3', '2026-11-24T11:03:00.000Z'), 'Receipt 7'],
    ]);
    // Unrelated slice 108 merged PR: must NOT count for slice 105 and must NOT trigger git show.
    mergePr('tmp-108-picker', 'Merge pull request #825 from Stephen-Garner/build/108-app-language-picker-2', [
      [`${RECEIPT_DIR}1-362e7198.json`, legacyJson('1', '2026-11-24T09:01:00.000Z'), 'Receipt 108a'],
      [`${RECEIPT_DIR}1-362e7199.json`, legacyJson('1', '2026-11-24T09:02:00.000Z'), 'Receipt 108b'],
    ]);
    // Fallback: a merge commit without a slice in its subject, whose inner commit names docs(105).
    mergePr('tmp-misc', 'Merge pull request #831 from Stephen-Garner/misc-cleanup', [
      [`${RECEIPT_DIR}4-aaaa1111.json`, legacyJson('4', '2026-11-24T12:01:00.000Z'), 'docs(105): add review receipt'],
    ]);
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', '-c', 'build/105-next');

    const sliceMap = baseReceiptSlicesFromGit('origin/main', r.run);
    assert.equal(sliceMap.get(`${RECEIPT_DIR}1-0cb5369e.json`), 105);
    assert.equal(sliceMap.get(`${RECEIPT_DIR}1-362e7198.json`), 108);

    const shownPaths = [];
    const trackingGit = (args, input) => {
      if (args[0] === 'show' && args[1]?.includes(RECEIPT_DIR)) shownPaths.push(args[1]);
      return r.run(args, input);
    };
    const counted = countSliceReceipts({ baseRef: 'origin/main', slice: 105, git: trackingGit, root: r.work });
    assert.deepEqual(counted, { count: 8, hasRound: false });
    assert.equal(shownPaths.some((p) => p.includes('362e7198') || p.includes('362e7199')), false, 'unrelated slice 108 receipts skip git show');
  } finally { r.cleanup(); }
});

test('Astra #2 + Opus #5: tampered slice field is rejected by receiptMatches/checkReceipts and still counted for its true slice', () => {
  const core = buildReceipt(codexRecord(), '/tmp/reviewer.jsonl');
  assert.equal(receiptMatches(core, { ...core, slice: 84 }, 84), true);
  assert.equal(receiptMatches(core, { ...core, slice: 999 }, 84), false);
  assert.equal(receiptMatches(core, core, 84), true, 'legacy receipt without slice still matches');
  assert.equal(receiptMatches(core, { ...core, slice: 999 }, null), true);

  const r = repo();
  try {
    // Merge a receipt on build/105-core whose written.slice was tampered to 999.
    git(r.work, 'switch', '-q', 'main');
    git(r.work, 'switch', '-q', '-c', 'tmp-105-tamper');
    commitFile(r.work, `${RECEIPT_DIR}1-tampered.json`, `${JSON.stringify({ task: '1', slice: 999, verdict: 'approve', model: 'gpt-6.2-astra', tool: 'codex', at: '2026-11-24T10:01:00.000Z', session: '/old/1.jsonl', fingerprints: [], protectedTests: [] }, null, 2)}\n`, 'Tampered receipt');
    git(r.work, 'switch', '-q', 'main');
    git(r.work, 'merge', '-q', '--no-ff', '-m', 'Merge pull request #829 from Stephen-Garner/build/105-core-foundation-4', 'tmp-105-tamper');
    git(r.work, 'push', '-q', 'origin', 'main');

    git(r.work, 'switch', '-q', '-c', 'build/105-part-2');
    assert.deepEqual(countSliceReceipts({ baseRef: 'origin/main', slice: 105, git: r.run, root: r.work }), { count: 1, hasRound: false }, 'tampered slice on baseRef still counts for introducing slice 105');
    assert.deepEqual(countSliceReceipts({ baseRef: 'origin/main', slice: 999, git: r.run, root: r.work }), { count: 0, hasRound: false }, 'tampered slice cannot move receipt to slice 999');

    // On build/105-part-2, make a real approving receipt (slice: 105), verify checkReceipts passes,
    // then tamper slice -> 999 and verify checkReceipts rejects it.
    const sha = commitFile(r.work, 'src/app.js', 'export const one = 55;\n', 'Slice 105 code');
    const fp = need(r, 'origin/main').list[0].fingerprint;
    const session = join(r.dir, 's105.jsonl');
    writeFileSync(session, codexRecord({ fps: [{ fingerprint: fp, commit: sha }], model: 'gpt-6.1-sol', text: reply({ task: 't2', rulings: [] }) }));
    assert.equal(cli(r.work, 'make', session).status, 0);
    const file = readdirSync(join(r.work, RECEIPT_DIR)).find((f) => f.startsWith('t2-'));
    git(r.work, 'add', '-A');
    git(r.work, 'commit', '-q', '-m', 'Honest slice 105 receipt');
    assert.deepEqual(checkReceipts({ baseRef: 'origin/main', tip: 'HEAD', git: r.run, models: MODELS, isPaperwork: PAPER, protectedTests: GUARDED }).uncovered, []);

    const tampered = { ...JSON.parse(readFileSync(join(r.work, RECEIPT_DIR, file), 'utf8')), slice: 999 };
    commitFile(r.work, `${RECEIPT_DIR}${file}`, `${JSON.stringify(tampered, null, 2)}\n`, 'Tamper slice field');
    const bad = checkReceipts({ baseRef: 'origin/main', tip: 'HEAD', git: r.run, models: MODELS, isPaperwork: PAPER, protectedTests: GUARDED });
    assert.equal(bad.uncovered.length, 1, 'tampered slice field fails checkReceipts');
    assert.match(bad.notes.join('\n'), /does not match its session record; not counted/);
    assert.deepEqual(countSliceReceipts({ baseRef: 'origin/main', slice: 105, git: r.run, root: r.work }), { count: 2, hasRound: false }, 'tampered receipt on current branch still counts for slice 105');
  } finally { r.cleanup(); }
});

test('Astra #5: receiptPath hashes core receipt without slice so refreshing an old receipt keeps the exact filename', () => {
  const core = buildReceipt(codexRecord(), '/tmp/reviewer.jsonl');
  assert.equal(receiptPath({ ...core, slice: 84 }), receiptPath(core), 'additive slice field does not change filename');

  const r = repo();
  try {
    const sha = commitFile(r.work, 'src/app.js', 'export const one = 11;\n', 'Change app');
    const fp = need(r, 'origin/main').list[0].fingerprint;
    const session = join(r.dir, 'old-review.jsonl');
    writeFileSync(session, claudeRecord({ fps: [{ fingerprint: fp, commit: sha }], model: 'gpt-6.1-sol', text: reply({ task: '084-t1', rulings: [] }) }));
    const oldReceipt = buildReceipt(readFileSync(session, 'utf8'), session);
    const oldPath = receiptPath(oldReceipt);
    commitFile(r.work, oldPath, `${JSON.stringify(oldReceipt, null, 2)}\n`, 'Legacy receipt without slice');

    // Refreshing the same session on slice branch build/084-welcome reuses the exact filename without duplicating.
    const refreshed = cli(r.work, 'make', session);
    assert.equal(refreshed.status, 0, refreshed.stderr);
    assert.match(refreshed.stdout, new RegExp(`^Already there ${oldPath.replace('.', '\\.')}:`));
    assert.deepEqual(readdirSync(join(r.work, RECEIPT_DIR)), [oldPath.slice(RECEIPT_DIR.length)]);
  } finally { r.cleanup(); }
});

test('Opus #6: maxReviewRounds: 0 with unset maxTaskReviewRounds disables both caps and succeeds without a base branch', () => {
  const dir = mkdtempSync(join(tmpdir(), 'receipt-nobase-'));
  try {
    git(dir, 'init', '-q', '-b', 'feature/solo');
    for (const [k, v] of [['user.email', 'test@example.com'], ['user.name', 'Test'], ['commit.gpgsign', 'false']]) git(dir, 'config', k, v);
    commitFile(dir, 'scripts/kit.config.json', JSON.stringify({ maxReviewRounds: 0 }), 'Disable review cap');
    const session = join(dir, 'solo.jsonl');
    writeFileSync(session, claudeRecord({ model: 'gpt-6.1-sol', text: reply({ task: 'solo-1', rulings: [] }) }));

    const ok = cli(dir, 'make', session);
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(readdirSync(join(dir, RECEIPT_DIR)).length, 1);

    // If maxTaskReviewRounds is explicitly set alongside maxReviewRounds: 0, base branch is still required.
    writeFileSync(join(dir, 'scripts', 'kit.config.json'), JSON.stringify({ maxReviewRounds: 0, maxTaskReviewRounds: 4 }));
    const needsBase = cli(dir, 'make', session);
    assert.equal(needsBase.status, 1);
    assert.match(needsBase.stderr, /Cannot count review rounds: no base branch found/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- Kit 5.3.1: convergence grace round (REV-6) ----------

test('Kit 5.3.1 evaluateGraceRound: allows converging tail or post-approval check fix, refuses spirals, refused weakenings, and round 6', () => {
  assert.equal(DEFAULT_MAX_REVIEW_ROUNDS, 12);
  assert.equal(DEFAULT_GRACE_REVIEW_ROUND, true);

  const rec = (n, important, verdict = 'changes needed', protectedTests = []) => ({
    at: `2026-11-27T01:0${n}:00Z`,
    verdict,
    counts: important === null ? undefined : { important, nit: 0, preExisting: 0 },
    protectedTests,
  });

  // Converging tail (7 -> 3 -> 2 -> 1): allowed at taskRound 5.
  assert.equal(evaluateGraceRound([rec(1, 7), rec(2, 3), rec(3, 2), rec(4, 1)], { maxTaskRounds: 4, maxRounds: 12, taskRound: 5, effectiveRound: 5 }).allowed, true);
  // Converging tail holding at 1 (6 -> 2 -> 1 -> 1): allowed (down from round 1 and <= prevPrev).
  assert.equal(evaluateGraceRound([rec(1, 6), rec(2, 2), rec(3, 1), rec(4, 1)], { maxTaskRounds: 4, maxRounds: 12, taskRound: 5, effectiveRound: 5 }).allowed, true);
  // Post-approval mechanical check fix (R4 approve): allowed at taskRound 5.
  assert.equal(evaluateGraceRound([rec(1, 7), rec(2, 2), rec(3, 1), rec(4, 0, 'approve')], { maxTaskRounds: 4, maxRounds: 12, taskRound: 5, effectiveRound: 5 }).allowed, true);
  // Never repeatable: round 6 always refused even if converging.
  assert.equal(evaluateGraceRound([rec(1, 7), rec(2, 3), rec(3, 2), rec(4, 1), rec(5, 1)], { maxTaskRounds: 4, maxRounds: 12, taskRound: 6, effectiveRound: 6 }).allowed, false);
  // Never more than +1 past slice cap: round 14 refused.
  assert.equal(evaluateGraceRound([rec(1, 7), rec(2, 1)], { maxTaskRounds: 4, maxRounds: 12, taskRound: 3, effectiveRound: 14 }).allowed, false);
  // Flat spiral (2 -> 2 -> 2 -> 2): refused.
  assert.equal(evaluateGraceRound([rec(1, 2), rec(2, 2), rec(3, 2), rec(4, 2)], { maxTaskRounds: 4, maxRounds: 12, taskRound: 5, effectiveRound: 5 }).allowed, false);
  // Rising findings (1 -> 2 -> 3 -> 2): refused.
  assert.equal(evaluateGraceRound([rec(1, 1), rec(2, 2), rec(3, 3), rec(4, 2)], { maxTaskRounds: 4, maxRounds: 12, taskRound: 5, effectiveRound: 5 }).allowed, false);
  // Too many remaining important findings (6 -> 4 -> 3 -> 3): refused.
  assert.equal(evaluateGraceRound([rec(1, 6), rec(2, 4), rec(3, 3), rec(4, 3)], { maxTaskRounds: 4, maxRounds: 12, taskRound: 5, effectiveRound: 5 }).allowed, false);
  // Refused weakening (or legacy "weakened" spelling) on prior round: refused even with 0/1 important.
  assert.equal(evaluateGraceRound([rec(1, 5), rec(2, 1, 'changes needed', [{ file: 'a.test.js', ruling: 'refused' }])], { maxTaskRounds: 4, maxRounds: 12, taskRound: 5, effectiveRound: 5 }).allowed, false);
  assert.equal(evaluateGraceRound([rec(1, 5), rec(2, 0, 'approve', [{ file: 'a.test.js', ruling: 'weakened' }])], { maxTaskRounds: 4, maxRounds: 12, taskRound: 5, effectiveRound: 5 }).allowed, false);
  // Single prior round with > 0 important proves no convergence: refused (Astra #2).
  assert.equal(evaluateGraceRound([rec(1, 2)], { maxTaskRounds: 4, maxRounds: 12, taskRound: 2, effectiveRound: 13 }).allowed, false);
  // Second grace round in the same slice: refused (Astra #4).
  assert.equal(evaluateGraceRound([rec(1, 6), rec(2, 1)], { maxTaskRounds: 4, maxRounds: 12, taskRound: 5, effectiveRound: 10, priorGraceUsed: true }).allowed, false);
  // Missing COUNT lines: refused.
  assert.equal(evaluateGraceRound([rec(1, null), rec(2, null)], { maxTaskRounds: 4, maxRounds: 12, taskRound: 5, effectiveRound: 5 }).allowed, false);
});

test('Kit 5.3.1 receipt make: converging task earns 1 grace round (R5), hard-stops at R6, and respects base graceReviewRound: false', () => {
  const r = repo();
  try {
    const sha = commitFile(r.work, 'src/app.js', 'export const one = 11;\n', 'Change app');
    const fp = need(r, 'origin/main').list[0].fingerprint;
    const makeCounted = (n, { task = '084-grace', verdict = 'changes needed', important = 1 } = {}) => {
      const session = join(r.dir, `grace-${task}-${n}.jsonl`);
      const body = `VERDICT: ${verdict}\nREVIEWED: abc1234\nTASK: ${task}\nCOUNT: ${important} important, 0 nit, 0 pre-existing\n\nFINDINGS\nnone\n\nPROTECTED TESTS\nnone\n`;
      writeFileSync(session, claudeRecord({
        fps: [{ fingerprint: fp, commit: sha }],
        model: 'gpt-6.1-sol',
        text: body,
      }).replaceAll(TS, `2026-11-27T02:0${n}:00.000Z`));
      return { session, res: cli(r.work, 'make', session) };
    };

    const counts = [6, 3, 2, 1];
    for (let i = 0; i < 4; i++) {
      const { res } = makeCounted(i + 1, { important: counts[i] });
      assert.equal(res.status, 0, res.stderr);
      git(r.work, 'add', '-A');
      git(r.work, 'commit', '-q', '-m', `Converging round ${i + 1}`);
    }

    // Round 5 earns the grace round!
    const r5 = makeCounted(5, { verdict: 'changes needed', important: 1 });
    assert.equal(r5.res.status, 0, r5.res.stderr);
    assert.match(r5.res.stdout, /Grace round used \(REV-6\): converging tail \(6 -> 1 important\)/);
    git(r.work, 'add', '-A');
    git(r.work, 'commit', '-q', '-m', 'Grace round 5');

    // Round 6 MUST hard-STOP (grace is never repeatable).
    const r6 = makeCounted(6, { verdict: 'approve', important: 0 });
    assert.equal(r6.res.status, 1);
    assert.match(r6.res.stderr, /STOP: Review round 6 for task 084-grace exceeds maxTaskReviewRounds \(4\)/);

    // Base setting graceReviewRound: false cannot be overridden locally.
    git(r.work, 'switch', '-q', 'main');
    commitFile(r.work, 'scripts/kit.config.json', JSON.stringify({ graceReviewRound: false }), 'Disable grace on base');
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', '-c', 'build/084-nograce');
    const sha2 = commitFile(r.work, 'src/app.js', 'export const one = 12;\n', 'Change app 2');
    const fp2 = need(r, 'origin/main').list[0].fingerprint;
    const make2 = (n, important) => {
      const session = join(r.dir, `ng-${n}.jsonl`);
      const body = `VERDICT: changes needed\nREVIEWED: abc1234\nTASK: 084-ng\nCOUNT: ${important} important, 0 nit, 0 pre-existing\n\nFINDINGS\nnone\n\nPROTECTED TESTS\nnone\n`;
      writeFileSync(session, claudeRecord({ fps: [{ fingerprint: fp2, commit: sha2 }], model: 'gpt-6.1-sol', text: body }).replaceAll(TS, `2026-11-27T03:0${n}:00.000Z`));
      return cli(r.work, 'make', session);
    };
    for (let i = 0; i < 4; i++) {
      assert.equal(make2(i + 1, counts[i]).status, 0);
      git(r.work, 'add', '-A');
      git(r.work, 'commit', '-q', '-m', `NG round ${i + 1}`);
    }
    writeFileSync(join(r.work, 'scripts', 'kit.config.json'), JSON.stringify({ graceReviewRound: true }));
    const blocked = make2(5, 0);
    assert.equal(blocked.status, 1, 'base graceReviewRound: false cannot be overridden locally');
    assert.match(blocked.stderr, /STOP: Review round 5 for task 084-ng exceeds maxTaskReviewRounds \(4\)/);
  } finally { r.cleanup(); }
});

// ---------- Kit 5.5.5: one round count for make and the merge script ----------

test('Kit 5.5.5 R4.1: on a branch with no slice number, make counts bare task "1" per slice and never pools slices', () => {
  const r = repo();
  try {
    git(r.work, 'switch', '-q', '-c', 'lead/multi-fix', 'main');
    const sha = commitFile(r.work, 'src/app.js', 'export const one = 41;\n', 'Fix two slices');
    const fp = need(r, 'origin/main').list[0].fingerprint;
    const round = (slice, n) => ({ task: '1', slice, verdict: 'changes needed', model: 'gpt-6.1-sol', tool: 'codex', at: `2026-12-04T10:0${n}:00.000Z`, session: `/old/${n}.jsonl`, fingerprints: [], protectedTests: [] });
    for (const [slice, n] of [[5, 1], [5, 2], [5, 3], [6, 4]]) {
      commitFile(r.work, `${RECEIPT_DIR}s${slice}-1-r${n}.json`, `${JSON.stringify(round(slice, n), null, 2)}\n`, `Receipt ${n}`);
    }

    // make on the command line: a bare task "1" with no slice is its own task, so it is not round 5 of anything.
    const session = join(r.dir, 'bare.jsonl');
    writeFileSync(session, claudeRecord({
      fps: [{ fingerprint: fp, commit: sha }],
      model: 'gpt-6.1-sol',
      text: reply({ verdict: 'changes needed', task: '1', rulings: [] }),
    }).replaceAll(TS, '2026-12-04T10:06:00.000Z'));
    const made = cli(r.work, 'make', session);
    assert.equal(made.status, 0, made.stderr);
    assert.doesNotMatch(made.stderr, /STOP/);

    // The shared count, called as make calls it, for a second slice 6 round of task "1", the latest
    // round. The branch holds 6 rounds now (the unsliced one above is in the working tree), but
    // slice 6 holds only 2.
    const second6 = round(6, 7);
    const counted = checkReviewRoundCaps({ baseRef: 'origin/main', git: r.run, root: r.work, candidate: { path: receiptPath(second6), receipt: second6 } });
    assert.deepEqual(
      [counted.ok, counted.slice, counted.taskRound, counted.candidateTaskRound, counted.sliceRound, counted.branchRound],
      [true, 6, 2, 2, 2, 6],
      'slice 6 task "1" is on its own round 2, not a round pooled with slice 5',
    );
    assert.equal(counted.countsSummary, 'slice total 2/12, branch 6, task 2/4');
  } finally { r.cleanup(); }
});

// Runs the shared count as make does (candidate, working tree), then commits that receipt and runs
// it as the merge script does (committed HEAD only, no candidate), from the same receipts.
function capsBothWays({ branch, base = [], onBranch = [], candidate, caps }) {
  const r = repo();
  try {
    git(r.work, 'switch', '-q', 'main');
    for (const [file, body] of base) commitFile(r.work, `${RECEIPT_DIR}${file}`, `${JSON.stringify(body, null, 2)}\n`, `Base ${file}`);
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', '-c', branch, 'main');
    for (const [file, body] of onBranch) commitFile(r.work, `${RECEIPT_DIR}${file}`, `${JSON.stringify(body, null, 2)}\n`, `Branch ${file}`);
    const shared = { baseRef: 'origin/main', git: r.run, branchSlice: branchSlice(branch), ...caps };
    const path = `${RECEIPT_DIR}${candidate[0]}`;
    const made = checkReviewRoundCaps({ ...shared, root: r.work, candidate: { path, receipt: candidate[1] } });
    commitFile(r.work, path, `${JSON.stringify(candidate[1], null, 2)}\n`, 'Candidate');
    const merged = checkReviewRoundCaps({ ...shared, includeWorkingTree: false });
    return { made, merged };
  } finally { r.cleanup(); }
}

test('Kit 5.5.5 R1: make and the merge script pick the same grace round, key rounds by slice, and both report counts', () => {
  const rc = (task, slice, minute, verdict = 'approve', important = 0, model = 'gpt-6.1-sol') => ({
    task, slice, verdict, model, tool: 'codex', at: `2026-12-04T10:0${minute}:00.000Z`, session: `/old/${slice}-${task}-${minute}.jsonl`,
    fingerprints: [], protectedTests: [], counts: { important, nit: 0, preExisting: 0 },
  });

  // R1.1a: the extra round is the latest one in time. A base approval at 10:03 is later than this
  // branch's 10:02 approval, so 10:02 cannot spend the grace round in either caller.
  const late = capsBothWays({
    branch: 'build/105-late',
    base: [['105-a1.json', rc('105-t', 105, 1)], ['105-a3.json', rc('105-t', 105, 3)]],
    candidate: ['105-a2.json', rc('105-t', 105, 2)],
    caps: { maxRounds: 10, maxTaskRounds: 2 },
  });
  const lateViolation = { kind: 'task', count: 3, max: 2, slice: 105, task: '105-t' };
  assert.deepEqual([late.made.ok, late.made.usedGrace, late.made.violation], [false, null, lateViolation]);
  assert.deepEqual([late.merged.ok, late.merged.usedGrace, late.merged.violation], [false, null, lateViolation]);

  // R1.1b: on a branch with no slice number, slice 5's task 1 already spent its grace round, so
  // slice 6 cannot spend another one to pass the branch cap (5 of 4) in either caller.
  const twice = capsBothWays({
    branch: 'lead/multi-fix',
    onBranch: [
      ['s5-1.json', rc('1', 5, 1, 'changes needed', 1)],
      ['s5-2.json', rc('1', 5, 2)],
      ['s5-3.json', rc('1', 5, 3)],
      ['s6-4.json', rc('1', 6, 4)],
    ],
    candidate: ['s6-5.json', rc('1', 6, 5)],
    caps: { maxRounds: 4, maxTaskRounds: 2 },
  });
  const branchViolation = { kind: 'rounds', count: 5, max: 4, slice: null };
  assert.deepEqual([twice.made.ok, twice.made.branchRound, twice.made.usedGrace, twice.made.violation], [false, 5, null, branchViolation]);
  assert.deepEqual([twice.merged.ok, twice.merged.branchRound, twice.merged.usedGrace, twice.merged.violation], [false, 5, null, branchViolation]);

  // R1.2: slice 6's second review shares its at and model with slice 5's review. It is a new round
  // of slice 6's task 1, not a copy of slice 5's: 3 branch rounds, task round 2 of 1, no grace.
  // The two rounds tie in time, so both callers report slice 6's task (the larger round key) as
  // the latest, and the violation counts it too.
  const same = capsBothWays({
    branch: 'lead/multi-fix',
    onBranch: [['s5-5.json', rc('1', 5, 5, 'changes needed', 1, 'gpt-6.2-astra')], ['s6-1.json', rc('1', 6, 1, 'changes needed', 1)]],
    candidate: ['s6-5.json', rc('1', 6, 5, 'changes needed', 1, 'gpt-6.2-astra')],
    caps: { maxRounds: 10, maxTaskRounds: 1, graceAllowed: false },
  });
  const taskViolation = { kind: 'task', count: 2, max: 1, slice: 6, task: '1' };
  assert.deepEqual(
    [same.made.ok, same.made.alreadyCounted, same.made.branchRound, same.made.taskRound, same.made.violation],
    [false, false, 3, 2, taskViolation],
  );
  assert.deepEqual([same.merged.ok, same.merged.alreadyCounted, same.merged.branchRound, same.merged.taskRound, same.merged.violation], [false, false, 3, 2, taskViolation]);

  // R1.3: two approvals in time order with a 1-round task limit. Both callers allow round 2 as the
  // grace round and report the same counts and the same grace reason.
  const fix = capsBothWays({
    branch: 'build/105-fix',
    onBranch: [['105-f1.json', rc('105-f', 105, 1)]],
    candidate: ['105-f2.json', rc('105-f', 105, 2)],
    caps: { maxRounds: 10, maxTaskRounds: 1 },
  });
  const pick = (x) => [x.ok, x.slice, x.branchRound, x.sliceRound, x.effectiveRound, x.taskRound, x.countsSummary, x.usedGrace, x.violation];
  assert.deepEqual(pick(fix.made), [true, 105, 2, 2, 2, 2, 'slice total 2/10, branch 2, task 2/1', 'prior round approved with 0 important (post-approval check fix)', null]);
  assert.deepEqual(pick(fix.merged), pick(fix.made));
});

test('Kit 5.5.5 R2.1: a tie in review time is broken by round key, so make and the merge script agree whatever order the receipts are read in', () => {
  const rc = (task, minute, verdict = 'approve', important = 0, model = 'gpt-6.1-sol') => ({
    task, slice: 105, verdict, model, tool: 'codex', at: `2026-12-04T10:0${minute}:00.000Z`, session: `/old/${task}-${minute}-${model}.jsonl`,
    fingerprints: [], protectedTests: [], counts: { important, nit: 0, preExisting: 0 },
  });
  const pick = (x) => [x.ok, x.slice, x.branchRound, x.sliceRound, x.effectiveRound, x.taskRound, x.countsSummary, x.usedGrace, x.violation];

  // Task A has approvals at 10:01 and 10:02; task B's first approval has the same 10:02 time.
  // The slice cap is 2, so this is round 3. The file names flip which receipt is read first.
  const tie = (names) => capsBothWays({
    branch: 'build/105-tie',
    onBranch: [[names.b1, rc('105-a', 1)], [names.b2, rc('105-a', 2)]],
    candidate: [names.a, rc('105-b', 2)],
    caps: { maxRounds: 2 },
  });
  // Task B's round has the larger round key, so it is the latest (the order sliceRounds numbers
  // rounds in); it has no prior round, so no grace.
  // Only the violation's kind, count, and cap are compared: make names no slice when the slice and
  // branch counts are equal, while the merge script names the slice it checked first.
  const tiePick = (x) => [...pick(x).slice(0, -1), x.violation && [x.violation.kind, x.violation.count, x.violation.max]];
  const tieWant = [false, 105, 3, 3, 3, 1, 'slice total 3/2, branch 3, task 1/4', null, ['rounds', 3, 2]];
  for (const names of [{ b1: 'b1.json', b2: 'b2.json', a: 'a.json' }, { b1: 'x1.json', b2: 'x2.json', a: 'z.json' }]) {
    const { made, merged } = tie(names);
    assert.deepEqual(tiePick(made), tieWant, `make, files ${JSON.stringify(names)}`);
    assert.deepEqual(tiePick(merged), tieWant, `merge, files ${JSON.stringify(names)}`);
  }

  // Two earlier rounds of one task share a time. The later one by round key (model gpt-6.2-astra,
  // 3 important) is the prior round grace judges, whichever file is read first.
  const prior = (names) => capsBothWays({
    branch: 'build/105-prior',
    onBranch: [[names.sol, rc('105-t', 1)], [names.astra, rc('105-t', 1, 'changes needed', 3, 'gpt-6.2-astra')]],
    candidate: ['t3.json', rc('105-t', 2)],
    caps: { maxRounds: 10, maxTaskRounds: 2 },
  });
  const priorViolation = { kind: 'task', count: 3, max: 2, slice: 105, task: '105-t' };
  const priorWant = [false, 105, 3, 3, 3, 3, 'slice total 3/10, branch 3, task 3/2', null, priorViolation];
  for (const names of [{ sol: 't1.json', astra: 't2.json' }, { sol: 't2.json', astra: 't1.json' }]) {
    const { made, merged } = prior(names);
    assert.deepEqual(pick(made), priorWant, `make, files ${JSON.stringify(names)}`);
    assert.deepEqual(pick(merged), priorWant, `merge, files ${JSON.stringify(names)}`);
  }
});

test('Kit 5.5.5 R3.1: when make\'s new task loses a time tie, make and the merge script report the same task counts', () => {
  const rc = (task, minute) => ({
    task, slice: 105, verdict: 'approve', model: 'gpt-6.1-sol', tool: 'codex', at: `2026-12-04T10:0${minute}:00.000Z`, session: `/old/${task}-${minute}.jsonl`,
    fingerprints: [], protectedTests: [], counts: { important: 0, nit: 0, preExisting: 0 },
  });
  // Task B has approvals at 10:01 and 10:02. Task A's first approval is also at 10:02, and its round
  // key sorts before B's, so B's 10:02 round is the latest. The slice cap is 2, so this is round 3.
  const { made, merged } = capsBothWays({
    branch: 'build/105-tie-last',
    onBranch: [['a1.json', rc('105-b', 1)], ['a2.json', rc('105-b', 2)]],
    candidate: ['b1.json', rc('105-a', 2)],
    caps: { maxRounds: 2 },
  });
  const pick = (x) => [x.ok, x.taskRound, x.sliceRound, x.branchRound, x.effectiveRound, x.countsSummary, x.usedGrace];
  // B's 10:02 approval follows B's 10:01 approval with 0 important, so both grant round 3 as grace,
  // and both report task B's 2 rounds.
  assert.deepEqual(pick(made), [true, 2, 3, 3, 3, 'slice total 3/2, branch 3, task 2/4', 'prior round approved with 0 important (post-approval check fix)']);
  assert.deepEqual(pick(merged), pick(made));
  // make still judges its own task's cap: task A is on its own round 1.
  assert.deepEqual([made.candidateTaskRound, merged.candidateTaskRound], [1, null]);
  // make prints its own round's counts (task A), while the shared countsSummary stays task B's.
  assert.deepEqual([made.candidateCountsSummary, made.candidateEffectiveRound], ['slice total 3/2, branch 3, task 1/4', 3]);
  assert.deepEqual([merged.candidateCountsSummary, merged.candidateEffectiveRound], [null, null]);
});

// ---------- Recheck links (slice 005) ----------

const S1 = '1'.repeat(40);
const S2 = '2'.repeat(40);
const S3 = '3'.repeat(40);
const S64 = 'c'.repeat(64);
const F1 = 'f'.repeat(40);
const F2 = 'e'.repeat(40);
const at = (h) => `2026-12-01T${h}:00:00.000Z`;
const rec = (path, task, when, fingerprints = []) => ({ path, receipt: { task, at: when, fingerprints } });
// A Claude record with several tool calls in order, then the verdict, then more calls after it.
function claudeCalls(calls, text = reply(), after = []) {
  const rows = [];
  const add = ({ command = RUN, output }, i) => rows.push(
    { type: 'assistant', timestamp: TS, message: { id: `a${i}`, model: 'gpt-6.1-sol', content: [{ type: 'tool_use', id: `t${i}`, name: 'Bash', input: { command } }] } },
    { type: 'user', timestamp: TS, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: `t${i}`, content: output }] } },
  );
  calls.forEach(add);
  rows.push({ type: 'assistant', timestamp: TS, message: { id: 'v', model: 'gpt-6.1-sol', content: [{ type: 'text', text }] } });
  after.forEach((c, i) => add(c, i + 100));
  return jsonl(rows);
}

test('recheckLinks picks the latest receipt for each task', () => {
  const needed = [{ sha: S1, fingerprint: F1 }];
  const links = recheckLinks([
    rec('docs/receipts/005-recheck-link-r2-bbbbbbbb.json', '005-recheck-link-r2', at('11')),
    rec('docs/receipts/005-recheck-link-aaaaaaaa.json', '005-recheck-link', at('10')),
    rec('docs/receipts/006-other-dddddddd.json', '006-other', at('09')),
    rec('docs/receipts/006-other-cccccccc.json', '006-other', null),
    rec('docs/receipts/007-tie-bbbbbbbb.json', '007-tie', at('08')),
    rec('docs/receipts/007-tie-aaaaaaaa.json', '007-tie', at('08')),
    rec('docs/receipts/008-untimed-aaaaaaaa.json', '008-untimed', null),
    rec('docs/receipts/008-untimed-bbbbbbbb.json', '008-untimed', undefined),
  ], needed);
  assert.deepEqual(links, [
    { task: '005-recheck-link', receipt: 'docs/receipts/005-recheck-link-r2-bbbbbbbb.json', uncovered: [S1] },
    { task: '006-other', receipt: 'docs/receipts/006-other-dddddddd.json', uncovered: [S1] },
    { task: '007-tie', receipt: 'docs/receipts/007-tie-bbbbbbbb.json', uncovered: [S1] },
    { task: '008-untimed', receipt: 'docs/receipts/008-untimed-bbbbbbbb.json', uncovered: [S1] },
  ]);
  assert.deepEqual(recheckLinks([], needed), [], 'round 1: no earlier receipt, no link');
});

test('recheckLinks lists only uncovered commits', () => {
  const receipts = [rec('docs/receipts/005-aaaaaaaa.json', '005', at('10'), [{ fingerprint: F1, commit: S1 }])];
  const needed = [{ sha: S1, fingerprint: F1 }, { sha: S2, fingerprint: F2 }, { sha: S3, fingerprint: '' }];
  const some = recheckLinks(receipts, needed);
  assert.deepEqual(some, [{ task: '005', receipt: 'docs/receipts/005-aaaaaaaa.json', uncovered: [S2, S3] }]);
  assert.match(formatFingerprints([], undefined, { rechecks: some }), new RegExp(`^kit-recheck 005 docs/receipts/005-aaaaaaaa\\.json ${S2},${S3}$`, 'm'));
  const all = recheckLinks(receipts, needed.slice(0, 1));
  assert.deepEqual(all, [{ task: '005', receipt: 'docs/receipts/005-aaaaaaaa.json', uncovered: [] }]);
  assert.match(formatFingerprints([], undefined, { rechecks: all }), /^kit-recheck 005 docs\/receipts\/005-aaaaaaaa\.json none$/m);
  assert.doesNotMatch(formatFingerprints([], undefined, {}), /recheck/, 'no links, no line');
});

test('parseSession saves only its task link', () => {
  const output = `${fpOutput([{ fingerprint: FP, commit: SHA }])}\n${RECHECK_HEAD}\nkit-recheck 084 docs/receipts/084-aaaaaaaa.json ${S1},${S64}\nkit-recheck 085 docs/receipts/085-bbbbbbbb.json none\n`;
  const want084 = { receipt: 'docs/receipts/084-aaaaaaaa.json', uncovered: [S1, S64] };
  const want085 = { receipt: 'docs/receipts/085-bbbbbbbb.json', uncovered: [] };
  // Plain text, JSON-escaped text inside a Claude content list, and Codex's JSON-wrapped output.
  const records = [
    (text) => claudeRecord({ output, text }),
    (text) => claudeRecord({ output: [{ type: 'text', text: output }], text }),
    (text) => codexRecord({ output, text }),
  ];
  for (const make of records) {
    assert.deepEqual(parseSession(make(reply({ task: '084-r2' }))).recheck, want084);
    assert.deepEqual(parseSession(make(reply({ task: '085' }))).recheck, want085);
    assert.equal('recheck' in parseSession(make(reply({ task: '086' }))), false, 'no link for this task: no field');
  }
  const short = `Base origin/main, tip build/084-welcome.\n${fpOutput([])}\n${RECHECK_HEAD}\nkit-recheck 084 docs/receipts/084-aaaaaaaa.json ${'d'.repeat(39)}\n`;
  assert.equal('recheck' in parseSession(claudeRecord({ output: short })), false, 'a 39 character id is not a commit');
  const long = `Base origin/main, tip build/084-welcome.\n${fpOutput([])}\n${RECHECK_HEAD}\nkit-recheck 084 docs/receipts/084-aaaaaaaa.json ${'d'.repeat(65)}\n`;
  assert.equal('recheck' in parseSession(claudeRecord({ output: long })), false, 'a 65 character id is not a commit');
});

test('typed links are ignored', () => {
  const link = `kit-recheck 084 docs/receipts/084-aaaaaaaa.json ${S1}`;
  const plainOut = fpOutput([{ fingerprint: FP, commit: SHA }]);
  assert.equal('recheck' in parseSession(claudeRecord({ text: `${reply()}\n${link}\n` })), false, 'in the reviewer\'s reply');
  assert.equal('recheck' in parseSession(claudeCalls([{ output: plainOut }, { command: 'cat notes.txt', output: link }])), false, 'in another command\'s output');
  const subject = formatFingerprints([{ sha: SHA, kind: 'commit', subject: link, fingerprint: FP, protected: [] }]);
  assert.doesNotMatch(subject, /kit-recheck/);
  assert.equal('recheck' in parseSession(claudeRecord({ output: subject })), false, 'in a commit subject');
  // An older formatter printed subjects as they were: a rebuilt old receipt still gets no link.
  const old = `${plainOut}\nkit-fingerprint ${FP} ${SHA} commit  docs: describe ${link}`;
  assert.equal('recheck' in parseSession(claudeRecord({ output: old })), false, 'in an old output\'s commit subject');
});

test('the newest output before the verdict wins', () => {
  const plainOut = fpOutput([{ fingerprint: FP, commit: SHA }]);
  const linkA = `${plainOut}\n${RECHECK_HEAD}\nkit-recheck 084 docs/receipts/084-aaaaaaaa.json ${S1}`;
  const linkB = `${plainOut}\n${RECHECK_HEAD}\nkit-recheck 084 docs/receipts/084-bbbbbbbb.json none`;
  assert.equal('recheck' in parseSession(claudeCalls([{ output: linkA }, { output: plainOut }])), false, 'the newest output has no link');
  assert.deepEqual(parseSession(claudeCalls([{ output: plainOut }, { output: linkA }])).recheck, { receipt: 'docs/receipts/084-aaaaaaaa.json', uncovered: [S1] });
  assert.equal('recheck' in parseSession(claudeCalls([{ output: plainOut }], reply(), [{ output: linkA }])), false, 'output after the verdict adds nothing');
  assert.deepEqual(parseSession(claudeCalls([{ output: linkA }], reply(), [{ output: linkB }])).recheck.receipt, 'docs/receipts/084-aaaaaaaa.json', 'output after the verdict changes nothing');
});

test('round 2 records only the fix', () => {
  const r = repo();
  try {
    commitFile(r.work, 'src/app.js', 'export const one = 11;\n', 'Change app');
    const first = cli(r.work, 'fingerprints');
    assert.equal(first.status, 0, first.stderr);
    assert.doesNotMatch(first.stdout, /kit-recheck/, 'round 1 has no link');
    const s1 = join(r.dir, 'round1.jsonl');
    writeFileSync(s1, codexRecord({ output: first.stdout, text: reply({ verdict: 'changes needed', rulings: [] }) }));
    assert.equal(cli(r.work, 'make', s1).status, 0);
    const [round1] = readdirSync(join(r.work, RECEIPT_DIR));
    assert.equal('recheck' in JSON.parse(readFileSync(join(r.work, RECEIPT_DIR, round1), 'utf8')), false);
    git(r.work, 'add', '-A');
    git(r.work, 'commit', '-q', '-m', 'Receipt round 1');
    const fix = commitFile(r.work, 'src/other.js', 'export const two = 22;\n', 'Fix');
    // A receipt that is not committed is not a link, even when it is newer.
    writeFileSync(join(r.work, RECEIPT_DIR, '084-zzzzzzzz.json'), JSON.stringify({ task: '084', at: at('23'), fingerprints: [] }));
    const second = cli(r.work, 'fingerprints');
    assert.equal(second.status, 0, second.stderr);
    assert.deepEqual(second.stdout.match(/^kit-recheck .*$/gm), [`kit-recheck 084 ${RECEIPT_DIR}${round1} ${fix}`]);
    rmSync(join(r.work, RECEIPT_DIR, '084-zzzzzzzz.json'));
    const s2 = join(r.dir, 'round2.jsonl');
    writeFileSync(s2, codexRecord({ output: second.stdout, text: reply({ task: '084-r2', rulings: [] }) }).replaceAll(TS, at('12')));
    assert.equal(cli(r.work, 'make', s2).status, 0);
    const round2 = readdirSync(join(r.work, RECEIPT_DIR)).find((f) => f !== round1);
    const saved = readFileSync(join(r.work, RECEIPT_DIR, round2), 'utf8');
    assert.deepEqual(JSON.parse(saved).recheck, { receipt: `${RECEIPT_DIR}${round1}`, uncovered: [fix] });
    const again = cli(r.work, 'make', s2);
    assert.equal(again.status, 0, again.stderr);
    assert.deepEqual(readdirSync(join(r.work, RECEIPT_DIR)).sort(), [round1, round2].sort());
    assert.equal(readFileSync(join(r.work, RECEIPT_DIR, round2), 'utf8'), saved, 'a second make leaves the same contents');
  } finally { r.cleanup(); }
});

test('old and missing links still work', () => {
  // A receipt from before the field matches its rebuilt record.
  const before = buildReceipt(codexRecord(), '/tmp/reviewer.jsonl');
  assert.deepEqual(Object.keys(before), OLD_KEYS);
  assert.equal(receiptMatches(buildReceipt(codexRecord(), '/tmp/reviewer.jsonl'), JSON.parse(JSON.stringify(before))), true);
  const r = repo();
  try {
    commitFile(r.work, 'src/app.js', 'export const one = 11;\n', 'Change app');
    const s1 = join(r.dir, 'round1.jsonl');
    writeFileSync(s1, codexRecord({ output: cli(r.work, 'fingerprints').stdout, text: reply({ verdict: 'changes needed', rulings: [] }) }));
    assert.equal(cli(r.work, 'make', s1).status, 0);
    git(r.work, 'add', '-A');
    git(r.work, 'commit', '-q', '-m', 'Receipt round 1');
    commitFile(r.work, 'src/other.js', 'export const two = 22;\n', 'Fix');
    // A round 2 record with no link can still be made.
    const s2 = join(r.dir, 'round2-nolink.jsonl');
    writeFileSync(s2, codexRecord({ output: formatFingerprints(need(r, 'origin/main').list), text: reply({ rulings: [] }) }).replaceAll(TS, at('12')));
    const made = cli(r.work, 'make', s2);
    assert.equal(made.status, 0, made.stderr);
    rmSync(join(r.work, RECEIPT_DIR), { recursive: true });
    git(r.work, 'checkout', '-q', '--', RECEIPT_DIR);
    // A new receipt with a link passes the full receipt check.
    const shown = cli(r.work, 'fingerprints');
    assert.match(shown.stdout, /^kit-recheck 084 /m);
    const s3 = join(r.dir, 'round2.jsonl');
    writeFileSync(s3, codexRecord({ output: shown.stdout, text: reply({ rulings: [] }) }).replaceAll(TS, at('13')));
    const receipt = buildReceipt(readFileSync(s3, 'utf8'), s3);
    assert.ok(receipt.recheck);
    commitFile(r.work, receiptPath(receipt), `${JSON.stringify(receipt, null, 2)}\n`, 'Receipt round 2');
    const out = checkReceipts({ baseRef: 'origin/main', tip: 'HEAD', git: r.run, models: MODELS, isPaperwork: PAPER, protectedTests: GUARDED });
    assert.deepEqual([out.uncovered, out.covered, out.notes], [[], 2, []]);
    // A receipt on the branch that is not valid JSON: a note, no links, and the command still works.
    commitFile(r.work, `${RECEIPT_DIR}084-broken00.json`, '{ not json', 'Broken receipt');
    const broken = cli(r.work, 'fingerprints');
    assert.equal(broken.status, 0, broken.stderr);
    assert.doesNotMatch(broken.stdout, /kit-recheck/);
    assert.match(broken.stdout, /^kit-fingerprint /m);
    assert.match(broken.stderr, /Note: .*084-broken00\.json is not valid JSON/);
  } finally { r.cleanup(); }
});

// ---------- Session records Codex archived ----------

// A Codex record under .codex/sessions/YYYY/MM/DD; move() archives it the way Codex does.
function archivable(dir, text) {
  const day = join(dir, '.codex', 'sessions', '2026', '12', '03');
  mkdirSync(day, { recursive: true });
  mkdirSync(join(dir, '.codex', 'archived_sessions'), { recursive: true });
  const session = join(day, 'rollout-abc.jsonl');
  const archived = join(dir, '.codex', 'archived_sessions', 'rollout-abc.jsonl');
  writeFileSync(session, text);
  return { session, archived, move: () => renameSync(session, archived) };
}

test('archivedSessionPath: a dated Codex session path maps to archived_sessions; any other path is null', () => {
  assert.equal(archivedSessionPath('/Users/x/.codex/sessions/2026/12/03/rollout-abc.jsonl'), '/Users/x/.codex/archived_sessions/rollout-abc.jsonl');
  for (const p of ['/tmp/reviewer.jsonl', '/Users/x/.codex/sessions/2026/1/03/r.jsonl', '/Users/x/.codex/sessions/2026/12/03/sub/r.jsonl', '/Users/x/.codex/sessions/2026/12/03/..jsonl', '/Users/x/.codex/sessions/2026/12/03/r.json', 'C:\\x\\.codex\\sessions\\2026\\12\\03\\r.jsonl', null, 42]) {
    assert.equal(archivedSessionPath(p), null, String(p));
  }
});

test('readSessionFile: the written path first, the archived copy only on ENOENT, never through a symlink on disk', () => {
  const dir = mkdtempSync(join(tmpdir(), 'receipt-archive-'));
  try {
    const s = archivable(dir, 'one\n');
    assert.deepEqual(readSessionFile(s.session), { text: 'one\n', path: s.session });
    s.move();
    assert.deepEqual(readSessionFile(s.session), { text: 'one\n', path: s.archived });
    renameSync(s.archived, join(dir, 'elsewhere.jsonl'));
    symlinkSync(join(dir, 'elsewhere.jsonl'), s.archived);
    assert.throws(() => readSessionFile(s.session), /not a plain file/);
    rmSync(s.archived);
    assert.throws(() => readSessionFile(s.session), (e) => e.code === 'ENOENT' && e.path === s.session);
    const gone = Object.assign(new Error('gone'), { code: 'ENOENT' });
    const reader = (files, miss = gone) => (p) => { if (Object.hasOwn(files, p)) return files[p]; throw miss; };
    assert.deepEqual(readSessionFile(s.session, reader({ [s.archived]: 'two' })), { text: 'two', path: s.archived });
    assert.throws(() => readSessionFile(s.session, reader({ [s.archived]: 'two' }, new Error('denied'))), /denied/);
    assert.throws(() => readSessionFile('/tmp/reviewer.jsonl', reader({ [s.archived]: 'two' })), /gone/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('archivedSessionPath: a path with a .. segment anywhere is null', () => {
  assert.equal(archivedSessionPath('/tmp/x/../y/sessions/2026/12/03/review.jsonl'), null);
});

test('readSessionFile and verifyReceiptRecord: a symlink at the written path is never followed, and the archived copy is not tried instead', () => {
  const dir = mkdtempSync(join(tmpdir(), 'receipt-direct-link-'));
  try {
    const text = codexRecord();
    const s = archivable(dir, text);
    const atSession = buildReceipt(text, s.session);
    assert.equal(verifyReceiptRecord(atSession), true);
    // The written path is a symlink to a real record; a plain archived copy sits where the fallback would look.
    renameSync(s.session, join(dir, 'elsewhere.jsonl'));
    symlinkSync(join(dir, 'elsewhere.jsonl'), s.session);
    writeFileSync(s.archived, text);
    assert.throws(() => readSessionFile(s.session), /not a plain file/);
    assert.equal(verifyReceiptRecord(atSession), false);
    // A receipt that names the archived path directly, as make writes it.
    const atArchived = buildReceipt(text, s.archived);
    assert.equal(verifyReceiptRecord(atArchived), true);
    rmSync(s.archived);
    symlinkSync(join(dir, 'elsewhere.jsonl'), s.archived);
    assert.throws(() => readSessionFile(s.archived), /not a plain file/);
    assert.equal(verifyReceiptRecord(atArchived), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a Codex record moved to archived_sessions still counts in approvals, checkWeakenings, and verifyReceiptRecord; tampered or missing it does not', () => {
  const r = repo();
  try {
    commitFile(r.work, 'src/app.js', 'export const one = 11;\n', 'Change app');
    const s = archivable(r.dir, codexRecord({ output: formatFingerprints(need(r, 'origin/main').list, [W1]), text: reply({ rulings: ['- src/price.spec.ts: allowed'] }) }));
    const receipt = buildReceipt(readFileSync(s.session, 'utf8'), s.session);
    commitFile(r.work, receiptPath(receipt), `${JSON.stringify(receipt, null, 2)}\n`, 'Receipt');
    s.move();
    const gates = () => [
      approvals({ baseRef: 'origin/main', git: r.run, models: MODELS, isPaperwork: PAPER, protectedTests: GUARDED }).usable.length,
      checkWeakenings({ items: [W1], git: r.run, models: MODELS }).rulings[0].ruling,
      verifyReceiptRecord(receipt),
    ];
    assert.deepEqual(gates(), [1, 'allowed', true]);
    writeFileSync(s.archived, readFileSync(s.archived, 'utf8').replace('VERDICT: approve', 'VERDICT: changes needed'));
    assert.deepEqual(gates(), [0, null, false]);
    rmSync(s.archived);
    assert.deepEqual(gates(), [0, null, false]);
  } finally { r.cleanup(); }
});

test('command line: make given a Codex path that was archived reads the archived copy and writes that path into the receipt', () => {
  const r = repo();
  try {
    commitFile(r.work, 'src/app.js', 'export const one = 11;\n', 'Change app');
    const s = archivable(r.dir, codexRecord({ output: cli(r.work, 'fingerprints').stdout, text: reply({ rulings: [] }) }));
    s.move();
    const made = cli(r.work, 'make', s.session);
    assert.equal(made.status, 0, made.stderr);
    const [file] = readdirSync(join(r.work, RECEIPT_DIR));
    assert.equal(JSON.parse(readFileSync(join(r.work, RECEIPT_DIR, file), 'utf8')).session, s.archived);
    rmSync(s.archived);
    assert.match(cli(r.work, 'make', s.session).stderr, /No receipt: .*sessions\/2026\/12\/03\/rollout-abc\.jsonl does not exist/);
  } finally { r.cleanup(); }
});

// ---------- Kit 5.5.15: one exact extra review round ("NNN:R") ----------

test('5.5.15 splitRoundExceptions: whole numbers waive a slice, "NNN:R" grants one round, anything else is ignored', () => {
  assert.deepEqual(splitRoundExceptions([3, '003:13']), { slices: [3], grants: [{ slice: 3, round: 13 }] });
  assert.deepEqual(splitRoundExceptions(['120:1', 7, '019:400']), { slices: [7], grants: [{ slice: 120, round: 1 }, { slice: 19, round: 400 }] });
  for (const notList of [null, undefined, '003:13', 3, { 0: '003:13' }]) {
    assert.deepEqual(splitRoundExceptions(notList), { slices: [], grants: [] }, `not a list: ${JSON.stringify(notList)}`);
  }
  for (const bad of ['3:13', '003:0', '003:013', '003:', '003:13 ', 1.5, null, '3', true]) {
    assert.deepEqual(splitRoundExceptions([bad]), { slices: [], grants: [] }, `bad entry: ${JSON.stringify(bad)}`);
  }
});

test('5.5.15 sliceRounds: one number per distinct round, by time (missing or bad times first), ties by round key, and a grant marks one round of one slice', () => {
  const rc = (task, at, model = 'gpt-6.1-sol') => ({ task, at, model, verdict: 'changes needed' });
  const late = rc('003-t', '2026-12-01T10:02:00.000Z');
  const early = rc('003-t', '2026-12-01T10:01:00.000Z');
  const noTime = { task: '003-x', model: 'gpt-6.1-sol' };
  const badTime = rc('003-y', 'not a time');
  const tieB = rc('003-b', '2026-12-01T10:03:00.000Z');
  const tieA = rc('003-a', '2026-12-01T10:03:00.000Z');
  const input = [late, early, { ...late }, tieB, noTime, tieA, badTime];
  const want = [
    [roundKey(badTime), 1], [roundKey(noTime), 2], [roundKey(early), 3], [roundKey(late), 4], [roundKey(tieA), 5], [roundKey(tieB), 6],
  ];
  const shape = (list) => list.map((x) => [x.key, x.number]);
  const numbered = sliceRounds(input, { slice: 3 });
  assert.deepEqual(shape(numbered), want, 'a copy of the same round counts once');
  assert.equal(numbered[2].receipt, early);
  assert.ok(numbered.every((x) => x.granted === false), 'no grants, nothing granted');
  for (const order of [[...input].reverse(), [tieA, badTime, late, noTime, early, tieB, { ...late }]]) {
    assert.deepEqual(shape(sliceRounds(order, { slice: 3 })), want, 'the read order never changes the numbers');
  }
  const grants = [{ slice: 3, round: 2 }];
  assert.deepEqual(sliceRounds(input, { slice: 3, grants }).map((x) => x.granted), [false, true, false, false, false, false]);
  assert.ok(sliceRounds(input, { slice: 4, grants }).every((x) => !x.granted), 'a grant for slice 3 does nothing for slice 4');
  assert.ok(sliceRounds(input, { slice: null, grants }).every((x) => !x.granted), 'no grant applies without a slice number');
});

test('5.5.15 reviewCapAsk: option C names the exact "NNN:R" entry, or says none can apply without a slice number', () => {
  const named = reviewCapAsk({ branch: 'build/003-grant', round: 13, maxRounds: 12, entry: '003:14', baseBranch: 'main' });
  assert.equal(named.options[2], 'C: Add "003:14" to extraReviewRoundSlices in scripts/kit.config.json on main and continue');
  const none = reviewCapAsk({ branch: 'lead/misc', round: 5, maxRounds: 4, task: 'misc', entry: null });
  assert.equal(none.options[2], 'C: None: no one-round entry can apply, because this receipt has no slice number');
});

// A slice branch whose earlier review rounds are already committed as receipts, on top of base settings.
// make(n) writes and runs a real reviewer session for round n (at minute n), as `make` does.
function grantRepo({ baseConfig, earlier = 0, branch = 'build/003-grant', slice = 3, taskOf = (n) => `003-t${Math.ceil(n / 2)}`, prior = () => ({}) }) {
  const r = repo();
  const at = (n) => `2026-11-14T10:${String(n).padStart(2, '0')}:00.000Z`;
  git(r.work, 'switch', '-q', 'main');
  commitFile(r.work, 'scripts/kit.config.json', JSON.stringify(baseConfig), 'Base settings');
  git(r.work, 'push', '-q', 'origin', 'main');
  git(r.work, 'switch', '-q', '-c', branch);
  const sha = commitFile(r.work, 'src/app.js', 'export const one = 3;\n', 'Change app');
  const fp = need(r, 'origin/main').list[0].fingerprint;
  for (let n = 1; n <= earlier; n++) {
    const body = { task: taskOf(n), verdict: 'changes needed', model: 'gpt-6.1-sol', tool: 'claude', at: at(n), session: `/old/r${n}.jsonl`, fingerprints: [], protectedTests: [], ...prior(n) };
    if (slice !== null) body.slice = slice;
    commitFile(r.work, `${RECEIPT_DIR}earlier-${n}.json`, `${JSON.stringify(body, null, 2)}\n`, `Receipt ${n}`);
  }
  const make = (n, { task = taskOf(n), verdict = 'changes needed' } = {}) => {
    const session = join(r.dir, `r${n}.jsonl`);
    writeFileSync(session, claudeRecord({ fps: [{ fingerprint: fp, commit: sha }], model: 'gpt-6.1-sol', text: reply({ verdict, task, rulings: [] }) }).replaceAll(TS, at(n)));
    return { session, res: cli(r.work, 'make', session) };
  };
  const setBase = (config) => {
    git(r.work, 'switch', '-q', 'main');
    commitFile(r.work, 'scripts/kit.config.json', JSON.stringify(config), 'Stephen changes base settings');
    git(r.work, 'push', '-q', 'origin', 'main');
    git(r.work, 'switch', '-q', branch);
  };
  const commit = (message) => {
    git(r.work, 'add', '-A');
    git(r.work, 'commit', '-q', '-m', message);
  };
  const receipts = () => readdirSync(join(r.work, RECEIPT_DIR)).length;
  return { r, make, setBase, commit, receipts };
}

test('5.5.15 make: "003:13" on base allows slice round 13 only; round 14 stops naming "003:14", and re-making the granted round adds nothing', () => {
  const cfg = { maxReviewRounds: 12, graceReviewRound: false };
  const g = grantRepo({ baseConfig: cfg, earlier: 12 });
  try {
    const r13 = g.make(13);
    assert.equal(r13.res.status, 1);
    assert.match(r13.res.stderr, /STOP: Review round 13 exceeds maxReviewRounds \(12\) on this branch \(REV-6; slice total 13\/12, branch 13, task 1\/4\)/);
    assert.match(r13.res.stderr, /add "003:13" to extraReviewRoundSlices in scripts\/kit\.config\.json on the base branch/);

    g.setBase({ ...cfg, extraReviewRoundSlices: ['003:13'] });
    const before = g.receipts();
    const granted = g.make(13);
    assert.equal(granted.res.status, 0, granted.res.stderr);
    assert.doesNotMatch(granted.res.stdout, /Grace round used/);
    assert.equal(g.receipts(), before + 1);
    // The same granted round made again: already there, no second file, no extra count.
    const again = cli(g.r.work, 'make', granted.session);
    assert.equal(again.status, 0, again.stderr);
    assert.match(again.stdout, /^Already there /m);
    assert.equal(g.receipts(), before + 1);
    g.commit('Receipt 13');

    const r14 = g.make(14);
    assert.equal(r14.res.status, 1);
    assert.match(r14.res.stderr, /STOP: Review round 13 exceeds maxReviewRounds \(12\) on this branch \(REV-6; slice total 13\/12, branch 13, task 1\/4\)/);
    assert.match(r14.res.stderr, /add "003:14" to extraReviewRoundSlices in scripts\/kit\.config\.json on the base branch/);
    assert.equal(g.receipts(), before + 1, 'no receipt written on STOP');
  } finally { g.r.cleanup(); }
});

test('5.5.15 make: a task-limit stop names the slice round ("003:9" for task round 5), and that entry on base allows it', () => {
  const cfg = { maxReviewRounds: 12, maxTaskReviewRounds: 4, graceReviewRound: false };
  const g = grantRepo({ baseConfig: cfg, earlier: 8, taskOf: (n) => (n % 2 ? '003-a' : '003-b') });
  try {
    const r9 = g.make(9, { task: '003-b' });
    assert.equal(r9.res.status, 1);
    assert.match(r9.res.stderr, /STOP: Review round 5 for task 003-b exceeds maxTaskReviewRounds \(4\)/);
    assert.match(r9.res.stderr, /add "003:9" to extraReviewRoundSlices in scripts\/kit\.config\.json on the base branch/);
    g.setBase({ ...cfg, extraReviewRoundSlices: ['003:9'] });
    const allowed = cli(g.r.work, 'make', r9.session);
    assert.equal(allowed.status, 0, allowed.stderr);
  } finally { g.r.cleanup(); }
});

test('5.5.15 make: an earlier granted round uses up no limit, so round 13 passes and round 14 stops naming "003:14"', () => {
  const g = grantRepo({ baseConfig: { maxReviewRounds: 12, graceReviewRound: false, extraReviewRoundSlices: ['003:5'] }, earlier: 12 });
  try {
    const r13 = g.make(13);
    assert.equal(r13.res.status, 0, r13.res.stderr);
    g.commit('Receipt 13');
    const r14 = g.make(14);
    assert.equal(r14.res.status, 1);
    assert.match(r14.res.stderr, /\(REV-6; slice total 13\/12, branch 13, task 2\/4\)/);
    assert.match(r14.res.stderr, /add "003:14" to extraReviewRoundSlices/);
  } finally { g.r.cleanup(); }
});

test('5.5.15 make: a "NNN:R" entry only on the build branch is ignored', () => {
  const cfg = { maxReviewRounds: 12, graceReviewRound: false };
  const g = grantRepo({ baseConfig: cfg, earlier: 12 });
  try {
    commitFile(g.r.work, 'scripts/kit.config.json', JSON.stringify({ ...cfg, extraReviewRoundSlices: ['003:13'] }), 'Branch grants itself round 13');
    const r13 = g.make(13);
    assert.equal(r13.res.status, 1, r13.res.stderr);
    assert.match(r13.res.stderr, /STOP: Review round 13 exceeds maxReviewRounds \(12\) on this branch/);
    assert.match(r13.res.stderr, /add "003:13" to extraReviewRoundSlices/);
  } finally { g.r.cleanup(); }
});

test('5.5.15 make: a receipt with no slice number stops saying no one-round entry can apply', () => {
  const g = grantRepo({ baseConfig: { maxReviewRounds: 12, maxTaskReviewRounds: 4, graceReviewRound: false }, earlier: 4, branch: 'lead/misc-fix', slice: null, taskOf: () => 'misc' });
  try {
    const r5 = g.make(5);
    assert.equal(r5.res.status, 1);
    assert.match(r5.res.stderr, /STOP: Review round 5 for task misc exceeds maxTaskReviewRounds \(4\)/);
    assert.match(r5.res.stderr, /No one-round entry can apply, because this receipt has no slice number\./);
    assert.doesNotMatch(r5.res.stderr, /"\d{3}:\d+"/);
  } finally { g.r.cleanup(); }
});

// ---------- Kit 5.5.15 round 2 ----------

test('5.5.16: old whole-slice integer gives no extra round at make, allows newly granted round over an already-over-limit base or branch, and still waives at merge', () => {
  const cfg = { maxReviewRounds: 12, graceReviewRound: false };
  const mergeCheck = (g, extraSlices) => checkReviewRoundCaps({ baseRef: 'origin/main', git: g.r.run, root: g.r.work, branchSlice: 3, maxRounds: 12, graceAllowed: false, extraSlices });

  // (a) [3] alone refuses round 13 at make and names "003:13".
  const a = grantRepo({ baseConfig: { ...cfg, extraReviewRoundSlices: [3] }, earlier: 12 });
  try {
    const r13 = a.make(13);
    assert.equal(r13.res.status, 1, 'an old whole-slice number gives no extra round in make');
    assert.match(r13.res.stderr, /STOP: Review round 13 exceeds maxReviewRounds \(12\)/);
    assert.match(r13.res.stderr, /add "003:13" to extraReviewRoundSlices in scripts\/kit\.config\.json on the base branch/);
  } finally { a.r.cleanup(); }

  // (b) 15 base rounds (already over the cap of 12, merged under [3]): [3] alone refuses round 16
  // naming "003:16", and [3, "003:16"] allows it, though earlier base rounds are over the cap.
  const b = grantRepo({ baseConfig: { ...cfg, extraReviewRoundSlices: [3] } });
  try {
    git(b.r.work, 'switch', '-q', 'main');
    for (let n = 1; n <= 15; n++) {
      const body = { task: `003-t${Math.ceil(n / 2)}`, slice: 3, verdict: 'changes needed', model: 'gpt-6.1-sol', tool: 'claude', at: `2026-11-13T10:${String(n).padStart(2, '0')}:00.000Z`, session: `/base/r${n}.jsonl`, fingerprints: [], protectedTests: [] };
      commitFile(b.r.work, `${RECEIPT_DIR}base-${n}.json`, `${JSON.stringify(body, null, 2)}\n`, `Base receipt ${n}`);
    }
    git(b.r.work, 'push', '-q', 'origin', 'main');
    git(b.r.work, 'switch', '-q', 'build/003-grant');
    const r16 = b.make(16);
    assert.equal(r16.res.status, 1, 'earlier over-limit base rounds do not open a new round');
    assert.match(r16.res.stderr, /add "003:16" to extraReviewRoundSlices in scripts\/kit\.config\.json on the base branch/);
    b.setBase({ ...cfg, extraReviewRoundSlices: [3, '003:16'] });
    const granted = cli(b.r.work, 'make', r16.session);
    assert.equal(granted.status, 0, granted.stderr);
  } finally { b.r.cleanup(); }

  // (c) 14 ungranted branch rounds (an in-flight branch already over the cap under [3]): [3] alone
  // refuses round 15 naming "003:15", and [3, "003:15"] allows it.
  const c = grantRepo({ baseConfig: { ...cfg, extraReviewRoundSlices: [3] }, earlier: 14 });
  try {
    const r15 = c.make(15);
    assert.equal(r15.res.status, 1, 'earlier over-limit branch rounds do not open a new round');
    assert.match(r15.res.stderr, /add "003:15" to extraReviewRoundSlices in scripts\/kit\.config\.json on the base branch/);
    c.setBase({ ...cfg, extraReviewRoundSlices: [3, '003:15'] });
    const granted = cli(c.r.work, 'make', r15.session);
    assert.equal(granted.status, 0, granted.stderr);
    c.commit('Receipt 15');

    // (d) At merge time (no candidate), [3] alone still waives slice 3; without it the merge check fails.
    assert.deepEqual([mergeCheck(c, [3]).ok, mergeCheck(c, [3]).violation], [true, null]);
    assert.equal(mergeCheck(c, []).ok, false);
  } finally { c.r.cleanup(); }

  // (d) [3] never waives slice 4 at merge.
  const d = grantRepo({ baseConfig: { ...cfg, extraReviewRoundSlices: [3] }, earlier: 13, branch: 'build/004-other', slice: 4, taskOf: (n) => `004-t${Math.ceil(n / 2)}` });
  try {
    const merged = checkReviewRoundCaps({ baseRef: 'origin/main', git: d.r.run, root: d.r.work, branchSlice: 4, maxRounds: 12, graceAllowed: false, extraSlices: [3] });
    assert.deepEqual([merged.ok, merged.violation, merged.entry], [false, { kind: 'rounds', count: 13, max: 12, slice: 4 }, '004:13']);
  } finally { d.r.cleanup(); }
});

test('5.5.15 R1.6: reviewCapAsk option C names the configured base branch, or "the base branch" when none is given', () => {
  const on = (baseBranch) => reviewCapAsk({ branch: 'build/003-grant', round: 13, maxRounds: 12, entry: '003:13', baseBranch }).options[2];
  assert.equal(on('develop'), 'C: Add "003:13" to extraReviewRoundSlices in scripts/kit.config.json on develop and continue');
  assert.equal(on(undefined), 'C: Add "003:13" to extraReviewRoundSlices in scripts/kit.config.json on the base branch and continue');
  const big = reviewCapAsk({ branch: 'lead/big', round: 3, maxRounds: 2, entry: null, slice: 1000 });
  assert.equal(big.options[2], 'C: None: no one-round entry can apply for slice 1000, because an entry names a 3-digit slice (000 to 999)');
});

test('5.5.15 R1.7: formatRoundException gives "NNN:R" only for slices 000 to 999 and rounds from 1', () => {
  assert.equal(formatRoundException(3, 13), '003:13');
  assert.equal(formatRoundException(0, 1), '000:1');
  assert.equal(formatRoundException(999, 2), '999:2');
  for (const [slice, round] of [[1000, 3], [-1, 3], [null, 3], [3.5, 3], [3, 0], [3, 1.5], [3, null]]) {
    assert.equal(formatRoundException(slice, round), null, `${slice}:${round}`);
  }
});

test('5.5.15 R1.5 and R1.6: make files a new ask when the open one names a round already granted, and option C names the base branch', () => {
  const cfg = { maxReviewRounds: 2, graceReviewRound: false, features: { events: true } };
  const g = grantRepo({ baseConfig: cfg, earlier: 2 });
  try {
    const r3 = g.make(3);
    assert.equal(r3.res.status, 1);
    assert.match(r3.res.stderr, /An ask for Stephen was filed \(id [0-9a-f]+\)/);
    // Stephen grants round 3 but leaves its ask open.
    g.setBase({ ...cfg, extraReviewRoundSlices: ['003:3'] });
    const granted = g.make(3);
    assert.equal(granted.res.status, 0, granted.res.stderr);
    g.commit('Receipt 3');
    const r4 = g.make(4);
    assert.equal(r4.res.status, 1);
    assert.match(r4.res.stderr, /add "003:4" to extraReviewRoundSlices/);
    assert.match(r4.res.stderr, /An ask for Stephen was filed \(id [0-9a-f]+\)/, 'a new ask, not the open one for "003:3"');
    const open = listAsks(g.r.work).filter((a) => a.status === 'open').map((a) => `${a.options[2].key}: ${a.options[2].text}`);
    assert.deepEqual(open, [
      'C: Add "003:3" to extraReviewRoundSlices in scripts/kit.config.json on main and continue',
      'C: Add "003:4" to extraReviewRoundSlices in scripts/kit.config.json on main and continue',
    ]);
    // The same stop again reuses the open ask that names "003:4".
    assert.match(g.make(4).res.stderr, /An ask for Stephen is already filed \(id [0-9a-f]+\)/);
  } finally { g.r.cleanup(); }
});

// ---------- Kit 5.5.15 round 3 ----------

test('5.5.15 R2.3: evaluateGraceRound puts an undated round before any dated one, even a 1969 one, as sliceRounds does', () => {
  const undated = { task: '003-a', verdict: 'approve', counts: { important: 0, nit: 0, preExisting: 0 } };
  const old = { task: '003-a', verdict: 'changes needed', at: '1969-12-31T23:59:59Z', counts: { important: 4, nit: 0, preExisting: 0 } };
  assert.deepEqual(sliceRounds([old, undated], { keyOf: (r) => r.at ?? 'none' }).map((x) => x.receipt), [undated, old]);
  for (const order of [[undated, old], [old, undated]]) {
    const g = evaluateGraceRound(order, { maxTaskRounds: 2, maxRounds: 12, taskRound: 3, effectiveRound: 3 });
    assert.deepEqual(g, { allowed: false, reason: '4 important findings remain (grace requires <= 2)' });
  }
});

// ---------- Kit 5.5.15 round 4 ----------

// A slice 003 build branch with base receipts (task, minute); make writes and commits a receipt for a review reply.
function peerRepo({ baseConfig, base = [] }) {
  const r = repo();
  const at = (n) => `2026-11-14T10:${String(n).padStart(2, '0')}:00.000Z`;
  git(r.work, 'switch', '-q', 'main');
  commitFile(r.work, 'scripts/kit.config.json', JSON.stringify(baseConfig), 'Base settings');
  for (const [task, n] of base) {
    const body = { task, slice: 3, verdict: 'changes needed', model: 'gpt-6.1-sol', tool: 'claude', at: at(n), session: `/old/${task}-${n}.jsonl`, fingerprints: [], protectedTests: [] };
    commitFile(r.work, `${RECEIPT_DIR}base-${task}-${n}.json`, `${JSON.stringify(body, null, 2)}\n`, `Base receipt ${task} ${n}`);
  }
  git(r.work, 'push', '-q', 'origin', 'main');
  git(r.work, 'switch', '-q', '-c', 'build/003-peers');
  const sha = commitFile(r.work, 'src/app.js', 'export const one = 3;\n', 'Change app');
  const fp = need(r, 'origin/main').list[0].fingerprint;
  const make = (n, { task, verdict = 'changes needed', important = 1 }) => {
    const session = join(r.dir, `${task}-${n}.jsonl`);
    const body = `VERDICT: ${verdict}\nREVIEWED: abc1234\nTASK: ${task}\nCOUNT: ${important} important, 0 nit, 0 pre-existing\n\nFINDINGS\nnone\n\nPROTECTED TESTS\nnone\n`;
    writeFileSync(session, claudeRecord({ fps: [{ fingerprint: fp, commit: sha }], model: 'gpt-6.1-sol', text: body }).replaceAll(TS, at(n)));
    const res = cli(r.work, 'make', session);
    if (res.status === 0) {
      git(r.work, 'add', '-A');
      git(r.work, 'commit', '-q', '-m', `Receipt ${task} ${n}`);
    }
    return res;
  };
  return { r, make };
}

test('5.5.15 R3.1: when make stops on another task\'s limit, the STOP line and the filed ask name that task, its count, and its entry', () => {
  // Base alone: task 003-a at minutes 1, 3, 5 is rounds 1, 2 (granted), 3, so task 003-a counts 2.
  // This branch's task 003-b round at minute 2 becomes round 2 and takes the grant: 003-a counts 3.
  const cfg = { maxTaskReviewRounds: 2, graceReviewRound: false, extraReviewRoundSlices: ['003:2'], features: { events: true } };
  const p = peerRepo({ baseConfig: cfg, base: [['003-a', 1], ['003-a', 3], ['003-a', 5]] });
  try {
    const res = p.make(2, { task: '003-b' });
    assert.equal(res.status, 1, res.stdout);
    assert.match(res.stderr, /STOP: Review round 3 for task 003-a exceeds maxTaskReviewRounds \(2\) \(REV-6; slice total 3\/12, branch 0, task 3\/2\)/);
    assert.match(res.stderr, /add "003:4" to extraReviewRoundSlices in scripts\/kit\.config\.json on the base branch/);
    assert.doesNotMatch(res.stderr, /003-b|task 0\/2/);
    const open = listAsks(p.r.work).filter((a) => a.status === 'open');
    assert.equal(open.length, 1);
    assert.match(open[0].why, /Review round 3 passed the 2-round limit \(REV-6\) for task 003-a on build\/003-peers/);
    assert.equal(`${open[0].options[2].key}: ${open[0].options[2].text}`, 'C: Add "003:4" to extraReviewRoundSlices in scripts/kit.config.json on main and continue');
  } finally { p.r.cleanup(); }
});

test('5.5.15 R3.2: another task\'s approved grace round makes no grace warning or grace event for a later task\'s first round', () => {
  const cfg = { maxTaskReviewRounds: 2, graceReviewRound: true, features: { events: true } };
  const p = peerRepo({ baseConfig: cfg });
  try {
    assert.equal(p.make(1, { task: '003-a' }).status, 0);
    assert.equal(p.make(2, { task: '003-a', verdict: 'approve', important: 0 }).status, 0);
    const grace = p.make(3, { task: '003-a', verdict: 'approve', important: 0 });
    assert.equal(grace.status, 0, grace.stderr);
    assert.match(grace.stdout, /Grace round used \(REV-6\): prior round approved with 0 important/);

    // Task 003-b round 1 of 2, slice round 4 of 12.
    const b1 = p.make(4, { task: '003-b' });
    assert.equal(b1.status, 0, b1.stderr);
    assert.doesNotMatch(`${b1.stdout}${b1.stderr}`, /Grace round used|STOP and park/);
    const events = readEvents(p.r.work, { types: ['review-grace'] }).events;
    assert.deepEqual(events.map((e) => [e.data.task, e.data.taskRound]), [['003-a', 3]]);
  } finally { p.r.cleanup(); }
});

// ---------- Kit 5.5.16 round 2: an old whole-slice number in make ----------

// A slice receipt at a time of day ("10:12:30"), for the shared count run both ways (capsBothWays).
const at20 = (n) => `10:${String(n).padStart(2, '0')}:00`;
const rc20 = (task, hms, slice = 3) => ({
  task, slice, verdict: 'changes needed', model: 'gpt-6.1-sol', tool: 'codex', at: `2026-12-04T${hms}.000Z`, session: `/old/${slice}-${task}-${hms}.jsonl`,
  fingerprints: [], protectedTests: [], counts: { important: 1, nit: 0, preExisting: 0 },
});

test('5.5.16 R1.1a: under [3, "003:13"], a review made earlier in time cannot take round 13 from the one already granted; it stops naming "003:14"', () => {
  const g = grantRepo({ baseConfig: { maxReviewRounds: 12, graceReviewRound: false, extraReviewRoundSlices: [3, '003:13'] }, earlier: 12 });
  try {
    const r15 = g.make(15);
    assert.equal(r15.res.status, 0, r15.res.stderr);
    g.commit('Receipt at minute 15');
    const before = g.receipts();
    const r14 = g.make(14);
    assert.equal(r14.res.status, 1, 'one grant allows one round, not two');
    assert.match(r14.res.stderr, /STOP: Review round 13 exceeds maxReviewRounds \(12\)/);
    assert.match(r14.res.stderr, /add "003:14" to extraReviewRoundSlices in scripts\/kit\.config\.json on the base branch/);
    assert.equal(g.receipts(), before, 'no receipt written on STOP');
  } finally { g.r.cleanup(); }
});

test('5.5.16 R1.1b: under [3, "003:13"], a parallel branch round that takes round 13 from a merged granted round stops naming "003:14"', () => {
  const base = [];
  for (let n = 1; n <= 13; n++) base.push([`b${n}.json`, rc20(`003-t${Math.ceil(n / 2)}`, at20(n))]);
  const { made, merged } = capsBothWays({
    branch: 'build/003-parallel',
    base,
    candidate: ['z.json', rc20('003-z', '10:12:30')],
    caps: { maxRounds: 12, graceAllowed: false, extraSlices: [3, '003:13'] },
  });
  assert.deepEqual([made.ok, made.violation, made.entry], [false, { kind: 'rounds', count: 13, max: 12, slice: 3 }, '003:14']);
  assert.equal(merged.ok, true, 'the old whole-slice number still waives slice 3 at merge');
});

test('5.5.16 R1.1c: under [3, "003:2"], a round that takes a task grant from another task stops on that task, naming "003:4"', () => {
  const { made } = capsBothWays({
    branch: 'build/003-peer-grant',
    base: [['a1.json', rc20('003-a', '10:01:00')], ['a2.json', rc20('003-a', '10:02:00')], ['a3.json', rc20('003-a', '10:03:00')]],
    candidate: ['b.json', rc20('003-b', '10:01:30')],
    caps: { maxTaskRounds: 2, graceAllowed: false, extraSlices: [3, '003:2'] },
  });
  assert.deepEqual([made.ok, made.violation, made.entry], [false, { kind: 'task', count: 3, max: 2, slice: 3, task: '003-a' }, '003:4']);
});

test('5.5.16 R1.2a: under [3], a branch already past the caps stops round 16 of a new task naming "003:16", and "003:16" allows it', () => {
  const tasks = ['003-a', '003-a', '003-a', '003-a', '003-a', '003-a', '003-c', '003-c', '003-c', '003-c', '003-d', '003-d', '003-d', '003-d', '003-e'];
  const onBranch = tasks.map((task, i) => [`r${i + 1}.json`, rc20(task, at20(i + 1))]);
  const run = (extraSlices) => capsBothWays({
    branch: 'build/003-over',
    onBranch,
    candidate: ['r16.json', rc20('003-b', at20(16))],
    caps: { maxRounds: 12, maxTaskRounds: 4, graceAllowed: false, extraSlices },
  }).made;
  const stopped = run([3]);
  assert.deepEqual([stopped.ok, stopped.violation, stopped.entry], [false, { kind: 'rounds', count: 16, max: 12, slice: null }, '003:16']);
  const granted = run([3, '003:16']);
  assert.deepEqual([granted.ok, granted.violation, granted.entry], [true, null, null]);
});

test('5.5.16 R1.2b: under [3], a new task\'s first round passes beside a task already past its own limit', () => {
  const onBranch = [1, 2, 3, 4, 5, 6].map((n) => [`t1-${n}.json`, rc20('003-t1', at20(n))]);
  const { made } = capsBothWays({
    branch: 'build/003-t2',
    onBranch,
    candidate: ['t2-1.json', rc20('003-t2', at20(7))],
    caps: { maxRounds: 12, maxTaskRounds: 4, graceAllowed: false, extraSlices: [3] },
  });
  assert.deepEqual([made.ok, made.violation, made.candidateCountsSummary], [true, null, 'slice total 7/12, branch 7, task 1/4']);
});

test('5.5.16 R1.3: on a branch with no slice number, make leaves an old whole-slice number\'s rounds out of the branch count, as merge does', () => {
  const onBranch = [];
  for (let n = 1; n <= 12; n++) onBranch.push([`s3-${n}.json`, rc20(`003-t${Math.ceil(n / 2)}`, at20(n))]);
  onBranch.push(['s4-13.json', rc20('004-a', at20(13), 4)], ['s4-14.json', rc20('004-a', at20(14), 4)]);
  const run = (candidate) => capsBothWays({ branch: 'lead/multi-fix', onBranch, candidate, caps: { maxRounds: 12, graceAllowed: false, extraSlices: [3] } });
  const four = run(['s4-15.json', rc20('004-a', at20(15), 4)]);
  assert.deepEqual([four.made.ok, four.made.branchRound], [true, 3]);
  assert.deepEqual([four.merged.ok, four.merged.branchRound], [true, 3]);
  // Slice 3's own cap still holds in make.
  const three = run(['s3-15.json', rc20('003-t7', at20(15))]);
  assert.deepEqual([three.made.ok, three.made.violation, three.made.entry], [false, { kind: 'rounds', count: 13, max: 12, slice: 3 }, '003:13']);
});

// ---------- Kit 5.5.16 round 3: caps make's round does not raise, and the mixed branch report ----------

test('5.5.16 R2.1a: under [3, "003:15", "003:16"], make passes a round that shifts a later "changes needed" round onto the second grant; "003:15" alone stops naming "003:16"', () => {
  const onBranch = [];
  for (let n = 1; n <= 14; n++) onBranch.push([`r${n}.json`, rc20(`003-t${Math.ceil(n / 2)}`, at20(n))]);
  onBranch.push(['r15.json', rc20('003-y', at20(15))]);
  const run = (extraSlices) => capsBothWays({
    branch: 'build/003-later',
    onBranch,
    candidate: ['z.json', rc20('003-z', '10:14:30')],
    caps: { maxRounds: 12, graceAllowed: false, extraSlices },
  }).made;
  const both = run([3, '003:15', '003:16']);
  assert.deepEqual([both.ok, both.violation], [true, null]);
  const one = run([3, '003:15']);
  // Slice and branch counts are equal on a slice branch, so the stop names the branch, as in R1.2a.
  assert.deepEqual([one.ok, one.violation, one.entry], [false, { kind: 'rounds', count: 15, max: 12, slice: null }, '003:16']);
});

test('5.5.16 R2.1b: under [3, "003:6", "003:7"], make passes a task round that shifts a later "changes needed" round onto the second grant; "003:6" alone stops naming "003:7"', () => {
  const onBranch = [1, 2, 3, 4, 5].map((n) => [`a${n}.json`, rc20('003-a', at20(n))]);
  onBranch.push(['a7.json', rc20('003-a', at20(7))]);
  const run = (extraSlices) => capsBothWays({
    branch: 'build/003-task-later',
    onBranch,
    candidate: ['a6.json', rc20('003-a', at20(6))],
    caps: { maxTaskRounds: 4, graceAllowed: false, extraSlices },
  }).made;
  const both = run([3, '003:6', '003:7']);
  assert.deepEqual([both.ok, both.violation], [true, null]);
  const one = run([3, '003:6']);
  assert.deepEqual([one.ok, one.violation, one.entry], [false, { kind: 'task', count: 6, max: 4, slice: 3, task: '003-a' }, '003:7']);
});

test('5.5.16 R2.2: on a branch with no slice number, make reports slice 3\'s own count when its cap stops, not the larger branch count', () => {
  const onBranch = [];
  for (let n = 1; n <= 12; n++) onBranch.push([`s3-${n}.json`, rc20(`003-t${Math.ceil(n / 2)}`, at20(n))]);
  for (let n = 13; n <= 26; n++) onBranch.push([`s4-${n}.json`, rc20(`004-t${Math.ceil(n / 2)}`, at20(n), 4)]);
  const { made } = capsBothWays({
    branch: 'lead/multi-fix',
    onBranch,
    candidate: ['s3-27.json', rc20('003-t9', at20(27))],
    caps: { maxRounds: 12, graceAllowed: false, extraSlices: [3] },
  });
  assert.equal(made.branchRound, 14);
  assert.deepEqual(
    [made.ok, made.violation, made.entry, made.candidateEffectiveRound],
    [false, { kind: 'rounds', count: 13, max: 12, slice: 3 }, '003:13', 13],
  );
});

// ---------- Any model may review, in a session of its own (REV-2) ----------

const LATER = '2099-01-01T00:00:00.000Z'; // after every commit these tests make

test('the receipt gates: a fresh session on the builder\'s or a head agent\'s model counts; one that began before the code does not', () => {
  for (const model of ['claude-opus-5-5', 'gpt-6-astra']) {
    const fresh = reviewed({ model, at: LATER });
    try {
      const out = fresh.check();
      assert.deepEqual(out.uncovered, [], `${model}: a fresh reviewer covers every commit`);
      assert.match(out.notes.join('\n'), /same model as the builder or a head agent; counted, since its session began after the code was written/);
    } finally { fresh.cleanup(); }
    const w = ruledOn([{ model, at: LATER, rulings: ALLOW_BOTH }]);
    try {
      assert.deepEqual(w.check().rulings.map((x) => [x.ruling, x.ruledBy]), [['allowed', model], ['allowed', model]]);
    } finally { w.cleanup(); }
  }
});

test('the receipt gates: the start is the oldest time in the record, so a resumed or copied conversation cannot pass as fresh', () => {
  const r = reviewed({ model: 'claude-opus-5-5', at: LATER });
  try {
    assert.deepEqual(r.check().uncovered, []);
    writeFileSync(r.session, `${JSON.stringify({ type: 'event_msg', timestamp: TS, payload: { type: 'user_message', message: 'an older turn' } })}\n${readFileSync(r.session, 'utf8')}`);
    const out = r.check();
    assert.equal(out.uncovered.length, 2);
    assert.match(out.notes.join('\n'), /its session began before commit [0-9a-f]{7} was written, or within the same second, so it may be the author/);
  } finally { r.cleanup(); }
  assert.equal(sessionStart(codexRecord()), Date.parse(TS));
  assert.equal(sessionStart(claudeRecord()), Date.parse(TS));
  assert.equal(sessionStart(agRecord()), Date.parse('2026-12-09T23:40:00Z'));
  assert.ok(Number.isNaN(sessionStart('{"type":"x"}\nnot json')));
});

test('the receipt gates: with a shared model, a session with no times, or a reviewed commit git no longer has, does not count', () => {
  const r = reviewed({ model: 'claude-opus-5-5', at: LATER });
  try {
    const gate = (run) => checkReceipts({ baseRef: 'origin/main', tip: 'HEAD', git: run, models: MODELS, isPaperwork: PAPER, protectedTests: GUARDED });
    const gone = gate((args, input) => (args[0] === 'show' && args.includes('--format=%ct') ? { code: 128, stdout: '', stderr: 'bad object' } : r.run(args, input)));
    assert.equal(gone.uncovered.length, 2);
    assert.match(gone.notes.join('\n'), /is gone, so nothing proves it began after that commit/);
  } finally { r.cleanup(); }
  const undated = reviewed({ model: 'claude-opus-5-5', at: 'no time' });
  try {
    assert.equal(undated.check().uncovered.length, 2);
    assert.match(undated.check().notes.join('\n'), /does not say when it began/);
  } finally { undated.cleanup(); }
});

test('the receipt gates: a session begun in the commit\'s own second does not count; one begun in the next second does', () => {
  const r = reviewed({ model: 'claude-opus-5-5', at: LATER });
  try {
    const at = Date.parse(LATER);
    const gate = (offset) => checkReceipts({ baseRef: 'origin/main', tip: 'HEAD', models: MODELS, isPaperwork: PAPER, protectedTests: GUARDED,
      git: (args, input) => (args[0] === 'show' && args.includes('--format=%ct') ? { code: 0, stdout: `${(at + offset) / 1000}\n`, stderr: '' } : r.run(args, input)) }).uncovered.length;
    assert.deepEqual([gate(0), gate(-1000), gate(1000)], [2, 0, 2]);
  } finally { r.cleanup(); }
  const partway = reviewed({ model: 'claude-opus-5-5', at: '2099-01-01T00:00:00.100Z' });
  try {
    const git = (args, input) => (args[0] === 'show' && args.includes('--format=%ct') ? { code: 0, stdout: `${Date.parse(LATER) / 1000}\n`, stderr: '' } : partway.run(args, input));
    assert.equal(checkReceipts({ baseRef: 'origin/main', tip: 'HEAD', git, models: MODELS, isPaperwork: PAPER, protectedTests: GUARDED }).uncovered.length, 2, '100 ms into the same second');
  } finally { partway.cleanup(); }
});

test('the receipt gates: a model nobody names as a writer needs no start time, as before', () => {
  const undated = reviewed({ model: 'gemini-4-neon-high', at: 'no time' });
  try {
    assert.deepEqual(undated.check().uncovered, [], 'its record has no time at all, and it still counts');
  } finally { undated.cleanup(); }
  const r = reviewed({ model: 'gemini-4-neon-high' });
  try {
    const gate = (models) => checkReceipts({ baseRef: 'origin/main', tip: 'HEAD', git: r.run, models, isPaperwork: PAPER, protectedTests: GUARDED });
    assert.deepEqual(gate(MODELS).uncovered, []);
    const NEON = { ...MODELS, builder: 'antigravity/gemini-4-neon' };
    assert.equal(gate(NEON).uncovered.length, 2, 'the builder "gemini-4-neon" is "gemini-4-neon-high" too');
    assert.equal(gate([MODELS, NEON]).uncovered.length, 2, 'a writer in either version is checked, so a branch cannot rename it away');
  } finally { r.cleanup(); }
});
