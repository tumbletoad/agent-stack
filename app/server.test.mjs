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
  const args = { layer: 'personal', skill: 'example', file: 'script' };
  const path = 'personal/skills/example/script';
  const text = 'a'.repeat(300000) + '\r\nlast';
  put(path, text);
  fs.chmodSync(at(path), 0o755);
  const { revision } = await api('read', args);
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
  const base = { ...args, layer: 'base', file: 'SKILL.md' };
  await assert.rejects(api('save', { ...base, revision: (await api('read', base)).revision, text: 'x' }), /editable/);
  for (const arg of [{ ...args, layer: '..' }, { ...args, file: at(path) }, { ...args, skill: 'example/..' },
    { ...args, file: '../../layer.json' }, { layer: 'personal', file: 'layer.json' }, { ...args, outside: path }]) {
    await assert.rejects(api('read', arg));
  }
  const guide = { layer: 'personal', file: 'guide.md' };
  const current = await api('read', guide);
  await api('save', { ...guide, revision: current.revision, text: 'changed\n' });
  assert.equal(get('personal/guide.md'), 'changed\n');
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
  assert.equal((await api('read', { ...file, layer: 'base' })).text, 'new');
  assert.equal((await api('read', { ...file, reviewed: true })).text, old);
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
