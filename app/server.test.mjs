import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { fixture } from './fixture.mjs';
import { apply } from './install.mjs';
import { setup } from './machine.mjs';
import { serve } from './server.mjs';

async function page(t, registered = true) {
  const f = fixture(t);
  const { root, home, layer, put, skill } = f;
  skill('example', 'hello');
  layer('base', { settings: { count: 3 }, about: { count: 'How many' } });
  if (registered) {
    layer('personal', { on: 'base', from: 'public' });
    put('personal/guide.md', 'Guide');
    setup(root, home);
  }
  const { server, url } = await serve(root, home);
  t.after(() => server.close());
  const { origin, hash } = new URL(url);
  const post = (body, headers) => fetch(origin + '/api', {
    method: 'POST', body: JSON.stringify(body),
    headers: { origin, 'x-stack-token': hash.slice(1), 'content-type': 'application/json', ...headers },
  });
  async function api(op, args) {
    const response = await post({ op, ...args });
    const data = await response.json();
    if (!response.ok) throw Error(data.error);
    return data;
  }
  return { ...f, origin, post, api };
}

test('loopback serves only page assets and requires a same-origin token for every operation', async t => {
  const { origin, post } = await page(t);
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  const index = await fetch(origin);
  assert.match(index.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(await index.text(), /page.js/);
  assert.equal((await fetch(origin + '/server.mjs')).status, 403);
  for (const headers of [{ origin: '' }, { origin: 'https://other.invalid' }, { 'x-stack-token': '' },
    { 'content-type': 'text/plain' }]) {
    assert.equal((await post({ op: 'status' }, headers)).status, 403);
  }
});

test('read and save only known versions, reject stale writes and preserve raw text and executable mode', async t => {
  const { api, put, at, get, has } = await page(t);
  const args = { layer: 'personal', path: 'skills/example/script.txt' };
  const path = 'personal/skills/example/script.txt';
  const text = 'a'.repeat(300000) + '\r\nlast';
  put(path, text);
  fs.chmodSync(at(path), 0o755);
  const { revision } = await api('read', args);
  await assert.rejects(api('save', { layer: 'personal', skill: 'example', file: 'script.txt', revision, text: 'old request' }));
  const saved = await api('save', { ...args, revision, text: text.replace('\r\n', '\nnext\n') });
  assert.equal(get(path), text.replace('last', 'next\r\nlast'));
  if (process.platform !== 'win32') assert.equal(fs.statSync(at(path)).mode & 0o777, 0o755);
  put(path, 'from IDE\n');
  await assert.rejects(api('save', { ...args, revision: saved.revision, text: 'mine' }), /changed on disk/);
  assert.equal(get(path), 'from IDE\n');
  const disk = await api('read', args);
  await api('save', { ...args, revision: disk.revision, text: disk.text + 'mine' });
  assert.equal(get(path), 'from IDE\nmine');
  put(path, Buffer.from([255, 0, 1]));
  const binary = await api('read', args);
  assert.equal(binary.text, null);
  await assert.rejects(api('save', { ...args, revision: binary.revision, text: 'oops' }), /editable/);
  assert.ok(!has('../.agents'));
  const base = { layer: 'base', path: 'skills/example/SKILL.md' };
  await assert.rejects(api('save', { ...base, revision: (await api('read', base)).revision, text: 'x' }), /editable/);
  for (const arg of [{ ...args, layer: '..' }, { ...args, path: at(path) }, { ...args, path: '../../layer.json' },
    { layer: 'base', skill: 'example', file: 'SKILL.md' }, { layer: 'personal', file: 'guide.md' }, { ...args, outside: path }]) {
    await assert.rejects(api('read', arg));
  }
  const guide = { layer: 'personal', path: 'guide.md' };
  const current = await api('read', guide);
  await api('save', { ...guide, revision: current.revision, text: 'changed\n' });
  assert.equal(get('personal/guide.md'), 'changed\n');
});

test('the tree lists active layers, nested documents and outside skills in their own folders', async t => {
  const { api, layer, put, get, at } = await page(t);
  const path = 'notes/café/start.txt';
  const args = { layer: 'personal', path };
  layer('inactive', { on: 'base' });
  for (const name of ['base', 'inactive', 'personal']) put(name + '/' + path, name + '\r\n');
  put('personal/notes/data.json', '{}');
  put('personal/notes/tool.js', 'script');
  put('../.agents/skills/extra/SKILL.md', 'outside');
  const { layers, outside } = await api('files');
  assert.deepEqual(layers, [
    { layer: 'base', editable: false, files: ['layer.json', path, 'skills/example/SKILL.md'] },
    { layer: 'personal', editable: true, files: ['guide.md', 'layer.json', path, 'notes/data.json'] },
  ]);
  assert.deepEqual(outside, (await api('status')).outside);
  assert.equal((await api('read', { skill: 'extra', outside: outside[0].path })).text, 'outside');
  const { text, revision, layers: versions, reviewed } = await api('read', args);
  assert.deepEqual(versions, ['base', 'personal']);
  assert.equal(reviewed, null);
  assert.equal(text, 'personal\r\n');
  const saved = await api('save', { ...args, revision, text: 'next\n' });
  assert.equal(saved.text, 'next\r\n');
  assert.equal(get('personal/' + path), saved.text);
  await assert.rejects(api('save', { ...args, revision, text: 'stale' }), /changed on disk/);
  await assert.rejects(api('read', { ...args, layer: 'inactive' }));
  await assert.rejects(api('save', { ...args, layer: 'base', revision, text: 'bad' }), /editable/);
  for (const file of ['notes/tool.js', '../base/' + path, at('base/' + path), 'notes/../guide.md']) {
    await assert.rejects(api('read', { ...args, path: file }));
  }
});

test('the tree and direct requests skip Git metadata, links and ignored files but keep tracked exceptions', async t => {
  const { api, put, get, at, git } = await page(t);
  put('personal/.git/private.txt', 'Guide');
  put('../away/private.txt', 'Guide');
  fs.symlinkSync(at('../away'), at('personal/alias'), 'junction');
  const { revision: outsideRevision } = await api('read', { layer: 'personal', path: 'guide.md' });
  for (const path of ['.git/private.txt', 'alias/private.txt']) {
    assert.ok(!(await api('files')).layers[1].files.includes(path));
    const args = { layer: 'personal', path };
    await assert.rejects(api('read', args), /Unknown layer file/);
    await assert.rejects(api('save', { ...args, revision: outsideRevision, text: 'bad' }), /Unknown layer file/);
  }
  fs.rmSync(at('personal/.git'), { recursive: true });
  git('init', '-q');
  put('personal/kept.md', 'in the index');
  git('add', 'personal/kept.md');
  put('personal/secret.md', 'private');
  put('personal/notes/new.md', 'untracked');
  const args = { layer: 'personal', path: 'secret.md' };
  const { revision } = await api('read', args);
  put('personal/.gitignore', '/secret.md\n/kept.md\n');
  assert.deepEqual((await api('files')).layers[1].files, ['guide.md', 'kept.md', 'layer.json', 'notes/new.md']);
  assert.equal((await api('read', { ...args, path: 'kept.md' })).text, 'in the index');
  await assert.rejects(api('read', args));
  await assert.rejects(api('save', { ...args, revision, text: 'overwrite' }));
  assert.equal(get('personal/secret.md'), 'private');
});

test('local changes include deletions and compare visible files with HEAD, even after staging', async t => {
  const { api, put, at, git, commit } = await page(t);
  git('init', '-q');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  put('personal/old.md', 'removed');
  commit('First version');
  put('personal/guide.md', 'staged');
  git('add', 'personal/guide.md');
  put('personal/guide.md', 'now');
  put('personal/notes/new file.md', 'new');
  fs.unlinkSync(at('personal/old.md'));
  const { layers } = await api('status');
  assert.deepEqual(layers[0].uncommitted, []);
  assert.deepEqual(layers[1].uncommitted.sort(), ['guide.md', 'notes/new file.md', 'old.md']);
  assert.ok(!(await api('files')).layers[1].files.includes('old.md'));
  const read = path => api('read', { layer: 'personal', path, committed: true });
  assert.equal((await read('guide.md')).text, 'Guide');
  assert.equal((await read('notes/new file.md')).text, '');
  await assert.rejects(read('old.md'), /Unknown layer file/);
  await assert.rejects(read('../base/layer.json'));
});

test('layer.json must still load before a save can replace it', async t => {
  const { api, get } = await page(t);
  const args = { layer: 'personal', path: 'layer.json' };
  const { revision, text: before } = await api('read', args);
  for (const [text, reason] of [['{', /layer.json/], ['{"unknown":1}', /Unknown field/],
    ['{"on":"missing"}', /Missing layer/], ['{"on":"personal"}', /Circular/]]) {
    await assert.rejects(api('save', { ...args, revision, text }), reason);
    assert.equal(get('personal/layer.json'), before);
  }
  const text = '{"on":"base","from":"public","settings":{"count":5}}';
  await api('save', { ...args, revision, text });
  assert.equal(get('personal/layer.json'), text);
  assert.equal((await api('status')).settings.count.value, 5);
});

test('a maintainer edits and compares local files while settings and imports default to personal', async t => {
  const { root, home, api, layer, put, get, git, commit } = await page(t, false);
  git('init', '-q');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  layer('company', { on: 'base', from: 'upstream', settings: { count: 5 }, skills: { example: 'off' } });
  commit('Company');
  git('init', '-q', 'personal');
  layer('personal', { on: 'company' });
  put('personal/.git/private.txt', 'hidden');
  setup(root, home, { maintainer: true });
  const before = await api('status');
  assert.equal(before.owner, 'personal');
  assert.equal(before.layers.at(-1).local, true);
  assert.equal(before.settings.count.value, 5);
  assert.equal(before.skills[0].enabled, false);
  await api('setting', { key: 'count', value: 7, previous: before.settings.count });
  await api('switch', { key: 'example', value: 'on', previous: before.skills[0].rule });
  const data = JSON.parse(get('personal/layer.json'));
  assert.equal(data.settings.count, 7);
  assert.equal(data.skills.example, 'on');
  await api('copy', { skill: 'example', file: 'SKILL.md' });
  const file = { layer: 'personal', path: 'skills/example/SKILL.md' };
  assert.deepEqual((await api('files')).layers.at(-1).files, ['layer.json', file.path]);
  await assert.rejects(api('read', { ...file, path: '.git/private.txt' }), /Unknown layer file/);
  const { text, revision, layers } = await api('read', file);
  assert.deepEqual(layers, ['base', 'personal']);
  await api('save', { ...file, revision, text: 'private' });
  assert.equal(get('personal/' + file.path), 'private');
  assert.equal((await api('read', { ...file, reviewed: true })).text, text);
  assert.deepEqual((await api('status')).layers.at(-1).uncommitted, []);
  put('../.codex/skills/mine/SKILL.md', 'mine');
  put('../.codex/skills/shared/SKILL.md', 'shared');
  await api('import', { skills: [{ name: 'mine' }] });
  assert.equal(get('personal/skills/mine/SKILL.md'), 'mine');
  assert.equal(git('status', '--porcelain'), '');
  await api('import', { skills: [{ name: 'shared' }], layer: 'company' });
  assert.equal(get('company/skills/shared/SKILL.md'), 'shared');
});

test('settings reset, switches, copy and review share the command state', async t => {
  const { api, put, get, git, commit } = await page(t);
  git('init', '-q');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  commit('Save original');
  const before = await api('status');
  await api('setting', { key: 'count', value: 4, previous: before.settings.count });
  const own = (await api('status')).settings.count;
  assert.equal(own.value, 4);
  await api('setting', { key: 'count', value: null, previous: own });
  await api('switch', { key: 'example', value: 'off', previous: before.skills[0].rule });
  const view = await api('status');
  assert.equal(view.settings.count.value, 3);
  assert.equal(view.skills[0].enabled, false);
  await api('switch', { key: 'example', value: 'on', previous: view.skills[0].rule });
  assert.equal(JSON.parse(get('personal/layer.json')).skills, undefined);
  const file = { skill: 'example', layer: 'personal', file: 'SKILL.md' };
  await api('copy', { ...file, source: 'base' });
  const old = get('base/skills/example/SKILL.md');
  put('base/skills/example/SKILL.md', 'new');
  const { overrides } = (await api('status')).skills[0];
  const path = { layer: 'personal', path: 'skills/example/SKILL.md' };
  assert.equal((await api('read', { ...path, layer: 'base' })).text, 'new');
  const copy = await api('read', path);
  assert.equal(copy.reviewed, overrides[0].reviewed);
  assert.deepEqual(copy.layers, ['base', 'personal']);
  assert.equal((await api('read', { ...path, reviewed: true })).text, old);
  const review = { skill: 'example', layer: 'personal', overrides };
  put('base/skills/example/SKILL.md', 'newer');
  await assert.rejects(api('reviewed', review), /changed/);
  await api('reviewed', { ...review, overrides: (await api('status')).skills[0].overrides });
  assert.deepEqual((await api('status')).skills[0].overrides, []);
});

test('switches select a whole version and remove choices already supplied below', async t => {
  const { api, skill, put, layer, get } = await page(t);
  skill('example', 'my version', 'personal');
  put('personal/skills/example/extra', 'mine');
  layer('base', { skills: { example: 'base' } });
  const row = async () => (await api('status')).skills[0];
  const choose = async value => api('switch', { key: 'example', value, previous: (await row()).rule });
  await choose('on');
  assert.equal((await row()).layer, 'personal');
  await assert.rejects(choose('missing'), /Invalid/);
  await choose('off');
  await choose('base');
  const pinned = await row();
  assert.equal(pinned.layer, 'base');
  assert.equal(pinned.files.find(f => f.path === 'extra').layer, null);
  assert.equal(JSON.parse(get('personal/layer.json')).skills, undefined);
  await choose('personal');
  assert.equal((await row()).rule.value, 'personal');
  const local = '../.agent-stack/machine.json';
  put(local, JSON.stringify({ ...JSON.parse(get(local)), skills: { example: 'off' } }));
  await choose('personal');
  assert.deepEqual(JSON.parse(get(local)).skills, {});
  assert.equal((await row()).rule.layer, 'personal');
});

test('a developer can select a branch and recover after fixing invalid JSON but cannot install', async t => {
  const { api, layer, put } = await page(t, false);
  layer('one', { on: 'base', from: 'example' });
  layer('two', { on: 'base', from: 'example' });
  assert.deepEqual((await api('status')).options.sort(), ['one', 'two']);
  assert.equal((await api('status', { variant: 'one' })).owner, 'one');
  await assert.rejects(api('apply', { variant: 'one' }), /registered/);
  await assert.rejects(api('setup', { variant: 'one', homes: [] }), /registered/);
  put('one/layer.json', '{');
  await assert.rejects(api('status'), /layer.json/);
  layer('one', { on: 'base' });
  assert.equal((await api('status', { variant: 'two' })).owner, 'two');
});

test('page approvals are explicit, stale-safe and reversible', async t => {
  const { api, put, get } = await page(t);
  const path = '.agents/skills/example';
  put('../' + path + '/SKILL.md', 'mine');
  const { approval } = await api('status');
  assert.ok((await api('apply', { expected: approval })).blocked);
  put('../' + path + '/SKILL.md', 'later');
  const stale = await api('apply', { expected: approval, replace: [path] });
  assert.ok(stale.stale);
  assert.equal(get('../' + path + '/SKILL.md'), 'later');
  assert.ok((await api('apply', { expected: stale.approval, replace: [path] })).installed);
  await api('restore', { expected: (await api('status')).backupId });
  assert.equal(get('../' + path + '/SKILL.md'), 'later');
});

test('a stale browser approval cannot approve a different preview for the CLI', async t => {
  const { api, root, home, skill } = await page(t);
  const old = apply(root, home);
  skill('example', 'another version');
  assert.ok((await api('apply', { expected: old.approval })).stale);
  assert.ok(apply(root, home, { yes: true }).stale);
});

test('import checks the chosen versions and destination before publishing any skill', async t => {
  const { api, put, get, has } = await page(t, false);
  put('../.codex/skills/example/SKILL.md', 'duplicate');
  put('../.codex/skills/first/SKILL.md', 'first');
  put('../.claude/skills/second/SKILL.md', 'second');
  put('team/layer.json', '{"on":"base"}');
  const { outside } = await api('status');
  assert.match(outside.find(s => s.name === 'example').reason, /Already/);
  const skills = outside.filter(s => !s.reason);
  await assert.rejects(api('copy', { skill: 'first', source: skills[0].path }), /lower-layer/);
  await assert.rejects(api('import', { skills: outside }), /Already/);
  await assert.rejects(api('import', { skills, layer: '../other' }), /editable/);
  put('../.claude/skills/second/SKILL.md', 'different');
  await assert.rejects(api('import', { skills }), /changed/);
  assert.ok(!has('team/skills/first'));
  await api('import', { skills: [{ name: 'first', from: '.codex' }], layer: 'base' });
  assert.equal(get('base/skills/first/SKILL.md'), 'first');
  assert.ok(!has('../.agents'));
});
