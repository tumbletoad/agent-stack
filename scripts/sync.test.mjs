import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./sync.mjs', import.meta.url));
const repo = path.dirname(path.dirname(script));

function fixture(t) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agent-stack-sync-')));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const at = file => path.join(tmp, file);
  const put = (file, data) => {
    fs.mkdirSync(path.dirname(at(file)), { recursive: true });
    fs.writeFileSync(at(file), data);
  };
  const read = file => fs.readFileSync(at(file), 'utf8');
  const has = file => !!fs.lstatSync(at(file), { throwIfNoEntry: false });
  const skill = (layer, name, body = name) => put(`${layer}/skills/${name}/SKILL.md`, `---\nname: ${name}\n---\n${body}`);
  skill('core', 'base', '`roles/worker.md` and **my-git**');
  put('core/skills/base/roles/worker.md', 'Read `../coordination.md` and `../../my-git/SKILL.md`');
  put('core/skills/base/coordination.md', 'Coordinate');
  skill('core', 'my-git', 'shared');
  skill('mine', 'my-git', 'private, see `../../facts/git.md`');
  skill('mine', 'special', 'Only Codex');
  put('mine/facts/git.md', 'facts');
  put('mine/local.md', 'Facts in `facts/git.md`');
  put('mine/entry.md', '{{skills}}/base/SKILL.md {{stack}}/local.md');
  const machine = {
    tools: ['codex', 'claude', 'agy', 'cursor'],
    skill_index: '~/.agents/skills',
    scan_roots: ['~/grok/skills'],
    homes: { claude: ['~/first', '~/second'] },
  };
  const manifest = {
    layers: ['../core', '.'],
    machines: { sandbox: machine },
    tools: {
      codex: { home: '~/codex', instructions: 'AGENTS.md', skills: 'skills' },
      claude: { instructions: 'CLAUDE.md', skills: 'skills' },
      agy: { home: '~/agy', instructions: 'AGENTS.md', skills: 'config/skills' },
      cursor: { home: '~/cursor', instructions: 'rules/base.mdc', skills: 'skills' },
    },
    instructions: 'entry.md',
    skills: { special: { tools: ['codex'] } },
  };
  function run(status, ...args) {
    put('mine/manifest.json', JSON.stringify(manifest));
    const r = spawnSync(process.execPath, [script, '--machine', 'sandbox', ...args], {
      cwd: at('mine'), encoding: 'utf8', env: { ...process.env, HOME: tmp, USERPROFILE: tmp },
    });
    assert.equal(r.status, status, r.stderr + r.stdout);
    return r.stdout + r.stderr;
  }
  return { at, put, read, has, skill, run, manifest, machine };
}

test('every home gets the entry point, and one index links each skill to its live source', t => {
  const { at, put, read, has, run } = fixture(t);
  run(2);
  assert.ok(!has('first/CLAUDE.md'));
  run(0, '--apply');
  const expected = `${at('.agents/skills/base/SKILL.md')} ${at('mine/local.md')}`.replaceAll('\\', '/');
  for (const file of ['first/CLAUDE.md', 'second/CLAUDE.md', 'codex/AGENTS.md', 'agy/AGENTS.md']) assert.equal(read(file), expected);
  assert.equal(read('cursor/rules/base.mdc'), '---\nalwaysApply: true\n---\n\n' + expected);
  assert.equal(fs.realpathSync(at('second/skills')), at('first/skills'));
  for (const d of ['first/skills', 'codex/skills', 'agy/config/skills', 'cursor/skills', 'grok/skills']) assert.ok(!has(d + '/base'));
  put('core/skills/base/coordination.md', 'Live change');
  assert.equal(read('.agents/skills/base/coordination.md'), 'Live change');
  run(0);
  run(0, '--apply');
  assert.ok(!has('.cache'));
});

test('the entry point can tell each agent which tool and machine it runs on', t => {
  const { put, read, run } = fixture(t);
  put('mine/entry.md', '{{tool}} on {{machine}}');
  run(0, '--apply');
  assert.equal(read('codex/AGENTS.md'), 'codex on sandbox');
  assert.equal(read('second/CLAUDE.md'), 'claude on sandbox');
});

test('a later layer replaces a skill, and dropping the override restores the shared one', t => {
  const { at, run } = fixture(t);
  run(0, '--apply');
  assert.equal(fs.realpathSync(at('.agents/skills/my-git')), at('mine/skills/my-git'));
  fs.renameSync(at('mine/skills/my-git'), at('old'));
  run(0, '--apply');
  assert.equal(fs.realpathSync(at('.agents/skills/my-git')), at('core/skills/my-git'));
});

test('a skill limited to some tools goes only to the homes of those tools', t => {
  const { at, has, run, manifest, machine } = fixture(t);
  manifest.skills.special.tools = ['codex', 'claude'];
  machine.skill_index = ['~/.agents/skills', '~/agy/config/skills'];
  run(0, '--apply');
  for (const d of ['codex/skills', 'first/skills']) assert.equal(fs.realpathSync(at(d + '/special')), at('mine/skills/special'));
  for (const d of ['.agents/skills', 'agy/config/skills']) {
    assert.ok(!has(d + '/special'));
    assert.ok(has(d + '/base'));
  }
});

test('migrate replaces old copies once and keeps backups and unrelated skills', t => {
  const { at, put, read, has, run } = fixture(t);
  const roots = ['.agents/skills', 'first/skills', 'agy/config/skills'];
  for (const d of roots) put(d + '/base/SKILL.md', '---\nname: base\n---\nold ' + d);
  put('first/skills/base/local', 'edited');
  put('codex/skills/.system/native', 'local');
  put('first/skills/synced/account', 'personal');
  assert.match(run(2, '--apply'), /conflicting/);
  assert.ok(!has('first/CLAUDE.md'));
  run(0, '--migrate', '--apply');
  const dir = '.cache/agent-stack/backups';
  const [stamp] = fs.readdirSync(at(dir));
  for (const d of roots) assert.ok(read(`${dir}/${stamp}/${d}/base/SKILL.md`).endsWith('old ' + d));
  assert.equal(read(`${dir}/${stamp}/first/skills/base/local`), 'edited');
  assert.ok(!has('first/skills/base'));
  assert.equal(fs.realpathSync(at('.agents/skills/base')), at('core/skills/base'));
  assert.equal(read('first/skills/synced/account'), 'personal');
  assert.equal(read('codex/skills/.system/native'), 'local');
  run(0, '--apply');
  assert.deepEqual(fs.readdirSync(at(dir)), [stamp]);
});

test('a foreign skill or a redirected root stops the install', t => {
  const { at, put, has, run } = fixture(t);
  run(0, '--apply');
  put('grok/skills/base/SKILL.md', '---\nname: base\n---\nforeign');
  assert.match(run(2, '--migrate', '--apply'), /conflicting/);
  assert.ok(has('grok/skills/base'));
  fs.renameSync(at('grok/skills'), at('grok/old'));
  fs.symlinkSync(at('grok/old'), at('grok/skills'), 'junction');
  assert.match(run(2, '--migrate', '--apply'), /redirected/);
  assert.ok(has('grok/old/base'));
});

test('a broken reference prevents all writes', t => {
  const { at, put, has, run, manifest } = fixture(t);
  fs.unlinkSync(at('core/skills/base/roles/worker.md'));
  assert.match(run(2, '--apply'), /roles\/worker\.md/);
  put('core/skills/base/roles/worker.md', '../../no-such/SKILL.md');
  assert.match(run(2, '--apply'), /no-such/);
  put('core/skills/base/roles/worker.md', 'Use **gone-skill**');
  assert.match(run(2, '--apply'), /skill gone-skill/);
  put('core/skills/base/roles/worker.md', 'OK');
  put('mine/local.md', '`facts/gone.md`');
  assert.match(run(2, '--apply'), /facts\/gone\.md/);
  put('mine/local.md', 'OK');
  put('core/skills/base/SKILL.md', '---\nname: base\ndisable-model-invocation: true\n---');
  assert.match(run(2, '--apply'), /policy/);
  put('core/skills/base/agents/openai.yaml', 'policy:\n  allow_implicit_invocation: false\n');
  manifest.skills.base = { tools: ['codex'] };
  assert.match(run(2, '--apply'), /missing entry guide/);
  assert.ok(!has('codex/AGENTS.md'));
  delete manifest.skills.base;
  run(0, '--apply');
});

test('removing a source retires only its own link', t => {
  const { at, has, put, run, manifest } = fixture(t);
  run(0, '--apply');
  put('foreign/SKILL.md', 'foreign');
  fs.symlinkSync(at('foreign'), at('.agents/skills/foreign'), 'junction');
  fs.renameSync(at('mine/skills/special'), at('old'));
  manifest.skills = {};
  run(0, '--apply');
  assert.ok(!has('codex/skills/special'));
  assert.ok(has('.agents/skills/foreign'));
  assert.ok(has('old/SKILL.md'));
});

test('the skills in this repository resolve on their own', t => {
  const { at, put, machine, manifest } = fixture(t);
  machine.tools = ['codex'];
  put('solo/entry.md', '{{skills}}/base-agent/SKILL.md');
  put('solo/manifest.json', JSON.stringify({ ...manifest, layers: [repo], skills: {} }));
  const r = spawnSync(process.execPath, [script, '--stack', at('solo'), '--machine', 'sandbox', '--apply'], {
    encoding: 'utf8', env: { ...process.env, HOME: at(''), USERPROFILE: at('') },
  });
  assert.equal(r.status, 0, r.stderr + r.stdout);
});
