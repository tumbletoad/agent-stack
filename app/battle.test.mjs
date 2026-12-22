import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  const run = (...args) => spawnSync(process.execPath, [script, file, ...args], { encoding: 'utf8' });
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
    // One review by the whole panel. Each verdict leaves out the name, as approve/6/8/10.
    review(side, pr, ...verdicts) {
      b.add('dispatched', side, pr, '-', '-');
      verdicts.forEach((verdict, i) => b.add('verdict', side, pr, `${panel.split(',')[i]}=${verdict}`, '-'));
    },
    land(side, pr) {
      b.add('landed', side, pr, 'def5678', 'How');
    },
    // Moves everything so far into the past.
    age(minutes) {
      const [head, ...rows] = readFileSync(file, 'utf8').trimEnd().split('\n');
      writeFileSync(file, [head, ...rows.map(row => {
        const [ts, ...rest] = row.split('\t');
        return [new Date(Date.parse(ts) - minutes * 6e4).toISOString().slice(0, 19) + 'Z', ...rest].join('\t');
      })].join('\n') + '\n');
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

test('reviewers alternate, and a turn that is not used in time goes to the other side', t => {
  const b = battle(t);
  assert.match(b.next(), /whoever sends a PR first/);
  b.open('red', '1');
  b.open('red', '2');
  b.open('blue', '3');
  assert.match(b.next(), /Next: #1 from red/);
  b.add('dispatched', 'red', '1', '-', '-');
  b.refuse('dispatched', 'blue', '3', '-', 'one at a time');
  assert.match(b.next(), /Under review: #1 from red, no verdict yet/);
  b.add('verdict', 'red', '1', 'claude=unread/2', 'no steps');
  assert.match(b.next(), /Next: #3 from blue/);
  b.review('blue', '3', 'approve/5/8/3', 'approve/5/8/3');
  assert.match(b.next(), /Next: #2 from red/);
  b.review('red', '2', 'approve/5/8/3', 'approve/5/8/3');
  b.add('sent', 'red', '1', 'abc1235', 'steps added');
  assert.match(b.next(), /blue has the turn until .+ After that #1 from red goes/);
  b.age(16);
  assert.match(b.next(), /Next: #1 from red, because blue did not use its turn/);
  b.review('red', '1', 'approve/5/8/3', 'approve/5/8/3');
  b.add('rebased', 'red', '2', 'abc1236', 'conflict');
  b.open('blue', '4');
  assert.match(b.next(), /Next: #2 from red, a rebase that uses no turn/);
  b.review('red', '2', 'approve/5/8/3', 'approve/5/8/3');
  assert.match(b.next(), /Next: #4 from blue/);
});

test('nobody waits for a contestant that was cut off, and the credits of that moment stay visible', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'approve/5/10/3', 'approve/5/10/3');
  b.land('red', '1');
  b.add('cutoff', 'blue', '-', '-', 'usage limit');
  b.open('red', '2');
  assert.match(b.next(), /Next: #2 from red/);
  assert.match(b.output(), /blue \| cutoff \| 50 \| 0 \| usage limit/);
});

test('a flaw can turn credits negative, and a repair wins back at most the first credits', t => {
  const b = battle(t);
  b.open('blue', '2');
  b.review('blue', '2', 'approve/5/10/3', 'approve/5/10/3');
  b.land('blue', '2');
  b.add('rescore', 'blue', '2', '-', 'loses edits');
  b.add('dispatched', 'blue', '2', '-', '-');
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

test('shows which side a reviewer favors compared with the others, also after a replacement', t => {
  const b = battle(t, '5', 'claude,gpt,gemini');
  b.open('red', '1');
  b.review('red', '1', 'approve/8/8/9', 'approve/5/5/3', 'approve/5/5/3');
  b.open('blue', '2');
  b.add('dispatched', 'blue', '2', '-', '-');
  b.add('verdict', 'blue', '2', 'gemini=approve/5/5/3', '-');
  b.add('verdict', 'blue', '2', 'claude=approve/5/5/3', '-');
  b.add('panel', '-', '-', 'claude,gpt', 'gemini hit its usage limit');
  b.refuse('verdict', 'blue', '2', 'gemini=approve/5/5/3', 'left the panel');
  b.add('verdict', 'blue', '2', 'gpt=approve/5/5/3', '-');
  assert.match(b.next(), /#2 from blue: approved by all/);
  assert.match(b.line('claude'), /8 and 8 \| 5 and 5 \| Red by 3 .+ 6 \|$/);
  assert.match(b.line('gpt'), /Blue by 1\.5/);
});

test('asks for a product check after every ten landings', t => {
  const b = battle(t);
  for (let pr = 1; pr <= 10; pr += 1) {
    b.open('red', String(pr));
    b.review('red', String(pr), 'approve/5/8/3', 'approve/5/8/3');
    b.land('red', String(pr));
  }
  assert.match(b.next(), /product check, because 10 changes landed/);
  b.add('rescore', 'red', '3', '-', 'in the way of 7');
  assert.match(b.next(), /Next: #3 from red, a rescore/);
  b.review('red', '3', 'score/1/8/2', 'score/1/8/2');
  assert.match(b.next(), /product check/);
  b.add('check', '-', '-', '-', 'nothing to rescore');
  assert.doesNotMatch(b.next(), /product check/);
});

test('refuses an entry that does not fit the ledger and leaves the file alone', t => {
  const b = battle(t);
  b.refuse('panel', '-', '-', 'claude,claude', 'one family twice');
  b.refuse('opened', 'red', '1', start, 'no kind');
  b.open('red', '1');
  b.refuse('landed', 'red', '1', 'abc1234', 'no review yet');
  b.refuse('verdict', 'red', '1', 'claude=approve/5/5/3', 'not dispatched');
  b.add('dispatched', 'red', '1', '-', '-');
  b.refuse('verdict', 'blue', '1', 'claude=approve/5/5/3', 'wrong side');
  b.refuse('verdict', 'red', '1', 'grok=approve/5/5/3', 'another reviewer');
  b.refuse('verdict', 'red', '1', 'claude=approve/-1/5/3', 'negative before landing');
  b.refuse('opened', 'blue', '1', start, 'fix: taken number');
  b.refuse('repair', 'red', '1', '7', 'nothing to repair');
  b.refuse('rescore', 'red', '1', '-', 'not landed');
});

test('a voided unread verdict brings the PR back to the whole panel', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'unread/2');
  b.add('verdict', 'red', '1', 'claude=approve/8/10/9', 'the steps were there');
  assert.match(b.next(), /Under review: #1 from red, verdicts in from claude/);
  b.refuse('landed', 'red', '1', 'def5678', 'gpt did not review it');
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

test('after the deadline no turn waits', t => {
  const b = battle(t);
  b.open('red', '1');
  b.review('red', '1', 'approve/8/10/3', 'approve/8/10/3');
  b.open('red', '2');
  assert.match(b.next(), /blue has the turn until/);
  b.add('deadline', '-', '-', '-', '20:00');
  assert.match(b.next(), /Next: #2 from red/);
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
  b.add('dispatched', 'blue', '2', '-', '-');
  b.add('verdict', 'red', '1', 'claude=approve/8/10/5', 'the reported crash came from its own test');
  assert.match(b.next(), /#1 from red: approved by all, land it\. Value 8, quality 10\. It would earn 80/);
  b.land('red', '1');
  assert.match(b.line('Blocks and rejections'), /0 and 0 \| 0 and 0/);
  assert.match(b.line('**Credits**'), /\*\*80\*\*/);
});
