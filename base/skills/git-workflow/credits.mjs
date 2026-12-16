import { readFileSync } from 'node:fs';

const [mode, ...lists] = process.argv.slice(2);
const roles = ['Implemented-by', 'Reviewed-by', 'Merged-by'];
const addresses = {
  Anthropic: 'noreply@anthropic.com',
  OpenAI: 'noreply@openai.com',
  Google: 'noreply@google.com',
};

function fail(message) {
  console.error(message);
  process.exit(1);
}

function labFor(model) {
  if (/^Claude (Opus|Fable|Sonnet|Haiku) \d/.test(model)) return 'Anthropic';
  if (/^GPT-\d/.test(model)) return 'OpenAI';
  if (/^Gemini \d/.test(model)) return 'Google';
  fail(`Unknown model "${model}". Use the full display name or update the lab mapping.`);
}

function parseList(list) {
  if (list === 'None') return [];
  const models = new Set(list.split(',').map(name => name.trim().replace(/ +/g, ' ')));
  for (const model of models) {
    if (!/^[\w. -]+$/.test(model) || / (Claude |GPT-|Gemini )/.test(model)) {
      fail('Separate full model names with commas. Use None alone for an absent role.');
    }
  }
  return [...models];
}

if (!['commit', 'merge', 'body'].includes(mode) || lists.length !== (mode === 'commit' ? 1 : 3)) {
  fail('Usage: credits.mjs commit "writers" | merge|body "implementers" "reviewers" "merger"');
}

const groups = lists.map(parseList);
const lines = [];
if (mode !== 'commit') {
  if (groups[2].length > 1) fail('Name one merge initiator or None.');
  roles.forEach((role, i) => lines.push(`${role}: ${groups[i].join(', ') || 'None'}`));
}

const labs = Map.groupBy(groups.flat(), labFor);
for (const [lab, names] of labs) {
  const credit = mode === 'commit' ? names.join(', ') : lab;
  lines.push(`Co-authored-by: ${credit} <${addresses[lab]}>`);
}

if (mode === 'body') {
  const body = readFileSync(0, 'utf8').replace(/\r\n/g, '\n').trimEnd().split('\n');
  const footer = /^(?:(?:Implemented|Reviewed|Approved|Merged|Co-authored)-by:|Reviewed with gpt-review:|(?:🤖\s*)?Generated with \[?Claude Code\b)/i;
  while (body.length && (!body.at(-1).trim() || footer.test(body.at(-1).trim()))) body.pop();
  if (body.length) lines.unshift(body.join('\n'), '');
}
if (lines.length) console.log(lines.join('\n'));
