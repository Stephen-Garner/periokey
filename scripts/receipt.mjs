#!/usr/bin/env node
// receipt.mjs: proof that a review happened, made by code from the reviewer's own session record.
//
// What it does, in plain English:
//   A review receipt is a small JSON file that says: this reviewer model, on this task, read these
//   commits and gave this verdict. It is built from the reviewer's session record (the JSONL file
//   Claude Code, Codex, or Antigravity writes for every thread), never from anything an agent types
//   to the lead. Antigravity's record is .system_generated/logs/transcript.jsonl in its conversation
//   folder; a step it cut short there is read from transcript_full.jsonl beside it.
//
//   Each commit is named by its fingerprint: `git patch-id --verbatim` of its change. The
//   fingerprint stays the same when a commit is moved without edits (a rebase), and changes when
//   even one space changes. A merge commit is fingerprinted by what was done by hand: the
//   difference between git's own automatic merge and the committed result (`git show
//   --remerge-diff`). A merge git did by itself has no such difference and needs no receipt.
//
//   1. The reviewer runs `node scripts/receipt.mjs fingerprints [<branch>]`. It prints one
//      "kit-fingerprint <fingerprint> <commit>" line per code commit and hand-resolved merge after
//      the base branch, and the protected tests to rule on. With features.testReasons on it also
//      prints one "kit-weakening <id> <kind> <file>" line per weakening (a change that makes a
//      guard weaker, sorted by scripts/test-changes.mjs), with what was spotted and the builder's
//      reason. With features.changeChecklist on it prints one "kit-checklist <id> <check this>"
//      line per row of the change checklist that fits the change (scripts/checklist.mjs). With
//      features.reviewLevels or features.securityReview on it prints one "kit-level <level> <why>"
//      line: how deep this review must go (scripts/review-level.mjs). From round 2 it prints one
//      "kit-recheck <task> <receipt> <commits or none>" line per task: the latest receipt committed
//      on the branch for that task, and the commits it did not cover. The session record keeps
//      that output.
//   2. The reviewer ends with the reply shape in docs/agents/reviewer.md: a VERDICT line, a TASK
//      line, and one ruling line per listed file, by name: "- <file>: allowed" or
//      "- <file>: refused". The older words "still guards" and "weakened" mean the same two things.
//      The newer lines of that shape, each read only when it is there:
//        COUNT: <n> important, <n> nit, <n> pre-existing    how many findings this round has
//        LEVEL: <level>                                      copied from the kit-level line
//        SECURITY: clear | open                              at level deep: how the security pass ended
//        - CL-3: ok | does not apply, <why> | finding <n>    one per kit-checklist line, under the
//                                                            CHECKLIST heading; the reason is needed
//      A COUNT, LEVEL, SECURITY, or checklist line that is there but does not fit its form stops
//      `make` with the right form, so a typing slip never turns into "nothing to answer".
//   3. The head agent runs `node scripts/receipt.mjs make <session file>` after every review round,
//      whichever the verdict. It reads the record and writes docs/receipts/<task>-<8 hex>.json. The
//      head agent commits and pushes it on the branch. A "changes needed" receipt lets no merge
//      through; it is that round on record, and scripts/findings.mjs reads its counts to know how
//      many findings the builder must answer.
//      Receipts are paperwork: a commit that only adds receipts never needs a receipt itself.
//   4. With features.reviewReceipts on, scripts/merge-pr.mjs calls checkReceipts. Every code commit
//      and every hand-resolved merge between the base and the tip must match an approving receipt
//      that rules on each protected test that commit touched. Any model may review. One that is
//      models.builder or a models.headAgent (scripts/kit.config.json, compared by model id) counts only
//      from a session that began after every commit it reviewed, so no session approves its own code.
//   5. With features.testReasons on, scripts/merge-pr.mjs calls checkWeakenings. Each weakening
//      must be ruled "allowed", by name, in a receipt whose reviewer saw that weakening's id (so
//      the same kind, file, reason, and file contents), under the same rule for a shared model. The newest
//      such ruling wins. A ruling of "refused", one by a session older than the change, or no ruling
//      stops the merge.
//   6. With features.changeChecklist, reviewLevels, or securityReview on, scripts/merge-pr.mjs calls
//      approvals: the commits that need a review, and the receipts that count for them (approving,
//      still true to their record, by a fresh reviewer as in 4).
//      It then looks in those receipts for the checklist answers, the level, and the security line.
//   Both gates take the models from the base branch's settings together with the branch's own, and
//   the fingerprints command reads the settings of the branch it is given and of the base branch
//   from git, the same way, so a reviewer sees the same list from any folder.
//
// What a receipt holds, and where each part comes from in the record:
//   model         the model field the record wrote with the verdict reply (Claude: the reply's
//                 message.model; Codex: the newest turn_context model; Antigravity: the reply step's
//                 model, such as "gemini-4-neon-high"). Never from reply text. Kept as written; the
//                 gates compare it without Antigravity's thinking level (modelId).
//   verdict, task the newest reply with a "VERDICT: approve" or "VERDICT: changes needed" line,
//                 and its "TASK: <id>" line.
//   fingerprints  the newest output of a tool call whose command ran "receipt.mjs fingerprints",
//                 recorded before that verdict reply. Tool output, never the reviewer's own words.
//   protectedTests the "- <file>: allowed | refused" lines of that reply (also "still guards" and
//                 "weakened"): the rulings on protected tests and on weakenings alike.
//   weakenings    the ids on the "kit-weakening" lines of that same fingerprints output. Left out of
//                 the receipt when there are none, so receipts made before this field still match.
//   counts        { important, nit, preExisting }: the three numbers on that reply's COUNT line.
//   level         "quick", "standard", or "deep": the first word after "LEVEL:" in that reply.
//   security      "clear" or "open": that reply's SECURITY line.
//   checklist     [{ id, answer }], sorted by id: that reply's "- CL-<n>: ..." lines. answer is "ok",
//                 "does not apply", or "finding".
//                 Each of these four is left out when the reply has no such line, never written
//                 empty, for the same reason: a receipt from before they existed still matches.
//   recheck       { receipt, uncovered }: the kit-recheck line for this TASK (round markers dropped)
//                 in that same fingerprints output. Left out when there is none. Never blocks.
//   session, at   the record's path, and the time of the verdict reply.
//   At merge time the gate reads the record again and rebuilds the receipt. A receipt that no
//   longer matches (edited by hand, or the record changed) is not counted.
//
// What it cannot stop (it stops a false claim of a review, not a forger):
//   - A forged or edited session record. Any agent with shell access can write one.
//   - A reviewer that approves without reading the code. The record proves it saw the
//     fingerprints, not that it read or understood the change.
//   - Fingerprint or weakening lines faked inside a real fingerprints call, e.g. "receipt.mjs
//     fingerprints; echo kit-fingerprint ...".
//   - A reviewer that rules "allowed" without reading the test. The record proves it was shown the
//     weakening and named the file, not that the ruling is right.
//   - A reviewer that writes a level, "SECURITY: clear", or a checklist "ok" without doing that work.
//     The merge script works out the level a change needs by itself; the rest is the reviewer's word.
//   - The same model under another id or tool name (a dated id, an alias, a proxy). Models are
//     compared by exact id, except that a Gemini id's thinking level is dropped (modelId).
//   - Antigravity tool calls carry no ids. Each response's calls are matched, in order, to the output
//     steps after it, and only when the counts are equal. Antigravity also shortens a very long tool
//     output in the middle; commits whose fingerprint lines were cut are not covered, so the merge
//     refuses them.
//   - A wrong TASK line. The task is what the reviewer wrote; the gate does not check it.
//   - A record deleted after the merge. Old receipts are only checked when a new merge needs them.
//   On a team, the real fix is a review from a separate GitHub account, which GitHub enforces.
//
// How to run (Node 18 or newer, git 2.36 or newer for --remerge-diff):
//   node scripts/receipt.mjs fingerprints [<branch>]   default HEAD; base is <remote>/<baseBranch>
//   node scripts/receipt.mjs make <session-file>
//       Every completed review (including "changes needed" rounds) counts toward maxReviewRounds
//       (default 12 across the slice and branch, warning at round 8; REV-6) and
//       maxTaskReviewRounds (default 4 per task on the branch, warning at round 3; REV-6).
//       With graceReviewRound on (default true), allows 1 final convergence grace round (+1) when
//       the prior round approved or strictly converged to <= 2 important findings with no refused
//       weakenings. Refuses past the cap unless allowed by grace or extraReviewRoundSlices on base:
//       a slice id there waives the slice; "NNN:R" (like "003:13") allows only round R of slice NNN,
//       and that round then counts toward no limit. A STOP names the exact "NNN:R" entry to add.
//       When the current branch names a slice, writes an additive integer "slice" field.
// Exit codes: 0 done, 1 the record makes no receipt (or git failed, or the checklist or the level
// could not be read while its switch is on "enforce"; on "observe" that is one note and the lines
// are left out), 2 wrong usage.
//
// No outside libraries.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { modelOf } from './check-plans.mjs';

// A receipt's raw model id as the gates compare it: modelOf's rule (in scripts/check-plans.mjs, its one
// home), so "gemini-4-neon-high" is "gemini-4-neon". Only modelOf is imported, so a copy of the checker
// from before 5.5.17 still loads; it then compares exact ids.
const modelId = (raw) => modelOf(`tool/${raw}`) ?? String(raw ?? '');

export const RECEIPT_DIR = 'docs/receipts/';
export const DEFAULT_MAX_REVIEW_ROUNDS = 12;
export const DEFAULT_MAX_TASK_REVIEW_ROUNDS = 4;
export const DEFAULT_GRACE_REVIEW_ROUND = true;
export const REV6_WARN_ROUND = 3;
export const BLOAT_COMMIT_WARNING = 10;
const EXIT = { ok: 0, failed: 1, usage: 2 };
const USAGE = 'Usage:\n  node scripts/receipt.mjs fingerprints [<branch>]   reviewer: list what this review covers and must rule on\n  node scripts/receipt.mjs make <session-file>       head agent: write the receipt from the reviewer\'s record';
const FINGERPRINT = /kit-fingerprint ([0-9a-f]{40,64}) ([0-9a-f]{40,64})/g;
const FINGERPRINT_CALL = /receipt\.mjs\s+fingerprints\b/;
// A whole line that only the fingerprints command prints: a fingerprint line, its Base line, or its first
// summary line. Matched on the output's own lines (outputText), so a search that prints these words
// inside other text, or after a file name and line number, never matches.
const FINGERPRINT_LINE = /^(?:kit-fingerprint [0-9a-f]{40,64} [0-9a-f]{40,64}(?: |\r?$)|Base [^\s,]+, tip \S+\.\r?$|Commits this review covers \(\d+\):\r?$|No code commits after the base branch: nothing for a receipt to cover\.\r?$)/m;
const VERDICT = /^\s*VERDICT:\s*(approve|changes needed)\s*$/im;
const TASK = /^\s*TASK:\s*([A-Za-z0-9][A-Za-z0-9._-]{0,63})\s*$/m;
const WEAKENING = /kit-weakening ([0-9a-f]{12})\b/g;
// One exact extra review round in extraReviewRoundSlices (scripts/check-plans.mjs keeps its own copy).
const ROUND_EXCEPTION = /^(\d{3}):([1-9]\d*)$/;
// One recheck link: task, receipt path, and the uncovered commits (or "none"). No line starts or ends,
// so it also reads output whose line breaks are "\n" inside JSON text.
const RECHECK = /kit-recheck ([A-Za-z0-9][A-Za-z0-9._-]*) (docs\/receipts\/[A-Za-z0-9._-]+\.json) ((?:[0-9a-f]{40,64})(?:,[0-9a-f]{40,64})*|none)(?![0-9A-Za-z,])/g;
// The heading of the recheck section. Links count only after it: an older formatter printed commit
// subjects as they were, so a subject could hold a line shaped like a link.
export const RECHECK_HEAD = 'Last receipt for each task, and the commits it did not cover (a recheck covers only those):';
const RULING = /^[ \t]*-[ \t]+`?([^`\s][^`\r\n\u2028\u2029]*?)`?:[ \t]+(still guards|weakened|allowed|refused)\b/gim;
// The newer lines of the reply. Each is optional: a reply without one makes a receipt without that field.
// COUNT, LEVEL, and SECURITY are read from the top of the reply only: the lines before its first section
// heading. A line there that starts with one of the three words and does not fit its form makes no
// receipt: left out quietly, a COUNT would read as "no findings to answer".
const HEAD_LINES = [
  ['counts', /^\s*COUNT\s*:/i, /^\s*COUNT:\s*(\d+)\s+important,\s*(\d+)\s+nits?,\s*(\d+)\s+pre-existing\s*$/i, 'Write it as "COUNT: 2 important, 1 nit, 0 pre-existing", with nothing after it'],
  ['level', /^\s*LEVEL\s*:/i, /^\s*LEVEL:\s*(?:kit-level\s+)?(quick|standard|deep)\b/i, 'Write it as "LEVEL: quick", "LEVEL: standard", or "LEVEL: deep"'],
  ['security', /^\s*SECURITY\s*:/i, /^\s*SECURITY:\s*(clear|open)\s*$/i, 'Write it as "SECURITY: clear" or "SECURITY: open", with nothing after it'],
];
// A section heading of the reply, like FINDINGS or QUESTIONS FOR THE LEAD: capital letters and spaces
// only, six characters or more. Marks around it ("## CHECKLIST", "**CHECKLIST**", "CHECKLIST:") are dropped.
const heading = (line) => {
  const bare = line.trim().replace(/^[#*\s]+|[*:\s]+$/g, '');
  return /^[A-Z][A-Z ]{4,}[A-Z]$/.test(bare) ? bare : null;
};
const CHECKLIST_LINE = /^\s*[-*]\s+`?(CL-[1-9]\d*)`?\s*:\s*(.*)$/i;

// The newer parts of a verdict reply: { counts?, level?, security?, checklist? }, each only when the reply
// has it. The checklist answers are read from the CHECKLIST section alone (from that heading to the next
// one), so a line quoted in a finding is never an answer, and a reply from before the section existed
// gives nothing. "does not apply" needs its reason. Throws a plain error for a line that cannot be read.
function newerLines(body) {
  const lines = String(body).split('\n');
  const first = lines.findIndex((l) => heading(l));
  const head = first === -1 ? lines : lines.slice(0, first);
  const out = {};
  for (const [key, starts, form, help] of HEAD_LINES) {
    const line = head.find((l) => starts.test(l));
    if (line === undefined) continue;
    const m = line.match(form);
    if (!m) throw new Error(`the verdict reply's ${key === 'counts' ? 'COUNT' : key.toUpperCase()} line cannot be read: "${line.trim()}". ${help}`);
    out[key] = key === 'counts' ? { important: Number(m[1]), nit: Number(m[2]), preExisting: Number(m[3]) } : m[1].toLowerCase();
  }
  const at = lines.map((l) => heading(l)).lastIndexOf('CHECKLIST');
  if (at === -1) return out;
  const rest = lines.slice(at + 1);
  const end = rest.findIndex((l) => heading(l));
  const answers = new Map();
  for (const line of end === -1 ? rest : rest.slice(0, end)) {
    const m = line.match(CHECKLIST_LINE);
    if (!m) continue;
    const said = m[2].trim();
    const reason = said.replace(/^does not apply/i, '').replace(/^[\s,:;.()-]+/, '');
    let answer = null;
    if (/^ok\b/i.test(said)) answer = 'ok';
    else if (/^finding\s+#?\d+/i.test(said)) answer = 'finding';
    else if (/^does not apply\b/i.test(said) && reason.length >= 3) answer = 'does not apply';
    if (!answer) throw new Error(`the CHECKLIST line for ${m[1].toUpperCase()} cannot be read: "${line.trim()}". Write "- ${m[1].toUpperCase()}: ok", "- ${m[1].toUpperCase()}: does not apply, <why>" (the reason is needed), or "- ${m[1].toUpperCase()}: finding <n>"`);
    answers.set(m[1].toUpperCase(), answer);
  }
  const checklist = [...answers].sort((a, b) => Number(a[0].slice(3)) - Number(b[0].slice(3))).map(([id, answer]) => ({ id, answer }));
  if (checklist.length) out.checklist = checklist;
  return out;
}
// The two rulings, whichever pair of words the reviewer used.
const ALLOWS = ['allowed', 'still guards'];
// The receipt fields that are left out when the record has nothing for them, in the order they are written.
export const OPTIONAL_FIELDS = Object.freeze(['weakenings', 'counts', 'level', 'security', 'checklist', 'recheck']);
const SET_MODELS = 'set "models.builder" and "models.headAgent" in scripts/kit.config.json, so receipts can be checked against them';

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const splitZ = (text) => String(text).split('\0').filter(Boolean);
const asText = (v) => (typeof v === 'string' ? v : JSON.stringify(v ?? ''));
// A tool's output as plain text with real line breaks: Claude's list of text blocks, Codex's JSON with an
// "output" field (alone or inside a list of text parts), or the text as it is.
const outputText = (v) => {
  if (Array.isArray(v)) return v.map((c) => outputText(typeof c === 'string' ? c : c?.text ?? c?.content ?? '')).join('\n');
  if (typeof v !== 'string') return asText(v);
  try {
    const j = JSON.parse(v);
    if (typeof j === 'string') return j;
    if (typeof j?.output === 'string') return j.output;
  } catch { /* plain text */ }
  return v;
};
// transcript.jsonl writes each tool argument as JSON text ("\"git status\""); transcript_full.jsonl as is.
const unquote = (v) => {
  if (typeof v !== 'string') return v;
  try { const u = JSON.parse(v); return typeof u === 'string' ? u : v; } catch { return v; }
};

// ---------- Reading a session record ----------

// Record text (JSONL) -> { tool, task, verdict, model, at, fingerprints, protectedTests }, plus
// weakenings (a sorted list of ids) when the fingerprints output listed any, plus what the verdict
// reply's newer lines say, each only when the reply has that line:
//   counts     { important, nit, preExisting }   from "COUNT: 2 important, 1 nit, 0 pre-existing"
//   level      "quick" | "standard" | "deep"     from "LEVEL: deep" (words after the level are ignored)
//   security   "clear" | "open"                  from "SECURITY: clear"
//   checklist  [{ id, answer }], by id; answer is "ok", "does not apply", or "finding"
//              from "- CL-3: ok", "- CL-3: does not apply, <why>", "- CL-3: finding 2". The last line for an id wins.
// The first three are read from the top of the reply (before its first section heading), the answers
// from its CHECKLIST section only. One of these lines that is there but cannot be read makes no receipt.
// Throws with a plain reason when the record makes no receipt.
export function parseSession(text) {
  const calls = new Map(); // tool call id -> true when it ran "receipt.mjs fingerprints"
  const texts = new Map(); // Claude message id -> its text so far (one reply can span lines)
  let tool = null;
  let model = null; // Codex: the model in effect now
  let seen = null; // the newest fingerprints output so far
  let verdict = null;
  const onCall = (id, input) => { if (id) calls.set(id, FINGERPRINT_CALL.test(asText(input))); };
  const onOutput = (id, output) => {
    if (!calls.get(id)) return;
    // A command that only names the fingerprints command (a search, a test script) prints neither line
    // the real one always prints, so it does not replace the newest real list.
    if (!FINGERPRINT_LINE.test(outputText(output))) return;
    seen = { fingerprints: [...asText(output).matchAll(FINGERPRINT)].map((m) => ({ fingerprint: m[1], commit: m[2] })), weakenings: [...new Set([...asText(output).matchAll(WEAKENING)].map((m) => m[1]))].sort(), rechecks: [...asText(output).split(RECHECK_HEAD).slice(1).pop()?.matchAll(RECHECK) ?? []] };
  };
  const cutNote = (what) => `${what} is cut short in transcript.jsonl, and no transcript_full.jsonl beside it holds it whole`;
  let cutReply = null; // Antigravity: why the newest reply cannot be read (cut short or unfinished), with no good verdict after it
  let cutCalls = null; // Antigravity: the newest tool calls still cut short
  const onReply = (body, replyModel, at, cut = null) => {
    if (cut) cutReply = cut; // its VERDICT line may be past the cut or unwritten, so no earlier verdict may stand in for it
    else if (VERDICT.test(body)) cutReply = null;
    if (VERDICT.test(body)) verdict = { body, model: replyModel, at: at ?? null, seen, cutCalls };
  };
  // Antigravity: tool calls have no ids. The output steps after one response answer its calls in
  // order, and are matched only when there are as many as there are calls; a step still cut short
  // (no transcript_full.jsonl) is kept, marked, so the receipt fails loud only if it rests on that step.
  let group = null; // { calls: [true when it ran fingerprints], outputs: [step] }
  const cutShort = (step, field) => Array.isArray(step.truncated_fields) && step.truncated_fields.includes(field);
  const endGroup = () => {
    if (group && group.outputs.length === group.calls.length) {
      group.calls.forEach((ran, i) => {
        const out = group.outputs[i];
        if (!ran || out.status !== 'DONE') return;
        // A fingerprints output still cut short: no list before it may stand in for it.
        if (cutShort(out, 'content')) seen = { fingerprints: [], weakenings: [], rechecks: [], cut: `the fingerprints output (step ${out.step_index})` };
        else {
          calls.set(`ag:${out.step_index}`, true);
          onOutput(`ag:${out.step_index}`, out.content);
        }
      });
    }
    group = null;
  };
  for (const line of String(text).split('\n')) {
    if (!line.trim()) continue;
    let j;
    try { j = JSON.parse(line); } catch { continue; } // a torn last line while the tool writes
    if (Number.isInteger(j.step_index) && typeof j.type === 'string' && !j.payload && !j.message) {
      tool = tool ?? 'antigravity';
      if (j.type === 'PLANNER_RESPONSE') {
        endGroup();
        const list = Array.isArray(j.tool_calls) ? j.tool_calls : [];
        const ranFingerprints = (call) => call?.name === 'run_command' && FINGERPRINT_CALL.test(asText(unquote(call?.args?.CommandLine)));
        if (cutShort(j, 'tool_calls')) {
          // The calls cannot be read whole: match none, and a fingerprints output before them is not the newest.
          cutCalls = `the tool call list (step ${j.step_index})`;
          if (seen) seen = { ...seen, cut: cutCalls };
        } else if (list.length) group = { calls: list.map(ranFingerprints), outputs: [] };
        // A reply not yet DONE may still change, so it cannot carry a verdict.
        const unread = cutShort(j, 'content') ? cutNote(`the reply (step ${j.step_index})`)
          : j.status !== 'DONE' ? `the reply (step ${j.step_index}) is not finished (status ${j.status ?? 'none'}), so it cannot carry a verdict` : null;
        if (typeof j.content === 'string' && j.content) onReply(j.content, j.model ?? null, j.created_at, unread);
      } else if (j.type === 'GENERIC' && group) group.outputs.push(j);
      continue;
    }
    const p = j.payload;
    if (p && typeof p === 'object') {
      tool = tool ?? 'codex';
      if (j.type === 'turn_context' && p.model) model = p.model;
      else if (j.type === 'event_msg' && p.type === 'thread_settings_applied' && p.thread_settings?.model) model = p.thread_settings.model;
      else if (j.type === 'response_item' && (p.type === 'function_call' || p.type === 'custom_tool_call')) onCall(p.call_id, p.arguments ?? p.input);
      else if (j.type === 'response_item' && (p.type === 'function_call_output' || p.type === 'custom_tool_call_output')) onOutput(p.call_id, p.output);
      else if (j.type === 'response_item' && p.type === 'message' && p.role === 'assistant') {
        onReply((Array.isArray(p.content) ? p.content : []).map((c) => c?.text ?? '').join('\n'), model, j.timestamp);
      } else if (j.type === 'event_msg' && p.type === 'agent_message') onReply(String(p.message ?? ''), model, j.timestamp);
      continue;
    }
    const m = j.message;
    if (!m || !Array.isArray(m.content)) continue;
    if (j.type === 'assistant' && m.model !== '<synthetic>') {
      tool = tool ?? 'claude';
      const id = m.id ?? j.uuid;
      for (const c of m.content) {
        if (c?.type === 'tool_use') onCall(c.id, c.input);
        else if (c?.type === 'text') {
          texts.set(id, `${texts.has(id) ? `${texts.get(id)}\n` : ''}${c.text ?? ''}`);
          onReply(texts.get(id), m.model, j.timestamp);
        }
      }
    } else if (j.type === 'user') {
      for (const c of m.content) if (c?.type === 'tool_result') onOutput(c.tool_use_id, c.content);
    }
  }
  endGroup();
  if (cutReply) throw new Error(cutReply);
  if (!verdict) throw new Error('the record has no "VERDICT: approve" or "VERDICT: changes needed" line in any reply of the reviewer');
  if (!verdict.seen && verdict.cutCalls) throw new Error(cutNote(verdict.cutCalls));
  if (!verdict.seen) throw new Error('the reviewer did not run "node scripts/receipt.mjs fingerprints" before its verdict');
  if (verdict.seen.cut) throw new Error(cutNote(verdict.seen.cut));
  if (!verdict.model) throw new Error('the record does not say which model wrote the verdict');
  const task = verdict.body.match(TASK)?.[1];
  if (!task) throw new Error('the verdict reply has no "TASK: <id>" line');
  const rulings = new Map();
  for (const r of verdict.body.matchAll(RULING)) rulings.set(r[1], r[2].toLowerCase());
  const newer = newerLines(verdict.body);
  const link = verdict.seen.rechecks.find((m) => normalizeTaskId(m[1]).toLowerCase() === normalizeTaskId(task).toLowerCase());
  return {
    tool,
    task,
    verdict: verdict.body.match(VERDICT)[1].toLowerCase(),
    model: verdict.model,
    at: verdict.at,
    fingerprints: verdict.seen.fingerprints,
    protectedTests: [...rulings].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([file, ruling]) => ({ file, ruling })),
    ...(verdict.seen.weakenings.length ? { weakenings: verdict.seen.weakenings } : {}),
    ...newer,
    ...(link ? { recheck: { receipt: link[2], uncovered: link[3] === 'none' ? [] : link[3].split(',') } } : {}),
  };
}

// The receipt for one record, with its keys in a fixed order (so a rebuilt one compares equal).
// A field the record has nothing for (weakenings and the four after it) is left out, never written
// empty, so a receipt made before the field existed still equals the one rebuilt from its record.
export function buildReceipt(text, sessionPath) {
  const s = parseSession(text);
  const receipt = { task: s.task, verdict: s.verdict, model: s.model, tool: s.tool, at: s.at, session: sessionPath, fingerprints: s.fingerprints, protectedTests: s.protectedTests };
  for (const key of OPTIONAL_FIELDS) if (s[key] !== undefined) receipt[key] = s[key];
  return receipt;
}

// docs/receipts/<task>-<first 8 hex of the core receipt's hash>.json: the same record, the same name.
// Excludes the additive "slice" metadata field so refreshing an older receipt keeps its exact filename.
export function receiptPath(receipt) {
  let core = receipt;
  if (receipt && typeof receipt === 'object' && !Array.isArray(receipt) && Object.hasOwn(receipt, 'slice')) {
    const { slice: _slice, ...rest } = receipt;
    core = rest;
  }
  return `${RECEIPT_DIR}${receipt.task}-${sha256(JSON.stringify(core)).slice(0, 8)}.json`;
}

// ---------- Fingerprints (git) ----------
// git(args, input) returns { code, stdout, stderr }; input, when given, goes to git's stdin.

const SHOW = ['--format=', '--no-color', '--no-ext-diff', '--no-textconv', '--binary'];

function patchId(diff, git) {
  if (!diff.trim()) return '';
  return git(['patch-id', '--verbatim'], diff).stdout.trim().split(/\s+/)[0] || '';
}

// The commits after baseRef that a receipt must cover: each code commit (one touching a file that
// is not paperwork or a receipt), and each merge whose result differs from git's own merge.
// isPaperwork(file) -> bool. protectedTests(nameStatusZ) -> [{ file }], the change's protected tests.
// Protection is walked commit by commit, oldest first, never read from the final difference. A
// commit's protected paths are the test files of the base commits it grew from (the boundary: the
// base, and any base commit merged in before it), so a file the branch itself added is free until
// a merge brings in a base commit that holds it too. A commit that edits, deletes, or renames away
// a protected path needs a ruling on that path, and a rename passes protection to the new name. A
// path stays protected after it is deleted, so bringing it back is an edit too. A merge is read by
// what was done by hand (--remerge-diff), the same change its fingerprint covers: the base side's
// own changes were reviewed when they merged to the base. Inside a merge git compares the result
// with a file full of conflict marks, so it often misses a rename; when a hand-resolved merge
// deletes a protected path, every test file it adds takes over the protection.
// Returns { list: [{ sha, kind, subject, fingerprint, protected: [file], files: [file], why? }] } or { fail }.
// files: every path the commit touched (for a merge: by hand), so a gate can tell which commit a rule is about.
export function neededCommits({ baseRef, tip = 'HEAD', git, isPaperwork, protectedTests }) {
  const log = git(['log', '--reverse', '--topo-order', '--format=%H%x1f%P%x1f%s', `${baseRef}..${tip}`]);
  if (log.code !== 0) return { fail: `cannot list the commits after ${baseRef}: ${log.stderr.trim()}` };
  const edges = git(['rev-list', '--boundary', `${baseRef}..${tip}`]);
  if (edges.code !== 0) return { fail: `cannot list the commits the branch grew from: ${edges.stderr.trim()}` };
  const isTest = (f) => protectedTests(`M\0${f}\0`).length > 0;
  const baseTests = new Map(); // boundary commit -> its test files
  for (const edge of edges.stdout.split('\n').filter((l) => l.startsWith('-'))) {
    const files = git(['ls-tree', '-r', '-z', '--name-only', edge.slice(1)]);
    if (files.code !== 0) return { fail: `cannot list the files of ${edge.slice(1, 8)}: ${files.stderr.trim()}` };
    baseTests.set(edge.slice(1), new Set(protectedTests(splitZ(files.stdout).map((f) => `M\0${f}\0`).join('')).map((t) => t.file)));
  }
  const grewFrom = new Map(); // commit after the base -> the boundary commits in its history
  const carried = new Set(); // names that took protection over from a protected path
  const list = [];
  for (const row of log.stdout.split('\n').filter(Boolean)) {
    const [sha, parents, subject] = row.split('\x1f');
    const from = new Set();
    for (const p of parents.split(' ').filter(Boolean)) for (const b of baseTests.has(p) ? [p] : grewFrom.get(p) ?? []) from.add(b);
    grewFrom.set(sha, from);
    const guarded = { has: (f) => carried.has(f) || [...from].some((b) => baseTests.get(b).has(f)) };
    const count = parents.split(' ').filter(Boolean).length;
    if (count > 2) {
      list.push({ sha, kind: 'merge', subject, fingerprint: '', protected: [], why: 'a merge of more than two branches has no fingerprint; merge one branch at a time' });
      continue;
    }
    const merge = count === 2;
    const diff = git(['show', ...(merge ? ['--remerge-diff'] : []), ...SHOW, sha]);
    const names = merge
      ? git(['show', '--remerge-diff', '--format=', '--name-status', '-z', '-M', sha])
      : git(['diff-tree', '--root', '--no-commit-id', '-r', '-z', '-M', '--name-status', sha]);
    if (diff.code !== 0 || names.code !== 0) return { fail: `cannot read commit ${sha.slice(0, 7)}: ${(diff.stderr || names.stderr).trim()}` };
    const parts = splitZ(names.stdout);
    const files = [];
    const moved = []; // [old name, new name] renames in this commit
    const added = [];
    let lost = false; // this commit deletes a protected path
    for (let i = 0; i < parts.length;) { // status, path, and for a rename or copy a second path
      const kind = parts[i].charAt(0);
      const old = parts[i + 1];
      const to = kind === 'R' || kind === 'C' ? parts[i + 2] : undefined;
      i += to === undefined ? 2 : 3;
      files.push(old, ...(to === undefined ? [] : [to]));
      if (kind === 'R') moved.push([old, to]);
      if (kind === 'A') added.push(old);
      if (kind === 'D' && guarded.has(old)) lost = true;
    }
    const touched = [...new Set(files.filter((f) => guarded.has(f)))].sort();
    for (const [old, to] of moved) if (guarded.has(old)) carried.add(to); // a protected test under a new name
    if (merge && lost) for (const f of added) if (isTest(f)) carried.add(f); // a rename git could not see
    if (files.every((f) => isPaperwork(f) || f.startsWith(RECEIPT_DIR))) continue; // includes git's own merges
    list.push({ sha, kind: merge ? 'merge' : 'commit', subject, fingerprint: patchId(diff.stdout, git), protected: touched, files: [...new Set(files)] });
  }
  return { list };
}

// What the reviewer's fingerprints command prints. The receipt reads the kit-fingerprint and
// kit-weakening lines back out of the session record.
// weakenings: the items from scripts/test-changes.mjs (collect), or undefined when testReasons is off.
// more.checklist: the rows of the change checklist that fit the change ([{ id, check }], from
// scripts/checklist.mjs), or undefined when changeChecklist is off. One "kit-checklist <id> <check this>"
// line each, for the reviewer to answer in the CHECKLIST part of its reply.
// more.level: { level, why } from scripts/review-level.mjs, or undefined when reviewLevels and
// securityReview are both off. One "kit-level <level> <why>" line, for the reviewer's LEVEL line.
// Text the builder wrote (a commit subject, a file name, a reason) is printed with the marker
// words broken up, so it can never add a kit- line of its own.
export function formatFingerprints(list, weakenings, more = {}) {
  const plain = (text) => String(text).replace(/kit-(fingerprint|weakening|checklist|level|recheck)/gi, 'kit $1');
  const lines = [list.length ? `Commits this review covers (${list.length}):` : 'No code commits after the base branch: nothing for a receipt to cover.'];
  for (const c of list) {
    lines.push(c.fingerprint ? `kit-fingerprint ${c.fingerprint} ${c.sha} ${c.kind.padEnd(8)}${plain(c.subject)}` : `cannot  ${c.sha} ${plain(c.subject)}: ${c.why}`);
  }
  const tests = [...new Set(list.flatMap((c) => c.protected))].sort();
  lines.push(tests.length ? `Protected tests to rule on by name (${tests.length}):` : 'Protected tests to rule on by name: none.');
  for (const t of tests) lines.push(`- ${plain(t)}`);
  if (weakenings) {
    lines.push(weakenings.length
      ? `Weakenings to rule on by name (${weakenings.length}): for each, write "- <file>: allowed" or "- <file>: refused", and why.`
      : 'Weakenings to rule on by name: none.');
  }
  for (const w of weakenings ?? []) {
    if (w.id) lines.push(`kit-weakening ${w.id} ${w.kind} ${plain(w.file)}`, `    spotted: ${plain(w.what)}`, `    builder's reason: ${plain(w.reason)}`);
    else lines.push(`not ready: ${plain(w.file)} (${w.kind}) has no reason from the builder yet (${plain(w.problem)}). A ruling made now will not count: stop and tell the head agent.`);
  }
  if (more.checklist) {
    lines.push(more.checklist.length
      ? `Change checklist rows to answer (${more.checklist.length}): under CHECKLIST in your reply, write "- <id>: ok", "- <id>: does not apply, <why>", or "- <id>: finding <n>" for each.`
      : 'Change checklist rows to answer: none.');
    for (const item of more.checklist) lines.push(`kit-checklist ${item.id} ${plain(item.check)}`);
  }
  if (more.level) {
    lines.push(`Review level: copy the level into your reply as "LEVEL: ${more.level.level}".${more.level.level === 'deep' ? ' A deep review ends with "SECURITY: clear" or "SECURITY: open".' : ''}`);
    lines.push(`kit-level ${more.level.level} ${plain(more.level.why)}`);
  }
  if (more.rechecks?.length) {
    lines.push(RECHECK_HEAD);
    for (const l of more.rechecks) lines.push(`kit-recheck ${l.task} ${l.receipt} ${l.uncovered.join(',') || 'none'}`);
  }
  return lines.join('\n');
}

// The recheck links: for each task, the latest receipt (by "at"; a missing time counts as earliest,
// and the path breaks ties) and the needed commits it did not cover, oldest first. A commit with no
// fingerprint is always uncovered. receipts: [{ path, receipt }]. neededList: neededCommits(...).list.
// Returns [{ task, receipt, uncovered }], sorted by task.
export function recheckLinks(receipts, neededList) {
  const key = ({ path, receipt }) => [typeof receipt.at === 'string' ? receipt.at : '', path];
  const latest = new Map();
  for (const entry of receipts) {
    const task = normalizeTaskId(entry.receipt?.task).toLowerCase();
    if (!task) continue;
    const old = latest.get(task);
    const [a, b] = [key(entry), old && key(old)];
    if (!old || a[0] > b[0] || (a[0] === b[0] && a[1] > b[1])) latest.set(task, entry);
  }
  return [...latest].sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([task, { path, receipt }]) => {
    const has = new Set((Array.isArray(receipt.fingerprints) ? receipt.fingerprints : []).map((f) => f?.fingerprint));
    return { task, receipt: path, uncovered: neededList.filter((c) => !has.has(c.fingerprint)).map((c) => c.sha) };
  });
}

// ---------- The merge gate ----------

// The model ids that may have written the code, compared by modelId: every builder and head agent
// named in any version of the settings' "models" handed in (the merge script hands in the branch's own
// and the base branch's). Such a model may review too, but only in a session of its own (startedAfter).
// null when no version names both a builder and a head agent, so the gate fails loud.
function writerModels(models) {
  const writers = new Set();
  let named = false;
  for (const m of [models].flat()) {
    const builder = modelOf(m?.builder ?? '');
    const heads = (m?.headAgent ?? []).map(modelOf).filter(Boolean);
    if (builder && heads.length) named = true;
    for (const id of [builder, ...heads]) if (id) writers.add(id);
  }
  return named ? writers : null;
}

// When a session record began, in ms: the earliest time any of its lines carries. A record that copies
// an older conversation (a fork, a resumed thread) carries that one's times, so it counts as that old.
// NaN when no line has a time.
export function sessionStart(text) {
  let first = NaN;
  for (const line of String(text).split('\n')) {
    let j;
    try { j = JSON.parse(line); } catch { continue; }
    for (const at of [j?.timestamp, j?.created_at, j?.payload?.timestamp]) {
      const t = typeof at === 'string' ? Date.parse(at) : NaN;
      if (Number.isFinite(t) && !(t >= first)) first = t;
    }
  }
  return first;
}

// Why a session may not judge a change its own model may have written, or null when it may. A session that wrote
// a commit began before that commit, so only a session begun after every commit it was shown is a
// fresh reviewer and not the author. Anything that cannot be dated is refused.
function notFresh(receipt, started, git) {
  if (!Number.isFinite(started)) return 'its session record does not say when it began';
  const commits = (Array.isArray(receipt.fingerprints) ? receipt.fingerprints : []).map((f) => f?.commit).filter(Boolean);
  if (!commits.length) return 'it was shown no commit, so nothing proves it began after the code was written';
  for (const sha of commits) {
    const at = git(['show', '-s', '--format=%ct', sha]);
    const ms = at.code === 0 ? Number(at.stdout.trim() || NaN) * 1000 : NaN;
    if (!Number.isFinite(ms)) return `commit ${sha.slice(0, 7)} it reviewed is gone, so nothing proves it began after that commit`;
    // git keeps whole seconds, so a session begun within the commit's own second proves nothing.
    if (started < ms + 1000) return `its session began before commit ${sha.slice(0, 7)} was written, or within the same second, so it may be the author`;
  }
  return null;
}
const SAME_MODEL = 'the same model as the builder or a head agent';

// Compares a freshly rebuilt receipt against a written receipt JSON. Allows the additive
// integer "slice" metadata field written by `receipt.mjs make` while keeping every
// session-derived field exact. When expectedSlice is given, an explicit written.slice must match it.
export function receiptMatches(fresh, written, expectedSlice = null) {
  if (!written || typeof written !== 'object' || Array.isArray(written)) return false;
  if (Object.hasOwn(written, 'slice')) {
    if (!Number.isInteger(written.slice) || written.slice < 0) return false;
    if (expectedSlice != null && written.slice !== expectedSlice) return false;
    const { slice: _slice, ...rest } = written;
    return JSON.stringify(fresh) === JSON.stringify(rest);
  }
  return JSON.stringify(fresh) === JSON.stringify(written);
}

// Codex moves a finished record from sessions/YYYY/MM/DD/<name>.jsonl to archived_sessions/<name>.jsonl.
// Where such a record would be now, or null for any other path.
export function archivedSessionPath(sessionPath) {
  if (typeof sessionPath !== 'string' || sessionPath.split('/').includes('..')) return null;
  const m = sessionPath.match(/^(.*)\/sessions\/\d{4}\/\d{2}\/\d{2}\/([^/]+\.jsonl)$/);
  return m && !m[2].includes('..') ? `${m[1]}/archived_sessions/${m[2]}` : null;
}

// Antigravity cuts long fields short in transcript.jsonl, naming them in the step's truncated_fields,
// and keeps them whole in transcript_full.jsonl beside it. Fills in only those fields, from the step
// with the same step_index and type in fullText. Every other line and field stays exactly as it is.
export function fillCutShortSteps(text, fullText) {
  const whole = new Map();
  for (const line of String(fullText ?? '').split('\n')) {
    try {
      const j = JSON.parse(line);
      if (Number.isInteger(j?.step_index)) whole.set(j.step_index, j);
    } catch { /* a torn line */ }
  }
  return String(text).split('\n').map((line) => {
    let j;
    try { j = JSON.parse(line); } catch { return line; }
    if (!Array.isArray(j?.truncated_fields) || !j.truncated_fields.length || !Number.isInteger(j.step_index)) return line;
    const w = whole.get(j.step_index);
    if (!w || w.type !== j.type) return line;
    // A field counts as whole only when the full step has it and does not mark it cut short too.
    const isWhole = (f) => Object.hasOwn(w, f) && !(Array.isArray(w.truncated_fields) && w.truncated_fields.includes(f));
    const out = { ...j };
    for (const f of j.truncated_fields) if (isWhole(f)) out[f] = w[f];
    const left = j.truncated_fields.filter((f) => !isWhole(f));
    if (left.length) out.truncated_fields = left;
    else delete out.truncated_fields;
    return JSON.stringify(out);
  }).join('\n');
}

const ANTIGRAVITY_TRANSCRIPT = /(^|\/)transcript\.jsonl$/;

// Reads a session record at its path or, only when that is gone, at its archived path: { text, path }
// with the path read. readFile(path) -> text; without it, the disk, where each path read must be a
// plain file, never a symlink. When neither can be read, throws the first error. For an Antigravity
// transcript.jsonl with steps cut short, fills them in from transcript_full.jsonl beside it, when that
// can be read (fillCutShortSteps); when it cannot, parseSession says so if the receipt needs it.
export function readSessionFile(sessionPath, readFile) {
  const read = readFile ?? ((p) => {
    if (!lstatSync(p).isFile()) throw new Error(`${p} is not a plain file`);
    return readFileSync(p, 'utf8');
  });
  if (typeof sessionPath === 'string' && ANTIGRAVITY_TRANSCRIPT.test(sessionPath)) {
    const text = read(sessionPath);
    if (!text.includes('"truncated_fields"')) return { text, path: sessionPath };
    let fullText = null;
    try { fullText = read(sessionPath.replace(ANTIGRAVITY_TRANSCRIPT, '$1transcript_full.jsonl')); } catch { /* left cut short */ }
    return { text: fullText === null ? text : fillCutShortSteps(text, fullText), path: sessionPath };
  }
  try {
    return { text: read(sessionPath), path: sessionPath };
  } catch (first) {
    const moved = first?.code === 'ENOENT' ? archivedSessionPath(sessionPath) : null;
    if (!moved) throw first;
    try {
      return { text: read(moved), path: moved };
    } catch (e) {
      throw e?.code === 'ENOENT' ? first : e;
    }
  }
}

// Re-reads a receipt's session record from disk and checks that nothing (counts, rulings, verdict)
// was hand-edited in the committed receipt JSON.
export function verifyReceiptRecord(written) {
  if (!written || typeof written.session !== 'string') return false;
  try {
    const fresh = buildReceipt(readSessionFile(written.session).text, written.session);
    return receiptMatches(fresh, written);
  } catch {
    return false;
  }
}

function expectedSliceForRef(tip, git) {
  const fromTip = branchSlice(tip);
  if (fromTip !== null) return fromTip;
  if (tip === 'HEAD') {
    const head = git(['symbolic-ref', '--short', '-q', 'HEAD']);
    if (head.code === 0) return branchSlice(head.stdout.trim());
  }
  return null;
}

function receiptIntroSlice(tip, path, git) {
  const first = git(['log', '-n', '1', '-m', '--first-parent', '--diff-filter=A', '--format=%s', tip, '--', path]);
  if (first.code === 0) {
    const s = subjectSlice(first.stdout.trim());
    if (s !== null) return s;
  }
  const any = git(['log', '-n', '1', '--diff-filter=A', '--format=%s', tip, '--', path]);
  if (any.code === 0) return subjectSlice(any.stdout.trim());
  return null;
}

// Every receipt file at the tip that `about` picks and that still matches its session record, read
// again right now: { list: [{ path, receipt, started }] } or { fail }. Why one was left out goes into notes.
function trueReceipts({ tip, git, readFile, notes, about, expectedSlice = undefined }) {
  const listed = git(['ls-tree', '-r', '-z', '--name-only', tip, '--', RECEIPT_DIR]);
  if (listed.code !== 0) return { fail: `cannot list ${RECEIPT_DIR}: ${listed.stderr.trim()}` };
  const refSlice = expectedSlice !== undefined ? expectedSlice : expectedSliceForRef(tip, git);
  const list = [];
  for (const path of splitZ(listed.stdout).filter((p) => p.endsWith('.json'))) {
    let r;
    try { r = JSON.parse(git(['show', `${tip}:${path}`]).stdout); } catch { notes.push(`${path}: not readable JSON; not counted`); continue; }
    if (!about(r)) continue; // about other commits or other weakenings
    let fresh;
    let started;
    try {
      const { text } = readSessionFile(r.session, readFile);
      fresh = buildReceipt(text, r.session);
      started = sessionStart(text);
    } catch (e) {
      notes.push(`${path}: its session record ${r.session} cannot be read again (${e.message}); not counted`);
      continue;
    }
    const wantSlice = refSlice ?? (Object.hasOwn(r, 'slice') ? receiptIntroSlice(tip, path, git) : null);
    if (!receiptMatches(fresh, r, wantSlice)) {
      notes.push(`${path}: does not match its session record; not counted. Make it again: node scripts/receipt.mjs make ${r.session}`);
      continue;
    }
    list.push({ path, receipt: r, started });
  }
  return { list };
}

// The reviews that count for the commits after baseRef. models: the settings' models. readFile(path) ->
// text, for reading each record again.
// Returns { needed, usable, notes } or { fail, notes }. needed: the commits a receipt must cover
// (neededCommits). usable: the receipts that hold the fingerprint of at least one of them, still match
// their session record, approve, and, when their model may have written the code (writerModels), come
// from a session begun after that code (notFresh).
// The merge script asks each of its review gates about these: the receipts gate (checkReceipts below),
// the checklist answers, the review level, and the security pass.
export function approvals({ baseRef, tip = 'HEAD', git, models, isPaperwork, protectedTests, readFile }) {
  const writers = writerModels(models);
  if (!writers) return { fail: SET_MODELS, notes: [] };
  const needed = neededCommits({ baseRef, tip, git, isPaperwork, protectedTests });
  if (needed.fail) return { fail: needed.fail, notes: [] };
  const notes = [];
  const want = new Set(needed.list.map((c) => c.fingerprint).filter(Boolean));
  const usable = [];
  if (want.size) {
    const read = trueReceipts({ tip, git, readFile, notes, about: (r) => Array.isArray(r?.fingerprints) && r.fingerprints.some((f) => want.has(f?.fingerprint)) });
    if (read.fail) return { fail: read.fail, notes };
    for (const { path, receipt: r, started } of read.list) {
      if (r.verdict !== 'approve') continue; // a round of review, not a pass
      if (writers.has(modelId(r.model))) {
        const why = notFresh(r, started, git);
        notes.push(`${path}: written by ${r.model}, ${SAME_MODEL}; ${why ? `not counted: ${why}. Start a fresh reviewer` : 'counted, since its session began after the code was written'}`);
        if (why) continue;
      }
      usable.push(r);
    }
  }
  return { needed: needed.list, usable, notes };
}

// Returns { uncovered: [commit + why], covered, notes } or { fail, notes }.
export function checkReceipts(args) {
  const counted = approvals(args);
  if (counted.fail) return counted;
  const { usable, notes } = counted;
  const needed = { list: counted.needed };
  const uncovered = [];
  for (const c of needed.list) {
    const hits = usable.filter((r) => c.fingerprint && r.fingerprints.some((f) => f.fingerprint === c.fingerprint));
    const ruled = (r) => c.protected.filter((file) => !r.protectedTests.some((t) => t.file === file));
    if (hits.some((r) => !ruled(r).length)) continue;
    const why = c.why ?? (hits.length
      ? `the approving receipt does not rule on the protected test ${ruled(hits[0]).join(', ')}`
      : 'no approving receipt from a fresh reviewer');
    uncovered.push({ ...c, why });
  }
  return { uncovered, covered: needed.list.length - uncovered.length, notes };
}

// The rulings on weakenings. items: [{ file, id }] from scripts/test-changes.mjs, each with its reason.
// A ruling counts when its receipt still matches its session record, the reviewer was shown that
// item's id (the same kind, file, reason, and file contents), the reply rules on the file by name, and
// a model that may have written the change ruled in a session begun after it (notFresh). The verdict may be either one: a reviewer
// can allow a test change and still ask for other fixes. The newest ruling wins; at the same time,
// "refused" wins.
// Returns { rulings, notes } or { fail, notes }. rulings[i] goes with items[i]:
//   { ruling: 'allowed' | 'refused' | null, ruledBy: model or null, why: plain text when null }.
export function checkWeakenings({ items, tip = 'HEAD', git, models, readFile }) {
  const writers = writerModels(models);
  if (!writers) return { fail: SET_MODELS, notes: [] };
  const notes = [];
  const want = new Set(items.map((i) => i.id).filter(Boolean));
  const read = want.size ? trueReceipts({ tip, git, readFile, notes, about: (r) => Array.isArray(r?.weakenings) && r.weakenings.some((id) => want.has(id)) }) : { list: [] };
  if (read.fail) return { fail: read.fail, notes };
  const when = (r) => Date.parse(r.at) || 0;
  const rulings = items.map((item) => {
    const none = (why) => ({ ruling: null, ruledBy: null, why });
    const saw = read.list.filter((x) => x.receipt.weakenings.includes(item.id));
    if (!saw.length) return none('no reviewer has ruled on this exact change and reason');
    const named = saw.map(({ receipt: r, started }) => ({ r, started, word: r.protectedTests.find((t) => t.file === item.file)?.ruling })).filter((x) => x.word);
    if (!named.length) return none('a reviewer was shown this change but did not rule on it by name');
    const stale = (x) => (writers.has(modelId(x.r.model)) ? notFresh(x.r, x.started, git) : null);
    const other = named.filter((x) => !stale(x));
    if (!other.length) return none(`the only ruling is by ${named[0].r.model}, ${SAME_MODEL}, and ${stale(named[0])}; a fresh reviewer must rule`);
    other.sort((a, b) => when(b.r) - when(a.r) || Number(ALLOWS.includes(a.word)) - Number(ALLOWS.includes(b.word)));
    return { ruling: ALLOWS.includes(other[0].word) ? 'allowed' : 'refused', ruledBy: other[0].r.model, why: '' };
  });
  return { rulings, notes };
}

// Stable identity for one review round. Refreshing a receipt after its session file moves keeps
// task, at, and model identical so it counts once, while a later review reusing the same TASK id
// has a new timestamp and counts as a new round.
export function roundKey(receipt) {
  if (!receipt || typeof receipt.task !== 'string' || !receipt.task) return null;
  if (typeof receipt.at === 'string' && receipt.at) return `round:${receipt.task}|${receipt.at}|${typeof receipt.model === 'string' ? receipt.model : ''}`;
  return `task:${receipt.task}`;
}

// Normalizes a task id by stripping trailing round markers (-r1, _R2, .r3, -round2) so renaming
// TASK: each round cannot evade the per-task review cap. Bare ids like "1" stay unchanged.
export function normalizeTaskId(task) {
  if (typeof task !== 'string') return '';
  const trimmed = task.trim();
  if (!trimmed) return '';
  const stripped = trimmed.replace(/(?:[-_.]r(?:ound)?[-_]?\d+)+$/i, '');
  return stripped || trimmed;
}

// Slice number (whole number) from a branch name alone, else null.
export function branchSlice(branch) {
  const m = String(branch || '').match(/(?:^|\/)(\d{3})(?=-|$)/);
  return m ? Number(m[1]) : null;
}

// Slice number (whole number) from a commit or merge subject, else null.
export function subjectSlice(subject) {
  const s = String(subject || '');
  const branch = s.match(/(?:^|[\s/'"])(?:build|lead|design|fix|feat|chore|review)\/(\d{3,4})(?=-|['"\s/]|$)/i);
  if (branch) return Number(branch[1]);
  const conv = s.match(/^\s*(?:docs|feat|fix|chore|refactor|test|build|ci|perf|style)\((\d{3,4})(?:[-)\s]|$)/i);
  if (conv) return Number(conv[1]);
  const named = s.match(/\bslice\s+0*(\d{1,4})\b/i);
  if (named) return Number(named[1]);
  return null;
}

// Slice number (whole number) from a branch name or task id, else null.
export function sliceNumberOf(branch, task) {
  const fromBranch = branchSlice(branch);
  if (fromBranch !== null) return fromBranch;
  const fromTask = String(task || '').match(/(?:^|[-/])(\d{3})(?=-|$)/);
  return fromTask ? Number(fromTask[1]) : null;
}

// Splits extraReviewRoundSlices into whole-slice waivers (slice ids) and one-round grants ("NNN:R").
// Anything else is left out here; scripts/check-plans.mjs refuses it in the settings.
export function splitRoundExceptions(list) {
  const slices = [];
  const grants = [];
  if (!Array.isArray(list)) return { slices, grants };
  for (const entry of list) {
    if (Number.isInteger(entry)) {
      slices.push(entry);
      continue;
    }
    const m = typeof entry === 'string' ? entry.match(ROUND_EXCEPTION) : null;
    if (m) grants.push({ slice: Number(m[1]), round: Number(m[2]) });
  }
  return { slices, grants };
}

const timeOrFirst = (receipt) => {
  const t = Date.parse(receipt?.at);
  return Number.isFinite(t) ? t : -Infinity;
};

// The one order of review rounds everywhere: by time (a missing or bad time first), then by round
// key, the larger key later. It numbers a slice's rounds, picks the latest round, and orders the
// rounds before a grace round, so a tie never depends on the order receipts are read.
const byTimeThenKey = (a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

// Numbers the distinct review rounds of one slice from 1, by review time (a missing or bad time
// first), then by round key, so the read order never changes a number. A round whose number a grant
// names for this slice is granted; no grant applies without a slice number. keyOf gives a receipt's
// round key (default roundKey, or the whole receipt when it has no task).
// Returns [{ key, receipt, number, granted }].
export function sliceRounds(receipts, { slice = null, grants = [], keyOf = (r) => roundKey(r) ?? `receipt:${JSON.stringify(r)}` } = {}) {
  const byKey = new Map();
  for (const receipt of Array.isArray(receipts) ? receipts : []) {
    const key = keyOf(receipt);
    if (!byKey.has(key)) byKey.set(key, receipt);
  }
  const granted = new Set(slice === null ? [] : grants.filter((g) => g.slice === slice).map((g) => g.round));
  return [...byKey]
    .map(([key, receipt]) => ({ key, receipt, ts: timeOrFirst(receipt) }))
    .sort(byTimeThenKey)
    .map(({ key, receipt }, i) => ({ key, receipt, number: i + 1, granted: granted.has(i + 1) }));
}

// The exact "NNN:R" entry that allows one round of a slice, or null when none can: no slice number,
// a slice past 999 (an entry names a 3-digit slice), or no round number from 1.
export function formatRoundException(slice, round) {
  if (!Number.isInteger(slice) || slice < 0 || slice > 999 || !Number.isInteger(round) || round < 1) return null;
  return `${String(slice).padStart(3, '0')}:${round}`;
}
const NO_ROUND_ENTRY = 'No one-round entry can apply, because this receipt has no slice number.';
// Why no "NNN:R" entry can allow a round of this slice.
export const noRoundEntry = (slice) => (Number.isInteger(slice) && (slice < 0 || slice > 999)
  ? `No one-round entry can apply for slice ${slice}, because an entry names a 3-digit slice (000 to 999).`
  : NO_ROUND_ENTRY);

const cut = (s, n) => { const t = String(s ?? ''); return t.length <= n ? t : `${t.slice(0, n - 3)}...`; };

// The ask auto-filed when a branch or task hits a review round cap (same shape as merge-pr's parkedAsk).
// entry is the exact "NNN:R" round to allow, or null when none can (see noRoundEntry for slice).
// baseBranch is the configured base branch, where the entry goes.
export function reviewCapAsk({ branch, round, maxRounds, task = null, entry = null, baseBranch = null, slice = null }) {
  const none = noRoundEntry(slice);
  const where = cut(branch || 'current branch', 100);
  const scope = task ? `for task ${cut(task, 60)} on ${where}` : `on ${where}`;
  return {
    title: 'What should happen to a branch past the review cap?',
    why: `Review round ${round} passed the ${maxRounds}-round limit (REV-6) ${scope}, so the agent was told to stop patching it.`,
    blocks: cut(branch || 'current branch', 120),
    options: [
      'A: Simplify the design and restart on a clean branch',
      'B: Split the task into smaller pull requests',
      entry
        ? `C: Add "${entry}" to extraReviewRoundSlices in scripts/kit.config.json on ${baseBranch || 'the base branch'} and continue`
        : `C: None: ${none.charAt(0).toLowerCase()}${none.slice(1, -1)}`,
    ],
  };
}

// Reads every receipt file added on this branch since baseRef (committed plus optional working tree).
// Returns { entries: [{ path, receipt }] } or { fail }.
function readBranchReceipts({ baseRef, tip = 'HEAD', git, root = null, excludePath = null, includeWorkingTree = true }) {
  const paths = new Set();
  if (baseRef) {
    const fork = git(['merge-base', baseRef, tip]);
    if (fork.code !== 0 || !fork.stdout.trim()) return { fail: `cannot find where ${tip} left ${baseRef}: ${(fork.stderr || 'no common commit').trim()}` };
    const added = git(['diff', '--name-only', '-z', '--no-renames', '--diff-filter=A', fork.stdout.trim(), tip, '--', RECEIPT_DIR]);
    if (added.code !== 0) return { fail: `cannot list receipts after ${baseRef}: ${added.stderr.trim()}` };
    for (const p of splitZ(added.stdout)) if (p.endsWith('.json')) paths.add(p);
  }
  const deleted = new Set();
  if (includeWorkingTree) {
    const st = git(['status', '--porcelain', '-z', '--', RECEIPT_DIR]);
    if (st.code !== 0) return { fail: `cannot check working tree receipts: ${st.stderr.trim()}` };
    const entries = splitZ(st.stdout);
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (entry.length < 4) continue;
      const code = entry.slice(0, 2);
      const p = entry.slice(3);
      if (code[0] === 'R' || code[0] === 'C' || code[1] === 'R' || code[1] === 'C') i++;
      if (!p.endsWith('.json')) continue;
      if (code.includes('D')) deleted.add(p);
      else paths.add(p);
    }
  }
  for (const p of deleted) paths.delete(p);
  if (excludePath) paths.delete(excludePath);
  const entries = [];
  for (const p of paths) {
    let raw;
    if (root && existsSync(join(root, p))) {
      try {
        raw = readFileSync(join(root, p), 'utf8');
      } catch (e) {
        return { fail: `cannot read receipt ${p}: ${e.message}` };
      }
    } else {
      const shown = git(['show', `${tip}:${p}`]);
      if (shown.code !== 0) return { fail: `cannot read receipt ${p}: ${(shown.stderr || 'git show failed').trim()}` };
      raw = shown.stdout;
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      return { fail: `receipt ${p} is not valid JSON: ${e.message}` };
    }
    entries.push({ path: p, receipt: parsed });
  }
  return { entries };
}

// Resolves which slice a receipt belongs to: explicit integer slice first, then branch name, then legacy task id.
export function receiptSliceOf(parsed) {
  if (!parsed || typeof parsed !== 'object') return null;
  if (Number.isInteger(parsed.slice)) return parsed.slice;
  if (typeof parsed.branch === 'string') {
    const fromBranch = branchSlice(parsed.branch);
    if (fromBranch !== null) return fromBranch;
  }
  if (typeof parsed.task === 'string') {
    const fromTask = sliceNumberOf(null, parsed.task);
    if (fromTask !== null) return fromTask;
  }
  return null;
}

// Distinct review rounds already added on this branch since baseRef (committed plus uncommitted
// new files under docs/receipts/). Every completed review (including "changes needed" rounds)
// counts; replacement receipts for a moved session file share task + at + model and count once.
// excludePath and excludeKey keep re-running or replacing an existing round idempotent.
// Returns { count, hasRound } or { fail }.
export function countBranchReceipts({ baseRef, tip = 'HEAD', git, root = null, excludePath = null, excludeKey = null, includeWorkingTree = true, includeEntries = false }) {
  const read = readBranchReceipts({ baseRef, tip, git, root, excludePath, includeWorkingTree });
  if (read.fail) return { fail: read.fail };
  const rounds = new Map();
  let hasRound = false;
  for (const { path: p, receipt: parsed } of read.entries) {
    const k = roundKey(parsed) ?? `path:${p}`;
    if (excludeKey && k === excludeKey) {
      hasRound = true;
      continue;
    }
    if (!rounds.has(k)) rounds.set(k, parsed);
  }
  return includeEntries
    ? { count: rounds.size, hasRound, entries: [...rounds.values()] }
    : { count: rounds.size, hasRound };
}

// Distinct review rounds for the same normalized task id already added on this branch since
// baseRef, using the same roundKey dedup as countBranchReceipts.
// Returns { count, hasRound } (or { count, hasRound, entries } when includeEntries is true) or { fail }.
export function countTaskReceipts({ baseRef, tip = 'HEAD', task, git, root = null, excludePath = null, excludeKey = null, includeWorkingTree = true, includeEntries = false }) {
  const target = normalizeTaskId(task).toLowerCase();
  if (!target) return includeEntries ? { count: 0, hasRound: false, entries: [] } : { count: 0, hasRound: false };
  const read = readBranchReceipts({ baseRef, tip, git, root, excludePath, includeWorkingTree });
  if (read.fail) return { fail: read.fail };
  const rounds = new Map();
  let hasRound = false;
  for (const { path: p, receipt: parsed } of read.entries) {
    if (normalizeTaskId(parsed?.task).toLowerCase() !== target) continue;
    const k = roundKey(parsed) ?? `path:${p}`;
    if (excludeKey && k === excludeKey) {
      hasRound = true;
      continue;
    }
    if (!rounds.has(k)) rounds.set(k, parsed);
  }
  return includeEntries
    ? { count: rounds.size, hasRound, entries: [...rounds.values()] }
    : { count: rounds.size, hasRound };
}

// One non-repeatable convergence grace round (+1 past maxTaskReviewRounds or maxReviewRounds,
// at most one per slice) so a converging tail or a post-approval check fix does not park a slice
// unnecessarily, while flat/rising spirals, single-round unproved counts, and refused/weakened
// test rulings still hard-STOP.
export function evaluateGraceRound(
  priorReceipts,
  {
    maxTaskRounds = DEFAULT_MAX_TASK_REVIEW_ROUNDS,
    maxRounds = DEFAULT_MAX_REVIEW_ROUNDS,
    taskRound = null,
    effectiveRound = null,
    priorGraceUsed = false,
  } = {},
) {
  if (priorGraceUsed) {
    return { allowed: false, reason: 'a grace round was already used in this slice' };
  }
  if (!Array.isArray(priorReceipts) || priorReceipts.length === 0) {
    return { allowed: false, reason: 'no prior task receipts to prove convergence' };
  }
  if (maxTaskRounds !== null && taskRound !== null && taskRound > maxTaskRounds + 1) {
    return { allowed: false, reason: 'grace round already used for this task' };
  }
  if (maxRounds > 0 && effectiveRound !== null && effectiveRound > maxRounds + 1) {
    return { allowed: false, reason: 'grace round already used for this slice' };
  }
  const sorted = priorReceipts
    .map((r, i) => ({ r, i, ts: timeOrFirst(r) }))
    .sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : a.i - b.i))
    .map((x) => x.r);
  const prev = sorted[sorted.length - 1];
  if (Array.isArray(prev?.protectedTests) && prev.protectedTests.some((t) => t?.ruling === 'refused' || t?.ruling === 'weakened')) {
    return { allowed: false, reason: 'prior round refused a protected test weakening' };
  }
  const prevImp = prev?.counts?.important;
  if (typeof prevImp !== 'number' || !Number.isInteger(prevImp) || prevImp < 0) {
    return { allowed: false, reason: 'prior round has no COUNT line to prove convergence' };
  }
  if (prevImp > 2) {
    return { allowed: false, reason: `${prevImp} important findings remain (grace requires <= 2)` };
  }
  if (prevImp === 0) {
    return {
      allowed: true,
      reason: prev?.verdict === 'approve'
        ? 'prior round approved with 0 important (post-approval check fix)'
        : 'zero important findings left on prior round',
    };
  }
  if (sorted.length < 2) {
    return { allowed: false, reason: 'need at least 2 prior rounds to prove convergence when important findings remain' };
  }
  const firstImp = sorted[0]?.counts?.important;
  const prevPrevImp = sorted[sorted.length - 2]?.counts?.important;
  if (typeof firstImp !== 'number' || typeof prevPrevImp !== 'number') {
    return { allowed: false, reason: 'earlier rounds lack COUNT lines to prove convergence' };
  }
  if (prevImp <= prevPrevImp && prevImp < firstImp) {
    return { allowed: true, reason: `converging tail (${firstImp} -> ${prevImp} important)` };
  }
  return { allowed: false, reason: `important findings did not converge (${firstImp} -> ${prevPrevImp} -> ${prevImp})` };
}

// Maps each receipt path under docs/receipts/ on baseRef to the slice number from its introducing
// merge or commit subject, using one first-parent git log pass and falling back to full history
// only for paths whose first-parent subject did not name a slice.
export function baseReceiptSlicesFromGit(baseRef, git, neededPaths = null) {
  const map = new Map();
  const parseLog = (stdout) => {
    let curSlice = null;
    const seen = new Set();
    for (const rawLine of String(stdout || '').split('\n')) {
      if (rawLine.startsWith('COMMIT:')) {
        curSlice = subjectSlice(rawLine.slice(7));
        continue;
      }
      const p = rawLine.trim();
      if (!p.endsWith('.json') || seen.has(p)) continue;
      seen.add(p);
      if (curSlice !== null && !map.has(p)) map.set(p, curSlice);
    }
  };
  const first = git(['log', '-m', '--first-parent', '--name-only', '--diff-filter=A', '--format=format:COMMIT:%s', baseRef, '--', RECEIPT_DIR]);
  if (first.code === 0) parseLog(first.stdout);
  const needsFallback = neededPaths ? neededPaths.some((p) => !map.has(p)) : first.code !== 0;
  if (needsFallback) {
    const all = git(['log', '--name-only', '--diff-filter=A', '--format=format:COMMIT:%s', baseRef, '--', RECEIPT_DIR]);
    if (all.code === 0) parseLog(all.stdout);
  }
  return map;
}

// Distinct review rounds for a slice across both:
//   1. receipts added on the current branch since baseRef (same as countBranchReceipts), and
//   2. receipts already on baseRef under docs/receipts/ belonging to this slice.
// Uses git history to map legacy receipts on baseRef without running git show on unrelated slices,
// and counts receipts whose introducing git commit maps to `slice` even if written.slice was edited.
// Uses roundKey dedup across both sets so refreshed or moved receipts never double-count.
// Returns { count, hasRound } or { fail }.
export function countSliceReceipts({ baseRef, tip = 'HEAD', slice, git, root = null, excludePath = null, excludeKey = null, includeWorkingTree = true, filterBranchBySlice = false, includeEntries = false }) {
  const read = readBranchReceipts({ baseRef, tip, git, root, excludePath, includeWorkingTree });
  if (read.fail) return { fail: read.fail };
  const rounds = new Map();
  let hasRound = false;
  const addEntry = (p, parsed) => {
    const k = roundKey(parsed) ?? `path:${p}`;
    if (excludeKey && k === excludeKey) {
      hasRound = true;
      return;
    }
    if (!rounds.has(k)) rounds.set(k, parsed);
  };
  for (const { path: p, receipt: parsed } of read.entries) {
    if (filterBranchBySlice && receiptSliceOf(parsed) !== slice) continue;
    addEntry(p, parsed);
  }
  if (baseRef && Number.isInteger(slice)) {
    const listed = git(['ls-tree', '-r', '-z', '--name-only', baseRef, '--', RECEIPT_DIR]);
    if (listed.code !== 0) return { fail: `cannot list ${RECEIPT_DIR} on ${baseRef}: ${listed.stderr.trim()}` };
    const basePaths = splitZ(listed.stdout).filter((p) => p.endsWith('.json'));
    const historySlices = basePaths.length ? baseReceiptSlicesFromGit(baseRef, git, basePaths) : new Map();
    for (const p of basePaths) {
      if (excludePath && p === excludePath) {
        hasRound = true;
        continue;
      }
      const historySlice = historySlices.has(p) ? historySlices.get(p) : null;
      if (historySlice !== null && historySlice !== slice) continue;
      const shown = git(['show', `${baseRef}:${p}`]);
      if (shown.code !== 0) return { fail: `cannot read receipt ${p} on ${baseRef}: ${(shown.stderr || 'git show failed').trim()}` };
      let parsed;
      try {
        parsed = JSON.parse(shown.stdout);
      } catch (e) {
        return { fail: `receipt ${p} on ${baseRef} is not valid JSON: ${e.message}` };
      }
      if (historySlice === slice || (historySlice === null && receiptSliceOf(parsed) === slice)) addEntry(p, parsed);
    }
  }
  return includeEntries
    ? { count: rounds.size, hasRound, entries: [...rounds.values()] }
    : { count: rounds.size, hasRound };
}

// ---------- Review round caps (REV-6): one count for make and the merge script ----------

// Every review round that bears on the caps. On a slice branch each branch round belongs to the
// branch's slice; elsewhere to the slice its receipt names. Rounds go in (slice, task) buckets, so
// a bare task id like "1" never pools across slices. Base receipts count only for slices the branch
// touched; an unsliced base receipt never counts, it only marks that round as not new to the branch.
// A round's key carries its slice, so two slices' reviews that share task, at, and model are two rounds.
// Off a slice branch, a round of a slice with an old whole-slice number (isWaived) is left out of the
// branch rounds, in make and at merge time alike.
function collectReviewRounds({ baseRef, tip, git, root, includeWorkingTree, onSlice, candidate, isWaived }) {
  const read = readBranchReceipts({ baseRef, tip, git, root, excludePath: candidate?.path ?? null, includeWorkingTree });
  if (read.fail) return { fail: read.fail };
  const roundsBySlice = new Map(); // slice -> Map of round key -> its first receipt, branch and base
  const branchRounds = new Set(); // round keys added on this branch (off a slice branch, waived slices left out)
  const baseKeys = new Set(); // round keys on the base branch
  const buckets = new Map(); // "<slice|none>:<task>" -> { id, label, slice, rounds: Map<key, receipt[]>, onBranch: Set, onBase: Set }
  const seen = new Set();
  const keyOf = (path, receipt, slice) => `${slice ?? 'none'}#${roundKey(receipt) ?? `path:${path}`}`;
  const bucketOf = (receipt, slice, create) => {
    const label = normalizeTaskId(receipt?.task);
    if (!label) return null;
    const id = `${slice ?? 'none'}:${label.toLowerCase()}`;
    if (!buckets.has(id) && create) buckets.set(id, { id, label, slice, rounds: new Map(), onBranch: new Set(), onBase: new Set() });
    return buckets.get(id) ?? null;
  };
  const add = (path, receipt, slice, fromBranch) => {
    const key = keyOf(path, receipt, slice);
    seen.add(key);
    if (slice !== null) {
      if (!roundsBySlice.has(slice)) roundsBySlice.set(slice, new Map());
      if (!roundsBySlice.get(slice).has(key)) roundsBySlice.get(slice).set(key, receipt);
    }
    if (fromBranch && (onSlice !== null || !isWaived(slice))) branchRounds.add(key);
    if (!fromBranch) baseKeys.add(key);
    const bucket = bucketOf(receipt, slice, true);
    if (!bucket) return { key, bucket };
    if (!bucket.rounds.has(key)) bucket.rounds.set(key, []);
    bucket.rounds.get(key).push(receipt);
    (fromBranch ? bucket.onBranch : bucket.onBase).add(key);
    return { key, bucket };
  };
  const wanted = new Set(onSlice !== null ? [onSlice] : []);
  let hasUnsliced = false;
  for (const { path, receipt } of read.entries) {
    const slice = onSlice ?? receiptSliceOf(receipt);
    if (slice === null) hasUnsliced = true;
    else wanted.add(slice);
    add(path, receipt, slice, true);
  }
  let cand = null;
  let alreadyCounted = false;
  if (candidate) {
    const slice = onSlice ?? receiptSliceOf(candidate.receipt);
    if (slice === null) hasUnsliced = true;
    else wanted.add(slice);
    alreadyCounted = seen.has(keyOf(candidate.path, candidate.receipt, slice));
    cand = { slice, ...add(candidate.path, candidate.receipt, slice, true) };
  }
  if (wanted.size || hasUnsliced) {
    const listed = git(['ls-tree', '-r', '-z', '--name-only', baseRef, '--', RECEIPT_DIR]);
    if (listed.code !== 0) return { fail: `cannot list ${RECEIPT_DIR} on ${baseRef}: ${listed.stderr.trim()}` };
    const basePaths = splitZ(listed.stdout).filter((p) => p.endsWith('.json'));
    const history = basePaths.length ? baseReceiptSlicesFromGit(baseRef, git, basePaths) : new Map();
    for (const p of basePaths) {
      if (candidate && p === candidate.path) {
        alreadyCounted = true;
        continue;
      }
      const historySlice = history.get(p) ?? null;
      if (historySlice !== null && !wanted.has(historySlice)) continue;
      const shown = git(['show', `${baseRef}:${p}`]);
      if (shown.code !== 0) return { fail: `cannot read receipt ${p} on ${baseRef}: ${(shown.stderr || 'git show failed').trim()}` };
      let parsed;
      try {
        parsed = JSON.parse(shown.stdout);
      } catch (e) {
        return { fail: `receipt ${p} on ${baseRef} is not valid JSON: ${e.message}` };
      }
      const slice = historySlice ?? receiptSliceOf(parsed);
      if (slice === null) {
        bucketOf(parsed, null, false)?.onBase.add(keyOf(p, parsed, null));
        continue;
      }
      if (!wanted.has(slice)) continue;
      const { key } = add(p, parsed, slice, false);
      if (candidate && key === cand.key) alreadyCounted = true;
    }
  }
  return { roundsBySlice, branchRounds, baseKeys, buckets, wanted, cand, alreadyCounted };
}

// A round's time, as sliceRounds reads it (copies of one round share it).
const roundTime = (copies) => timeOrFirst(copies[0]);

// Whether round x comes after round best, in the one order (byTimeThenKey).
const beats = (x, best) => !best || byTimeThenKey(x, best) > 0;

// The latest round across some buckets (see beats). onlyNew skips rounds that are not new to this
// branch; skip is a set of round keys to leave out.
function latestRound(buckets, onlyNew = false, skip = null) {
  let best = null;
  for (const bucket of buckets) {
    for (const [key, copies] of bucket.rounds) {
      if (skip?.has(key)) continue;
      const ts = roundTime(copies);
      const isNew = bucket.onBranch.has(key) && !bucket.onBase.has(key);
      if (onlyNew && !isNew) continue;
      if (beats({ ts, isNew, key }, best)) best = { bucket, key, ts, isNew };
    }
  }
  return best;
}

// The one review round count and cap check (REV-6), shared by `make` and scripts/merge-pr.mjs.
// make passes candidate: { path, receipt } (the receipt about to be written) and checks only the
// caps that receipt adds to: its task, any task of its slice whose count rose, its slice, and the
// branch. The merge script passes no candidate and checks every task the branch touched or whose
// count rose, every slice, and the branch. Both check task limits first.
// extraSlices is the base branch's extraReviewRoundSlices: a slice id waives that slice at merge
// time only, never in make; off a slice branch its rounds are no branch rounds in either caller.
// "NNN:R" grants round R of slice NNN. In make, on a slice with an old slice id, each cap is judged
// against its count without make's round (the slice numbered again without it), so rounds made
// under the old id that are already over a cap do not block make, while a round that raises a count
// (a new round, or one that takes a grant from another round) is judged as usual.
// sliceRounds numbers every round of the slice (base, branch, and make's candidate). A granted round counts toward no limit: not its slice, its task, or
// the branch. Both callers judge a cap the same way: a count one past it passes only as a grace
// round, which is the latest counted round in that cap's scope, new to this branch, in the only task
// over its own cap. Grace judges it on every earlier round of its task, granted ones too, and the
// latest round of all in the scope (the grace round, or a granted round after it) must be an
// approval unless it is make's candidate. At merge time those receipts must match their records
// (verifyReceiptRecord). A scope where this branch does not raise the count the base branch had
// alone (numbered alone, with the same grants) keeps that count, judged when it merged; only its
// latest round, when this branch added it, must still be an approval that matches its record.
// Counts are for the latest round added on this branch, the same in make and merge (make's
// candidate when none is new); a violation's count is for the cap it broke. The candidate* fields
// are make's own round (its slice, the branch, its task), for the lines make prints; null at merge time.
// When make stops on another task's limit, candidateCountsSummary has that task's count instead.
// In make, usedGrace is only for a cap make's own round adds to, never another task's grace round.
// Returns { ok, slice, branchRound, sliceRound, effectiveRound, taskRound, candidateTaskRound,
// candidateEffectiveRound, candidateCountsSummary, alreadyCounted, usedGrace, violation, entry,
// countsSummary } or { fail }. violation is null or
// { kind: 'task' | 'rounds', count, max, slice, task? }; slice null there means "on this branch".
// entry is the exact "NNN:R" that allows the refused round (make's candidate unless already granted,
// else the latest counted round in the broken cap's scope, for the branch limit one this branch
// added), or null with no violation or when none can apply; noEntry then says why.
export function checkReviewRoundCaps({
  baseRef,
  tip = 'HEAD',
  git,
  root = null,
  includeWorkingTree = true,
  branchSlice: onSlice = null,
  candidate = null,
  maxRounds = DEFAULT_MAX_REVIEW_ROUNDS,
  maxTaskRounds = DEFAULT_MAX_TASK_REVIEW_ROUNDS,
  graceAllowed = DEFAULT_GRACE_REVIEW_ROUND,
  extraSlices = [],
  verifyReceiptRecord = null,
}) {
  const { slices: waivedSlices, grants } = splitRoundExceptions(extraSlices);
  const waived = new Set(waivedSlices);
  const isWaived = (slice) => slice !== null && waived.has(slice);
  const exempt = (slice) => !candidate && isWaived(slice);
  const taskCap = maxTaskRounds > 0 ? maxTaskRounds : null;
  const roundCap = maxRounds > 0 ? maxRounds : null;
  const c = collectReviewRounds({ baseRef, tip, git, root, includeWorkingTree, onSlice, candidate, isWaived });
  if (c.fail) return { fail: c.fail };

  // Number every round of each slice; the rounds a grant names count toward no limit. Numbering the
  // base branch's rounds alone the same way gives the counts the base branch had before this branch.
  const numbers = new Map(); // round key -> its "NNN:R" entry, or null when none can apply
  const granted = new Set(); // round keys
  const baseGranted = new Set(); // round keys granted when the base branch's rounds are numbered alone
  for (const [s, rounds] of c.roundsBySlice) {
    if (exempt(s)) continue;
    const keyFor = new Map([...rounds].map(([key, receipt]) => [receipt, key]));
    const keyOf = (r) => keyFor.get(r);
    for (const x of sliceRounds([...rounds.values()], { slice: s, grants, keyOf })) {
      numbers.set(x.key, formatRoundException(s, x.number));
      if (x.granted) granted.add(x.key);
    }
    const onBase = [...rounds].filter(([key]) => c.baseKeys.has(key)).map(([, receipt]) => receipt);
    for (const x of sliceRounds(onBase, { slice: s, grants, keyOf })) if (x.granted) baseGranted.add(x.key);
  }
  const counted = (keys, skip = granted) => {
    let n = 0;
    for (const key of keys) if (!skip.has(key)) n++;
    return n;
  };
  const taskCount = (bucket) => counted(bucket.rounds.keys());
  // The counts on the base branch alone, for a slice and for a task. The branch limit counts only
  // this branch's rounds, so its base count is 0.
  const baseSliceCount = (s) => counted([...(c.roundsBySlice.get(s)?.keys() ?? [])].filter((key) => c.baseKeys.has(key)), baseGranted);
  const baseTaskCount = (bucket) => counted([...bucket.rounds.keys()].filter((key) => bucket.onBase.has(key)), baseGranted);

  const all = [...c.buckets.values()];
  const inSlice = (slice) => all.filter((b) => b.slice === slice);
  // The branch limit's tasks off a slice branch: an old whole-slice number's rounds are not branch rounds.
  const touched = all.filter((b) => b.onBranch.size > 0 && !isWaived(b.slice));
  // Every task whose limit this branch can break: one it added a round to, or one whose count rose
  // because a branch round took a grant from it (a task with rounds only on the base branch, too).
  const byId = (x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0);
  const tasksToCheck = (peers) => peers.filter((b) => !exempt(b.slice) && (b.onBranch.size > 0 || taskCount(b) > baseTaskCount(b))).sort(byId);
  const branchPeers = onSlice !== null ? inSlice(onSlice) : touched;
  const otherOver = (bucket) => taskCap !== null && inSlice(bucket.slice).some((b) => b !== bucket && taskCount(b) > taskCap);
  const no = (reason) => ({ allowed: false, reason });
  const pickOf = (copies) => (verifyReceiptRecord ? copies.find((r) => verifyReceiptRecord(r)) : copies[0]);
  // The latest round of all in a cap's scope must match its record and be an approval, unless it is
  // make's candidate: make writes its own receipt whatever the verdict.
  const finalCheck = (last) => {
    const pick = pickOf(last.bucket.rounds.get(last.key));
    if (!pick) return no('a receipt does not match its review record');
    if (last.key !== c.cand?.key && pick.verdict !== 'approve') return no('the latest round is not an approval');
    return null;
  };

  // Grace for one extra round (latest) in its bucket, judged on the rounds before it; last is the
  // latest round of all in the cap's scope, which may be a granted round after it.
  const grace = (latest, last, count) => {
    if (!graceAllowed) return no('graceReviewRound is disabled');
    const priors = [];
    for (const [key, copies] of latest.bucket.rounds) {
      const pick = pickOf(copies);
      if (!pick) return no('a receipt does not match its review record');
      if (key === latest.key) continue;
      const ts = roundTime(copies);
      // Only a granted round can come after the latest counted round; it is not an earlier round.
      if (granted.has(key) && beats({ ts, isNew: latest.bucket.onBranch.has(key) && !latest.bucket.onBase.has(key), key }, latest)) continue;
      priors.push({ key, ts, pick });
    }
    const lastFails = finalCheck(last);
    if (lastFails) return lastFails;
    // evaluateGraceRound keeps the given order on a time tie, so give it rounds in the one order.
    const ordered = priors.sort(byTimeThenKey).map((x) => x.pick);
    return evaluateGraceRound(ordered, { maxTaskRounds: taskCap, maxRounds, taskRound: taskCount(latest.bucket), effectiveRound: count, priorGraceUsed: otherOver(latest.bucket) });
  };
  // One cap over some buckets: null when within it, else the grace decision for one round past it.
  // baseCount is the count the base branch had alone in this scope.
  const judge = (count, cap, peers, baseCount = 0) => {
    if (cap === null || count <= cap) return null;
    const live = peers.filter((b) => !exempt(b.slice));
    if (count <= baseCount) {
      // This branch adds no counted round here: the count is the base branch's, judged when it
      // merged. A latest round this branch added (a granted one) must still pass finalCheck.
      const last = latestRound(live);
      return last?.isNew ? finalCheck(last) : null;
    }
    if (count > cap + 1) return no('more than one round past the cap');
    const latest = latestRound(live, false, granted);
    if (!latest?.isNew) return no('the latest round was not added on this branch');
    if (taskCap !== null && live.some((b) => b !== latest.bucket && taskCount(b) > taskCap)) return no('a grace round was already used here');
    return grace(latest, latestRound(live), count);
  };
  let usedGrace = null;
  const passes = (g) => {
    if (g?.allowed) usedGrace ??= g.reason;
    return !g || g.allowed;
  };
  // The entry for the latest counted round in a broken cap's scope (merge time).
  const entryIn = (peers) => numbers.get(latestRound(peers.filter((b) => !exempt(b.slice)), false, granted)?.key) ?? null;
  // The entry for the latest counted round this branch added: only those count toward the branch limit.
  const branchEntry = () => {
    let best = null;
    for (const rounds of c.roundsBySlice.values()) {
      for (const [key, receipt] of rounds) {
        if (!c.branchRounds.has(key) || granted.has(key) || !numbers.get(key)) continue;
        const x = { key, ts: timeOrFirst(receipt) };
        if (beats(x, best)) best = x;
      }
    }
    return best ? numbers.get(best.key) : null;
  };

  // The counts reported are for the latest round new to this branch, the same pick in make and
  // merge (make's candidate is in the buckets too). make falls back to its candidate when no round is new.
  const focus = latestRound(all, true) ?? (candidate ? c.cand : null);
  const slice = candidate && focus === c.cand ? c.cand.slice : (focus?.bucket.slice ?? onSlice);
  const branchRound = counted(c.branchRounds);
  const roundsIn = (s) => (s !== null ? counted(c.roundsBySlice.get(s)?.keys() ?? []) : branchRound);
  const sliceRound = roundsIn(slice);
  const effectiveRound = Math.max(branchRound, sliceRound);
  const taskRound = focus?.bucket ? taskCount(focus.bucket) : 0;
  const sliceLabel = roundCap !== null ? `/${roundCap}` : '';
  const taskLabel = taskCap !== null ? `/${taskCap}` : '';
  const summarize = (s, task) => (s !== null
    ? `slice total ${roundsIn(s)}${sliceLabel}, branch ${branchRound}, task ${task}${taskLabel}`
    : `branch ${branchRound}${sliceLabel}, task ${task}${taskLabel}`);
  const countsSummary = summarize(slice, taskRound);
  // make's own counts, for its lines about its round; null at merge time.
  const candidateTaskRound = candidate ? (c.cand.bucket ? taskCount(c.cand.bucket) : 0) : null;
  // Off a slice branch, a round of a slice with an old whole-slice number is no branch round.
  const offBranch = candidate && onSlice === null && isWaived(c.cand.slice);
  const candidateEffectiveRound = candidate ? (offBranch ? roundsIn(c.cand.slice) : Math.max(branchRound, roundsIn(c.cand.slice))) : null;
  const candidateCountsSummary = candidate ? summarize(c.cand.slice, candidateTaskRound) : null;
  // A granted candidate is no grace round, even when an earlier grace round is judged again.
  const candidateGranted = Boolean(candidate && granted.has(c.cand.key));
  // summary replaces make's own counts when the stop is another task's limit: its line names that task.
  const done = (violation = null, entry = null, summary = candidateCountsSummary) => ({
    ok: !violation, slice, branchRound, sliceRound, effectiveRound, taskRound,
    candidateTaskRound, candidateEffectiveRound, candidateCountsSummary: summary,
    alreadyCounted: c.alreadyCounted, usedGrace: violation || candidateGranted ? null : usedGrace, violation, entry,
    noEntry: violation && !entry ? noRoundEntry(violation.slice ?? (candidate ? c.cand.slice : slice)) : null, countsSummary,
  });

  if (!candidate) {
    if (exempt(onSlice)) return done();
    // Task limits first, as in make: a task's latest counted round then clears its slice too.
    for (const b of tasksToCheck(all)) {
      const count = taskCount(b);
      if (!passes(judge(count, taskCap, [b], baseTaskCount(b)))) return done({ kind: 'task', count, max: taskCap, slice: b.slice, task: b.label }, entryIn([b]));
    }
    for (const s of [...c.wanted].filter((x) => !exempt(x)).sort((x, y) => x - y)) {
      const count = roundsIn(s);
      if (!passes(judge(count, roundCap, inSlice(s), baseSliceCount(s)))) return done({ kind: 'rounds', count, max: maxRounds, slice: s }, entryIn(inSlice(s)));
    }
    if (!passes(judge(branchRound, roundCap, branchPeers))) return done({ kind: 'rounds', count: branchRound, max: maxRounds, slice: onSlice }, branchEntry());
    return done();
  }

  // make checks the caps its candidate adds to: its own task, its own slice, and the branch.
  const { slice: own, bucket: ownBucket } = c.cand;
  if (c.alreadyCounted) return done();
  // A slice with an old whole-slice number may already be past a cap from rounds made under that
  // number. make then numbers each cap's rounds again without make's round (so a grant it takes from
  // another round goes back to that round) and skips a cap whose count make's round does not raise;
  // a cap whose count rises is judged as usual. A grant allows one round, never two.
  const oldWaived = own !== null && waived.has(own);
  let before = null; // counts some round keys as they stood without make's round
  if (oldWaived) {
    const rounds = c.roundsBySlice.get(own);
    const others = [...rounds].filter(([key]) => key !== c.cand.key);
    const keyFor = new Map(others.map(([key, receipt]) => [receipt, key]));
    const preGranted = new Set([...granted].filter((key) => !rounds.has(key)));
    for (const x of sliceRounds(others.map(([, receipt]) => receipt), { slice: own, grants, keyOf: (r) => keyFor.get(r) })) if (x.granted) preGranted.add(x.key);
    before = (keys) => counted([...keys].filter((key) => key !== c.cand.key), preGranted);
  }
  // The entry is make's own round, unless a grant already allows it: then, as merge names it, the
  // latest counted round in the broken cap's scope.
  const ownEntry = (inScope) => (candidateGranted ? inScope() : (numbers.get(c.cand.key) ?? null));
  const ownTaskPre = oldWaived && ownBucket ? before(ownBucket.rounds.keys()) : null;
  const ownTaskRose = !(oldWaived && candidateTaskRound <= ownTaskPre);
  if (ownBucket && ownTaskRose && !passes(judge(candidateTaskRound, taskCap, [ownBucket], oldWaived ? ownTaskPre : baseTaskCount(ownBucket)))) {
    return done({ kind: 'task', count: candidateTaskRound, max: taskCap, slice: own, task: candidate.receipt.task }, ownEntry(() => entryIn([ownBucket])));
  }
  // Another task of make's slice whose count rose past its limit, as merge checks it: its own latest
  // counted round is the entry, since make's round is not in that task. A grace round that task used
  // is not make's round, so it is no grace for make to report. On a slice with an old whole-slice
  // number, only a task whose count make's round raised (by taking its grant) is checked.
  if (own !== null) {
    const peers = oldWaived
      ? inSlice(own).filter((b) => taskCount(b) > before(b.rounds.keys())).sort(byId)
      : tasksToCheck(inSlice(own));
    for (const b of peers) {
      if (b === ownBucket) continue;
      const count = taskCount(b);
      const g = judge(count, taskCap, [b], oldWaived ? before(b.rounds.keys()) : baseTaskCount(b));
      if (g && !g.allowed) return done({ kind: 'task', count, max: taskCap, slice: b.slice, task: b.label }, entryIn([b]), summarize(b.slice, count));
    }
  }
  const ownSliceRound = roundsIn(own);
  const slicePre = oldWaived ? before(c.roundsBySlice.get(own).keys()) : null;
  const sliceOk = own === null || (oldWaived && ownSliceRound <= slicePre)
    || passes(judge(ownSliceRound, roundCap, inSlice(own), oldWaived ? slicePre : baseSliceCount(own)));
  // Off a slice branch, make's round of a slice with an old whole-slice number is no branch round.
  const checkBranch = !offBranch;
  const branchPre = oldWaived ? before(c.branchRounds) : null;
  const branchOk = () => !checkBranch || (oldWaived && branchRound <= branchPre)
    || passes(judge(branchRound, roundCap, branchPeers, oldWaived ? branchPre : 0));
  if (!sliceOk || !branchOk()) {
    // Report the cap that broke: the slice's own count when the branch is not checked, the branch
    // count when only the branch cap broke, else the larger of the two.
    const count = !checkBranch ? ownSliceRound : sliceOk ? branchRound : Math.max(branchRound, ownSliceRound);
    const slice = !checkBranch ? own : sliceOk ? null : (own !== null && ownSliceRound > branchRound ? own : null);
    const inScope = () => (sliceOk ? branchEntry() : entryIn(inSlice(own)));
    return done({ kind: 'rounds', count, max: maxRounds, slice }, ownEntry(inScope));
  }
  return done();
}

function parseKitConfig(raw, cp) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return cp.mergeConfig ? cp.mergeConfig(raw) : raw;
  }
  const hasTaskCap = Object.hasOwn(raw, 'maxTaskReviewRounds');
  const rawTaskCap = hasTaskCap ? raw.maxTaskReviewRounds : undefined;
  if (hasTaskCap && rawTaskCap !== null && (!Number.isInteger(rawTaskCap) || rawTaskCap < 0)) {
    throw new Error('scripts/kit.config.json: "maxTaskReviewRounds" must be a whole number of rounds, 0 or more, or null');
  }
  const hasGrace = Object.hasOwn(raw, 'graceReviewRound');
  const rawGrace = hasGrace ? raw.graceReviewRound : undefined;
  if (hasGrace && typeof rawGrace !== 'boolean') {
    throw new Error('scripts/kit.config.json: "graceReviewRound" must be true or false');
  }
  if (!cp.mergeConfig) return raw;
  const supportsTaskCap = Boolean(cp.DEFAULT_CONFIG && Object.hasOwn(cp.DEFAULT_CONFIG, 'maxTaskReviewRounds'));
  const supportsGrace = Boolean(cp.DEFAULT_CONFIG && Object.hasOwn(cp.DEFAULT_CONFIG, 'graceReviewRound'));
  const cleaned = { ...raw };
  const overrides = {};
  if (hasTaskCap && (!supportsTaskCap || rawTaskCap === null)) {
    delete cleaned.maxTaskReviewRounds;
    overrides.maxTaskReviewRounds = rawTaskCap;
  }
  if (hasGrace && !supportsGrace) {
    delete cleaned.graceReviewRound;
    overrides.graceReviewRound = rawGrace;
  }
  return { ...cp.mergeConfig(cleaned), ...overrides };
}

function resolveGraceReviewRound(rawBase, rawLocal) {
  const baseVal = rawBase && typeof rawBase === 'object' && Object.hasOwn(rawBase, 'graceReviewRound') ? rawBase.graceReviewRound : undefined;
  const localVal = rawLocal && typeof rawLocal === 'object' && Object.hasOwn(rawLocal, 'graceReviewRound') ? rawLocal.graceReviewRound : undefined;
  if (baseVal === false || localVal === false) return false;
  return DEFAULT_GRACE_REVIEW_ROUND;
}

// Base-vs-local safety rule for maxTaskReviewRounds: take the stricter (smaller) cap so a build
// branch cannot raise or disable it locally. null (or 0) disables only when base config explicitly
// sets it (or when maxReviewRounds is explicitly 0 and maxTaskReviewRounds is unset on base) and
// local config does not set a stricter positive cap.
function resolveMaxTaskReviewRounds(rawBase, rawLocal, maxRounds = DEFAULT_MAX_REVIEW_ROUNDS) {
  const baseHasKey = Boolean(rawBase && typeof rawBase === 'object' && Object.hasOwn(rawBase, 'maxTaskReviewRounds'));
  const baseVal = baseHasKey ? rawBase.maxTaskReviewRounds : undefined;
  const baseDisabled = baseHasKey && (baseVal === null || baseVal === 0);
  const baseCap = baseDisabled || (!baseHasKey && maxRounds === 0)
    ? null
    : (typeof baseVal === 'number' ? baseVal : DEFAULT_MAX_TASK_REVIEW_ROUNDS);

  const localHasKey = Boolean(rawLocal && typeof rawLocal === 'object' && Object.hasOwn(rawLocal, 'maxTaskReviewRounds'));
  const localVal = localHasKey ? rawLocal.maxTaskReviewRounds : undefined;
  const localCap = typeof localVal === 'number' && localVal > 0 ? localVal : null;

  if (baseCap === null) return localCap;
  return localCap !== null ? Math.min(baseCap, localCap) : baseCap;
}

// ---------- Command line ----------

function exec(args, cwd, input) {
  const r = spawnSync('git', args, { cwd, input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) return { code: 127, stdout: '', stderr: r.error.message };
  return { code: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

async function cli(argv) {
  const [command, arg, extra] = argv;
  if (!['fingerprints', 'make'].includes(command) || extra !== undefined || (command === 'make' && !arg) || (arg && arg.startsWith('-'))) {
    console.error(USAGE);
    return EXIT.usage;
  }
  const top = exec(['rev-parse', '--show-toplevel'], process.cwd());
  if (top.code !== 0) {
    console.error('Run this inside a git repo.');
    return EXIT.usage;
  }
  const root = top.stdout.trim();
  const git = (args, input) => exec(args, root, input);
  if (command === 'make') {
    const session = resolve(arg);
    let receipt;
    try {
      const found = readSessionFile(session);
      receipt = buildReceipt(found.text, found.path);
    } catch (e) {
      console.error(`No receipt: ${e.code === 'ENOENT' ? `${session} does not exist` : e.message}.`);
      return EXIT.failed;
    }
    const branchRes = git(['symbolic-ref', '--short', '-q', 'HEAD']);
    const branch = branchRes.code === 0 ? branchRes.stdout.trim() : '';
    const fromBranch = branchSlice(branch);
    if (fromBranch !== null) receipt = { ...receipt, slice: fromBranch };
    const path = receiptPath(receipt);
    const there = existsSync(join(root, path));
    let maxRounds = DEFAULT_MAX_REVIEW_ROUNDS;
    let maxTaskRounds = DEFAULT_MAX_TASK_REVIEW_ROUNDS;
    let graceAllowed = DEFAULT_GRACE_REVIEW_ROUND;
    let baseRef = null;
    let cands = [];
    let extraAllowed = [];
    let eventsOn = false;
    let baseBranch = null;
    try {
      const cp = await import('./check-plans.mjs');
      const localCfgPath = join(root, 'scripts/kit.config.json');
      const hasLocalConfig = existsSync(localCfgPath);
      const rawLocal = hasLocalConfig ? JSON.parse(readFileSync(localCfgPath, 'utf8')) : null;
      const cfg = hasLocalConfig ? parseKitConfig(rawLocal, cp) : cp.loadConfig(root);
      const remote = cfg.remote || 'origin';
      baseBranch = cfg.baseBranch || 'main';
      const exists = (ref) => git(['rev-parse', '-q', '--verify', `${ref}^{commit}`]).code === 0;
      cands = cp.baseCandidates && cfg.remote && cfg.baseBranch ? cp.baseCandidates(cfg) : [`${remote}/${baseBranch}`, baseBranch];
      baseRef = cands.find(exists) ?? null;
      let rawBase = null;
      let baseCfg = null;
      if (baseRef) {
        const shown = git(['show', `${baseRef}:scripts/kit.config.json`]);
        if (shown.code === 0) {
          rawBase = JSON.parse(shown.stdout);
          baseCfg = parseKitConfig(rawBase, cp);
        }
      }
      const localCap = hasLocalConfig ? (cfg.maxReviewRounds ?? DEFAULT_MAX_REVIEW_ROUNDS) : null;
      const baseCap = baseCfg ? (baseCfg.maxReviewRounds ?? DEFAULT_MAX_REVIEW_ROUNDS) : null;
      // When the base branch sets a cap, a branch cannot raise or disable it locally.
      if (baseCap !== null) {
        maxRounds = baseCap > 0 && localCap !== null && localCap > 0 ? Math.min(baseCap, localCap) : baseCap;
      } else {
        maxRounds = localCap ?? DEFAULT_MAX_REVIEW_ROUNDS;
      }
      maxTaskRounds = resolveMaxTaskReviewRounds(rawBase, rawLocal, maxRounds);
      graceAllowed = resolveGraceReviewRound(rawBase, rawLocal);
      // Guard against a branch changing local remote/baseBranch to evade base graceReviewRound: false.
      const defaultCand = ['origin/main', 'main'].find(exists) ?? null;
      if (graceAllowed && defaultCand && defaultCand !== baseRef) {
        const shownDef = git(['show', `${defaultCand}:scripts/kit.config.json`]);
        if (shownDef.code === 0) {
          try {
            const rawDef = JSON.parse(shownDef.stdout);
            if (!resolveGraceReviewRound(rawDef, rawLocal)) graceAllowed = false;
          } catch {
            // Keep existing baseRef decision if defaultCand has invalid JSON.
          }
        }
      }
      // Only the base branch's extraReviewRoundSlices counts, so a build branch cannot allow itself extra rounds.
      extraAllowed = Array.isArray(baseCfg?.extraReviewRoundSlices) ? baseCfg.extraReviewRoundSlices : [];
      const ev = baseCfg?.features?.events ?? cfg.features?.events;
      eventsOn = ev === true || ev === 'enforce';
    } catch (e) {
      console.error(`Settings could not be read: ${e.message}`);
      return EXIT.usage;
    }
    const needCounts = maxRounds > 0 || maxTaskRounds !== null;
    if (needCounts && !baseRef) {
      console.error(`Cannot count review rounds: no base branch found (tried ${cands.join(' and ')}). Fetch first.`);
      return EXIT.failed;
    }
    const slice = fromBranch ?? receiptSliceOf(receipt);
    // The same count and cap check the merge script runs, with this receipt as the newest round.
    const caps = needCounts
      ? checkReviewRoundCaps({ baseRef, git, root, branchSlice: fromBranch, candidate: { path, receipt }, maxRounds, maxTaskRounds, graceAllowed, extraSlices: extraAllowed })
      : { candidateEffectiveRound: 1, candidateTaskRound: 1, candidateCountsSummary: '', usedGrace: null, violation: null };
    if (caps.fail) {
      console.error(`Cannot count review rounds: ${caps.fail}`);
      return EXIT.failed;
    }
    // make prints its own round's counts; the shared ones (countsSummary) are what the merge script reports.
    const { candidateEffectiveRound: effectiveRound, candidateTaskRound: taskRound, candidateCountsSummary: countsSummary, violation, entry = null, noEntry = null } = caps;
    const maxTaskLabel = maxTaskRounds !== null ? `/${maxTaskRounds}` : '';
    const fileCapAsk = async ({ round, maxRounds: cap, task = null }) => {
      if (!eventsOn) return '';
      try {
        const { checkAsk, listAsks, newAsk } = await import('./ask.mjs');
        const body = reviewCapAsk({ branch: branch || receipt.task, round, maxRounds: cap, task, entry, baseBranch, slice });
        // Reuse an open ask only while its option C still names this stop's exact entry (or none).
        const optionC = JSON.stringify(checkAsk(body).options[2]);
        const existing = listAsks(root).find((a) => a.status === 'open' && a.blocks === body.blocks && a.title === body.title && JSON.stringify(a.options[2]) === optionC);
        if (existing) return ` An ask for Stephen is already filed (id ${existing.id}).`;
        const filed = newAsk(root, { ...body, slice });
        return ` An ask for Stephen was filed (id ${filed.id}).`;
      } catch {
        // Best-effort ask filing: never hide the STOP refusal.
        return '';
      }
    };
    // The same receipt file already here means this round is on record: rewriting it is never a new round.
    if (violation && !there) {
      const allowOne = entry
        ? `To allow only this round, Stephen can add "${entry}" to extraReviewRoundSlices in scripts/kit.config.json on the base branch.`
        : (noEntry ?? NO_ROUND_ENTRY);
      if (violation.kind === 'task') {
        // The task whose limit broke: make's own, or another task of its slice.
        const capTask = violation.task ?? receipt.task;
        const askNote = await fileCapAsk({ round: violation.count, maxRounds: maxTaskRounds, task: capTask });
        console.error(`STOP: Review round ${violation.count} for task ${capTask} exceeds maxTaskReviewRounds (${maxTaskRounds}) (REV-6; ${countsSummary}). Every completed review (including "changes needed" rounds) counts. Do not keep patching or override this cap.${askNote} Rethink or split this task, or park it until Stephen answers. ${allowOne}`);
        return EXIT.failed;
      }
      const askNote = await fileCapAsk({ round: violation.count, maxRounds });
      const scopeText = violation.slice !== null ? `across slice ${String(violation.slice).padStart(3, '0')}` : 'on this branch';
      console.error(`STOP: Review round ${violation.count} exceeds maxReviewRounds (${maxRounds}) ${scopeText} (REV-6; ${countsSummary}). Every completed review (including "changes needed" rounds) counts. Do not keep patching or override this cap.${askNote} Park this task and move to other work until Stephen answers. ${allowOne}`);
      return EXIT.failed;
    }
    const usedGrace = there ? null : caps.usedGrace;
    mkdirSync(join(root, RECEIPT_DIR), { recursive: true });
    if (!there) writeFileSync(join(root, path), `${JSON.stringify(receipt, null, 2)}\n`);
    if (usedGrace) {
      if (eventsOn) {
        try {
          const { appendEvent } = await import('./events.mjs');
          appendEvent(root, {
            type: 'review-grace',
            slice,
            branch: branch || null,
            model: receipt.model,
            data: { task: receipt.task, taskRound, effectiveRound, reason: usedGrace, verdict: receipt.verdict },
          });
        } catch {
          // Best-effort event logging: never fail receipt writing.
        }
      }
      console.log(`Grace round used (REV-6): ${usedGrace} (${countsSummary}). This is the final allowed round; if not approved, STOP and park.`);
    }
    const n = receipt.fingerprints.length;
    console.log(`${there ? 'Already there' : 'Wrote'} ${path}: ${receipt.verdict} by ${receipt.model} (${receipt.tool}), task ${receipt.task}, ${n} commit${n === 1 ? '' : 's'}, ${receipt.protectedTests.length} ruling${receipt.protectedTests.length === 1 ? '' : 's'} by name.`);
    const warnAt = maxRounds > 0 ? Math.min(maxRounds, Math.max(1, Math.round(maxRounds * 0.7))) : 0;
    if (maxRounds > 0 && effectiveRound >= warnAt && effectiveRound <= maxRounds && receipt.verdict !== 'approve') {
      console.log(`Warning (REV-6): This branch is on review round ${effectiveRound} of ${maxRounds} (${countsSummary}) with changes still needed. Stop and check whether the design should be simplified before another round.`);
    }
    if (taskRound >= REV6_WARN_ROUND && receipt.verdict !== 'approve') {
      console.log(`Warning (REV-6): Task ${receipt.task} is on review round ${taskRound}${maxTaskLabel} (${countsSummary}) with changes still needed. Stop patching symptoms and rethink or split the task before running another round.`);
    }
    if (effectiveRound >= 3 && receipt.verdict !== 'approve' && n >= BLOAT_COMMIT_WARNING) {
      console.log(`Warning (REV-6): This branch has ${n} code commits on review round ${effectiveRound}. Avoid patch-on-patch spirals: hand fixes to a fresh builder or simplify the design.`);
    }
    const c = receipt.counts;
    if (c) console.log(`Findings counted: ${c.important} important, ${c.nit} nit, ${c.preExisting} pre-existing. The builder answers each one in the branch's findings file (node scripts/findings.mjs lists them).`);
    console.log(receipt.verdict === 'approve'
      ? 'Commit and push it on the pull request\'s branch; the merge script checks it.'
      : 'Commit and push it on the pull request\'s branch too: it is this review round on record. Only an approving receipt lets a merge through.');
    return EXIT.ok;
  }
  // Loaded here, not at the top: merge-pr.mjs loads this file, and a loop of imports would hang.
  const [{ settings, guardScope, reviewScope, stricter, protectedTestsChanged, CONFIG_FILE }, { loadConfig, mergeConfig }] = await Promise.all([import('./merge-pr.mjs'), import('./check-plans.mjs')]);
  const tip = arg ?? 'HEAD';
  let baseRef;
  let scope;
  try {
    // This folder's settings only say where the base branch is. What is protected is read from git:
    // the named branch's own settings and the base branch's, taken together, as the merge script does.
    // So the list is the same whichever branch is checked out here.
    const here = settings(loadConfig(root));
    baseRef = `${here.remote}/${here.baseBranch}`;
    const at = (ref) => {
      const shown = git(['show', `${ref}:${CONFIG_FILE}`]);
      return settings(mergeConfig(shown.code === 0 ? JSON.parse(shown.stdout) : {}));
    };
    scope = guardScope(at(tip), at(baseRef));
  } catch (e) {
    console.error(`Settings could not be read: ${e.message}`);
    return EXIT.usage;
  }
  // The change checklist and the review level, each only when its switch is on. The two scripts are
  // loaded here, like the others. scripts/findings.mjs is never loaded by this file: it loads this one.
  // A reader that cannot answer stops the command when its switch enforces. When the switch only
  // watches, the review must not be held up by it: one note, and the lines are left out.
  const more = {};
  const read = async (key, modes, what, run) => {
    const mode = modes.map((name) => scope.modes[name]).reduce((x, y) => stricter(x, y), 'off');
    if (mode === 'off') return true;
    try {
      more[key] = await run();
      return true;
    } catch (e) {
      console.error(`${mode === 'enforce' ? '' : 'Note: '}${what} cannot be read: ${e.message}`);
      return mode !== 'enforce';
    }
  };
  // A script that is not there is said in one plain line, like any other reason a reader cannot answer.
  const script = async (file) => {
    try {
      return await import(`./${file}`);
    } catch (e) {
      throw new Error(`scripts/${file} cannot be loaded (${e.code === 'ERR_MODULE_NOT_FOUND' ? 'the file is missing' : String(e.message).split('\n')[0]})`);
    }
  };
  let pathMatches;
  if (!await read('checklist', ['changeChecklist'], 'The change checklist', async () => {
    const lists = await script('checklist.mjs');
    const { matched } = lists.checklistFor(root, { base: baseRef, branch: tip });
    pathMatches = lists.pathMatches;
    return matched;
  })) return EXIT.failed;
  // With the newer gates on, a docs commit under a high-risk path, or under a checklist row that fits, needs a review too.
  const review = reviewScope(scope, { items: more.checklist ?? [], pathMatches });
  if (!await read('level', ['reviewLevels', 'securityReview'], 'The review level', async () => (await script('review-level.mjs')).levelFor(root, { base: baseRef, branch: tip }))) return EXIT.failed;
  const needed = neededCommits({ baseRef, tip, git, isPaperwork: review.isPaperwork, protectedTests: (z) => protectedTestsChanged(z, scope.testPaths) });
  if (needed.fail) {
    console.error(needed.fail);
    return EXIT.failed;
  }
  let weakenings;
  if (scope.testReasons) {
    let found;
    try {
      const { collect } = await import('./test-changes.mjs');
      // A formatter reads its settings from the files in this folder. When the named branch is not what
      // is checked out here, its answer would be a guess, and the merge might not agree: collect then
      // stops with a line that says to run this from a checkout of that branch.
      const commit = (ref) => git(['rev-parse', '-q', '--verify', `${ref}^{commit}`]).stdout.trim();
      found = collect({
        baseRef, tip, git, root, isTest: scope.isTest, extraSettingsFiles: scope.extraSettingsFiles, snapshotPaths: scope.snapshotPaths,
        presetNames: scope.presetNames, configFile: CONFIG_FILE, readSettings: (json) => mergeConfig(JSON.parse(json)), onDisk: commit(tip) === commit('HEAD'),
      });
    } catch (e) {
      found = { fail: `scripts/test-changes.mjs cannot be loaded: ${e.message}` };
    }
    if (found.fail) {
      console.error(`The weakenings cannot be listed: ${found.fail}`);
      return EXIT.failed;
    }
    // Kept off standard output, which is what the receipt is read from.
    for (const note of found.notes ?? []) console.error(`Note: ${note}.`);
    weakenings = found.items;
  }
  // The recheck links come from receipts committed on the branch only. One that cannot be read never
  // stops the review: a note, and no links.
  const added = readBranchReceipts({ baseRef, tip, git, root: null, includeWorkingTree: false });
  if (added.fail) console.error(`Note: no recheck links: ${added.fail}.`);
  else more.rechecks = recheckLinks(added.entries, needed.list);
  console.log(`Base ${baseRef}, tip ${tip}.`);
  console.log(formatFingerprints(needed.list, weakenings, more));
  return EXIT.ok;
}

const real = (p) => { try { return realpathSync(p); } catch { return resolve(p); } };
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  // The exit code is set, not forced with process.exit: Node then finishes writing what was printed
  // before it stops. Using .then() instead of top-level await lets dynamic imports (ask.mjs ->
  // events.mjs -> token-ledger.mjs -> receipt.mjs) resolve without a module-evaluation deadlock.
  cli(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
