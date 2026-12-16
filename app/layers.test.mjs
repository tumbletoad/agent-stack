import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { edit, resolveStack } from './layers.mjs';
import { fixture, repo } from './fixture.mjs';
import { slash } from './files.mjs';

test('the repository base resolves on its own', () => {
  const { view } = resolveStack(repo);
  assert.ok(view.skills.some(s => s.name === 'base-agent'));
  assert.deepEqual(view.checks, []);
});

test('settings, partial overlays, pins, variants and local switches share the same winners', t => {
  const { root, layer, skill, put, at } = fixture(t);
  layer('base', { settings: { n: 1 }, about: { n: 'How many' } });
  skill('hello', '{{n}} {{layer}} {{stack}} {{unknown}}');
  put('base/skills/hello/a', '{{n}}');
  layer('company', { on: 'base', from: 'public', settings: { n: 2 }, skills: { hello: 'off' } });
  put('company/skills/hello/a', 'second');
  layer('internal', { on: 'company' });
  skill('hello', 'internal', 'internal');
  layer('personal', { on: 'internal', from: 'private', skills: { hello: 'company' } });
  put('personal/skills/hello/extra', 'local');
  const { view, content } = resolveStack(root);
  assert.deepEqual(view.checks, []);
  assert.deepEqual(view.layers.filter(l => l.editable).map(l => l.name), ['personal']);
  assert.deepEqual(view.settings.n, { value: 2, about: 'How many', layer: 'company' });
  assert.equal(String(content.get('hello').get('SKILL.md').bytes).split('\n').at(-1),
    '2 ' + slash(at('base')) + ' ' + slash(root) + ' {{unknown}}');
  assert.equal(String(content.get('hello').get('a').bytes), 'second');
  assert.equal(content.get('hello').has('extra'), false);
  assert.equal(view.skills[0].description, 'Read this');
  assert.equal(view.skills[0].rule.layer, 'personal');
  const other = resolveStack(root, { variant: 'company', skills: { hello: 'on' } });
  assert.ok(other.content.get('hello').has('extra'));
  assert.equal(other.view.skills[0].rule.layer, 'machine');
  assert.ok(!other.view.skills[0].layers.includes('internal'));
  layer('empty', { on: 'base' });
  assert.match(resolveStack(root, { skills: { hello: 'empty' } }).view.checks.join(), /invalid skill switch/);
});

test('copy and reviewed compare raw content, including new or vanished originals', t => {
  const { root, layer, skill, put, at, get, git } = fixture(t);
  const key = 'item/notes.md';
  layer('personal', { on: 'base' });
  skill('item', 'Hi');
  put('base/skills/' + key, '{{stack}}\n');
  const original = git('hash-object', 'base/skills/' + key);
  const overrides = () => resolveStack(root).view.skills[0].overrides;
  edit(resolveStack(root), 'copy', key);
  assert.equal(get('personal/skills/' + key), '{{stack}}\n');
  assert.equal(JSON.parse(get('personal/layer.json')).reviewed[key], original);
  assert.throws(() => edit(resolveStack(root), 'copy', key));
  assert.throws(() => edit(resolveStack(root), 'copy', 'item/../../layer.json'));
  put('base/skills/' + key, '{{stack}}\r\n');
  assert.deepEqual(overrides(), []);
  put('base/skills/' + key, 'new');
  put('personal/skills/' + key, 'edited');
  assert.equal(overrides()[0].reviewed, original);
  edit(resolveStack(root), 'reviewed', 'item');
  assert.deepEqual(overrides(), []);
  fs.unlinkSync(at('base/skills/' + key));
  assert.equal(overrides()[0].original, null);
  edit(resolveStack(root), 'reviewed', 'item');
  assert.deepEqual(overrides(), []);
  put('base/skills/' + key, 'back');
  assert.equal(overrides()[0].reviewed, null);
});

test('missing layers, cycles, broken JSON, competing tops, path aliases and links are errors', t => {
  const { root, at, layer, put, skill } = fixture(t);
  layer('a', { on: 'old-name' });
  assert.throws(() => resolveStack(root), /Missing layer/);
  layer('a', { on: 'a' });
  assert.throws(() => resolveStack(root), /Circular/);
  put('a/layer.json', '{');
  assert.throws(() => resolveStack(root), /layer.json/);
  layer('a', { on: 'base' });
  layer('b', { on: 'base' });
  assert.throws(() => resolveStack(root), /variant/);
  const resolve = () => resolveStack(root, { variant: 'a' });
  skill('example', 'hello');
  skill('Example', 'again', 'a');
  assert.throws(resolve, /Conflicting paths/);
  fs.symlinkSync(at('b'), at('base/skills/example/outside'), 'junction');
  assert.throws(resolve, /regular file/);
});

test('references use the installed tree, guide facts and manual policy', t => {
  const { root, layer, skill, put } = fixture(t);
  skill('main', '`roles/one.md` **my-tool**');
  skill('my-tool', 'manual', 'base', 'disable-model-invocation: true\n');
  put('base/skills/main/roles/one.md', '[file](../../my-tool/extra.md) and ../../../fact.md');
  put('base/guide.md', 'See `facts/missing.md`');
  put('base/entry.md', '{{skills}}/main/SKILL.md');
  layer('top', { on: 'base' });
  const result = () => resolveStack(root).view;
  for (const what of ['policy', 'leaves skills', 'facts/missing.md', 'my-tool/extra.md']) {
    assert.ok(result().checks.join().includes(what), what);
  }
  put('top/skills/my-tool/agents/openai.yaml', 'policy:\n  allow_implicit_invocation: false\n');
  put('top/skills/my-tool/extra.md', 'hello');
  put('base/facts/missing.md', 'ok');
  put('base/skills/main/roles/one.md', '../../my-tool/extra.md `{{layer}}/facts/missing.md`');
  assert.deepEqual(result().checks, []);
  assert.deepEqual(result().skills.find(s => s.name === 'my-tool').usedBy, ['main']);
  layer('top', { on: 'base', skills: { 'my-tool': 'off', main: 'off' } });
  assert.deepEqual(result().checks, []);
  layer('top', { on: 'base', skills: { 'my-tool': 'off' } });
  assert.deepEqual(result().checks, []);
  put('base/skills/main/roles/one.md', '**gone-skill** ../missing.md');
  assert.match(result().checks.join(), /gone-skill/);
  assert.match(result().checks.join(), /missing.md/);
});

test('copy follows a pin unless the requested version is above the destination', t => {
  const { root, layer, skill, get } = fixture(t);
  layer('team', { on: 'base' });
  layer('personal', { on: 'team', skills: { task: 'base' } });
  skill('task', 'base');
  skill('task', 'team', 'team');
  edit(resolveStack(root), 'copy', 'task/SKILL.md');
  assert.equal(get('personal/skills/task/SKILL.md'), get('base/skills/task/SKILL.md'));
});

test('the real base still resolves cleanly with swarm off', () => {
  const { view } = resolveStack(repo, { skills: { swarm: 'off' } });
  assert.deepEqual(view.checks, []);
  assert.deepEqual(view.errors, []);
});
