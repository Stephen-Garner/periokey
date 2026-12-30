// Tests for cases.mjs. Run: node --test scripts/cases.test.mjs
// Each test makes a throwaway git repo in the temp folder; nothing touches a real project.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CAUGHT, END, ESCAPED, START, caseSet, findCases, findControls, formatControls, formatTable, hintLine, parseLog, pickControls, pickRefs, prInMergeSubject, prInSubject, run, withTable } from './cases.mjs';

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'cases-'));
  const sh = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  sh('init', '-q', '-b', 'main');
  sh('config', 'user.email', 't@t.t');
  sh('config', 'user.name', 't');
  sh('config', 'commit.gpgsign', 'false');
  let n = 0;
  const commit = (message, day) => {
    writeFileSync(join(dir, `f${n++}.txt`), String(n));
    sh('add', '.');
    const date = `2026-10-${String(day).padStart(2, '0')}T12:00:00Z`;
    execFileSync('git', ['commit', '-q', '-m', message], { cwd: dir, env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }, stdio: 'ignore' });
    return sh('rev-parse', 'HEAD');
  };
  return { dir, sh, commit, done: () => rmSync(dir, { recursive: true, force: true }) };
}

const go = (r, argv) => {
  let out = '';
  let err = '';
  const code = run(argv, { cwd: r.dir, stdout: (t) => { out += t; }, stderr: (t) => { err += t; } });
  return { code, out, err };
};

test('a pull request number comes from "(#N)" in a first line, or from the merge that first brought the commit onto the main line', () => {
  assert.equal(prInSubject('feat: save button (#12)'), 12);
  assert.equal(prInSubject('feat: undo (#3) again (#14)'), 14);
  assert.equal(prInSubject('feat: no number'), null);
  assert.equal(prInMergeSubject('Merge pull request #5 from a/b'), 5);
  assert.equal(prInMergeSubject("Merge branch 'main' into x"), null);
});

test('parseLog keeps commits with a Fixes trailer, reading it the way the commit check does', () => {
  const rec = (hash, msg) => `${hash}\x1f${hash.slice(0, 7)}\x1f2026-10-05T12:00:00Z\x1f${msg}\x1e`;
  const text = rec('a'.repeat(40), 'fix: one\n\nFixes: 1234567\n')
    + rec('b'.repeat(40), 'feat: plain\n')
    + rec('c'.repeat(40), 'fix: two\n\nFixes: unknown\nSlice: 003\n')
    + rec('d'.repeat(40), 'docs: a note\n\nThe line Fixes: 1234567 is in a sentence, not a trailer.\n');
  const got = parseLog(text);
  assert.deepEqual(got.map((c) => [c.short, c.subject, c.fixes]), [['aaaaaaa', 'fix: one', ['1234567']], ['ccccccc', 'fix: two', ['unknown']]]);
  assert.equal(got[0].date, '2026-10-05');
});

test('each commit named by a Fixes trailer is a case, newest first; unknown and missing ids are counted but make no case', () => {
  const r = repo();
  try {
    const old = r.commit('feat: old thing (#4)', 1);
    const newer = r.commit('feat: newer thing | with a pipe', 5);
    r.commit('feat: clean change', 6);
    r.commit(`fix: repair the old thing\n\nFixes: ${old.slice(0, 8)}`, 7);
    r.commit(`fix: repair the newer thing\n\nFixes: ${newer}\nBug: the newer thing lost the last word`, 8);
    r.commit(`fix: repair it again\n\nFixes: ${newer.slice(0, 7)}\nFixes: unknown`, 9);
    r.commit('fix: no cause known\n\nFixes: unknown', 10);
    r.commit('fix: names a commit that is gone\n\nFixes: deadbeef', 11);
    const { cases, unknown, missing } = findCases((args) => r.sh(...args));
    assert.deepEqual(cases.map((c) => c.subject), ['feat: newer thing | with a pipe', 'feat: old thing (#4)']);
    assert.deepEqual(cases.map((c) => c.date), ['2026-10-05', '2026-10-01']);
    assert.deepEqual(cases[0].fixes.map((f) => f.subject), ['fix: repair it again', 'fix: repair the newer thing']);
    assert.equal(cases[0].fixes.length, 2, 'two fixes name one case: one row');
    assert.equal(cases[1].pr, 4);
    assert.deepEqual([unknown, missing], [2, 1]);
    const table = formatTable({ cases, unknown, missing });
    assert.match(table, /^\| Case \| Set \| Date \| First line \| Pull request \| Named by \| Answer \|\n\|---\|/);
    assert.equal(cases[0].answer, 'the newer thing lost the last word');
    assert.equal(cases[1].answer, null);
    assert.match(table, /needs an answer \|\n/);
    assert.match(table, /feat: newer thing \\\| with a pipe/);
    assert.match(table, /Cases: 2\. Fixes that said "Fixes: unknown": 2/);
    assert.match(table, /does not have: 1/);
  } finally { r.done(); }
});

test('the pull request of a case with no number in its first line comes from the merge that brought it in', () => {
  const r = repo();
  try {
    r.commit('chore: start', 1);
    r.sh('checkout', '-q', '-b', 'feature');
    const bug = r.commit('feat: the buggy change', 2);
    r.sh('checkout', '-q', 'main');
    r.commit('chore: main moves on', 3);
    r.sh('merge', '--no-ff', '-q', '-m', 'Merge pull request #21 from me/feature', 'feature');
    r.commit(`fix: the bug\n\nFixes: ${bug}`, 5);
    const { cases } = findCases((args) => r.sh(...args));
    assert.equal(cases.length, 1);
    assert.equal(cases[0].pr, 21);
    assert.match(formatTable({ cases, unknown: 0, missing: 0 }), /\| #21 \|/);
  } finally { r.done(); }
});

test('a bug that went through an integration branch is credited to the pull request that put it on main, not the inner one', () => {
  const r = repo();
  try {
    r.commit('chore: start', 1);
    r.sh('checkout', '-q', '-b', 'integ');
    r.sh('checkout', '-q', '-b', 'feature');
    const bug = r.commit('feat: the buggy change', 2);
    r.sh('checkout', '-q', 'integ');
    r.commit('chore: integ moves on', 3);
    r.sh('merge', '--no-ff', '-q', '-m', 'Merge pull request #11 from me/feature', 'feature');
    r.sh('checkout', '-q', 'main');
    r.commit('chore: main moves on', 5);
    r.sh('merge', '--no-ff', '-q', '-m', 'Merge pull request #22 from me/integ', 'integ');
    r.commit(`fix: the bug\n\nFixes: ${bug}`, 7);
    assert.equal(findCases((args) => r.sh(...args)).cases[0].pr, 22);
  } finally { r.done(); }
});

test('a case committed straight to main gets no pull request from a later, unrelated merge', () => {
  const r = repo();
  try {
    const bug = r.commit('feat: straight to main', 1);
    r.sh('checkout', '-q', '-b', 'other');
    r.commit('feat: unrelated', 2);
    r.sh('checkout', '-q', 'main');
    r.commit('chore: more', 3);
    r.sh('merge', '--no-ff', '-q', '-m', 'Merge pull request #30 from me/other', 'other');
    r.commit(`fix: the bug\n\nFixes: ${bug}`, 5);
    assert.equal(findCases((args) => r.sh(...args)).cases[0].pr, null);
  } finally { r.done(); }
});

test('the hint appears below 10 cases and not at 10', () => {
  assert.match(hintLine(9), /9 cases \(fewer than 10\).*a hint, not a verdict/);
  assert.match(hintLine(1), /only 1 case \(/);
  assert.equal(hintLine(10), null);
  const r = repo();
  try {
    const bug = r.commit('feat: x', 1);
    r.commit(`fix: y\n\nFixes: ${bug}`, 2);
    const res = go(r, []);
    assert.equal(res.code, 0, res.err);
    assert.match(res.out, /a hint, not a verdict/);
    const j = JSON.parse(go(r, ['--json']).out);
    assert.equal(j.cases.length, 1);
    assert.match(j.hint, /hint/);
  } finally { r.done(); }
});

test('--write replaces the table between the markers and keeps what a person wrote; a second run changes nothing', () => {
  const r = repo();
  try {
    const bug = r.commit('feat: x', 1);
    r.commit(`fix: y\n\nFixes: ${bug}`, 2);
    const file = join(r.dir, 'docs/review-cases.md');
    const first = go(r, ['--write']);
    assert.equal(first.code, 0, first.err);
    assert.match(first.out, /Wrote: docs\/review-cases\.md/);
    const made = readFileSync(file, 'utf8');
    assert.ok(made.includes(START) && made.includes(END) && made.includes('feat: x'));
    writeFileSync(file, `Written by hand, before.\n\n${made.replace('# Review cases', '# Mine')}\nWritten by hand, after.\n`);
    r.commit('feat: z', 3);
    const bug2 = r.sh('rev-parse', 'HEAD');
    r.commit(`fix: w\n\nFixes: ${bug2}`, 4);
    go(r, ['--write']);
    const updated = readFileSync(file, 'utf8');
    assert.match(updated, /^Written by hand, before\./);
    assert.match(updated, /Written by hand, after\.\n$/);
    assert.match(updated, /# Mine/);
    assert.match(updated, /feat: z/);
    assert.equal(updated.split(START).length, 2, 'one generated block, not two');
    const again = go(r, ['--write']);
    assert.match(again.out, /Already up to date/);
    assert.equal(readFileSync(file, 'utf8'), updated);
  } finally { r.done(); }
});

test('withTable: a file with no markers gets the block at the end; no file gets a heading', () => {
  assert.equal(withTable('# Mine\n\nhand text\n', 'T\n'), `# Mine\n\nhand text\n\n${START}\nT\n${END}\n`);
  assert.match(withTable(null, 'T\n'), /^# Review cases\n[\s\S]*<!-- review-cases:start[\s\S]*\nT\n<!-- review-cases:end -->\n$/);
  assert.equal(withTable(`a\n${START}\nOLD\n${END}\nb\n`, 'NEW\n'), `a\n${START}\nNEW\n${END}\nb\n`);
});

test('wrong options exit 2; a folder that is not a git repo exits 1 with a plain message', () => {
  const r = repo();
  try {
    assert.equal(go(r, ['--what']).code, 2);
    const plain = mkdtempSync(join(tmpdir(), 'cases-nogit-'));
    mkdirSync(join(plain, 'x'));
    let err = '';
    const code = run([], { cwd: join(plain, 'x'), stdout: () => {}, stderr: (t) => { err += t; }, git: () => { throw new Error('fatal: not a git repository'); } });
    assert.equal(code, 1);
    assert.match(err, /git history could not be read: fatal: not a git repository/);
    rmSync(plain, { recursive: true, force: true });
  } finally { r.done(); }
});

test('the Answer column comes from the fix commit Bug: line; a case with none says "needs an answer"; two answers are both shown', () => {
  const r = repo();
  try {
    const a = r.commit('feat: first', 1);
    const b = r.commit('feat: second', 2);
    const c = r.commit('feat: third', 3);
    r.commit(`fix: one\n\nFixes: ${a}\nBug: the first save lost the last word typed\nVerified: tests`, 4);
    r.commit(`fix: two\n\nFixes: ${b}`, 5);
    r.commit(`fix: three\n\nFixes: ${c}\nBug: the third crashed on an accent`, 6);
    r.commit(`fix: three again\n\nFixes: ${c}\nBug: the third also crashed on an empty word`, 7);
    r.commit(`fix: short note\n\nFixes: ${a}\nBug: too short`, 8);
    const { cases } = findCases((args) => r.sh(...args));
    const answer = (subject) => cases.find((x) => x.subject === subject).answer;
    assert.equal(answer('feat: first'), 'the first save lost the last word typed', 'a Bug line that is too short is no answer');
    assert.equal(answer('feat: second'), null);
    assert.equal(answer('feat: third'), 'the third also crashed on an empty word; the third crashed on an accent');
    const table = formatTable({ cases, unknown: 0, missing: 0 });
    assert.match(table, /\| feat: second \|.*\| needs an answer \|/);
    assert.match(table, /\| feat: first \|.*\| the first save lost the last word typed \|/);
    assert.equal(JSON.parse(go(r, ['--json']).out).cases.length, 3);
  } finally { r.done(); }
});

test('caseSet: the last hex digit of the full id decides, even is the fixed test set; findCases sets it', () => {
  assert.equal(caseSet(`${'a'.repeat(39)}0`), 'test');
  assert.equal(caseSet(`${'a'.repeat(39)}8`), 'test');
  assert.equal(caseSet(`${'a'.repeat(39)}e`), 'test');
  assert.equal(caseSet(`${'a'.repeat(39)}1`), 'tune');
  assert.equal(caseSet(`${'a'.repeat(39)}f`), 'tune');
  const r = repo();
  try {
    const bug = r.commit('feat: x', 1);
    r.commit(`fix: y\n\nFixes: ${bug}`, 2);
    const [c] = findCases((args) => r.sh(...args)).cases;
    assert.equal(c.set, caseSet(bug));
    assert.match(formatTable({ cases: [c], unknown: 0, missing: 0 }), new RegExp(`\\| \`${c.short}\` \\| ${c.set} \\|`));
  } finally { r.done(); }
});

// A pull request: a branch with one file of `lines` lines, merged with a "Merge pull request" commit.
function pr(r, n, lines, day) {
  r.sh('checkout', '-q', '-b', `pr${n}`);
  writeFileSync(join(r.dir, `pr${n}.txt`), 'x\n'.repeat(lines));
  r.sh('add', '.');
  r.sh('commit', '-q', '-m', `feat: change ${n}`);
  const inside = r.sh('rev-parse', 'HEAD');
  r.sh('checkout', '-q', 'main');
  r.sh('merge', '--no-ff', '-q', '-m', `Merge pull request #${n} from me/pr${n}`, `pr${n}`);
  return inside;
}
const gitOf = (r) => (args) => r.sh(...args);

test('controls: close in size to the cases, never a change a fix points at, only pull requests, and the same list every time', () => {
  const r = repo();
  try {
    r.commit('chore: start', 1);
    pr(r, 1, 10, 2);
    pr(r, 2, 12, 3);
    const bug = pr(r, 3, 50, 4);
    pr(r, 4, 52, 5);
    pr(r, 5, 200, 6);
    pr(r, 6, 11, 7);
    writeFileSync(join(r.dir, 'direct.txt'), 'x\n'.repeat(50));
    r.sh('add', '.');
    r.sh('commit', '-q', '-m', 'chore: a direct commit, no pull request');
    writeFileSync(join(r.dir, 'squash.txt'), 'x\n'.repeat(49));
    r.sh('add', '.');
    r.sh('commit', '-q', '-m', 'feat: a squashed pull request (#9)');
    r.commit(`fix: the bug\n\nFixes: ${bug}\nBug: change 3 lost a line when saving`, 20);

    const { cases } = findCases(gitOf(r));
    assert.equal(cases.length, 1);
    assert.equal(cases[0].pr, 3);
    const one = findControls(gitOf(r), cases, 1);
    assert.deepEqual(one.controls.map((c) => c.pr), [9], '49 lines is closest to 50; PR 3 (50) is the case itself; the direct commit (50) is no pull request');
    assert.equal(one.controls[0].size, 49);
    assert.equal(one.note, null);
    const three = findControls(gitOf(r), cases, 3);
    assert.deepEqual(three.controls.map((c) => c.pr).sort((a, b) => a - b), [2, 4, 9]);
    assert.ok(!three.controls.some((c) => c.pr === 3), 'the change the fix points at is never a control');
    assert.deepEqual(findControls(gitOf(r), cases, 3), three, 'same repo, same list');
    const lines = go(r, ['--controls', '3']);
    assert.equal(lines.code, 0, lines.err);
    assert.match(lines.out, /\| Control \| Date \| First line \| Pull request \| Lines changed \|/);
    assert.match(lines.out, /\| #9 \| 49 \|/);
    assert.equal(go(r, ['--controls', '3']).out.split('\n').filter((l) => /^\| `/.test(l)).length, 1 + 3, 'one case row and three control rows');
    const j = JSON.parse(go(r, ['--json', '--controls', '2']).out);
    assert.deepEqual(j.controls.map((c) => c.pr).sort((a, b) => a - b), [4, 9]);
    assert.equal(JSON.parse(go(r, ['--json']).out).controls, undefined, 'no --controls, no controls');
  } finally { r.done(); }
});

test('controls: asking for more than qualify gives the ones that do, with a plain note; no cases gives none', () => {
  const r = repo();
  try {
    r.commit('chore: start', 1);
    pr(r, 1, 5, 2);
    assert.match(findControls(gitOf(r), [], 2).note, /no cases yet/);
    const bug = pr(r, 2, 5, 3);
    pr(r, 3, 6, 4);
    r.commit(`fix: the bug\n\nFixes: ${bug}`, 9);
    const { cases } = findCases(gitOf(r));
    const got = findControls(gitOf(r), cases, 5);
    assert.deepEqual(got.controls.map((c) => c.pr).sort(), [1, 3]);
    assert.match(got.note, /Only 2 pull requests qualified.*fewer than the 5 asked for/);
    assert.match(formatControls(got), /Only 2 pull requests qualified/);
  } finally { r.done(); }
});

test('controls: a pull request whose merge commit is itself named by a fix is not a control', () => {
  const r = repo();
  try {
    r.commit('chore: start', 1);
    pr(r, 1, 20, 2);
    pr(r, 2, 21, 3);
    pr(r, 3, 60, 4);
    const mergeOf2 = r.sh('log', '--first-parent', '--format=%H', '--grep=Merge pull request #2', '-1');
    r.commit(`fix: the bug\n\nFixes: ${mergeOf2}`, 9);
    const { cases } = findCases(gitOf(r));
    assert.equal(cases.length, 1);
    assert.deepEqual(findControls(gitOf(r), cases, 1).controls.map((c) => c.pr), [1], 'PR 3 is far from 21; PR 2 is the case');
  } finally { r.done(); }
});

test('pickControls: nearest size first, targets in turn, ties to the smaller id, never one change twice', () => {
  const pool = [
    { hash: 'b', size: 10, date: '2026-10-02' },
    { hash: 'a', size: 10, date: '2026-10-01' },
    { hash: 'c', size: 100, date: '2026-10-03' },
    { hash: 'd', size: 55, date: '2026-10-04' },
  ];
  assert.deepEqual(pickControls([10], pool, 1).map((c) => c.hash), ['a']);
  assert.deepEqual(pickControls([10, 100], pool, 2).map((c) => c.hash).sort(), ['a', 'c']);
  assert.deepEqual(pickControls([100], pool, 10).map((c) => c.hash).sort(), ['a', 'b', 'c', 'd'], 'each once, and no more than the pool');
  assert.deepEqual(pickControls([], pool, 3), []);
});

test('--controls needs a whole number above 0', () => {
  const r = repo();
  try {
    for (const argv of [['--controls'], ['--controls', '0'], ['--controls', 'x'], ['--controls', '-1'], ['--controls', '2.5']]) {
      const res = go(r, argv);
      assert.equal(res.code, 2, argv.join(' '));
      assert.match(res.err, /Usage:.*--controls <n>/);
    }
  } finally { r.done(); }
});

// Puts what a branch holds now on the pretend shared copy (origin/<branch>), with no real remote.
const share = (r, name = 'origin/main', from = 'main') => r.sh('update-ref', `refs/remotes/${name}`, from);
const mergePr = (r, n, branch) => r.sh('merge', '--no-ff', '-q', '-m', `Merge pull request #${n} from me/${branch}`, branch);
const json = (r, ...argv) => {
  const res = go(r, ['--json', ...argv]);
  assert.equal(res.code, 0, res.err);
  return JSON.parse(res.out);
};
const outcomes = (found) => Object.fromEntries(found.cases.map((c) => [c.subject, c.outcome]));

test('the shared main branch is read, not a local checkout that is behind it; --ref HEAD reads the checkout', () => {
  const r = repo();
  try {
    const bug = r.commit('feat: x', 1);
    const behind = r.sh('rev-parse', 'HEAD');
    r.commit(`fix: y\n\nFixes: ${bug}`, 2);
    pr(r, 7, 3, 3);
    share(r);
    r.sh('reset', '-q', '--hard', behind);
    const got = json(r, '--controls', '1');
    assert.equal(got.ref, 'origin/main');
    assert.deepEqual(got.cases.map((c) => c.subject), ['feat: x']);
    assert.deepEqual(got.controls.map((c) => c.pr), [7], 'controls come from the same history');
    assert.match(go(r, []).out, /Read from: origin\/main\./);
    const local = json(r, '--ref', 'HEAD');
    assert.deepEqual([local.ref, local.total], ['HEAD', 0]);
  } finally { r.done(); }
});

test('remote and baseBranch come from scripts/kit.config.json; a broken settings file exits 1', () => {
  const r = repo();
  try {
    const bug = r.commit('feat: x', 1);
    share(r); // origin/main has no fix, so reading it would give no case
    r.commit(`fix: y\n\nFixes: ${bug}`, 2);
    share(r, 'upstream/trunk');
    r.sh('reset', '-q', '--hard', bug);
    mkdirSync(join(r.dir, 'scripts'));
    writeFileSync(join(r.dir, 'scripts/kit.config.json'), '{ "remote": "upstream", "baseBranch": "trunk" }');
    const got = json(r);
    assert.deepEqual([got.ref, got.total], ['upstream/trunk', 1]);
    writeFileSync(join(r.dir, 'scripts/kit.config.json'), '{ nope');
    const broken = go(r, []);
    assert.equal(broken.code, 1);
    assert.match(broken.err, /not valid JSON/);
  } finally { r.done(); }
});

test('with no shared copy it reads HEAD; a --ref that does not exist exits 1 and a missing or dashed one exits 2', () => {
  const r = repo();
  try {
    const bug = r.commit('feat: x', 1);
    r.commit(`fix: y\n\nFixes: ${bug}`, 2);
    const got = json(r);
    assert.deepEqual([got.ref, got.total], ['HEAD', 1]);
    assert.deepEqual(pickRefs(gitOf(r), { remote: 'origin', baseBranch: 'gone' }), { ref: 'HEAD', base: 'HEAD' });
    const none = go(r, ['--ref', 'nowhere']);
    assert.equal(none.code, 1);
    assert.match(none.err, /--ref nowhere: git has no such branch/);
    assert.equal(go(r, ['--ref']).code, 2);
    assert.equal(go(r, ['--ref', '--all']).code, 2);
  } finally { r.done(); }
});

test('a fix in the same pull request was caught in review; a fix after the merge escaped; one of each escaped', () => {
  const r = repo();
  try {
    r.commit('chore: start', 1);
    r.sh('checkout', '-q', '-b', 'build');
    const caught = r.commit('feat: caught', 2);
    const both = r.commit('feat: both', 3);
    const late = r.commit('feat: late', 4);
    r.commit(`fix: R1.1 from the review\n\nFixes: ${caught}\nFixes: ${both}`, 5);
    r.sh('checkout', '-q', 'main');
    r.commit('chore: main moves on', 6);
    mergePr(r, 1, 'build');
    r.commit(`fix: straight on main\n\nFixes: ${late}`, 7);
    r.sh('checkout', '-q', '-b', 'later');
    // It names a finding, but it came in by a later pull request, so the bug did get past the merge.
    r.commit(`fix: the rest of R1.1\n\nFixes: ${both}`, 8);
    r.sh('checkout', '-q', 'main');
    mergePr(r, 2, 'later');
    share(r);

    const got = json(r);
    assert.deepEqual(outcomes(got), { 'feat: caught': CAUGHT, 'feat: both': ESCAPED, 'feat: late': ESCAPED });
    assert.deepEqual([got.caughtInReview, got.escaped, got.total], [1, 2, 3]);
    assert.deepEqual(got.cases.find((c) => c.subject === 'feat: both').fixes.map((f) => f.outcome).sort(), [CAUGHT, ESCAPED].sort());
    const { out } = go(r, []);
    assert.match(out, /Escaped after merge: 2\. Caught in review, before merge: 1\. Total: 3\./);
    assert.match(out, /\| feat: caught \|.*R1\.1 from the review \(caught in review\) \|/);
    assert.match(out, /\| feat: late \|.*straight on main \(escaped after merge\) \|/);
  } finally { r.done(); }
});

test('--json keeps every field it had before the split, and cases still holds both kinds', () => {
  const r = repo();
  try {
    r.commit('chore: start', 1);
    r.sh('checkout', '-q', '-b', 'build');
    const bug = r.commit('feat: x', 2);
    r.commit(`fix: y\n\nFixes: ${bug}`, 3);
    r.sh('checkout', '-q', 'main');
    mergePr(r, 1, 'build');
    const got = json(r);
    for (const key of ['cases', 'unknown', 'missing', 'hint']) assert.ok(key in got, key);
    for (const key of ['hash', 'short', 'date', 'subject', 'pr', 'set', 'answer', 'fixes']) assert.ok(key in got.cases[0], key);
    for (const key of ['hash', 'short', 'subject', 'bug']) assert.ok(key in got.cases[0].fixes[0], key);
    assert.equal(got.total, got.cases.length);
    assert.deepEqual([got.caughtInReview, got.escaped], [1, 0]);
  } finally { r.done(); }
});

test('on a branch that is not merged yet, a fix to its own commit is caught in review and a fix to merged work escaped', () => {
  const r = repo();
  try {
    const merged = r.commit('feat: merged', 1);
    share(r);
    r.sh('checkout', '-q', '-b', 'build');
    const own = r.commit('feat: own', 2);
    r.commit(`fix: both\n\nFixes: ${own}\nFixes: ${merged}`, 3);
    const want = { 'feat: own': CAUGHT, 'feat: merged': ESCAPED };
    assert.deepEqual(outcomes(json(r, '--ref', 'build')), want);
    r.sh('update-ref', '-d', 'refs/remotes/origin/main');
    assert.deepEqual(outcomes(json(r)), want, 'with no shared copy, the local main is the base');
  } finally { r.done(); }
});

test('main merged back into an open branch does not make two merged pull requests look like one', () => {
  const r = repo();
  try {
    r.commit('chore: start', 1);
    r.sh('checkout', '-q', '-b', 'open');
    r.commit('feat: open work', 2);
    r.sh('checkout', '-q', 'main');
    const bug = pr(r, 1, 3, 3);
    r.sh('checkout', '-q', '-b', 'two');
    r.commit(`fix: later\n\nFixes: ${bug}`, 4);
    r.sh('checkout', '-q', 'main');
    mergePr(r, 2, 'two');
    share(r);
    r.sh('checkout', '-q', 'open');
    r.sh('merge', '--no-ff', '-q', '-m', "Merge branch 'main' into open", 'main');
    const [c] = json(r, '--ref', 'HEAD').cases;
    assert.deepEqual([c.outcome, c.pr], [ESCAPED, 1]);
  } finally { r.done(); }
});

test('when git cannot tell, a fix that names a review finding was caught in review and any other escaped', () => {
  const r = repo();
  try {
    // Straight on main, with no pull request in sight (a branch merged by fast-forward looks like this).
    const a = r.commit('feat: a', 1);
    const b = r.commit('feat: b', 2);
    r.commit(`fix: the empty list (R2.1)\n\nFixes: ${a}`, 3);
    r.commit(`fix: the full list\n\nFixes: ${b}`, 4);
    // Squashed pull requests carry a number, so git can tell: the finding does not matter.
    const c = r.commit('feat: c (#5)', 5);
    r.commit(`fix: left over from R1.2 (#6)\n\nFixes: ${c}`, 6);
    // A commit that was rebased away: the repo still has it, but main's history does not.
    r.sh('checkout', '-q', '-b', 'gone');
    const d = r.commit('feat: d', 7);
    const e = r.commit('feat: e', 8);
    r.sh('checkout', '-q', 'main');
    r.commit(`fix: R1.3\n\nFixes: ${d}`, 9);
    r.commit(`fix: no label\n\nFixes: ${e}`, 10);
    assert.deepEqual(outcomes(json(r)), { 'feat: a': CAUGHT, 'feat: b': ESCAPED, 'feat: c (#5)': ESCAPED, 'feat: d': CAUGHT, 'feat: e': ESCAPED });
  } finally { r.done(); }
});

// One pull request with one commit. Returns that commit's id.
function onePr(r, n, message, day) {
  const from = r.sh('rev-parse', '--abbrev-ref', 'HEAD');
  r.sh('checkout', '-q', '-b', `pr${n}`);
  const hash = r.commit(message, day);
  r.sh('checkout', '-q', from);
  mergePr(r, n, `pr${n}`);
  return hash;
}
const summary = (found) => found.cases.map((c) => [c.subject, c.outcome, c.pr]);

test('local main ahead of a stale origin/main: a bug from one merged pull request fixed in the next one escaped, however main is named', () => {
  const r = repo();
  try {
    r.commit('chore: start', 1);
    share(r);
    const bug = onePr(r, 1, 'feat: bug', 2);
    const fix = onePr(r, 2, `fix: later\n\nFixes: ${bug}`, 3);
    const direct = r.commit('feat: direct', 4);
    r.commit(`fix: direct too\n\nFixes: ${direct}`, 5);
    const want = [['feat: direct', ESCAPED, null], ['feat: bug', ESCAPED, 1]];
    for (const ref of ['main', 'HEAD', 'refs/heads/main', r.sh('rev-parse', 'main')]) {
      assert.deepEqual(summary(json(r, '--ref', ref)), want, ref);
      assert.deepEqual(pickRefs(gitOf(r), { remote: 'origin', baseBranch: 'main' }, ref), { ref, base: ref });
    }
    assert.deepEqual(summary(json(r, '--ref', 'main~2')), want.slice(1), 'an older commit of main');
    // The fix's own pull request, when the fix is itself a case.
    r.commit(`fix: the fix\n\nFixes: ${fix}`, 6);
    assert.deepEqual(json(r, '--ref', 'main').cases.find((c) => c.hash === fix).pr, 2);
  } finally { r.done(); }
});

test('a release branch or a detached commit ahead of origin/main: its merged pull requests are kept apart, merged or squashed', () => {
  const r = repo();
  try {
    r.commit('chore: start', 1);
    share(r);
    r.sh('checkout', '-q', '-b', 'release');
    const bug = onePr(r, 1, 'feat: bug', 2);
    onePr(r, 2, `fix: later\n\nFixes: ${bug}`, 3);
    const squashed = r.commit('feat: squashed (#3)', 4);
    r.commit(`fix: squashed too (#4)\n\nFixes: ${squashed}`, 5);
    r.sh('checkout', '-q', '-b', 'pr5');
    const own = r.commit('feat: own', 6);
    r.commit(`fix: in review\n\nFixes: ${own}`, 7);
    r.sh('checkout', '-q', 'release');
    mergePr(r, 5, 'pr5');
    const want = [['feat: own', CAUGHT, 5], ['feat: squashed (#3)', ESCAPED, 3], ['feat: bug', ESCAPED, 1]];
    assert.deepEqual(summary(json(r, '--ref', 'release')), want);
    r.sh('checkout', '-q', '--detach');
    assert.deepEqual(summary(json(r, '--ref', 'HEAD')), want);
  } finally { r.done(); }
});

test('an open branch that merged a newer main than origin/main: its own fixes were caught in review, and the pull requests from main stay apart', () => {
  const r = repo();
  try {
    r.commit('chore: start', 1);
    share(r);
    r.sh('checkout', '-q', '-b', 'build/042-foo');
    const own = r.commit('feat: own', 2);
    r.sh('checkout', '-q', 'main');
    const bug = onePr(r, 1, 'feat: bug', 3);
    onePr(r, 2, `fix: later\n\nFixes: ${bug}`, 4);
    r.sh('checkout', '-q', 'build/042-foo');
    r.sh('merge', '--no-ff', '-q', '-m', "Merge branch 'main' into build/042-foo", 'main');
    r.commit(`fix: in review\n\nFixes: ${own}`, 5);
    assert.deepEqual(summary(json(r, '--ref', 'HEAD')), [['feat: bug', ESCAPED, 1], ['feat: own', CAUGHT, null]]);
  } finally { r.done(); }
});

test('local main that pulled origin/main in with a merge commit still keeps the pulled pull requests apart', () => {
  const r = repo();
  try {
    r.commit('chore: start', 1);
    const start = r.sh('rev-parse', 'HEAD');
    const bug = onePr(r, 1, 'feat: bug', 2);
    onePr(r, 2, `fix: later\n\nFixes: ${bug}`, 3);
    share(r);
    r.sh('reset', '-q', '--hard', start);
    r.commit('chore: local only', 4);
    r.sh('merge', '--no-ff', '-q', '-m', "Merge remote-tracking branch 'origin/main'", 'origin/main');
    assert.deepEqual(summary(json(r, '--ref', 'main')), [['feat: bug', ESCAPED, 1]]);
  } finally { r.done(); }
});

test('a pull request merged inside another one belongs to the outer one, on a branch that is ahead too', () => {
  const r = repo();
  try {
    r.commit('chore: start', 1);
    share(r);
    r.sh('checkout', '-q', '-b', 'release');
    r.sh('checkout', '-q', '-b', 'outer');
    const bug = onePr(r, 1, 'feat: bug', 2);
    onePr(r, 2, `fix: same outer one\n\nFixes: ${bug}`, 3);
    r.sh('checkout', '-q', 'release');
    mergePr(r, 3, 'outer');
    assert.deepEqual(summary(json(r, '--ref', 'release')), [['feat: bug', CAUGHT, 3]]);
  } finally { r.done(); }
});

test('--ref works for a branch or a tag with the same name as a folder', () => {
  const r = repo();
  try {
    mkdirSync(join(r.dir, 'docs'));
    writeFileSync(join(r.dir, 'docs/a.md'), 'a');
    const bug = r.commit('feat: x', 1);
    r.commit(`fix: y\n\nFixes: ${bug}`, 2);
    for (const kind of ['branch', 'tag']) {
      r.sh(kind, 'docs');
      const got = json(r, '--ref', 'docs', '--controls', '1');
      assert.deepEqual([got.ref, got.total], ['docs', 1], kind);
      r.sh(kind, kind === 'branch' ? '-D' : '-d', 'docs');
    }
  } finally { r.done(); }
});
