import fs from 'node:fs';
import path from 'node:path';
import { atomic, inside, json, mkdir, read, slash, stat } from './files.mjs';
import { git, ignoredPersonal, personalExclude, requireUntracked } from './git.mjs';
import { layers, resolveStack, top } from './layers.mjs';
import { load, locked, state } from './transaction.mjs';

const tools = {
  claude: ['CLAUDE.md', 'skills'],
  codex: ['AGENTS.md', 'skills'],
  antigravity: ['AGENTS.md', 'config/skills'],
  cursor: ['rules/agent-stack.mdc', 'skills'],
  grok: ['rules/agent-stack.md', 'skills'],
};

const providerHome = /^\.(claude|codex|gemini|cursor|grok)(-\d+)?$/i;

// An existing global Cursor rule can have any name. Reuse its destination
// so the preview catches the old instructions instead of adding a second rule.
function cursorRule(home, name, fallback) {
  const dir = inside(home, name + '/rules');
  if (!stat(dir)) return fallback;
  const rules = fs.readdirSync(dir, { withFileTypes: true })
    .filter(d => d.isFile() && d.name.endsWith('.mdc') &&
      /base-agent[\\/]SKILL\.md|<!-- agent-stack -->/.test(read(path.join(dir, d.name))));
  if (rules.length > 1) throw Error('Multiple agent stack rules in ' + dir);
  return rules.length ? 'rules/' + rules[0].name : fallback;
}

function provider(home, entry) {
  const folder = typeof entry === 'string' ? entry : entry?.home;
  if (typeof folder !== 'string' || !folder.trim()) throw Error('Enter a provider folder.');
  const name = slash(path.relative(home, path.resolve(home, folder.replace(/^~[\\/]/, ''))));
  if (!name || name === '..' || name.startsWith('../') || path.isAbsolute(name)) {
    throw Error('Choose a folder inside your home folder.');
  }
  if (/^\.agent(s|-stack)(\/|$)/i.test(name)) throw Error('Choose a folder outside the shared skills and stack data.');
  const dir = inside(home, name);
  const info = stat(dir);
  if (info && !info.isDirectory()) throw Error('Expected a folder: ~/' + name);
  const found = !!info;
  const known = providerHome.exec(name)?.[1].toLowerCase();
  const tool = known === 'gemini' ? 'antigravity' : known ?? entry.tool;
  if (typeof tool !== 'string' || !Object.hasOwn(tools, tool)) {
    throw Error('Choose a tool for ' + name + ' (for example, --home claude=' + name + ').');
  }
  if (known && entry.tool && tool !== entry.tool) throw Error(name + ' belongs to ' + tool + '.');
  const [defaultFile, skills] = tools[tool];
  const instructions = found && tool === 'cursor' ? cursorRule(home, name, defaultFile) : defaultFile;
  return { home: name, tool, found, custom: !known,
    instructions: name + '/' + instructions, skills: name + '/' + skills };
}

export function providers(home, registered = []) {
  const result = new Map();
  const key = name => process.platform === 'win32' ? name.toLowerCase() : name;
  for (const entry of registered) {
    const p = provider(home, entry);
    const previous = result.get(key(p.home));
    if (previous && previous.tool !== p.tool) throw Error('Choose one tool for ' + p.home + '.');
    result.set(key(p.home), { ...p, registered: true });
  }
  for (const d of fs.readdirSync(home, { withFileTypes: true })) {
    if (d.isDirectory() && providerHome.test(d.name) && !result.has(key(d.name))) {
      result.set(key(d.name), { ...provider(home, d.name), registered: false });
    }
  }
  return [...result.values()];
}

export function machineFor(root, home) {
  const machine = load(home, 'machine.json');
  if (machine && path.relative(machine.checkout, root) === '') return machine;
}

function excludePersonal(root) {
  const { file, rules, present } = personalExclude(root);
  if (!present) {
    mkdir(path.dirname(file));
    fs.appendFileSync(file, (rules && !rules.endsWith('\n') ? '\n' : '') + '/personal/\n');
  }
  if (!ignoredPersonal(root)) throw Error('Git still includes personal/. Check the rules in .gitignore.');
}

export function setup(root, home, { variant, homes, maintainer } = {}) {
  return locked(home, () => {
    if (maintainer) {
      if (!stat(root + '/.git')) throw Error('Run setup --maintainer in a Git checkout.');
      requireUntracked(root);
    }
    const current = machineFor(root, home);
    const all = layers(root);
    const personal = all.has('personal');
    variant ??= current?.variant ?? (personal ? all.get('personal').on : top(all));
    if (!variant || variant === 'personal' || !all.has(variant)) throw Error('Unknown variant: ' + variant);
    const selected = homes ?? current?.homes ?? providers(home).map(p => p.home);
    const active = providers(home, selected).filter(p => p.registered);
    const missing = active.find(p => !p.found);
    if (missing) throw Error('Folder does not exist: ~/' + missing.home);
    const selectedHomes = active.map(({ home, tool, custom }) => custom ? { home, tool } : home);
    const machine = { checkout: root, variant, homes: selectedHomes, skills: current?.skills ?? {} };
    resolveStack(root, machine);
    const dir = inside(root, 'personal');
    if (!personal && stat(dir) && fs.readdirSync(dir).length) throw Error('Existing personal folder has no layer.json');
    if (maintainer) excludePersonal(root);
    if (!personal) {
      const local = maintainer || ignoredPersonal(root);
      const remotes = !local && stat(root + '/.git') ? git(root, 'remote').split('\n').filter(Boolean) : [];
      if (remotes.length > 1) throw Error('Use a fresh clone with one upstream remote');
      const [origin] = remotes;
      const data = { on: variant };
      if (origin) {
        if (!stat(root + '/.git').isDirectory()) throw Error('Use a standalone clone. Worktrees share their remotes.');
        data.from = git(root, 'config', '--get', 'remote.' + origin + '.url');
        if (/^https?:\/\/[^/]*@/i.test(data.from)) throw Error('Remove credentials from the remote URL before setup');
      }
      const template = read(inside(root, 'app/template/guide.md'));
      mkdir(dir);
      // Remove the clone's push destination before writing any private facts.
      if (origin) git(root, 'remote', 'remove', origin);
      atomic(path.join(dir, 'layer.json'), json(data));
      atomic(path.join(dir, 'guide.md'), template);
    }
    atomic(state(home, 'machine.json'), json(machine));
    return machine;
  });
}
