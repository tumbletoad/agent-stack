import fs from 'node:fs';
import path from 'node:path';
import { atomic, inside, json, mkdir, read, stat } from './files.mjs';
import { git } from './git.mjs';
import { layers, resolveStack, top } from './layers.mjs';
import { load, locked, state } from './transaction.mjs';

const tools = {
  claude: ['CLAUDE.md', 'skills'],
  codex: ['AGENTS.md', 'skills'],
  gemini: ['AGENTS.md', 'config/skills'],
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

export function providers(home, registered = []) {
  const found = fs.readdirSync(home, { withFileTypes: true })
    .filter(d => d.isDirectory() && providerHome.test(d.name))
    .map(d => d.name);
  return [...new Set([...registered, ...found])].map(name => {
    if (!providerHome.test(name)) throw Error('Invalid provider home: ' + name);
    const tool = name.slice(1).split('-')[0].toLowerCase();
    const [defaultFile, skills] = tools[tool];
    const instructions = tool === 'cursor' ? cursorRule(home, name, defaultFile) : defaultFile;
    return { home: name, tool: tool === 'gemini' ? 'antigravity' : tool,
      found: found.includes(name), registered: registered.includes(name),
      instructions: name + '/' + instructions, skills: name + '/' + skills };
  });
}

export function machineFor(root, home) {
  const machine = load(home, 'machine.json');
  if (machine && path.relative(machine.checkout, root) === '') return machine;
}

export function setup(root, home, { variant, homes } = {}) {
  return locked(home, () => {
    const current = machineFor(root, home);
    const all = layers(root);
    const personal = all.has('personal');
    variant ??= current?.variant ?? (personal ? all.get('personal').on : top(all));
    if (!variant || variant === 'personal' || !all.has(variant)) throw Error('Unknown variant: ' + variant);
    const selected = homes ?? current?.homes ?? providers(home).map(p => p.home);
    const missing = providers(home, selected).find(p => !p.found);
    if (missing) throw Error('Missing provider home: ' + missing.home);
    const machine = { checkout: root, variant, homes: [...new Set(selected)], skills: current?.skills ?? {} };
    resolveStack(root, machine);
    if (!personal) {
      const dir = inside(root, 'personal');
      if (stat(dir) && fs.readdirSync(dir).length) throw Error('Existing personal folder has no layer.json');
      const remotes = stat(root + '/.git') ? git(root, 'remote').split('\n').filter(Boolean) : [];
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
