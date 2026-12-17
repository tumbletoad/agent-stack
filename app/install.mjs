import fs from 'node:fs';
import path from 'node:path';
import { atomic, digest, inside, json, slash, stat } from './files.mjs';
import { importSkills, outside } from './imports.mjs';
import { counts } from './git.mjs';
import { edit, render, resolveStack, stackIndex } from './layers.mjs';
import { machineFor, providers } from './machine.mjs';
import { install, load, locked, signature, snapshot, state } from './transaction.mjs';

const index = '.agents/skills';
const start = '<!-- agent-stack -->', end = '<!-- /agent-stack -->';
const lf = s => s.replaceAll('\r\n', '\n');
const file = (text, mode = 0o600) => ({ bytes: Buffer.from(text), mode });

function instruction(current, previous, body, name) {
  const text = current?.bytes?.toString() ?? '';
  const begin = text.indexOf(start), finish = text.indexOf(end);
  const marked = begin !== -1 && finish > begin;
  if ((begin !== -1 || finish !== -1) &&
    (!marked || begin !== text.lastIndexOf(start) || finish !== text.lastIndexOf(end))) {
    throw Error('Repair the markers in ' + name);
  }
  if (body?.includes(start) || body?.includes(end)) throw Error('Reserved instruction marker in entry.md');
  const block = body && [start, lf(body).trimEnd(), end].join('\n');
  const existing = marked ? lf(text.slice(begin, finish + end.length)) : null;
  const fresh = text.includes('\r\n') ? block?.replaceAll('\n', '\r\n') : block;
  let conflict;
  if (previous ? previous.block !== existing && existing !== block : current) {
    conflict = previous ? 'edited instruction block' : 'existing instructions';
  }
  if (marked) {
    const next = text.slice(0, begin) + (fresh ?? '') + text.slice(finish + end.length);
    return { block, conflict, item: !block && !next.trim() ? null : file(next, current.mode) };
  }
  const header = name.endsWith('.mdc') ? '---\nalwaysApply: true\n---\n\n' : '';
  const append = text && block ? file(text + '\n' + fresh + '\n', current.mode) : undefined;
  return { block, conflict, item: block ? file(header + fresh + '\n') : current, append };
}

function folder(files) {
  const root = { children: new Map() };
  for (const [name, data] of files) {
    const parts = name.split('/');
    const leaf = parts.pop();
    let dir = root;
    for (const part of parts) {
      if (!dir.children.has(part)) dir.children.set(part, { children: new Map() });
      dir = dir.children.get(part);
    }
    dir.children.set(leaf, data);
  }
  return root;
}

function desired(stack, home, homes) {
  const { entry, guides, content, checkout, view, values } = stack;
  const active = homes.filter(p => p.registered);
  const wanted = new Map();
  for (const row of view.skills) {
    if (row.enabled) wanted.set(index + '/' + row.name, { skill: row.name, item: folder(content.get(row.name)) });
  }
  for (const p of active) {
    if (!p.found) view.checks.push('Missing provider home: ' + p.home);
    if (entry) {
      const body = render(entry.body, { ...values, layer: slash(path.join(checkout, entry.layer)),
        skills: slash(path.join(home, index)), tool: p.tool,
        guides: guides.map(layer => '- `' + slash(path.join(checkout, layer, 'guide.md')) + '`').join('\n') });
      wanted.set(p.instructions, { body });
    }
    if (p.tool !== 'claude') continue;
    // Older secondary Claude homes share the primary skills folder. Write once
    // through its real path, never through an alias.
    const dir = inside(home, p.skills, true);
    if (stat(dir)?.isSymbolicLink()) {
      const real = fs.realpathSync(dir);
      const primary = active.find(other => other.tool === 'claude' &&
        !stat(inside(home, other.skills, true))?.isSymbolicLink() && !path.relative(real, path.join(home, other.skills)));
      if (!primary) throw Error('Unexpected shared skills folder: ' + p.skills);
      p.shared = primary.skills;
    }
    for (const row of view.skills) {
      if (row.enabled) wanted.set((p.shared ?? p.skills) + '/' + row.name,
        { skill: row.name, item: { link: path.join(home, index, row.name) } });
    }
  }
  return wanted;
}

export function change(root, home, command, target, { variant, layer, source, overrides } = {}) {
  return locked(home, () => {
    if (command === 'import') {
      const { view } = destinations(root, home, root, variant, stackIndex);
      return importSkills(root, home, view, target, layer);
    }
    const stack = resolveStack(root, machineFor(root, home) ?? { variant });
    if (overrides && json(stack.view.skills.find(s => s.name === target)?.overrides) !== json(overrides)) {
      throw Error('The originals changed. Review them again.');
    }
    return edit(stack, command, target, layer, source);
  });
}

function inventory(view, states) {
  for (const row of view.skills) {
    const common = states.get(index + '/' + row.name) ?? 'absent';
    row.state = common;
    for (const p of view.homes) {
      const link = states.get((p.shared ?? p.skills) + '/' + row.name);
      row.providers[p.home] = !p.registered ? 'unregistered' : !p.found ? 'missing home'
        : link === 'conflict' ? link : p.tool === 'claude' && link !== 'installed' ? link ?? 'absent' : common;
    }
  }
}

function destinations(root, home, source, variant, resolve) {
  const machine = machineFor(root, home);
  const stack = resolve(source, machine ?? { variant }, root);
  const { view } = stack;
  if (machine && view.owner !== 'personal') throw Error('Registered checkout is missing its personal layer');
  view.registered = !!machine;
  view.homes = providers(home, machine?.homes);
  view.changes = [];
  view.conflicts = [];
  const wanted = desired(stack, home, view.homes);
  const installed = machine ? load(home, 'installed.json')?.targets ?? {} : {};
  const active = view.homes.filter(p => p.registered);
  const last = Object.fromEntries(Object.entries(installed).filter(([name]) =>
    name.startsWith(index + '/') || active.some(p => name === p.instructions || !p.shared && name.startsWith(p.skills + '/'))));
  view.outside = outside(home, view, last);
  const paths = new Set([...wanted.keys(), ...Object.keys(last)]);
  const copies = new Map();
  for (const s of view.outside) {
    if (!wanted.has(index + '/' + s.name)) continue;
    if (s.from !== '.agents' && !active.some(p => p.home === s.from)) continue;
    // Provider copies are one-time removals. Only Claude needs a persistent link.
    paths.add(s.path);
    copies.set(s.path, s);
  }
  return { machine, view, wanted, last, paths, copies };
}

export function fileInventory(root, home, variant) {
  const { view } = destinations(root, home, root, variant, stackIndex);
  return { layers: view.layers, outside: view.outside };
}

// status --json is view. layers[] has active, editable and Git counts. settings
// maps keys to {value, layer, about}. skills[] has name, description, layers,
// layer (SKILL.md), files[{path, layers, layer}], enabled, rule{value, layer}, inherited, versions[],
// manual, usedBy, dependsOn, overrides[{path, layer, reviewed, original}],
// state and providers[home]. homes[] lists found and registered homes. outside[],
// changes[], conflicts[] use home-relative paths. checks[] advises and errors[] blocks.
// A malformed stack can return only errors. A null unpushed means no tracking branch.
export function plan(root, home, source = root, variant) {
  const { machine, view, wanted, last, paths, copies } = destinations(root, home, source, variant, resolveStack);
  const states = new Map(), writes = [], targets = {};
  const folded = new Set();
  for (const name of paths) {
    const key = name.normalize().toLowerCase();
    if (folded.has(key)) throw Error('Remove the old spelling before changing case: ' + name);
    folded.add(key);
    const current = snapshot(inside(home, name, true));
    const previous = last[name], next = wanted.get(name);
    const entry = next?.body != null || previous?.block != null;
    const target = entry ? instruction(current, previous, next?.body, name) : { item: next?.item ?? null };
    const { item, block, append } = target;
    const before = signature(current, true), after = signature(item, true);
    const copy = copies.get(name);
    const matches = copy?.hash && copy.hash === (copy.from === '.agents' ? after : targets[index + '/' + copy.name]?.hash);
    let conflict = target.conflict;
    if (before === after) conflict = undefined;
    else if (!entry && !previous && current && !matches) conflict = 'outside the stack';
    if (!entry && previous && before !== previous.hash && before !== after) conflict = 'edited after installation';
    const action = conflict ? 'conflict' : before === after ? 'installed'
      : !after ? 'remove' : before ? 'replace' : 'add';
    if (next) targets[name] = { hash: after, block, item: action === 'installed' ? current : item };
    states.set(name, action);
    if (action === 'installed' && next) continue;
    if (conflict) view.conflicts.push({ path: name, reason: conflict, canAppend: !!append });
    const skill = entry ? undefined : name.split('/').at(-1);
    view.changes.push({ path: name, action, skill, removing: !next, from: copy?.from });
    writes.push({ path: name, before: signature(current), item, append });
  }
  inventory(view, states);
  const approval = digest(json([root, machine, view.conflicts, view.errors,
    Object.entries(targets).map(([name, target]) => [name, target.hash]),
    writes.map(w => [w.path, w.before, signature(w.item)])]));
  return { view, writes, targets, approval, adopt: Object.keys(targets).some(name => !last[name]) };
}

export function status(root, home, { variant } = {}) {
  try {
    const { view, approval, adopt } = plan(root, home, root, variant);
    view.approval = approval;
    view.adopt = adopt;
    const record = view.registered && load(home, 'installed.json');
    view.backupId = record?.id ?? null;
    if (view.backupId) view.installedAt = record.time ?? stat(state(home, 'installed.json')).mtimeMs;
    if (load(home, 'pending.json')) view.checks.push('Interrupted install. Run apply to recover.');
    counts(root, view);
    return view;
  } catch (error) {
    return { checks: [], errors: [error.message] };
  }
}

// Save only the digest for CLI approval. The page can pass the digest it showed.
export function approve(home, command, result, { yes, expected, replace = [], append = [], 'replace-all': all }, merge) {
  const { view, approval, writes, targets } = result;
  const name = command + '-preview.json';
  if (!view.registered) throw Error('Run setup in this checkout first');
  // Only a CLI invocation uses the on-disk preview. Each browser tab carries its own.
  const cli = expected === undefined;
  const previous = cli ? load(home, name) : expected;
  if (!yes || approval !== previous && (writes.length || command === 'update' || expected)) {
    if (cli) atomic(state(home, name), json(approval));
    return { ...view, approval, stale: !!yes };
  }
  if (view.errors.length) return view;
  for (const conflict of view.conflicts) {
    if (append.includes(conflict.path) && conflict.canAppend) {
      const write = writes.find(w => w.path === conflict.path);
      write.item = write.append;
      targets[write.path].item = write.item;
      targets[write.path].hash = signature(write.item);
    } else if (!all && !replace.includes(conflict.path)) return { ...view, blocked: true };
  }
  merge?.();
  const backup = install(home, writes, targets, result.adopt);
  if (cli) fs.rmSync(state(home, name), { force: true });
  return { ...view, installed: true, backup };
}

export function apply(root, home, options = {}) {
  return locked(home, () => approve(home, 'apply', plan(root, home), options));
}
