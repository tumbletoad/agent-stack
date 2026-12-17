import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fixture, repo } from './fixture.mjs';
import { mkdir } from './files.mjs';
import { apply, status } from './install.mjs';
import { setup } from './machine.mjs';

test('setup adds a named tool folder and stops managing it when deregistered', t => {
  const { root, home, at, put, get, has, cli, skill } = fixture(t);
  for (const file of fs.readdirSync(path.join(repo, 'app'))) {
    if (file.endsWith('.mjs')) put('app/' + file, fs.readFileSync(path.join(repo, 'app', file)));
  }
  put('app/template/guide.md', 'My guide');
  put('base/entry.md', 'For {{tool}}');
  skill('hello', 'Hi');
  mkdir(at('../.codex'));
  const folder = 'profiles/second account';
  mkdir(at('../' + folder));
  const machine = JSON.parse(cli(0, 'setup', '--home', '.codex', '--home', 'claude=' + at('../' + folder)));
  assert.deepEqual(machine.homes, ['.codex', { home: folder, tool: 'claude' }]);
  assert.equal(status(root, home).homes.length, 2);
  const install = () => {
    apply(root, home);
    assert.ok(apply(root, home, { yes: true }).installed);
  };
  install();
  assert.match(get('../' + folder + '/CLAUDE.md'), /For claude/);
  assert.match(get('../' + folder + '/skills/hello/SKILL.md'), /Hi/);
  setup(root, home, { homes: ['.codex'] });
  install();
  assert.match(get('../' + folder + '/CLAUDE.md'), /For claude/);
  assert.ok(fs.lstatSync(at('../' + folder + '/skills/hello')).isSymbolicLink());
  assert.equal(status(root, home).changes.length, 0);
  assert.ok(has('../.codex/AGENTS.md'));
});

test('setup requires an existing folder inside the home folder and a known tool', t => {
  const { root, home, at } = fixture(t);
  const add = (folder, tool = 'codex') => setup(root, home, { homes: [{ home: folder, tool }] });
  assert.throws(() => add('~/missing'), /does not exist/);
  assert.throws(() => add('../outside'), /inside your home/);
  assert.throws(() => add(home), /inside your home/);
  assert.throws(() => add('profiles', 'unknown'), /Choose a tool/);
  fs.symlinkSync(root, at('../alias'), 'junction');
  assert.throws(() => add('alias/base'), /Unexpected link/);
});
