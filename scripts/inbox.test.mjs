// Tests for scripts/inbox.mjs: what a focused read shows, and when it shows everything.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { newAsk } from './ask.mjs';
import { eventsFile } from './events.mjs';
import { focused, run } from './inbox.mjs';

const filler = Array.from({ length: 40 }, (_, i) => `- 2026-12-2${i % 9}, slice 2${String(i).padStart(2, '0')}, **Filler ${100 + i}**: nothing shared.`).join('\n');
const INBOX = `# Awaiting Decisions

Status: loop stopped. Look at the pricing item first.

## To review

Choices agents made.

<!-- Item format:
- YYYY-MM-DD, slice NNN, **sync**: an example, not an item.
-->

- 2026-12-29, slice 2012, **New screen**: a new page.
${filler}
- 2026-10-01, slice 012, **Old choice**: the offline
  queue keeps the last write.

  Undo: revert it.

## Decided, to apply

- 2026-12-30, **Brand new decision**: use blue.
`;

test('an old item that matters and a brand new decision both show; the rest is counted, not shown', () => {
  const out = focused(INBOX, ['offline queue'], { asks: [{ id: 'a1', title: 'Pay for the plan?' }] });
  assert.match(out, /Status: loop stopped\. Look at the pricing item first\./);
  assert.match(out, /Open asks \(1\):\n- a1: Pay for the plan\?/);
  assert.match(out, /\*\*Old choice\*\*: the offline\n {2}queue keeps the last write\.\n\n {2}Undo: revert it\./, 'the whole item, every line of it, matched across a line break');
  assert.match(out, /Brand new decision/);
  assert.doesNotMatch(out, /Filler|New screen|an example/);
  assert.match(out, /1 of 42 match "offline queue"\. 41 not shown\./);
  assert.match(out, /Choices agents made\./, 'text that is not an item is never dropped silently');
});

test('a number matches only as a whole; any of the words is enough; case does not matter', () => {
  assert.match(focused(INBOX, ['12']), /1 of 42 match "12"/);
  assert.match(focused(INBOX, ['012']), /Old choice/);
  assert.match(focused(INBOX, ['NEW SCREEN', '12']), /2 of 42/);
});

test('with no word, decisions and asks still show, and the hidden items are counted', () => {
  const out = focused(INBOX, []);
  assert.match(out, /42 items, not shown: give the slice number/);
  assert.match(out, /Brand new decision/);
  assert.match(out, /Open asks: none/);
});

test('everything shows on --all, and when a heading is missing, renamed, doubled, or only in a comment', () => {
  const full = (text, opts) => { const out = focused(text, ['offline'], opts); assert.match(out, /Filler 139/); return out; };
  full(INBOX, { all: true });
  assert.match(full(INBOX.replace('## Decided, to apply', '## Decisions')), /The whole inbox: it does not have/);
  full(INBOX.replace('## To review', '## Review'));
  full(`${INBOX}\n## To review\n\n- a second list\n`);
  full(INBOX.replace('## Decided, to apply', '<!--\n## Decided, to apply\n-->'));
});

test('a section it does not know, such as an older "Your to-do", is shown in full', () => {
  assert.match(focused(INBOX.replace('## To review', '## Your to-do\n\n- Log in to the store.\n\n## To review'), ['offline']), /Log in to the store/);
});

test('an unreadable event log is said out loud, not shown as "none"', () => {
  assert.match(focused(INBOX, [], { asks: null }), /Open asks: unknown/);
});

test('command line: reads the settings\' inbox and the event log; wrong usage is 2, no inbox is 1', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kit-inbox-'));
  try {
    execFileSync('git', ['init', '-q', '-b', 'main', dir]);
    const lines = [];
    const io = { cwd: dir, out: (s) => lines.push(s), err: (s) => lines.push(s) };
    assert.equal(run([], io), 1);
    mkdirSync(join(dir, 'docs'));
    writeFileSync(join(dir, 'docs', 'awaiting-decisions.md'), INBOX);
    newAsk(dir, { title: 'Pay for the plan?', why: 'It costs money.' }, { env: {} });
    lines.length = 0;
    assert.equal(run(['offline'], io), 0);
    assert.match(lines[0], /Pay for the plan\?/);
    assert.match(lines[0], /Old choice/);
    assert.equal(run(['--al'], io), 2);
    assert.equal(run(['--all', 'x'], io), 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the real command prints a long inbox to its last line through a pipe, and says so when the event log is damaged', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kit-inbox-'));
  try {
    execFileSync('git', ['init', '-q', '-b', 'main', dir]);
    mkdirSync(join(dir, 'docs')); mkdirSync(join(dir, 'scripts'));
    const here = dirname(fileURLToPath(import.meta.url));
    for (const f of readdirSync(here).filter((n) => n.endsWith('.mjs') && !n.endsWith('.test.mjs'))) copyFileSync(join(here, f), join(dir, 'scripts', f));
    writeFileSync(join(dir, 'docs', 'awaiting-decisions.md'), `${INBOX}${'- a long decision line\n'.repeat(20_000)}- THE LAST DECISION\n`);
    const read = (...args) => execFileSync(process.execPath, [join(dir, 'scripts', 'inbox.mjs'), ...args], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    assert.match(read('--all'), /THE LAST DECISION\s*$/);
    assert.doesNotMatch(read(), /Warning/);
    appendFileSync(eventsFile(dir), '{"type":"ask","id":"cut sh\n');
    assert.match(read(), /Open asks: none\nWarning: 1 line\(s\) of the event log cannot be read, so an ask may be missing here\./);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
