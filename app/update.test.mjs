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
  assert.match(git('status', '--porcelain'), /personal/);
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

test('preview preserves branch, index and files, rejects stale approvals and keeps both root docs', t => {
  const { clone, cli, git, put, get, advance, has } = repository(t);
  clone();
  cli(0, 'setup');
  put('README.md', 'partly staged');
  git('add', 'README.md');
  put('README.md', 'my readme');
  put('AGENTS.md', 'my instructions');
  advance('Incoming docs', { 'README.md': 'remote', 'AGENTS.md': 'remote', 'base/a': 'one' });
  put('personal/note.txt', 'untracked');
  const snapshot = () => ({
    branch: git('symbolic-ref', 'HEAD'), head: git('rev-parse', 'HEAD'),
    staged: git('show', ':README.md'), index: fs.readFileSync(path.join(git('rev-parse', '--absolute-git-dir'), 'index')),
    readme: get('README.md'), instructions: get('AGENTS.md'), note: get('personal/note.txt'),
  });
  const saved = snapshot();
  cli(0, 'update');
  assert.deepEqual(snapshot(), saved);
  put('personal/note.txt', 'later');
  assert.ok(JSON.parse(cli(2, 'update', '--yes', '--json')).stale);
  assert.deepEqual(snapshot(), { ...saved, note: 'later' });
  assert.ok(!has('../.agents/skills/greeting'));
  const moved = advance('Moved', { 'base/a': 'two' });
  assert.ok(cli(2, 'update', '--yes').includes(moved));
  assert.deepEqual(snapshot(), { ...saved, note: 'later' });
  assert.ok(!has('base/a'));
  cli(0, 'update', '--yes');
  assert.equal(git('show', 'HEAD^1^:README.md'), 'partly staged');
  assert.equal(get('README.md'), 'my readme');
  assert.equal(get('AGENTS.md'), 'my instructions');
  assert.equal(get('base/a'), 'two');
  put('base/a', 'mine');
  advance('Conflict', { 'base/a': 'theirs' });
  cli(1, 'update');
  assert.equal(get('base/a'), 'mine');
  assert.match(git('status', '--porcelain'), /base\/a/);
  assert.ok(!has('.git/MERGE_HEAD'));
  assert.equal(git('worktree', 'list', '--porcelain').match(/^worktree /gm).length, 1);
});

test('second machine keeps its own remote, fast forwards and merges divergence with no from', t => {
  const { clone, cli, git, advance, get, put, upstream, status } = repository(t, { personal: true });
  clone();
  cli(0, 'setup');
  assert.equal(git('remote', 'get-url', 'origin'), upstream);
  const original = git('rev-parse', 'origin/main');
  const remote = advance('Ahead', { 'personal/guide.md': 'remote facts' });
  cli(0, 'update');
  assert.equal(git('rev-parse', 'origin/main'), original);
  cli(0, 'update', '--yes');
  assert.equal(git('rev-parse', 'HEAD'), remote);
  put('personal/local', 'mine');
  assert.deepEqual(status().layers.find(l => l.name === 'personal').uncommitted, ['local']);
  advance('Other branch', { 'personal/more': 'remote' });
  cli(0, 'update');
  assert.equal(status().layers.find(l => l.name === 'personal').unpushed, 0);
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
  cli(0, 'update');
  assert.match(git('status', '--porcelain'), /personal/);
  assert.equal(git('config', '--list').includes('user.email='), false);
  assert.ok(has('personal/layer.json'));
  assert.ok(!has('../.agents/skills/greeting'));
  put('personal/layer.json', json({ on: 'base', from: '../does-not-exist' }));
  cli(1, 'update');
  assert.match(git('status', '--porcelain'), /personal/);
  put('personal/layer.json', json({ on: 'base' }));
  cli(0, 'update');
  cli(0, 'update', '--yes');
  assert.match(git('log', '-1', '--format=%ae'), /@.*invalid$/);
  assert.match(get('../.agents/skills/greeting/SKILL.md'), /hello/);
  assert.deepEqual(status().changes, []);
});

test('a base maintainer keeps every remote and can use a separate personal repository', t => {
  const { at, clone, git, cli, layer, put, get, status, advance } = repository(t);
  clone();
  git('remote', 'add', 'mirror', '../mirror');
  const remotes = git('remote', '-v');
  git('init', '-q', 'personal');
  layer('personal', { on: 'base', settings: { name: 'mine' } });
  put('personal/guide.md', 'original');
  git('-C', 'personal', 'add', '.');
  git('-C', 'personal', 'commit', '-qm', 'Private');
  put('personal/guide.md', 'edited');
  const nested = git('-C', 'personal', 'status', '--porcelain');
  const exclude = git('rev-parse', '--git-path', 'info/exclude');
  put(exclude, '/other');
  cli(0, 'setup', '--maintainer');
  cli(0, 'setup', '--maintainer');
  mkdir(at('../.cursor'));
  cli(0, 'setup', '--home', '.cursor');
  assert.equal(get(exclude), '/other\n/personal/\n');
  assert.equal(git('remote', '-v'), remotes);
  assert.deepEqual(status().layers.map(l => l.editable), [true, true]);
  assert.equal(status().settings.name.value, 'mine');
  advance('New base', { 'base/new': 'added' });
  cli(0, 'update');
  cli(0, 'update', '--yes');
  assert.equal(get('base/new'), 'added');
  assert.equal(get('personal/guide.md'), 'edited');
  assert.equal(git('-C', 'personal', 'status', '--porcelain'), nested);
  assert.match(get('../.cursor/rules/agent-stack.mdc'), /personal\/guide.md/);
  assert.equal(git('status', '--porcelain'), '');
});

test('maintainer setup refuses tracked personal files', t => {
  const { clone, git, cli, has } = repository(t, { personal: true });
  clone();
  cli(1, 'setup', '--maintainer');
  assert.equal(git('remote'), 'origin');
  assert.ok(!has('../.agent-stack/machine.json'));
});

test('update stops if a Git rule would expose personal files', t => {
  const { clone, git, cli, put, advance, get, has } = repository(t);
  clone();
  cli(0, 'setup', '--maintainer');
  put('personal/guide.md', 'mine');
  const rule = '!/personal/\n';
  advance('Unignore personal', { '.gitignore': rule });
  assert.match(JSON.parse(cli(1, 'update', '--json')).errors[0], /ignoring personal/);
  assert.ok(!has('.gitignore'));
  put('.gitignore', rule);
  assert.match(JSON.parse(cli(1, 'update', '--json')).errors[0], /ignores personal/);
  assert.equal(get('personal/guide.md'), 'mine');
  assert.equal(git('ls-files', 'personal'), '');
});

test('maintainers merge both remotes without putting personal files into the shared stack', t => {
  const { at, root, layer, put, get, cli, git, commit, run, status, has } = repository(t);
  const base = at('../base.git'), company = at('../company.git');
  git('clone', '-q', '--bare', root, base);
  layer('company', { on: 'base', from: base });
  layer('staff', { on: 'company' });
  put('company/guide.md', 'first');
  commit('Company');
  git('clone', '-q', '--bare', root, company);
  git('remote', 'add', 'origin', company);
  git('fetch', '-q', 'origin');
  git('branch', '-u', 'origin/main');
  const other = at('../colleague');
  git('clone', '-q', company, other);
  run(other, process.execPath, ['app/stack.mjs', 'setup']);
  assert.equal(git('-C', other, 'remote'), '');
  assert.equal(JSON.parse(get('../colleague/personal/layer.json')).from, company);
  git('-C', other, 'add', 'personal');
  assert.match(git('-C', other, 'ls-files', 'personal'), /personal\/layer.json/);

  cli(0, 'setup', '--maintainer', '--variant', 'company', '--home', '.codex');
  assert.deepEqual(JSON.parse(get('personal/layer.json')), { on: 'company' });
  cli(0, 'setup', '--variant', 'staff');
  assert.equal(git('remote', 'get-url', 'origin'), company);
  assert.deepEqual(status().layers.map(l => l.editable), [false, true, true, true]);
  cli(0, 'copy', 'greeting/SKILL.md', '--layer', 'company');
  cli(0, 'copy', 'greeting/SKILL.md');
  put('personal/skills/greeting/SKILL.md', 'local greeting');
  put('personal/guide.md', 'private guide');
  put('company/guide.md', 'pending');
  function push(remote, file, text) {
    const dir = remote + '-writer';
    if (!fs.existsSync(dir)) git('clone', '-q', remote, dir);
    mkdir(path.dirname(path.join(dir, file)));
    fs.writeFileSync(path.join(dir, file), text);
    git('-C', dir, 'add', '-A');
    git('-C', dir, 'commit', '-qm', 'Change ' + file);
    git('-C', dir, 'push', '-q');
  }
  push(base, 'base/skills/greeting/SKILL.md', 'updated original');
  push(company, 'staff/guide.md', 'new guide');
  const hidden = () => {
    assert.equal(git('ls-files', 'personal'), '');
    assert.doesNotMatch(git('status', '--porcelain'), /personal/);
    assert.equal(git('log', '--format=%H', 'HEAD', '--', 'personal'), '');
    assert.equal(get('personal/guide.md'), 'private guide');
    assert.equal(git('worktree', 'list', '--porcelain').match(/^worktree /gm).length, 1);
  };
  const preview = JSON.parse(cli(0, 'update', '--json'));
  assert.deepEqual(preview.incoming.map(i => i.source), ['own', 'from']);
  assert.equal(preview.owner, 'personal');
  assert.ok(!has('staff/guide.md'));
  hidden();
  cli(0, 'update', '--yes');
  hidden();
  assert.equal(get('base/skills/greeting/SKILL.md'), 'updated original');
  assert.equal(get('staff/guide.md'), 'new guide');
  assert.equal(get('company/guide.md'), 'pending');
  assert.equal(get('../.agents/skills/greeting/SKILL.md'), 'local greeting');
  assert.equal(git('status', '--porcelain'), '');
  cli(0, 'reviewed', 'greeting', '--layer', 'company');
  cli(0, 'reviewed', 'greeting');
  assert.deepEqual(status().skills[0].overrides, []);
  const head = git('rev-parse', 'HEAD');
  push(company, 'company/guide.md', 'conflict');
  cli(1, 'update');
  hidden();
  push(company, 'personal/guide.md', 'incoming');
  assert.match(JSON.parse(cli(1, 'update', '--json')).errors[0], /track personal/);
  hidden();
  assert.equal(git('rev-parse', 'HEAD'), head);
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
  assert.match(JSON.parse(cli(2, 'status', '--json')).errors.join(), /layer.json/);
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

test('choose a developer branch and copy or review in either owned layer', t => {
  const { layer, cli, skill, get, has } = repository(t);
  layer('company', { on: 'base', from: 'public' });
  layer('staff', { on: 'company' });
  layer('other', { on: 'base' });
  const view = () => JSON.parse(cli(0, 'status', '--variant', 'staff', '--json'));
  assert.equal(view().owner, 'staff');
  cli(1, 'copy', 'greeting/SKILL.md', '--variant', 'staff', '--layer', 'base');
  cli(0, 'copy', 'greeting/SKILL.md', '--variant', 'staff', '--layer', 'company');
  assert.equal(get('company/skills/greeting/SKILL.md'), get('base/skills/greeting/SKILL.md'));
  cli(0, 'copy', 'greeting/SKILL.md', '--variant', 'staff');
  assert.ok(has('staff/skills/greeting/SKILL.md'));
  skill('greeting', 'changed');
  assert.equal(view().skills[0].overrides[0].layer, 'company');
  cli(0, 'reviewed', 'greeting', '--variant', 'staff', '--layer', 'company');
  assert.deepEqual(view().skills[0].overrides, []);
});

test('update past a removed skill switch without a configured Git identity', t => {
  const { clone, cli, layer, git, advance } = repository(t, { identity: false });
  clone();
  cli(0, 'setup');
  layer('personal', { on: 'base', from: '../source', skills: { greeting: 'off' } });
  git('-C', '../source', 'rm', '-q', 'base/skills/greeting/SKILL.md');
  advance('Remove greeting', {});
  const preview = JSON.parse(cli(0, 'update', '--json'));
  assert.match(preview.checks.join(), /greeting/);
  assert.ok(JSON.parse(cli(0, 'update', '--yes', '--json')).installed);
});

test('replace all is bound to the exact preview', t => {
  const { cli, put, get } = repository(t);
  cli(0, 'setup');
  put('../.agents/skills/greeting/SKILL.md', 'foreign');
  put('../.codex/AGENTS.md', 'foreign');
  assert.equal(JSON.parse(cli(0, 'apply', '--json')).conflicts.length, 2);
  put('../.codex/AGENTS.md', 'changed');
  const approve = code => JSON.parse(cli(code, 'apply', '--json', '--yes', '--replace-all'));
  assert.ok(approve(2).stale);
  assert.equal(get('../.codex/AGENTS.md'), 'changed');
  assert.ok(approve(0).installed);
  assert.match(get('../.codex/AGENTS.md'), /agent-stack/);
});

test('read block descriptions and import an outside folder through one link only', t => {
  const { cli, at, put, get, status, has } = repository(t);
  put('base/skills/greeting/SKILL.md', '---\ndescription: >-\n  hello\n  world\n---\n');
  put('external/SKILL.md', '---\ndescription: |\n  Outside\n  description\n---\n');
  put('external/tools/a', 'nested');
  mkdir(at('../.codex/skills'));
  fs.symlinkSync(at('external'), at('../.codex/skills/imported'), 'junction');
  cli(0, 'setup');
  const view = status();
  assert.equal(view.skills[0].description, 'hello world');
  assert.equal(view.outside[0].description, 'Outside\ndescription');
  cli(0, 'import', 'imported');
  assert.equal(get('personal/skills/imported/tools/a'), 'nested');
  assert.ok(fs.lstatSync(at('personal/skills/imported')).isDirectory());
  cli(0, 'apply');
  cli(0, 'apply', '--yes');
  assert.ok(!has('../.codex/skills/imported'));
  assert.equal(get('external/tools/a'), 'nested');
  cli(0, 'restore');
  assert.ok(fs.lstatSync(at('../.codex/skills/imported')).isSymbolicLink());
  fs.symlinkSync(at('../.codex/skills/imported'), at('../.codex/skills/twice'), 'junction');
  cli(1, 'import', 'twice');
  fs.symlinkSync(at('external'), at('external/tools/loop'), 'junction');
  fs.symlinkSync(at('external'), at('../.codex/skills/unsafe'), 'junction');
  assert.match(status().outside.find(s => s.name === 'unsafe').error, /link/);
  cli(1, 'import', 'unsafe');
  assert.ok(!has('personal/skills/unsafe'));
});

test('batch import leaves the originals for one reversible install', t => {
  const { cli, at, put, get, has, status, git } = repository(t);
  put('../.codex/skills/alpha/SKILL.md', 'alpha');
  put('../.codex/skills/alpha/.git/config', 'private');
  put('../.codex/skills/alpha/tools/.git', 'gitdir: elsewhere');
  put('../.codex/skills/alpha/tools/run', 'run');
  put('../.claude/skills/beta/SKILL.md', 'beta');
  put('../.claude/skills/both/SKILL.md', 'same');
  put('../.codex/skills/both/SKILL.md', 'same');
  put('../.cursor/skills/both/SKILL.md', 'untouched');
  cli(0, 'setup', '--home', '.codex', '--home', '.claude');
  assert.match(cli(0, 'import'), /alpha .codex\/skills\/alpha/);
  assert.equal(JSON.parse(cli(0, 'import', '--json')).length, 5);
  cli(1, 'copy', 'alpha');
  cli(1, 'import', 'alpha', 'missing');
  cli(1, 'import', 'alpha', 'alpha');
  cli(1, 'import', 'alpha', 'both');
  assert.ok(!has('personal/skills/alpha'));
  assert.deepEqual(JSON.parse(cli(0, 'import', 'alpha', 'beta', '--json')),
    { layer: 'personal', imported: ['alpha', 'beta'] });
  cli(0, 'import', 'both', '--from', '.codex');
  assert.ok(!has('personal/skills/alpha/.git'));
  assert.ok(!has('personal/skills/alpha/tools/.git'));
  assert.match(git('ls-files', '--others'), /personal\/skills\/alpha\/tools\/run/);
  assert.ok(!has('../.agents'));
  assert.equal(get('../.codex/skills/alpha/.git/config'), 'private');
  assert.ok(fs.lstatSync(at('../.claude/skills/beta')).isDirectory());
  const plan = JSON.parse(cli(0, 'apply', '--json'));
  assert.deepEqual(plan.conflicts, []);
  assert.ok(plan.changes.some(c => c.path === '.codex/skills/alpha' && c.action === 'remove'));
  assert.ok(plan.changes.some(c => c.path === '.claude/skills/beta' && c.action === 'replace'));
  cli(0, 'apply', '--yes');
  assert.ok(!has('../.codex/skills/alpha'));
  assert.ok(!has('../.codex/skills/both'));
  assert.equal(get('../.agents/skills/alpha/tools/run'), 'run');
  assert.ok(fs.lstatSync(at('../.claude/skills/beta')).isSymbolicLink());
  assert.equal(get('../.cursor/skills/both/SKILL.md'), 'untouched');
  assert.deepEqual(status().changes, []);
  assert.match(cli(0, 'apply', '--yes'), /Already up to date/);
  cli(0, 'restore');
  assert.equal(get('../.codex/skills/alpha/.git/config'), 'private');
  assert.equal(get('../.codex/skills/both/SKILL.md'), 'same');
  assert.ok(fs.lstatSync(at('../.claude/skills/beta')).isDirectory());
  assert.ok(!has('../.agents'));
});

test('choose a provider only for different versions and approve the other copy by path', t => {
  const { cli, at, put, get, has, status } = repository(t);
  for (const tool of ['codex', 'claude']) {
    put('../.' + tool + '/skills/same/SKILL.md', 'one');
    put('../.' + tool + '/skills/different/SKILL.md', 'two');
    put('../.' + tool + '/skills/different/data', tool);
  }
  cli(0, 'setup');
  assert.match(cli(1, 'import', 'same', 'different', '--json'), /--from .claude/);
  assert.ok(!has('personal/skills/same'));
  cli(0, 'import', 'same');
  cli(0, 'import', 'different', '--from', '.claude');
  assert.equal(get('personal/skills/different/data'), 'claude');
  assert.deepEqual(status().conflicts.map(c => c.path), ['.codex/skills/different']);
  cli(0, 'apply');
  cli(2, 'apply', '--yes');
  assert.equal(get('../.codex/skills/different/data'), 'codex');
  cli(0, 'apply', '--yes', '--replace', '.codex/skills/different');
  assert.ok(!has('../.codex/skills/different'));
  assert.ok(fs.lstatSync(at('../.claude/skills/different')).isSymbolicLink());
  cli(0, 'restore');
  assert.equal(get('../.codex/skills/different/data'), 'codex');
});
