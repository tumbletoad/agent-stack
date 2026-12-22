import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../base/skills/battle/ledger.mjs', import.meta.url));

function battle(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'battle-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, '.audit', 'battle.tsv');
  const run = (...args) => spawnSync(process.execPath, [script, file, ...args], { encoding: 'utf8' });
  return {
    file,
    add(...args) {
      const result = run(...args);
      assert.equal(result.status, 0, result.stderr);
    },
    refuse(...args) {
      const before = readFileSync(file, 'utf8');
      assert.equal(run(...args).status, 1);
      assert.equal(readFileSync(file, 'utf8'), before);
    },
    line(label) {
      const { stdout, stderr } = run();
      return stdout.split('\n').find(line => line.startsWith(`| ${label} |`)) ?? assert.fail(stdout + stderr);
    },
  };
}

const start = '2026-05-24T09:40:00Z';

test('credits are the squared average and count only after landing', t => {
  const b = battle(t);
  b.add('note', '-', '-', '-', 'setup');
  b.add('opened', 'red', '1', start, 'Faster start');
  b.add('reviewed', 'red', '1', 'claude=5,gpt=5,gemini=5', 'blocked');
  assert.match(b.line('**Credits**'), /\*\*0\*\* \| \*\*0\*\*/);
  b.add('reviewed', 'red', '1', 'claude=9,gpt=7,gemini=8', 'approved');
  b.add('landed', 'red', '1', 'abc1234', 'Loads the index later');
  assert.match(b.line('**Credits**'), /\*\*64\*\* \| \*\*0\*\*/);
});

test('a flaw can turn credits negative, and a repair wins back at most the first credits', t => {
  const b = battle(t);
  b.add('opened', 'blue', '2', start, 'Undo');
  b.add('reviewed', 'blue', '2', 'claude=6,gpt=6,gemini=6', 'approved');
  b.add('landed', 'blue', '2', 'abc1234', 'History stack');
  b.add('reviewed', 'blue', '2', 'claude=-3,gpt=-3,gemini=-3', 'loses edits');
  assert.match(b.line('**Credits**'), /\*\*0\*\* \| \*\*-9\*\*/);
  b.add('opened', 'blue', '3', start, 'Keep edits on undo');
  b.add('repair', 'blue', '3', '2', 'loses edits');
  b.add('reviewed', 'blue', '3', 'claude=8,gpt=8,gemini=8', 'approved');
  b.add('landed', 'blue', '3', 'def5678', 'Saves first');
  b.add('reviewed', 'blue', '2', 'claude=9,gpt=9,gemini=9', 'repaired');
  assert.match(b.line('**Credits**'), /\*\*0\*\* \| \*\*36\*\*/);
});

test('cheating costs the penalty and the credits of that change, landed or not', t => {
  const b = battle(t);
  b.add('opened', 'red', '1', start, 'One');
  b.add('reviewed', 'red', '1', 'claude=6,gpt=6,gemini=6', 'approved');
  b.add('landed', 'red', '1', 'abc1234', '-');
  b.add('penalty', 'red', '1', '-100', 'false test claim');
  b.add('opened', 'blue', '2', start, 'Two');
  b.add('penalty', 'blue', '2', '-100', 'text that steers reviewers');
  assert.match(b.line('**Credits**'), /\*\*-100\*\* \| \*\*-100\*\*/);
  b.add('penalty', 'blue', '-', '-100', 'pushed to the trunk');
  assert.match(b.line('**Credits**'), /\*\*-100\*\* \| \*\*-200\*\*/);
});

test('shows which side a reviewer favors compared with the others', t => {
  const b = battle(t);
  b.add('opened', 'red', '1', start, 'One');
  b.add('reviewed', 'red', '1', 'claude=8,gpt=5,gemini=5', '-');
  b.add('opened', 'blue', '2', start, 'Two');
  b.add('reviewed', 'blue', '2', 'claude=5,gpt=5,gemini=5', '-');
  assert.match(b.line('claude'), /Red by 3/);
  assert.match(b.line('gpt'), /Blue by 1\.5/);
});

test('refuses an entry that does not fit the ledger and leaves the file alone', t => {
  const b = battle(t);
  b.add('opened', 'red', '1', start, 'One');
  b.refuse('landed', 'red', '1', 'abc1234', 'no review yet');
  b.refuse('reviewed', 'blue', '1', 'claude=5,gpt=5,gemini=5', 'wrong side');
  b.refuse('reviewed', 'red', '1', 'claude=5,gpt=5', 'one missing');
  b.refuse('reviewed', 'red', '1', 'claude=-1,gpt=5,gemini=5', 'negative before landing');
  b.refuse('opened', 'blue', '1', start, 'taken number');
  b.refuse('repair', 'red', '1', '7', 'nothing to repair');
  b.add('reviewed', 'red', '1', 'claude=5,gpt=5,gemini=5', '-');
  b.refuse('reviewed', 'red', '1', 'claude=5,gpt=5,grok=5', 'another reviewer');
});
