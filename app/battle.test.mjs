import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../base/skills/battle/ledger.mjs', import.meta.url));

function battle(t, panel = 'claude,gpt') {
  const dir = mkdtempSync(path.join(tmpdir(), 'battle-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, '.audit', 'battle.tsv');
  // A verdict without the number of a review goes to the newest one of that PR.
  const newest = {};
  const run = (event, side, pr, ...rest) => {
    const args = [event, side, event === 'verdict' && !pr.includes('.') ? newest[pr] ?? `${pr}.1` : pr, ...rest].filter(arg => arg !== undefined);
    const result = spawnSync(process.execPath, [script, file, ...args], { encoding: 'utf8' });
    const [, id, number] = /^Review ((\d+)\.\d+):/.exec(result.stdout) ?? [];
    if (id) newest[number] = id;
    return result;
  };
  const b = {
    add(...args) {
      const result = run(...args);
      assert.equal(result.status, 0, result.stderr);
    },
    refuse(...args) {
      const before = readFileSync(file, 'utf8');
      assert.equal(run(...args).status, 1);
      assert.equal(readFileSync(file, 'utf8'), before);
    },
    open(side, pr, kind = 'feature') {
      b.add('opened', side, pr, kind, 'Undo');
      b.add('sent', side, pr, 'abc1234', '-');
    },
    // One review by every family. Each verdict leaves out the reviewer, as approve/6/8.
    review(side, pr, ...verdicts) {
      const reviewers = panel.split(',').slice(0, verdicts.length);
      for (const reviewer of reviewers) b.add('started', side, pr, reviewer, '-');
      verdicts.forEach((verdict, i) => b.add('verdict', side, pr, `${reviewers[i]}=${verdict}`, '-'));
    },
    land(side, pr) {
      b.add('landed', side, pr, 'def5678', '-');
    },
    take(reviewer) {
      const { status, stdout, stderr } = run('take', reviewer);
      assert.equal(status, 0, stderr);
      return stdout;
    },
    // Many reviewers ask for work at the same moment.
    takeTogether: reviewers => Promise.all(reviewers.map(reviewer => new Promise(resolve => {
      let text = '';
      const child = spawn(process.execPath, [script, file, 'take', reviewer]);
      child.stdout.on('data', data => { text += data; });
      child.on('close', code => resolve(code === 0 ? text : `failed with ${code}`));
    }))),
    lockFolder: `${file}.lock`,
    // Makes everything so far happen earlier.
    age(minutes) {
      writeFileSync(file, readFileSync(file, 'utf8').replace(/^\d{4}-[^\t]+/gm, ts => new Date(Date.parse(ts) - minutes * 6e4).toISOString()));
    },
    output: () => run().stdout,
    next() {
      const { stdout, stderr } = run('next');
      return stdout || assert.fail(stderr);
    },
    line(label) {
      const { stdout, stderr } = run();
      return stdout.split('\n').find(line => line.startsWith(`| ${label} |`)) ?? assert.fail(stdout + stderr);
    },
  };
  b.add('panel', '-', '-', panel, 'setup');
  return b;
}

test('value counts once and quality above the bar counts squared, after landing', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'approve/8/10', 'approve/8/8');
  assert.match(b.line('**Credits**'), /\*\*0\*\* \| \*\*0\*\*/);
  assert.match(b.next(), /approved by all, land it\. Value 8, quality 9\. It would earn 51\.2/);
  b.land('red', '1');
  assert.match(b.line('**Credits**'), /\*\*51\.2\*\* \| \*\*0\*\*/);
});

test('a small polished change beats a major sloppy one', t => {
  const b = battle(t);
  b.open('red', '1', 'code');
  b.review('red', '1', 'approve/2/9', 'approve/2/9');
  b.land('red', '1');
  b.open('blue', '2');
  b.review('blue', '2', 'approve/8/6', 'approve/8/6');
  b.land('blue', '2');
  assert.match(b.line('**Credits**'), /\*\*12\.8\*\* \| \*\*3\.2\*\*/);
  assert.match(b.line('code'), /\| 1 \| 0 \| 2 \| 9 \| 12\.8 \|/);
});

test('every family alternates by itself, and goes on with the same side when the other has nothing', t => {
  const b = battle(t, 'gpt,claude-1,claude-2');
  assert.match(b.take('gpt'), /Nothing to review now/);
  b.open('red', '1');
  b.open('red', '2');
  assert.match(b.next(), /Wake gpt, claude-1 and claude-2: there is work/);
  assert.match(b.take('gpt'), /: #1 from red at abc1234: Undo\.\n/);
  b.add('verdict', 'red', '1', 'gpt=approve/5/8', '-');
  assert.match(b.take('gpt'), /: #2 from red/);
  b.open('blue', '3');
  b.open('red', '4');
  assert.match(b.take('claude-1'), /: #1 from red/);
  assert.match(b.take('claude-2'), /: #3 from blue/);
  assert.match(b.next(), /At work: claude-1 on #1 from red/);
  assert.match(b.next(), /In line: #4 from red, for gpt and claude/);
  b.add('verdict', 'red', '2', 'gpt=approve/5/8', '-');
  assert.match(b.take('gpt'), /: #3 from blue/);
  b.add('verdict', 'red', '1', 'claude-1=approve/5/8', '-');
  assert.match(b.next(), /#1 from red: approved by all, land it/);
  assert.match(b.take('claude-1'), /: #2 from red/);
});

test('another reviewer is asked for when four PRs wait for a family, and then they take turns', t => {
  const b = battle(t);
  for (const pr of ['1', '2', '3', '4', '5']) b.open(pr % 2 ? 'red' : 'blue', pr);
  assert.doesNotMatch(b.next(), /Add/, 'an idle reviewer is woken first');
  b.take('claude');
  assert.match(b.next(), /Add claude-2: 4 waiting for claude, the longest for 0 minutes, and all its reviewers are at work/);
  assert.doesNotMatch(b.next(), /Add gpt/);
  b.add('panel', '-', '-', 'claude,gpt,claude-2', 'four PRs waited');
  assert.match(b.next(), /Wake claude-2 and gpt: there is work/);
  assert.doesNotMatch(b.next(), /Add/);
  assert.match(b.take('claude-2'), /: #2 from blue/);
  b.open('blue', '6');
  assert.doesNotMatch(b.next(), /Add/, 'four PRs wait again, but claude-2 only just joined');
  b.add('dropped', 'blue', '6', '-', '-');
  assert.doesNotMatch(b.next(), /Add|Wake claude/, 'both are at work');
  b.add('verdict', 'blue', '2', 'claude-2=approve/5/8', '-');
  assert.match(b.next(), /Wake claude-2 and gpt: there is work/, 'it keeps taking part when the line is short');
  b.add('verdict', 'red', '1', 'claude=approve/5/8', '-');
  assert.match(b.next(), /Wake claude, claude-2 and gpt: there is work/);
  b.age(5);
  assert.match(b.take('claude'), /: #3 from red/);
  b.add('verdict', 'red', '3', 'claude=approve/5/8', '-');
  b.add('dropped', 'blue', '4', '-', '-');
  assert.match(b.next(), /Wake claude-2 and gpt: there is work/, 'one PR is left, and claude had the last one');
});

test('another reviewer is asked for when a PR waits for half an hour while its family is at work', t => {
  const b = battle(t);
  b.open('red', '1');
  b.open('blue', '2');
  b.take('claude');
  b.age(29);
  assert.doesNotMatch(b.next(), /Add/);
  b.age(2);
  assert.match(b.next(), /Add claude-2: 1 waiting for claude, the longest for 31 minutes/);
  assert.match(b.next(), /Wake gpt/, 'gpt is free, so it needs no help');
  b.add('panel', '-', '-', 'claude,gpt,claude-2', 'a PR waited for half an hour');
  assert.match(b.next(), /Wake claude-2 and gpt/);
  b.take('claude-2');
  b.open('red', '3');
  b.age(29);
  assert.doesNotMatch(b.next(), /Add claude/);
  b.age(1);
  assert.match(b.next(), /Add claude-3/);
  b.add('dropped', 'red', '3', '-', '-');
  assert.doesNotMatch(b.next(), /Add claude/, 'nothing waits for claude anymore');
});

test('one verdict per family is needed, and a reviewer keeps its PR until it gave one', t => {
  const b = battle(t, 'gpt,claude-1,claude-2');
  b.open('red', '1');
  assert.match(b.take('claude-1'), /: #1 from/);
  assert.match(b.take('claude-1'), /: #1 from/);
  assert.match(b.take('claude-2'), /Nothing to review now/);
  b.refuse('started', 'red', '1', 'claude-2', 'the same family twice');
  b.refuse('verdict', 'red', '1', 'claude-2=approve/5/8', 'claude-1 has it');
  b.refuse('verdict', 'red', '1', 'gpt=approve/5/8', 'did not take it');
  b.add('verdict', 'red', '1', 'claude-1=approve/5/8', '-');
  b.refuse('landed', 'red', '1', 'def5678', 'gpt did not review it');
  b.take('gpt');
  b.add('verdict', 'red', '1', 'gpt=approve/5/8', '-');
  b.land('red', '1');
});

test('after a fault nobody starts on that version, and every family reviews the next one', t => {
  const b = battle(t, 'gpt,claude,gemini');
  b.open('red', '1');
  b.take('gpt');
  b.take('claude');
  b.add('verdict', 'red', '1', 'gpt=block/5/8', 'loses focus');
  assert.match(b.take('gemini'), /Nothing to review now/);
  assert.doesNotMatch(b.next(), /blocked by/);
  b.add('verdict', 'red', '1', 'claude=approve/5/8', '-');
  assert.match(b.next(), /#1 from red: blocked by gpt/);
  b.add('sent', 'red', '1', 'better1', 'keeps focus');
  assert.match(b.take('gemini'), /: #1 from red at better1: Undo\. keeps focus\n/);
  assert.match(b.take('gpt'), /Your family said before, at abc1234: block, value 5, quality 8\. loses focus/);
  assert.match(b.next(), /In line: #1 from red, for claude/);
  b.add('verdict', 'red', '1', 'gemini=approve/5/10', '-');
  b.add('verdict', 'red', '1', 'gpt=approve/5/10', '-');
  b.refuse('landed', 'red', '1', 'def5678', 'claude approved only the first version');
  b.take('claude');
  b.add('verdict', 'red', '1', 'claude=approve/5/10', '-');
  b.land('red', '1');
  assert.match(b.line('**Credits**'), /\*\*47\.5\*\*/);
});

test('reviewers that ask at the same moment never get the same work', async t => {
  const reviewers = ['gpt-1', 'gpt-2', 'gpt-3', 'claude-1', 'claude-2', 'claude-3'];
  const b = battle(t, reviewers.join(','));
  for (const pr of ['1', '2', '3']) b.open(pr === '2' ? 'blue' : 'red', pr);
  const given = await b.takeTogether(reviewers);
  const numbers = given.map(text => /: #(\d)/.exec(text)?.[1]);
  assert.deepEqual(numbers.slice(0, 3).sort(), ['1', '2', '3'], given.join());
  assert.deepEqual(numbers.slice(3).sort(), ['1', '2', '3'], given.join());
  assert.equal(existsSync(b.lockFolder), false);
});

test('a write that was cut off stops the others and is reported to the Lead', t => {
  const b = battle(t);
  b.open('red', '1');
  mkdirSync(b.lockFolder);
  utimesSync(b.lockFolder, new Date(0), new Date(0));
  b.refuse('take', 'gpt');
  assert.match(b.next(), /Stuck: a write was cut off/);
});

test('a late verdict never counts for a version that another reviewer of the family has', t => {
  const b = battle(t, 'gpt,claude-1,claude-2');
  b.open('red', '1');
  b.take('claude-1');
  b.add('sent', 'red', '1', 'better1', 'a check failed');
  b.take('claude-2');
  b.add('verdict', 'red', '1', 'claude-2=block/1/1', 'crash');
  b.refuse('verdict', 'red', '1.1', 'claude-1=approve/10/10', 'reviewed the first version');
  b.refuse('verdict', 'red', '1.1', 'claude-2=approve/10/10', 'its own correction of the first version');
  b.refuse('verdict', 'red', '1', 'claude-1=approve/10/10', 'claude-2 has this one');
  b.add('panel', '-', '-', 'gpt,claude-1', 'claude-2 is gone');
  b.refuse('verdict', 'red', '1.1', 'claude-1=approve/10/10', 'still the first version');
  assert.match(b.next(), /blocked by claude/);
});

test('a family that joins has to review what did not land yet', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'approve/5/8', 'approve/5/8');
  b.add('panel', '-', '-', 'claude,gpt,gemini', 'its limit was reset');
  b.refuse('landed', 'red', '1', 'def5678', 'gemini did not review it');
  assert.match(b.take('gemini'), /: #1 from/);
  b.add('verdict', 'red', '1', 'gemini=approve/5/8', '-');
  b.land('red', '1');
});

test('nobody reviews a dropped PR or a version that the author left, also after a verdict is corrected', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'approve/5/8', 'approve/5/8');
  b.add('sent', 'red', '1', 'better1', '-');
  b.review('red', '1', 'block/5/8');
  b.add('sent', 'red', '1', 'abc1234', '-');
  b.refuse('verdict', 'red', '1', 'claude=approve/5/8', 'of the version that was left');
  b.land('red', '1');
  b.open('red', '2');
  b.review('red', '2', 'block/5/8');
  b.add('dropped', 'red', '2', '-', '-');
  b.refuse('verdict', 'red', '2', 'claude=approve/5/8', 'too late');
  assert.match(b.take('gpt'), /Nothing to review now/);
});

test('a second report joins the first one while the reviewers are at work', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'approve/8/10', 'approve/8/10');
  b.land('red', '1');
  b.add('rescore', 'red', '1', '-', 'loses edits.');
  b.take('gpt');
  b.add('rescore', 'red', '1', '-', 'starts slowly.');
  assert.match(b.take('gpt'), /loses edits\. starts slowly\./);
});

test('when a reviewer leaves the panel, its unfinished review goes to another one', t => {
  const b = battle(t, 'gpt,claude-1,claude-2,gemini');
  b.open('red', '1');
  b.take('claude-1');
  b.take('gemini');
  b.take('gpt');
  b.add('verdict', 'red', '1', 'gpt=approve/5/8', '-');
  b.add('panel', '-', '-', 'gpt,claude-2', 'usage limits');
  b.refuse('verdict', 'red', '1', 'gemini=approve/5/8', 'left the panel');
  assert.match(b.take('claude-2'), /: #1 from/);
  b.add('verdict', 'red', '1', 'claude-2=approve/5/8', '-');
  assert.match(b.next(), /#1 from red: approved by all/);
});

test('a version that is replaced before its review is done still pays for its faults', t => {
  const b = battle(t);
  b.open('red', '1');
  b.take('claude');
  b.take('gpt');
  b.add('verdict', 'red', '1', 'gpt=block/8/6', 'crash');
  b.add('sent', 'red', '1', 'better1', 'a check failed');
  b.refuse('verdict', 'red', '1', 'claude=approve/8/10', 'that version is gone');
  b.review('red', '1', 'approve/10/10', 'approve/10/10');
  b.land('red', '1');
  assert.match(b.line('**Credits**'), /\*\*95\*\*/);
});

test('shows which side a family favors compared with the others, and how each reviewer worked', t => {
  const b = battle(t, 'claude-1,gpt,gemini,claude-2');
  b.open('red', '1');
  b.review('red', '1', 'approve/8/8', 'approve/5/5', 'approve/5/5');
  b.open('blue', '2');
  for (const [reviewer, verdict] of [['claude-2', 'approve/5/5'], ['gpt', 'approve/5/5'], ['gemini', 'approve/5/5']]) {
    b.take(reviewer);
    b.add('verdict', 'blue', '2', `${reviewer}=${verdict}`, '-');
  }
  assert.match(b.line('claude'), /Red by 3/);
  assert.match(b.line('gpt'), /Blue by 1\.5/);
  assert.match(b.line('claude-1'), /\| 1 \| 8 and 8 \|/);
  assert.match(b.line('claude-2'), /\| 1 \| 5 and 5 \|/);
});

test('counts how busy a reviewer was only over its time on the panel', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'battle-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'battle.tsv');
  const rows = [
    ['09:00', 'panel', '-', '-', 'claude,gpt', '-'],
    ['10:00', 'opened', 'red', '1', 'feature', 'Undo'],
    ['10:00', 'sent', 'red', '1', 'abc1234', '-'],
    ['10:00', 'started', 'red', '1', 'claude', '-'],
    ['10:00', 'started', 'red', '1', 'gpt', '-'],
    ['10:30', 'verdict', 'red', '1.1', 'claude=approve/6/8', '-'],
    ['10:30', 'verdict', 'red', '1.1', 'gpt=approve/6/8', '-'],
    ['11:00', 'panel', '-', '-', 'claude-2,gpt', '-'],
    ['11:00', 'sent', 'red', '1', 'def5678', '-'],
    ['11:00', 'started', 'red', '1', 'claude-2', '-'],
    ['11:45', 'verdict', 'red', '1.2', 'claude-2=approve/6/8', '-'],
    ['12:00', 'note', '-', '-', '-', 'The end'],
  ];
  writeFileSync(file, ['ts\tevent\tside\tpr\tvalue\tnote', ...rows.map(([time, ...rest]) => [`2026-05-24T${time}:00Z`, ...rest].join('\t'))].join('\n') + '\n');
  const result = spawnSync(process.execPath, [script, file], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  // On the panel: claude from 10:00 to 11:00, claude-2 from 11:00 to 12:00, gpt all the time.
  assert.match(result.stdout, /\| claude \| 1 \|.*\| 50% \|/);
  assert.match(result.stdout, /\| claude-2 \| 1 \|.*\| 75% \|/);
  assert.match(result.stdout, /\| gpt \| 1 \|.*\| 25% \|/);
});

test('refuses an entry that does not fit the ledger and leaves the file alone', t => {
  const b = battle(t);
  b.refuse('panel', '-', '-', 'claude-1,claude-2', 'one family');
  b.refuse('panel', '-', '-', 'claude,claude,gpt', 'one reviewer twice');
  b.refuse('opened', 'red', '1', 'fun', 'no such kind');
  b.open('red', '1');
  b.refuse('landed', 'red', '1', 'abc1234', 'no review yet');
  b.refuse('verdict', 'red', '1', 'claude=approve/5/5', 'not dispatched');
  b.refuse('take', 'grok');
  b.take('claude');
  b.refuse('verdict', 'blue', '1', 'claude=approve/5/5', 'wrong side');
  b.refuse('verdict', 'red', '1', 'grok=approve/5/5', 'another reviewer');
  b.refuse('verdict', 'red', '1', 'claude=approve/-1/5', 'negative before landing');
  b.refuse('opened', 'blue', '1', 'fix', 'taken number');
  b.refuse('adjust', 'red', '-', 'some', 'no number');
  b.refuse('rescore', 'red', '1', '-', 'not landed');
});

test('a dropped PR that comes back keeps what blocks took off', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'block/8/6', 'block/8/6');
  b.add('dropped', 'red', '1', '-', 'too hard');
  b.add('sent', 'red', '1', 'better1', 'solved after all');
  b.review('red', '1', 'approve/8/10', 'approve/8/10');
  b.land('red', '1');
  assert.match(b.line('**Credits**'), /\*\*72\*\*/);
});

test('a verdict that was wrong is replaced, also while another PR is under review, and costs nothing', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'block/8/6', 'approve/8/10');
  b.open('blue', '2');
  b.take('claude');
  b.add('verdict', 'red', '1', 'claude=approve/8/10', 'the reported crash came from its own test');
  assert.match(b.next(), /#1 from red: approved by all, land it\. Value 8, quality 10\. It would earn 80/);
  b.land('red', '1');
  assert.match(b.line('Blocks'), /0 \| 0/);
  assert.match(b.line('**Credits**'), /\*\*80\*\*/);
});

test('a PR needs an average quality of 5 to land', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'approve/8/5', 'approve/8/4');
  assert.match(b.next(), /quality 4\.5 is below 5/);
  b.refuse('landed', 'red', '1', 'def5678', '-');
});

test('every block costs 5% until every family approved a version, and nothing after that', t => {
  const b = battle(t);
  b.open('red', '1');
  b.add('sent', 'red', '1', 'better1', 'found a bug while waiting');
  b.review('red', '1', 'block/8/6', 'block/8/8');
  b.refuse('landed', 'red', '1', 'def5678', '-');
  b.add('sent', 'red', '1', 'better2', 'fixed');
  b.review('red', '1', 'suggest/10/9', 'approve/10/9');
  assert.match(b.next(), /suggestions from claude\. Its author decides\..+ It would earn 57\.6/);
  for (const head of ['better3', 'better4']) {
    b.add('sent', 'red', '1', head, 'took the suggestion');
    b.review('red', '1', 'block/10/6', 'block/10/6');
    assert.match(b.next(), /blocked by claude and gpt\. Value 10, quality 6\. The approved better2 would earn 57\.6/);
  }
  b.refuse('landed', 'red', '1', 'def5678', '-');
  b.add('sent', 'red', '1', 'better5', 'and another');
  b.review('red', '1', 'approve/10/10', 'approve/10/10');
  b.land('red', '1');
  assert.match(b.line('**Credits**'), /\*\*90\*\*/);
  assert.match(b.line('Blocks'), /6 \| 0/);
});

test('sending an approved head again goes back to it without a review', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'approve/10/9', 'approve/10/9');
  b.add('sent', 'red', '1', 'better1', '-');
  b.take('claude');
  b.add('sent', 'red', '1', 'abc1234', 'that did not work out');
  assert.match(b.take('claude'), /Nothing to review now/);
  assert.match(b.next(), /approved by all, land it.+ It would earn 64/);
  b.add('sent', 'red', '1', 'better2', '-');
  b.review('red', '1', 'approve/10/8', 'approve/10/8');
  assert.match(b.next(), /The approved abc1234 would earn 64/);
  b.land('red', '1');
  assert.match(b.line('**Credits**'), /\*\*64\*\*/);
});

test('an approved head still needs a family that joined later', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'approve/5/8', 'approve/5/8');
  b.add('sent', 'red', '1', 'better1', '-');
  b.review('red', '1', 'block/5/8');
  b.add('sent', 'red', '1', 'abc1234', '-');
  b.add('panel', '-', '-', 'claude,gpt,gemini', 'its limit was reset');
  assert.match(b.next(), /abc1234 still needs a review by gemini/);
  b.refuse('landed', 'red', '1', 'def5678', '-');
  b.add('sent', 'red', '1', 'abc1234', '-');
  assert.match(b.take('gemini'), /#1 from red at abc1234/);
});

test('the Lead can land a PR that one family cannot review, but never a blocked one', t => {
  const b = battle(t);
  b.open('red', '1');
  b.refuse('landed', 'red', '1', 'def5678', 'anyway: nobody looked at it');
  b.review('red', '1', 'suggest/3/9');
  b.refuse('landed', 'red', '1', 'def5678', 'gpt cannot review it');
  b.add('landed', 'red', '1', 'def5678', 'anyway: gpt cannot review it');
  assert.match(b.line('**Credits**'), /\*\*19\.2\*\*/);
  assert.match(b.take('gpt'), /Nothing to review now/);
  b.open('blue', '2');
  b.take('claude');
  b.take('gpt');
  b.refuse('landed', 'blue', '2', 'def5678', 'anyway: nobody gave a verdict yet');
  b.add('verdict', 'blue', '2', 'claude=approve/3/9', '-');
  b.add('landed', 'blue', '2', 'def5678', 'anyway: gpt was cut off during its review');
  b.refuse('verdict', 'blue', '2', 'gpt=approve/3/9', 'too late');
  b.open('red', '3');
  assert.match(b.take('gpt'), /: #3 from red/);
  b.add('verdict', 'red', '3', 'gpt=block/3/9', 'crash');
  b.refuse('landed', 'red', '3', 'def5678', 'anyway: claude cannot review it');
  b.add('sent', 'red', '3', 'abc1234', 'only the text of the PR was wrong');
  b.take('claude');
  b.add('verdict', 'red', '3', 'claude=approve/3/9', '-');
  b.refuse('landed', 'red', '3', 'def5678', 'anyway: gpt blocked this very head');
  b.add('sent', 'red', '3', 'better1', 'solved');
  b.take('claude');
  b.add('verdict', 'red', '3', 'claude=approve/3/9', '-');
  b.add('landed', 'red', '3', 'def5678', 'anyway: gpt cannot review it');
});

test('a block on a head stands until that family takes it back or the head changes, whoever is on the panel', t => {
  const b = battle(t, 'claude,gpt,gemini');
  b.open('red', '1');
  b.take('gemini');
  b.add('verdict', 'red', '1', 'gemini=block/5/9', 'crash');
  b.add('sent', 'red', '1', 'abc1234', 'the text of the PR');
  b.take('claude');
  b.take('gpt');
  b.add('verdict', 'red', '1', 'claude=approve/5/9', '-');
  b.refuse('landed', 'red', '1', 'def5678', 'anyway: gemini cannot review it, while gpt is at work');
  b.add('verdict', 'red', '1', 'gpt=approve/5/9', '-');
  b.add('panel', '-', '-', 'claude,gpt', 'gemini left');
  assert.match(b.next(), /blocked by gemini/);
  b.refuse('landed', 'red', '1', 'def5678', '-');
  b.add('sent', 'red', '1', 'better1', 'solved');
  b.review('red', '1', 'approve/4/8', 'approve/4/8');
  assert.match(b.next(), /land it\. Value 4, quality 8\. It would earn 13\.7/);
  b.add('panel', '-', '-', 'claude,gpt,gemini', 'gemini is back');
  b.add('sent', 'red', '1', 'abc1234', '-');
  for (const reviewer of ['claude', 'gpt', 'gemini']) {
    b.take(reviewer);
    b.add('verdict', 'red', '1', `${reviewer}=approve/5/9`, '-');
  }
  assert.match(b.next(), /land it\. Value 5, quality 9\. It would earn 30\.4/);
  b.land('red', '1');
});

test('the newest score of a landed change counts, also below zero, but never for more than it first earned', t => {
  const b = battle(t);
  b.open('blue', '2');
  b.review('blue', '2', 'approve/5/10', 'approve/5/10');
  b.land('blue', '2');
  b.add('rescore', 'blue', '2', '-', 'loses edits');
  assert.match(b.take('claude'), /score #2 from blue again as it is now, without a verdict: Undo\. What changed or turned out: loses edits/);
  b.take('gpt');
  b.add('verdict', 'blue', '2', 'claude=score/-3/4', '-');
  assert.match(b.line('**Credits**'), /\*\*50\*\*/);
  b.add('verdict', 'blue', '2', 'gpt=score/-3/4', '-');
  assert.match(b.line('**Credits**'), /\*\*-9\*\*/);
  b.open('blue', '3', 'fix');
  b.review('blue', '3', 'approve/0/10', 'approve/0/10');
  b.land('blue', '3');
  b.add('rescore', 'blue', '2', '-', 'repaired by 3');
  b.review('blue', '2', 'score/9/10', 'score/9/10');
  assert.match(b.line('**Credits**'), /\*\*50\*\*/);
});

test('credits can be added or taken outside the scores', t => {
  const b = battle(t);
  b.add('adjust', 'red', '7', '17.3', 'the owner decided it');
  b.add('adjust', 'blue', '-', '-100', 'false test claim');
  assert.match(b.line('**Credits**'), /\*\*17\.3\*\* \| \*\*-100\*\*/);
});
