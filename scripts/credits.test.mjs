import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../base/skills/git-workflow/credits.mjs', import.meta.url));
const opus = 'Claude Opus 5.5';
const fable = 'Claude Fable 5.2';
const astra = 'GPT-6.3 Astra';
const anthropic = 'Co-authored-by: Anthropic <noreply@anthropic.com>';
const openai = 'Co-authored-by: OpenAI <noreply@openai.com>';

function run(args, input = '') {
  return spawnSync(process.execPath, [script, ...args], { input, encoding: 'utf8' });
}

function check(args, expected, input) {
  const result = run(args, input);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, expected.join('\n') + '\n');
}

test('individual commits group writers by lab in first appearance order', () => {
  check(['commit', [opus, astra, fable, opus].join(', ')], [
    'Co-authored-by: Claude Opus 5.5, Claude Fable 5.2 <noreply@anthropic.com>',
    'Co-authored-by: GPT-6.3 Astra <noreply@openai.com>',
  ]);
});

test('keeps the reviewer who also merged and counts repeated reviews once', () => {
  check(['merge', opus, [astra, fable, astra].join(', '), fable], [
    'Implemented-by: Claude Opus 5.5',
    'Reviewed-by: GPT-6.3 Astra, Claude Fable 5.2',
    'Merged-by: Claude Fable 5.2', anthropic, openai,
  ]);
});

test('preserves the patch writer and both reviewers, replacing old credits', () => {
  const body = '## Why\r\n\r\nPair layers.\r\n\r\nGenerated with Claude Code\r\n\r\n' +
    'Reviewed with gpt-review: 1 round with GPT. Verdict: approved\r\n' +
    'Reviewed-by: old\r\nApproved-by: old\r\nCo-Authored-By: old\r\n\r\n';
  check(['body', astra, [fable, opus].join(', '), astra], [
    '## Why', '', 'Pair layers.', '',
    'Implemented-by: GPT-6.3 Astra',
    'Reviewed-by: Claude Fable 5.2, Claude Opus 5.5',
    'Merged-by: GPT-6.3 Astra', openai, anthropic,
  ], body);
});

test('absent roles stay explicit and earn no lab line', () => {
  check(['merge', opus, 'None', opus], [
    'Implemented-by: Claude Opus 5.5', 'Reviewed-by: None', 'Merged-by: Claude Opus 5.5', anthropic,
  ]);
});

test('reject old flags, incomplete names, extra mergers and injected trailers', () => {
  for (const args of [['merge', 'astra', 'own'], ['commit', 'Opus 5.5'], ['merge', opus, '', fable],
    ['merge', opus, 'None', opus + ', ' + fable], ['commit', astra + '\nReviewed-by: another']]) {
    const result = run(args);
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, '');
  }
});
