import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fixture, repo } from './fixture.mjs';
import { json, mkdir } from './files.mjs';

function repository(t, { personal = false, full = false, identity = true } = {}) {
  const f = fixture(t);
  const { root, git, commit, at, layer, put, skill, cli } = f;
  for (const dir of full ? ['app', 'base'] : ['app']) {
    const source = path.join(repo, dir);
    for (const name of fs.readdirSync(source, { recursive: true })) {
      const file = path.join(source, name);
      if (fs.statSync(file).isFile()) put(dir + '/' + name, fs.readFileSync(file));
    }
  }
  if (!full) {
    put('base/entry.md', '{{guides}}');
    skill('greeting', 'hello');
  }
  mkdir(at('../.codex'));
  git('init', '-q', '-b', 'main');
  if (identity) {
    git('config', '--global', 'user.name', 'Test User');
    git('config', '--global', 'user.email', 'test@example.invalid');
  } else {
    git('config', 'user.name', 'Test User');
    git('config', 'user.email', 'test@example.invalid');
  }
  put('README.md', 'original');
  put('AGENTS.md', 'original');
  commit('Start with base');
  if (personal) {
    layer('personal', { on: 'base' });
    commit('Add personal layer');
  }
  const upstream = at('../source');
  function clone() {
    fs.renameSync(root, upstream);
    f.run(f.home, 'git', ['clone', '-q', upstream, root]);
  }
  function advance(message, files) {
    for (const [file, text] of Object.entries(files)) put('../source/' + file, text);
    git('-C', upstream, 'add', '-A');
    git('-C', upstream, 'commit', '-qm', message);
    return git('-C', upstream, 'rev-parse', 'HEAD');
  }
  return { ...f, upstream, clone, advance, status: () => JSON.parse(cli(0, 'status', '--json')) };
}

test('real CLI from the repository base through both company variants to a personal install', t => {
  const { layer, put, skill, clone, cli, status, git, get, has, commit, upstream, advance } = repository(t, { full: true });
  layer('company', { on: 'base', from: 'not-the-personal-upstream', settings: { workers: 4 } });
  put('company/guide.md', 'Company guide');
  skill('company-tool', 'First {{workers}}', 'company');
  layer('internal', { on: 'company' });
  put('internal/guide.md', 'Internal guide');
  put('internal/skills/company-tool/extra.md', '{{workers}} workers');
  commit('Add company and internal');
  clone();
  cli(1, 'apply', '--yes');
  cli(0, 'setup', '--variant', 'company');
  assert.equal(git('remote'), '');
  assert.equal(JSON.parse(get('personal/layer.json')).from, upstream);
  assert.equal(status().variant, 'company');
  assert.match(cli(0, 'apply'), /company-tool/);
  cli(0, 'apply', '--yes');
  assert.ok(!has('../.agents/skills/company-tool/extra.md'));
  cli(0, 'setup', '--variant', 'internal');
  cli(0, 'copy', 'company-tool/SKILL.md');
  assert.equal(get('personal/skills/company-tool/SKILL.md'), get('company/skills/company-tool/SKILL.md'));
  assert.equal(JSON.parse(get('personal/layer.json')).on, 'company');
  const next = advance('Change an original', { 'company/skills/company-tool/SKILL.md': 'new original' });
  const preview = cli(0, 'update');
  assert.match(preview, /Review personal company-tool\/SKILL.md/);
  assert.ok(preview.includes(next));
  assert.equal(git('status', '--porcelain'), '');
  assert.notEqual(get('company/skills/company-tool/SKILL.md'), 'new original');
  cli(0, 'update', '--yes');
  assert.equal(get('company/skills/company-tool/SKILL.md'), 'new original');
  assert.match(get('../.agents/skills/company-tool/SKILL.md'), /First 4/);
  assert.match(get('../.codex/AGENTS.md'), /company\/guide.md[\s\S]+internal\/guide.md[\s\S]+personal\/guide.md/);
  assert.equal(get('../.agents/skills/company-tool/extra.md'), '4 workers');
  cli(0, 'reviewed', 'company-tool');
  assert.deepEqual(status().skills.find(s => s.name === 'company-tool').overrides, []);
  cli(0, 'restore');
  assert.ok(!has('../.agents/skills/company-tool/extra.md'));
});

test('from preserves both root docs, changes after preview need fresh approval and conflicts leave no merge', t => {
  const { clone, cli, git, put, get, advance, has } = repository(t);
  clone();
  cli(0, 'setup');
  put('README.md', 'partly staged');
  git('add', 'README.md');
  put('README.md', 'my readme');
  put('AGENTS.md', 'my instructions');
  advance('Incoming docs', { 'README.md': 'remote', 'AGENTS.md': 'remote', 'base/a': 'one' });
  cli(0, 'update');
  const saved = git('rev-parse', 'HEAD');
  assert.equal(git('show', 'HEAD^:README.md'), 'partly staged');
  const moved = advance('Moved', { 'base/a': 'two' });
  assert.ok(cli(2, 'update', '--yes').includes(moved));
  assert.equal(git('rev-parse', 'HEAD'), saved);
  assert.ok(!has('base/a'));
  cli(0, 'update', '--yes');
  assert.equal(get('README.md'), 'my readme');
  assert.equal(get('AGENTS.md'), 'my instructions');
  assert.equal(get('base/a'), 'two');
  put('base/a', 'mine');
  advance('Conflict', { 'base/a': 'theirs' });
  cli(1, 'update');
  assert.equal(get('base/a'), 'mine');
  assert.equal(git('status', '--porcelain'), '');
  assert.ok(!has('.git/MERGE_HEAD'));
  assert.equal(git('worktree', 'list', '--porcelain').match(/^worktree /gm).length, 1);
});

test('second machine keeps its own remote, fast forwards and merges divergence with no from', t => {
  const { clone, cli, git, advance, get, put, upstream, status } = repository(t, { personal: true });
  clone();
  cli(0, 'setup');
  assert.equal(git('remote', 'get-url', 'origin'), upstream);
  const remote = advance('Ahead', { 'personal/guide.md': 'remote facts' });
  cli(0, 'update');
  cli(0, 'update', '--yes');
  assert.equal(git('rev-parse', 'HEAD'), remote);
  put('personal/local', 'mine');
  assert.equal(status().layers.find(l => l.name === 'personal').uncommitted, 1);
  advance('Other branch', { 'personal/more': 'remote' });
  cli(0, 'update');
  assert.equal(status().layers.find(l => l.name === 'personal').unpushed, 1);
  cli(0, 'update', '--yes');
  assert.equal(get('personal/local'), 'mine');
  assert.equal(get('personal/more'), 'remote');
  assert.equal(git('status', '--porcelain'), '');
  assert.ok(!get('personal/layer.json').includes('from'));
});

test('no Git identity, unavailable from, and no upstream', t => {
  const { clone, cli, has, get, put, git, status } = repository(t, { identity: false });
  clone();
  cli(0, 'setup');
  cli(1, 'update');
  assert.ok(has('personal/layer.json'));
  assert.ok(!has('../.agents/skills/greeting'));
  git('config', 'user.name', 'Test User');
  git('config', 'user.email', 'test@example.invalid');
  put('personal/layer.json', json({ on: 'base', from: '../does-not-exist' }));
  cli(1, 'update');
  assert.equal(git('status', '--porcelain'), '');
  put('personal/layer.json', json({ on: 'base' }));
  cli(0, 'update');
  cli(0, 'update', '--yes');
  assert.match(get('../.agents/skills/greeting/SKILL.md'), /hello/);
  assert.deepEqual(status().changes, []);
});

test('a base clone becomes personal and registration stays local to the checkout', t => {
  const { at, clone, cli, git, put, get, status, has, upstream, run, home } = repository(t);
  clone();
  mkdir(at('../.claude'));
  cli(0, 'setup', '--home', '.codex');
  assert.equal(git('remote'), '');
  assert.equal(JSON.parse(get('personal/layer.json')).from, upstream);
  assert.equal(status().homes.find(h => h.home === '.claude').registered, false);
  assert.equal(status().layers.find(l => l.name === 'base').editable, false);
  run(home, process.execPath, [path.join(upstream, 'app/stack.mjs'), 'apply', '--yes'], 1);
  assert.ok(!has('../.agents'));
  put('personal/layer.json', '{');
  assert.match(JSON.parse(cli(2, 'status', '--json')).checks.join(), /layer.json/);
  cli(1, 'apply', '--yes');
  assert.ok(!has('../.agents'));
});

test('an update can combine the personal remote and the stack below it', t => {
  const { root, home, at, git, cli, get, commit, layer, run, put, clone, advance } = repository(t);
  const base = at('../underlying');
  git('clone', '-q', root, base);
  layer('personal', { on: 'base', from: '../obsolete' });
  commit('Private layer');
  clone();
  cli(0, 'setup');
  advance('Shared personal edit', { 'personal/guide.md': 'facts from home',
    'personal/layer.json': json({ on: 'base', from: base }) });
  put('../underlying/base/skills/greeting/SKILL.md', 'underlying update');
  run(home, 'git', ['-C', base, 'commit', '-qam', 'Change greeting']);
  const summary = cli(0, 'update');
  assert.match(summary, /Shared personal edit/);
  assert.match(summary, /from [0-9a-f]+ greeting/);
  cli(0, 'update', '--yes');
  assert.equal(get('../.agents/skills/greeting/SKILL.md'), 'underlying update');
  assert.equal(get('personal/guide.md'), 'facts from home');
});

test('setup leaves a shared remote and an address with embedded credentials alone', t => {
  const { cli, git, has, at, run, home } = repository(t);
  git('remote', 'add', 'origin', 'https://example:placeholder@example.invalid/stack');
  cli(1, 'setup');
  assert.ok(!has('personal'));
  git('remote', 'set-url', 'origin', 'https://example.invalid/stack');
  git('worktree', 'add', '--detach', at('../other'), 'HEAD');
  run(home, process.execPath, [at('../other/app/stack.mjs'), 'setup'], 1);
  assert.equal(git('remote'), 'origin');
  assert.ok(!has('../other/personal'));
});
