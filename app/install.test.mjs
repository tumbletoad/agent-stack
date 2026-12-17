import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fixture } from './fixture.mjs';
import { json, mkdir, read, slash, stat } from './files.mjs';
import { setup } from './machine.mjs';
import { apply, status } from './install.mjs';
import { install, load, locked, restore, state } from './transaction.mjs';

function machine(t) {
  const f = fixture(t);
  const { root, home, layer, skill, put } = f;
  const target = name => path.join(home, name);
  const show = () => status(root, home);
  const preview = () => apply(root, home);
  const yes = options => apply(root, home, { yes: true, ...options });
  layer('base', { settings: { name: 'world' }, about: { name: 'Greeting' } });
  skill('hello', 'Hi {{name}} in {{layer}}!');
  put('base/entry.md', '{{tool}}: {{skills}}/hello/SKILL.md\n{{guides}}');
  put('base/guide.md', 'Read first');
  put('app/template/guide.md', 'My guide');
  for (const name of ['.claude', '.claude-2', '.claude-3', '.codex', '.cursor', '.gemini', '.grok']) mkdir(target(name));
  setup(root, home);
  return { ...f, target, show, preview, yes };
}

test('install renders Markdown only, keeps binary files and modes, and is reversible', t => {
  const { root, home, put, at, target, show, preview, yes } = machine(t);
  const bytes = Buffer.from([255, 0, 13, 10, 128]);
  put('base/skills/hello/icon.png', bytes);
  put('base/skills/hello/bin/tool', '{{name}}');
  fs.chmodSync(at('base/skills/hello/bin/tool'), 0o755);
  put('personal/skills/hello/more.md', '{{layer}}');
  assert.equal(show().homes.filter(p => p.found && p.registered).length, 7);
  assert.ok(preview().changes.length);
  assert.ok(!stat(target('.agents')));
  assert.ok(yes().installed);
  const skill = target('.agents/skills/hello');
  assert.ok(stat(skill).isDirectory());
  assert.equal(read(skill + '/more.md'), slash(at('personal')));
  assert.ok(read(skill + '/SKILL.md').includes('Hi world in ' + slash(at('base'))));
  assert.deepEqual(fs.readFileSync(skill + '/icon.png'), bytes);
  assert.equal(read(skill + '/bin/tool'), '{{name}}');
  if (process.platform !== 'win32') assert.ok(stat(skill + '/bin/tool').mode & 0o111);
  assert.equal(fs.realpathSync(target('.claude-2/skills/hello')), skill);
  for (const file of ['.claude/CLAUDE.md', '.gemini/AGENTS.md', '.codex/AGENTS.md', '.grok/rules/agent-stack.md', '.cursor/rules/agent-stack.mdc']) {
    const body = read(target(file));
    assert.ok(body.indexOf('/base/guide.md') < body.indexOf('/personal/guide.md'));
    assert.ok(body.includes(slash(skill) + '/SKILL.md'));
  }
  assert.match(read(target('.cursor/rules/agent-stack.mdc')), /^---\nalwaysApply: true/);
  assert.ok(Object.values(show().skills[0].providers).every(s => s === 'installed'));
  assert.deepEqual(preview().changes, []);
  assert.ok(!yes().backup);
  assert.throws(() => apply(at('base'), home), /setup|layer.json/);
  restore(home);
  assert.ok(!stat(target('.agents')));
  assert.ok(!stat(target('.cursor/rules')));
  assert.deepEqual(status(root, home).checks, []);
});

test('legacy junctions and unmarked instructions need individual choices and restore exactly', t => {
  const { home, put, at, target, preview, yes, show } = machine(t);
  put('older/hello/SKILL.md', 'old');
  mkdir(target('.agents/skills'));
  fs.symlinkSync(at('older/hello'), target('.agents/skills/hello'), 'junction');
  put('../.claude/skills/synced/account', 'personal');
  put('../.claude/skills/hello/extra', 'user edit');
  put('../.claude/skills/other/SKILL.md', 'outside');
  for (const user of ['.claude-2', '.claude-3']) {
    fs.symlinkSync(target('.claude/skills'), target(user + '/skills'), 'junction');
  }
  put('../.codex/AGENTS.md', 'old installer\r\n');
  put('../.cursor/rules/older.mdc', 'Read old/skills/base-agent/SKILL.md');
  put('../.cursor/rules/user.mdc', 'personal');
  put('../.claude/CLAUDE.md', 'keep me\n');
  const before = preview();
  assert.equal(before.conflicts.length, 5);
  assert.ok(before.outside.some(s => s.name === 'other'));
  assert.ok(yes().blocked);
  const replace = ['.cursor/rules/older.mdc', '.agents/skills/hello', '.codex/AGENTS.md', '.claude/skills/hello'];
  assert.ok(yes({ replace }).blocked);
  assert.equal(read(target('.codex/AGENTS.md')), 'old installer\r\n');
  assert.ok(yes({ replace, append: ['.claude/CLAUDE.md'] }).installed);
  assert.ok(stat(target('.agents/skills/hello')).isDirectory());
  assert.ok(stat(target('.claude/skills/hello')).isSymbolicLink());
  assert.match(read(target('.claude/CLAUDE.md')), /^keep me\n/);
  assert.equal(read(target('.claude-2/skills/synced/account')), 'personal');
  assert.equal(read(at('older/hello/SKILL.md')), 'old');
  assert.deepEqual(show().changes, []);
  restore(home);
  assert.equal(fs.realpathSync(target('.agents/skills/hello')), at('older/hello'));
  assert.equal(read(target('.claude-3/skills/hello/extra')), 'user edit');
  assert.equal(read(target('.codex/AGENTS.md')), 'old installer\r\n');
  assert.equal(read(target('.cursor/rules/older.mdc')), 'Read old/skills/base-agent/SKILL.md');
  assert.equal(read(target('.cursor/rules/user.mdc')), 'personal');
  assert.equal(read(target('.claude/CLAUDE.md')), 'keep me\n');
});

test('stale approvals, edited installs and malformed markers cannot overwrite newer work', t => {
  const { home, put, target, preview, yes, skill, show } = machine(t);
  preview();
  skill('hello', 'changed');
  assert.ok(yes().stale);
  assert.ok(yes().installed);
  const installed = target('.agents/skills/hello/SKILL.md');
  fs.writeFileSync(installed, read(installed).replaceAll('\n', '\r\n'));
  assert.deepEqual(preview().changes, []);
  const entry = target('.codex/AGENTS.md');
  const block = read(entry).replaceAll('\n', '\r\n');
  fs.writeFileSync(entry, 'before\r\n' + block + 'after\n');
  put('base/entry.md', 'New entry');
  preview();
  fs.appendFileSync(entry, 'later');
  assert.ok(yes().stale);
  yes();
  assert.equal(read(entry), 'before\r\n<!-- agent-stack -->\r\nNew entry\r\n<!-- /agent-stack -->\r\nafter\nlater');
  fs.appendFileSync(target('.agents/skills/hello/SKILL.md'), 'extra');
  fs.writeFileSync(entry, read(entry).replace('New entry', 'user'));
  assert.equal(preview().conflicts.length, 2);
  assert.ok(yes().blocked);
  assert.throws(() => restore(home), /Changed since/);
  fs.appendFileSync(entry, '<!-- agent-stack -->');
  assert.match(show().errors.join(), /markers/);
  assert.throws(() => preview(), /markers/);
});

test('disabling, deleting and renaming retire only installed skills', t => {
  const { put, layer, target, preview, yes, skill, at } = machine(t);
  put('base/entry.md', 'hello');
  put('../.agents/skills/other/SKILL.md', 'other');
  preview(); yes();
  skill('new-name', 'Hi');
  layer('personal', { on: 'base', skills: { hello: 'off' } });
  assert.equal(preview().changes.filter(c => c.action === 'remove').length, 4);
  yes();
  assert.ok(!stat(target('.agents/skills/hello')));
  assert.ok(stat(target('.claude/skills/new-name')));
  fs.renameSync(at('base/skills/new-name'), at('gone'));
  preview(); yes();
  assert.ok(!stat(target('.claude/skills/new-name')));
  assert.equal(read(target('.agents/skills/other/SKILL.md')), 'other');
});

test('a redirected parent never receives writes, even for an approved plan', t => {
  const { at, target, preview, yes } = machine(t);
  preview();
  fs.symlinkSync(at('base'), target('.agents'), 'junction');
  assert.throws(() => yes(), /Unexpected link/);
  assert.ok(!stat(target('.claude/CLAUDE.md')));
});

test('a failed second swap restores the first, even if it replaced a link', t => {
  const { home, target, at } = machine(t);
  fs.symlinkSync(at('base'), target('first'), 'junction');
  const before = 'link:' + at('base');
  const item = { bytes: Buffer.from('new'), mode: 0o600 };
  assert.throws(() => locked(home, () => install(home, [
    { path: 'first', item, before }, { path: 'second', item, before: 'changed' },
  ], {})), /Target changed/);
  assert.equal(fs.realpathSync(target('first')), at('base'));
  assert.equal(load(home, 'pending.json'), null);
});

test('a competing process is excluded and a dead process leaves a recoverable journal', t => {
  const { home, env, target, preview, yes } = machine(t);
  const module = new URL('./transaction.mjs', import.meta.url).href;
  locked(home, () => {
    const child = spawnSync(process.execPath, ['--input-type=module', '-e',
      'import {locked} from "' + module + '";locked(process.env.HOME,()=>{})'], { env, encoding: 'utf8' });
    assert.match(child.stderr, /Another stack command/);
  });
  preview(); yes();
  // The last swap completed, but the process died before removing the journal.
  const child = spawnSync(process.execPath, ['--input-type=module', '-e',
    'import {locked} from "' + module + '";locked(process.env.HOME,()=>process.exit(42))'], { env });
  assert.equal(child.status, 42);
  fs.writeFileSync(state(home, 'pending.json'), json(load(home, 'installed.json').id));
  assert.throws(() => preview(), /Recovered/);
  assert.ok(!stat(target('.agents/skills/hello')));
  assert.equal(load(home, 'pending.json'), null);
  assert.ok(preview().changes.length);
});

test('a locked file blocks replacement without changing any provider', { skip: process.platform !== 'win32' }, t => {
  const { home, put, target, env, preview } = machine(t);
  put('../.codex/AGENTS.md', 'original');
  preview();
  const module = new URL('./install.mjs', import.meta.url).href;
  const script = 'import {apply} from "' + module + '";apply(process.cwd(),process.env.HOME,' +
    '{yes:true,replace:[".codex/AGENTS.md"]})';
  const code = '$lock=[IO.File]::Open($env:HOME+"/.codex/AGENTS.md","Open","Read","Read");' +
    'try { $env:SCRIPT | & $env:NODE_BIN --input-type=module -; exit $LASTEXITCODE } finally { $lock.Dispose() }';
  const result = spawnSync('powershell.exe', ['-NoProfile', '-Command', code], { cwd: path.join(home, 'my stack'),
    windowsHide: true, encoding: 'utf8', env: { ...env, SCRIPT: script, NODE_BIN: process.execPath } });
  assert.match(result.stderr, /EPERM|EBUSY|EACCES/);
  assert.equal(read(target('.codex/AGENTS.md')), 'original');
  assert.ok(!stat(target('.agents/skills/hello')));
  assert.ok(!stat(target('.claude/CLAUDE.md')));
  assert.equal(load(home, 'pending.json'), null);
});

test('checks advise, even with a stale pin, but a missing SKILL.md stops installation', t => {
  const { layer, put, preview, yes, has } = machine(t);
  layer('personal', { on: 'base', skills: { hello: 'vanished' }, settings: { removed: 1 } });
  put('base/guide.md', '[link](../outside)');
  const view = preview();
  assert.match(view.checks.join(), /vanished/);
  assert.match(view.checks.join(), /removed/);
  assert.deepEqual(view.errors, []);
  assert.ok(yes().installed);
  assert.ok(has('../.agents/skills/hello/SKILL.md'));
  put('base/skills/broken/extra', 'no header');
  assert.match(preview().errors.join(), /broken.*SKILL.md/);
  assert.ok(!yes().installed);
  assert.ok(!has('../.agents/skills/broken'));
});

test('record matching targets without a choice, even on an entirely matching first install', t => {
  const { home, put, preview, yes, show } = machine(t);
  preview(); yes();
  fs.unlinkSync(state(home, 'installed.json'));
  assert.deepEqual(preview().changes, []);
  assert.ok(yes().installed);
  put('base/entry.md', 'Changed instructions');
  assert.deepEqual(show().conflicts, []);
  assert.ok(show().changes.length);
});

test('recover provider copies once across shared folders and clean only our files from deregistered homes', t => {
  const { root, home, skill, target, put, get, preview, yes, show } = machine(t);
  skill('extra', 'same');
  for (const dir of ['.claude', '.codex']) put('../' + dir + '/skills/extra/SKILL.md', get('base/skills/extra/SKILL.md'));
  fs.symlinkSync(target('.claude/skills'), target('.claude-2/skills'), 'junction');
  const first = preview();
  assert.equal(first.changes.filter(c => c.from).length, 2);
  assert.deepEqual(first.conflicts, []);
  yes();
  fs.writeFileSync(state(home, 'pending.json'), json(show().backupId));
  assert.throws(() => preview(), /Recovered/);
  for (const dir of ['.claude', '.codex']) assert.ok(stat(target(dir + '/skills/extra')).isDirectory());
  preview(); yes();
  assert.deepEqual(show().changes, []);
  fs.unlinkSync(target('.claude/skills/extra'));
  put('../.claude/skills/extra/SKILL.md', get('base/skills/extra/SKILL.md'));
  assert.deepEqual(preview().conflicts, []);
  yes();
  assert.ok(stat(target('.claude/skills/extra')).isSymbolicLink());
  setup(root, home, { homes: ['.codex'] });
  fs.appendFileSync(target('.claude/CLAUDE.md'), 'mine');
  preview(); yes();
  assert.equal(read(target('.claude/CLAUDE.md')).trim(), 'mine');
  assert.ok(!stat(target('.claude/skills/extra')));
  put('../.claude/skills/extra/SKILL.md', get('base/skills/extra/SKILL.md'));
  assert.deepEqual(preview().changes, []);
});
