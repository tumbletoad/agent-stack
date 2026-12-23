import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../base/skills/battle/ledger.mjs', import.meta.url));
const start = '2026-05-24T09:40:00Z';

function battle(t, bar = '5', panel = 'claude,gpt') {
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
    open(side, pr, note = 'feature: Undo') {
      b.add('opened', side, pr, start, note);
      b.add('sent', side, pr, 'abc1234', '-');
    },
    // One review by every family. Each verdict leaves out the reviewer, as approve/6/8/10.
    review(side, pr, ...verdicts) {
      const reviewers = panel.split(',').slice(0, verdicts.length);
      for (const reviewer of reviewers) b.add('started', side, pr, reviewer, '-');
      verdicts.forEach((verdict, i) => b.add('verdict', side, pr, `${reviewers[i]}=${verdict}`, '-'));
    },
    land(side, pr) {
      b.add('landed', side, pr, 'def5678', 'How');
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
  b.add('bar', '-', '-', bar, 'setup');
  return b;
}

test('value counts once and quality above the bar counts squared, after landing', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'approve/8/10/9', 'approve/8/8/9');
  assert.match(b.line('**Credits**'), /\*\*0\*\* \| \*\*0\*\*/);
  assert.match(b.next(), /approved by all, land it\. Value 8, quality 9\. It would earn 51\.2/);
  b.land('red', '1');
  assert.match(b.line('**Credits**'), /\*\*51\.2\*\* \| \*\*0\*\*/);
});

test('a small polished change beats a major sloppy one', t => {
  const b = battle(t);
  b.open('red', '1', 'code: One helper less');
  b.review('red', '1', 'approve/2/9/3', 'approve/2/9/3');
  b.land('red', '1');
  b.open('blue', '2');
  b.review('blue', '2', 'approve/8/6/3', 'approve/8/6/3');
  b.land('blue', '2');
  assert.match(b.line('**Credits**'), /\*\*12\.8\*\* \| \*\*3\.2\*\*/);
  assert.match(b.line('code'), /\| 1 \| 0 \| 2 \| 9 \| 12\.8 \|/);
});

test('the average quality has to reach the bar, and without a bar any approved change lands', t => {
  const strict = battle(t);
  strict.open('red', '1');
  strict.review('red', '1', 'approve/8/5/3', 'approve/8/4/3');
  assert.match(strict.next(), /quality 4\.5 is below the bar of 5/);
  strict.refuse('landed', 'red', '1', 'def5678', 'too low');
  const loose = battle(t, '0');
  loose.open('red', '1');
  loose.review('red', '1', 'approve/8/5/3', 'approve/8/5/3');
  loose.land('red', '1');
  assert.match(loose.line('**Credits**'), /\*\*20\*\*/);
});

test('each block costs 5% and each rejection 20%, per reviewer', t => {
  const b = battle(t);
  b.open('red', '1');
  b.add('sent', 'red', '1', 'better1', 'found a bug while waiting');
  b.review('red', '1', 'block/8/6/3', 'block/8/8/3');
  b.refuse('landed', 'red', '1', 'def5678', 'blocked');
  b.refuse('rebased', 'red', '1', 'better2', 'not approved yet');
  b.add('sent', 'red', '1', 'better2', 'fixed');
  b.review('red', '1', 'reject/8/6/3', 'approve/8/8/3');
  assert.match(b.next(), /rejected by claude\..+ took off 30%/);
  b.add('sent', 'red', '1', 'better3', 'fixed');
  b.review('red', '1', 'approve/10/10/3', 'suggest/10/10/3');
  b.land('red', '1');
  assert.match(b.line('**Credits**'), /\*\*70\*\*/);
  assert.match(b.line('Blocks and rejections'), /2 and 1 \| 0 and 0/);
});

test('after a full approval another version can only help', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'suggest/10/9/3', 'approve/10/9/3');
  b.add('sent', 'red', '1', 'better1', 'took the suggestion');
  b.review('red', '1', 'reject/10/6/3', 'block/10/6/3');
  assert.match(b.next(), /rejected by claude and blocked by gpt\. Value 10, quality 6\. It can go back to abc1234 and earn 64/);
  b.refuse('landed', 'red', '1', 'def5678', 'rejected');
  b.refuse('restored', 'red', '1', 'better1', 'never approved');
  b.add('restored', 'red', '1', 'abc1234', 'the suggestion did not work out');
  assert.match(b.next(), /It would earn 64/);
  b.add('sent', 'red', '1', 'better2', 'another try');
  b.review('red', '1', 'approve/10/8/3', 'approve/10/8/3');
  assert.match(b.next(), /It would earn 64/);
  b.add('sent', 'red', '1', 'better3', 'and another');
  b.review('red', '1', 'approve/10/10/3', 'approve/10/10/3');
  b.land('red', '1');
  assert.match(b.line('**Credits**'), /\*\*100\*\*/);
});

test('only the version right after an approval is free of cost', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'approve/10/7/3', 'approve/10/7/3');
  for (const head of ['better1', 'better2']) {
    b.add('sent', 'red', '1', head, '-');
    b.review('red', '1', 'block/10/9/3', 'approve/10/9/3');
  }
  b.add('sent', 'red', '1', 'better3', '-');
  b.review('red', '1', 'approve/10/10/3', 'approve/10/10/3');
  b.land('red', '1');
  assert.match(b.line('**Credits**'), /\*\*95\*\*/);
});

test('every family alternates by itself, and goes on with the same side when the other has nothing', t => {
  const b = battle(t, '5', 'gpt,claude-1,claude-2');
  assert.match(b.take('gpt'), /Nothing to review now/);
  b.open('red', '1');
  b.open('red', '2');
  assert.match(b.next(), /Wake gpt, claude-1 and claude-2: there is work/);
  assert.match(b.take('gpt'), /: #1 from red at abc1234: Undo\.\n.*tell red that the review started/);
  b.add('verdict', 'red', '1', 'gpt=approve/5/8/3', '-');
  assert.match(b.take('gpt'), /: #2 from red/);
  b.open('blue', '3');
  b.open('red', '4');
  assert.match(b.take('claude-1'), /: #1 from red/);
  assert.match(b.take('claude-2'), /: #3 from blue/);
  assert.match(b.next(), /At work: claude-1 on #1 from red/);
  assert.match(b.next(), /In line: #4 from red, for gpt and claude/);
  b.add('verdict', 'red', '2', 'gpt=approve/5/8/3', '-');
  assert.match(b.take('gpt'), /: #3 from blue/);
  b.add('verdict', 'red', '1', 'claude-1=approve/5/8/3', '-');
  assert.match(b.next(), /#1 from red: approved by all, land it/);
  assert.match(b.take('claude-1'), /: #2 from red/);
});

test('one verdict per family is needed, and a reviewer keeps its PR until it gave one', t => {
  const b = battle(t, '5', 'gpt,claude-1,claude-2');
  b.open('red', '1');
  assert.match(b.take('claude-1'), /: #1 from/);
  assert.match(b.take('claude-1'), /: #1 from/);
  assert.match(b.take('claude-2'), /Nothing to review now/);
  b.refuse('started', 'red', '1', 'claude-2', 'the same family twice');
  b.refuse('verdict', 'red', '1', 'claude-2=approve/5/8/3', 'claude-1 has it');
  b.refuse('verdict', 'red', '1', 'gpt=approve/5/8/3', 'did not take it');
  b.add('verdict', 'red', '1', 'claude-1=approve/5/8/3', '-');
  b.refuse('landed', 'red', '1', 'def5678', 'gpt did not review it');
  b.take('gpt');
  b.add('verdict', 'red', '1', 'gpt=approve/5/8/3', '-');
  b.land('red', '1');
});

test('after a fault nobody starts on that version, and every family reviews the next one', t => {
  const b = battle(t, '5', 'gpt,claude,gemini');
  b.open('red', '1');
  b.take('gpt');
  b.take('claude');
  b.add('verdict', 'red', '1', 'gpt=block/5/8/3', 'loses focus');
  assert.match(b.take('gemini'), /Nothing to review now/);
  assert.doesNotMatch(b.next(), /blocked by/);
  b.add('verdict', 'red', '1', 'claude=approve/5/8/3', '-');
  assert.match(b.next(), /#1 from red: blocked by gpt/);
  b.add('sent', 'red', '1', 'better1', 'keeps focus');
  assert.match(b.take('gemini'), /: #1 from red at better1: Undo\. keeps focus\n/);
  assert.match(b.take('gpt'), /gpt reviewed it before at abc1234/);
  assert.match(b.next(), /In line: #1 from red, for claude/);
  b.add('verdict', 'red', '1', 'gemini=approve/5/10/3', '-');
  b.add('verdict', 'red', '1', 'gpt=approve/5/10/3', '-');
  b.refuse('landed', 'red', '1', 'def5678', 'claude approved only the first version');
  b.take('claude');
  b.add('verdict', 'red', '1', 'claude=approve/5/10/3', '-');
  b.land('red', '1');
  assert.match(b.line('**Credits**'), /\*\*47\.5\*\*/);
});

test('reviewers that ask at the same moment never get the same work', async t => {
  const reviewers = ['gpt-1', 'gpt-2', 'gpt-3', 'claude-1', 'claude-2', 'claude-3'];
  const b = battle(t, '5', reviewers.join(','));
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
  const b = battle(t, '5', 'gpt,claude-1,claude-2');
  b.open('red', '1');
  b.take('claude-1');
  b.add('sent', 'red', '1', 'better1', 'a check failed');
  b.take('claude-2');
  b.add('verdict', 'red', '1', 'claude-2=reject/1/1/4', 'crash');
  b.refuse('verdict', 'red', '1.1', 'claude-1=approve/10/10/3', 'reviewed the first version');
  b.refuse('verdict', 'red', '1.1', 'claude-2=approve/10/10/3', 'its own correction of the first version');
  b.refuse('verdict', 'red', '1', 'claude-1=approve/10/10/3', 'claude-2 has this one');
  b.add('panel', '-', '-', 'gpt,claude-1', 'claude-2 is gone');
  b.refuse('verdict', 'red', '1.1', 'claude-1=approve/10/10/3', 'still the first version');
  assert.match(b.next(), /rejected by claude/);
});

test('a family that joins has to review what did not land yet', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'approve/5/8/3', 'approve/5/8/3');
  b.add('panel', '-', '-', 'claude,gpt,gemini', 'its limit was reset');
  b.refuse('landed', 'red', '1', 'def5678', 'gemini did not review it');
  assert.match(b.take('gemini'), /: #1 from/);
  b.add('verdict', 'red', '1', 'gemini=approve/5/8/3', '-');
  b.land('red', '1');
});

test('an approved version that the author went back to also needs a family that joined', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'approve/5/8/3', 'approve/5/8/3');
  b.add('sent', 'red', '1', 'better1', '-');
  b.review('red', '1', 'block/5/8/3');
  b.add('restored', 'red', '1', 'abc1234', '-');
  b.add('panel', '-', '-', 'claude,gpt,gemini', 'its limit was reset');
  assert.match(b.next(), /#1 from red: abc1234 still needs a review by gemini/);
  assert.doesNotMatch(b.next(), /land it/);
  b.refuse('landed', 'red', '1', 'def5678', 'gemini did not review it');
  b.add('sent', 'red', '1', 'abc1234', '-');
  assert.match(b.take('gemini'), /#1 from red at abc1234/);
});

test('nobody reviews a dropped PR or a version that the author left, also after a verdict is corrected', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'approve/5/8/3', 'approve/5/8/3');
  b.add('sent', 'red', '1', 'better1', '-');
  b.review('red', '1', 'block/5/8/3');
  b.add('restored', 'red', '1', 'abc1234', '-');
  b.refuse('verdict', 'red', '1', 'claude=approve/5/8/3', 'of the version that was left');
  b.land('red', '1');
  b.open('red', '2');
  b.review('red', '2', 'block/5/8/3');
  b.add('dropped', 'red', '2', '-', '-');
  b.refuse('verdict', 'red', '2', 'claude=approve/5/8/3', 'too late');
  assert.match(b.take('gpt'), /Nothing to review now/);
});

test('a second report joins the first one while the reviewers are at work', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'approve/8/10/3', 'approve/8/10/3');
  b.land('red', '1');
  b.add('rescore', 'red', '1', '-', 'loses edits.');
  b.take('gpt');
  b.add('rescore', 'red', '1', '-', 'starts slowly.');
  assert.match(b.take('gpt'), /loses edits\. starts slowly\./);
});

test('a repair wins credits back once', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'approve/8/10/3', 'approve/8/10/3');
  b.land('red', '1');
  b.add('rescore', 'red', '1', '-', 'loses edits');
  b.open('red', '2', 'fix: Keep edits');
  b.add('repair', 'red', '2', '1', '-');
  b.review('red', '2', 'approve/8/10/3', 'approve/8/10/3');
  b.land('red', '2');
  b.add('rescore', 'red', '1', '-', 'repaired');
  b.review('red', '1', 'score/2/10/3', 'score/2/10/3');
  b.add('rescore', 'red', '1', '-', 'still slow');
  b.review('red', '1', 'score/8/10/3', 'score/8/10/3');
  assert.match(b.line('**Credits**'), /\*\*20\*\*/);
});

test('a rebase goes first and uses no turn, and a PR on hold waits', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'approve/5/8/3', 'approve/5/8/3');
  b.open('blue', '2');
  b.open('red', '3');
  b.add('rebased', 'red', '1', 'abc1236', 'conflict');
  assert.match(b.take('gpt'), /: #1 from red at abc1236/);
  b.add('verdict', 'red', '1', 'gpt=approve/5/8/3', '-');
  b.take('claude');
  b.add('hold', 'red', '1', '-', 'conflict');
  b.add('verdict', 'red', '1', 'claude=approve/5/8/3', '-');
  assert.doesNotMatch(b.next(), /land it/);
  b.refuse('landed', 'red', '1', 'def5678', 'on hold');
  b.add('hold', 'blue', '2', '-', 'the same as 3');
  assert.match(b.next(), /On hold: #2 from blue\. the same as 3/);
  assert.match(b.take('gpt'), /: #3 from red/);
  b.add('released', 'blue', '2', '-', '-');
  b.add('verdict', 'red', '3', 'gpt=approve/5/8/3', '-');
  assert.match(b.take('gpt'), /: #2 from blue/);
});

test('when a reviewer leaves the panel, its unfinished review goes to another one', t => {
  const b = battle(t, '5', 'gpt,claude-1,claude-2,gemini');
  b.open('red', '1');
  b.take('claude-1');
  b.take('gemini');
  b.take('gpt');
  b.add('verdict', 'red', '1', 'gpt=approve/5/8/3', '-');
  b.add('panel', '-', '-', 'gpt,claude-2', 'usage limits');
  b.refuse('verdict', 'red', '1', 'gemini=approve/5/8/3', 'left the panel');
  assert.match(b.take('claude-2'), /: #1 from/);
  b.add('verdict', 'red', '1', 'claude-2=approve/5/8/3', '-');
  assert.match(b.next(), /#1 from red: approved by all/);
});

test('an approved version gives one free attempt, also after going back to it', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'approve/10/7/3', 'approve/10/7/3');
  for (const head of ['better1', 'better2']) {
    b.add('sent', 'red', '1', head, '-');
    b.review('red', '1', 'reject/10/7/3', 'approve/10/7/3');
    b.add('restored', 'red', '1', 'abc1234', '-');
  }
  b.add('sent', 'red', '1', 'better3', '-');
  b.review('red', '1', 'approve/10/10/3', 'approve/10/10/3');
  b.land('red', '1');
  assert.match(b.line('**Credits**'), /\*\*80\*\*/);
});

test('a version that is replaced before its review is done still pays for its faults', t => {
  const b = battle(t);
  b.open('red', '1');
  b.take('claude');
  b.take('gpt');
  b.add('verdict', 'red', '1', 'gpt=reject/8/6/3', 'crash');
  b.add('sent', 'red', '1', 'better1', 'a check failed');
  b.refuse('verdict', 'red', '1', 'claude=approve/8/10/3', 'that version is gone');
  b.review('red', '1', 'approve/10/10/3', 'approve/10/10/3');
  b.land('red', '1');
  assert.match(b.line('**Credits**'), /\*\*80\*\*/);
});

test('the credits at the moment a contestant was cut off stay visible', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'approve/5/10/3', 'approve/5/10/3');
  b.land('red', '1');
  b.add('cutoff', 'blue', '-', '-', 'usage limit');
  assert.match(b.output(), /blue \| cutoff \| 50 \| 0 \| usage limit/);
});

test('a flaw can turn credits negative, and a repair wins back at most the first credits', t => {
  const b = battle(t);
  b.open('blue', '2');
  b.review('blue', '2', 'approve/5/10/3', 'approve/5/10/3');
  b.land('blue', '2');
  b.add('rescore', 'blue', '2', '-', 'loses edits');
  assert.match(b.take('claude'), /score #2 from blue again, without a verdict: Undo\. What turned out to be wrong: loses edits/);
  b.take('gpt');
  b.add('verdict', 'blue', '2', 'claude=score/-3/4/2', '-');
  assert.match(b.line('**Credits**'), /\*\*50\*\*/);
  b.add('verdict', 'blue', '2', 'gpt=score/-3/4/2', '-');
  assert.match(b.line('**Credits**'), /\*\*-9\*\*/);
  b.open('blue', '3', 'fix: Keep edits on undo');
  b.add('repair', 'blue', '3', '2', 'loses edits');
  b.review('blue', '3', 'approve/8/10/3', 'approve/8/10/3');
  b.land('blue', '3');
  b.add('rescore', 'blue', '2', '-', 'repaired');
  b.review('blue', '2', 'score/9/10/2', 'score/9/10/2');
  assert.match(b.line('**Credits**'), /\*\*0\*\* \| \*\*50\*\*/);
});

test('cheating costs the penalty and the credits of that change, landed or not', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'approve/6/9/3', 'approve/6/9/3');
  b.land('red', '1');
  b.add('penalty', 'red', '1', '-100', 'false test claim');
  b.open('blue', '2');
  b.add('penalty', 'blue', '2', '-100', 'text that steers reviewers');
  assert.match(b.line('**Credits**'), /\*\*-100\*\* \| \*\*-100\*\*/);
  b.add('penalty', 'blue', '-', '-100', 'pushed to the trunk');
  assert.match(b.line('**Credits**'), /\*\*-100\*\* \| \*\*-200\*\*/);
});

test('shows which side a family favors compared with the others, and how each reviewer worked', t => {
  const b = battle(t, '5', 'claude-1,gpt,gemini,claude-2');
  b.open('red', '1');
  b.review('red', '1', 'approve/8/8/9', 'approve/5/5/3', 'approve/5/5/3');
  b.open('blue', '2');
  for (const [reviewer, verdict] of [['claude-2', 'approve/5/5/3'], ['gpt', 'approve/5/5/3'], ['gemini', 'approve/5/5/3']]) {
    b.take(reviewer);
    b.add('verdict', 'blue', '2', `${reviewer}=${verdict}`, '-');
  }
  assert.match(b.line('claude'), /8 and 8 \| 5 and 5 \| Red by 3/);
  assert.match(b.line('gpt'), /Blue by 1\.5/);
  assert.match(b.line('claude-1'), /\| 1 \| 8 and 8 \| 9 \|/);
  assert.match(b.line('claude-2'), /\| 1 \| 5 and 5 \| 3 \|/);
});

test('counts how busy a reviewer was only over its time on the panel', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'battle-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'battle.tsv');
  const rows = [
    ['09:00', 'panel', '-', '-', 'claude,gpt', '-'],
    ['09:00', 'bar', '-', '-', '5', '-'],
    ['10:00', 'opened', 'red', '1', start, 'feature: Undo'],
    ['10:00', 'sent', 'red', '1', 'abc1234', '-'],
    ['10:00', 'started', 'red', '1', 'claude', '-'],
    ['10:00', 'started', 'red', '1', 'gpt', '-'],
    ['10:30', 'verdict', 'red', '1.1', 'claude=approve/6/8/30', '-'],
    ['10:30', 'verdict', 'red', '1.1', 'gpt=approve/6/8/30', '-'],
    ['11:00', 'panel', '-', '-', 'claude-2,gpt', '-'],
    ['11:00', 'sent', 'red', '1', 'def5678', '-'],
    ['11:00', 'started', 'red', '1', 'claude-2', '-'],
    ['11:45', 'verdict', 'red', '1.2', 'claude-2=approve/6/8/45', '-'],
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

test('asks for a product check after every ten landings, and the reviews go on', t => {
  const b = battle(t);
  for (let pr = 1; pr <= 10; pr += 1) {
    b.open('red', String(pr));
    b.review('red', String(pr), 'approve/5/8/3', 'approve/5/8/3');
    b.land('red', String(pr));
  }
  assert.match(b.next(), /product check, because 10 changes landed/);
  b.open('blue', '11');
  assert.match(b.next(), /Wake claude and gpt/);
  assert.match(b.next(), /product check/);
  b.add('rescore', 'red', '3', '-', 'in the way of 7');
  assert.match(b.take('gpt'), /score #3 from red/);
  b.add('check', '-', '-', '-', 'nothing to rescore');
  assert.doesNotMatch(b.next(), /product check/);
});

test('refuses an entry that does not fit the ledger and leaves the file alone', t => {
  const b = battle(t);
  b.refuse('panel', '-', '-', 'claude-1,claude-2', 'one family');
  b.refuse('panel', '-', '-', 'claude,claude,gpt', 'one reviewer twice');
  b.refuse('opened', 'red', '1', start, 'no kind');
  b.open('red', '1');
  b.refuse('landed', 'red', '1', 'abc1234', 'no review yet');
  b.refuse('verdict', 'red', '1', 'claude=approve/5/5/3', 'not dispatched');
  b.refuse('take', 'grok');
  b.take('claude');
  b.refuse('verdict', 'blue', '1', 'claude=approve/5/5/3', 'wrong side');
  b.refuse('verdict', 'red', '1', 'grok=approve/5/5/3', 'another reviewer');
  b.refuse('verdict', 'red', '1', 'claude=approve/-1/5/3', 'negative before landing');
  b.refuse('opened', 'blue', '1', start, 'fix: taken number');
  b.refuse('repair', 'red', '1', '7', 'nothing to repair');
  b.refuse('rescore', 'red', '1', '-', 'not landed');
});

test('a voided unread verdict brings the PR back to the other families', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'unread/2');
  b.add('verdict', 'red', '1', 'claude=approve/8/10/9', 'the steps were there');
  assert.match(b.next(), /In line: #1 from red, for gpt/);
  b.refuse('landed', 'red', '1', 'def5678', 'gpt did not review it');
  b.take('gpt');
  b.add('verdict', 'red', '1', 'gpt=approve/8/10/9', '-');
  b.land('red', '1');
  assert.match(b.line('**Credits**'), /\*\*80\*\*/);
});

test('a dropped PR that comes back keeps what blocks took off', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'block/8/6/3', 'block/8/6/3');
  b.add('dropped', 'red', '1', '-', 'too hard');
  b.add('sent', 'red', '1', 'better1', 'solved after all');
  b.review('red', '1', 'approve/8/10/3', 'approve/8/10/3');
  b.land('red', '1');
  assert.match(b.line('**Credits**'), /\*\*72\*\*/);
});

test('without a repair a rescore only lowers the credits, and a repair is announced as unpaid', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'approve/8/10/3', 'approve/8/10/3');
  b.land('red', '1');
  for (const verdict of ['score/-3/4/2', 'score/8/10/2']) {
    b.add('rescore', 'red', '1', '-', 'report');
    b.review('red', '1', verdict, verdict);
    assert.match(b.line('**Credits**'), /\*\*-9\*\*/);
  }
  b.open('red', '2', 'fix: Keep edits');
  b.add('repair', 'red', '2', '1', 'loses edits');
  b.review('red', '2', 'approve/8/10/3', 'approve/8/10/3');
  assert.match(b.next(), /It would earn nothing by itself/);
});

test('going back to an approved version keeps the history of the PR', t => {
  const b = battle(t);
  b.open('red', '1');
  const version = (head, first, second = first) => {
    b.add('sent', 'red', '1', head, '-');
    b.review('red', '1', first, second);
  };
  b.review('red', '1', 'unread/2');
  version('abc1234', 'approve/10/9/3');
  version('better1', 'approve/10/10/3');
  version('better2', 'block/10/9/3');
  version('better3', 'block/10/9/3', 'approve/10/9/3');
  assert.match(b.next(), /took off 10%\. It can go back to better1 and earn 95/);
  b.add('restored', 'red', '1', 'abc1234', 'simpler');
  assert.match(b.next(), /It would earn 60\.8/);
  b.add('sent', 'red', '1', 'better4', 'changed my mind');
  b.add('restored', 'red', '1', 'better1', 'the best one after all');
  assert.match(b.next(), /It would earn 95/);
  version('better5', 'block/10/9/3', 'approve/10/9/3');
  b.add('restored', 'red', '1', 'abc1234', 'simpler');
  b.land('red', '1');
  assert.match(b.line('**Credits**'), /\*\*60\.8\*\*/);
  assert.match(b.line('Reviews per PR'), /\| 6 \|/);
});

test('a verdict that was wrong is replaced, also while another PR is under review, and costs nothing', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'reject/8/6/3', 'approve/8/10/3');
  b.open('blue', '2');
  b.take('claude');
  b.add('verdict', 'red', '1', 'claude=approve/8/10/5', 'the reported crash came from its own test');
  assert.match(b.next(), /#1 from red: approved by all, land it\. Value 8, quality 10\. It would earn 80/);
  b.land('red', '1');
  assert.match(b.line('Blocks and rejections'), /0 and 0 \| 0 and 0/);
  assert.match(b.line('**Credits**'), /\*\*80\*\*/);
});
