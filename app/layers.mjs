import fs from 'node:fs';
import path from 'node:path';
import { atomic, blob, inside, json, mkdir, parts, read, slash, stat } from './files.mjs';
import { check } from './checks.mjs';
import { ignoredPersonal, requireUntracked } from './git.mjs';

const record = value => value && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && value.trim();
const types = {
  on: text, from: text, settings: v => typeof v === 'string' || Number.isFinite(v),
  about: text, skills: text, reviewed: v => /^[a-f0-9]{40}$/.test(v),
};

function config(file, proposed) {
  try {
    const data = JSON.parse(proposed ?? read(file));
    if (!record(data)) throw Error('Expected an object');
    for (const [key, value] of Object.entries(data)) {
      if (!Object.hasOwn(types, key)) throw Error('Unknown field ' + key);
      if (['on', 'from'].includes(key) ? !text(value) :
        !record(value) || Object.entries(value).some(([k, v]) => !k || !types[key](v))) {
        throw Error('Invalid ' + key);
      }
    }
    return data;
  } catch (error) {
    throw Error(file + ': ' + error.message);
  }
}

export function layers(root, proposed, personalRoot = root) {
  const all = new Map();
  if (personalRoot !== root) all.set('personal', config(inside(personalRoot, 'personal/layer.json')));
  for (const dir of fs.readdirSync(root, { withFileTypes: true })) {
    if (!dir.isDirectory() || dir.name === '.git') continue;
    const file = inside(root, dir.name + '/layer.json');
    if (!stat(file)) continue;
    if (['on', 'off'].includes(dir.name)) throw Error('Reserved layer name: ' + dir.name);
    all.set(dir.name, config(file, dir.name === proposed?.layer ? proposed.text : undefined));
  }
  if (!all.size) throw Error('No layer.json found in ' + root);
  for (const name of all.keys()) chain(all, name);
  if ([...all.values()].filter(layer => !layer.on).length !== 1) throw Error('Only the bottom layer can omit on');
  if (new Set([...all.keys()].map(name => name.normalize().toLowerCase())).size !== all.size) {
    throw Error('Layer names must differ by more than case');
  }
  return all;
}

export function tops(all) {
  const parents = new Set([...all.values()].map(layer => layer.on));
  return [...all.keys()].filter(name => !parents.has(name));
}

export function top(all) {
  const options = tops(all);
  if (options.length !== 1) throw Error('Choose --variant from ' + options.join(', '));
  return options[0];
}

function chain(all, name) {
  const names = [];
  while (name) {
    if (!all.has(name)) throw Error('Missing layer: ' + name);
    if (names.includes(name)) throw Error('Circular on: ' + [...names, name].join(' -> '));
    names.push(name);
    name = all.get(name).on;
  }
  return names.reverse();
}

// Keep the raw versions together. A switch only changes which version wins.
function collect(dir, layer, files, spellings, prefix = '') {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const key = prefix + item.name;
    parts(key);
    const folded = key.normalize().toLowerCase();
    const kind = key + (item.isDirectory() ? '/' : '');
    if (spellings.has(folded) && spellings.get(folded) !== kind) throw Error('Conflicting paths: ' + key);
    spellings.set(folded, kind);
    const file = path.join(dir, item.name);
    if (item.isDirectory()) collect(file, layer, files, spellings, key + '/');
    else {
      if (!item.isFile() || !prefix) throw Error('Expected a regular file inside a skill: ' + file);
      if (!files.has(key)) files.set(key, []);
      files.get(key).push({ layer, file });
    }
  }
}

export function render(body, values) {
  return body.replace(/\{\{([\w.-]+)\}\}/g, (match, key) => Object.hasOwn(values, key) ? values[key] : match);
}

// The editor needs the active layers and skill switches without loading every skill.
export function stackIndex(root, machine = {}, checkout = root, proposed) {
  // The preview worktree never contains a maintainer's personal files.
  const local = stat(path.join(checkout, 'personal')) && ignoredPersonal(checkout);
  if (local) requireUntracked(checkout);
  const rootFor = name => local && name === 'personal' ? checkout : root;
  const all = layers(root, proposed, rootFor('personal'));
  if (local && all.has('personal')) delete all.get('personal').from;
  // A personal clone keeps the same default parent on disk across machines.
  if (machine.variant && all.has('personal')) all.get('personal').on = machine.variant;
  const names = chain(all, all.has('personal') ? 'personal' : machine.variant ?? top(all));
  const boundary = Math.max(0, names.findLastIndex(name => all.get(name).from));
  const owner = names.at(-1);
  const view = {
    layers: [...new Set([...names, ...all.keys()])].map(name => ({
      uncommitted: [], unpushed: null, local: name === 'personal' && local,
      name, on: all.get(name).on, from: all.get(name).from, active: names.includes(name), editable: names.indexOf(name) >= boundary,
    })),
    settings: {}, skills: [], checks: [], errors: [], guides: [], variant: all.get('personal')?.on ?? owner, owner,
  };
  const settings = new Map(), switches = new Map(), files = new Map(), spellings = new Map();
  const { guides } = view;
  let entry;
  for (const name of names) {
    const data = all.get(name);
    for (const [key, value] of Object.entries(data.settings ?? {})) {
      const about = data.about?.[key] ?? settings.get(key)?.about;
      if (!about) view.checks.push(name + ': missing about for ' + key);
      settings.set(key, { value, layer: name, about });
    }
    for (const [key, value] of Object.entries(data.skills ?? {})) switches.set(key, { value, layer: name });
    const dir = path.join(rootFor(name), name);
    if (stat(inside(dir, 'guide.md'))) guides.push(name);
    if (stat(inside(dir, 'entry.md'))) entry = { layer: name, body: read(path.join(dir, 'entry.md')) };
    const skills = inside(dir, 'skills');
    if (stat(skills)) collect(skills, name, files, spellings);
  }
  for (const [key, value] of Object.entries(machine.skills ?? {})) switches.set(key, { value, layer: 'machine' });
  view.settings = Object.fromEntries(settings);
  view.resettable = Object.keys(all.get(owner).settings ?? {}).filter(key =>
    names.slice(0, -1).some(name => Object.hasOwn(all.get(name).settings ?? {}, key)));
  const values = Object.fromEntries([...settings].map(([key, setting]) => [key, setting.value]));
  values.stack = slash(checkout);
  const choices = name => {
    const first = files.get(name + '/SKILL.md')?.[0].layer;
    return first ? names.slice(names.indexOf(first)) : [];
  };
  for (const [name, { value, layer }] of switches) {
    const pin = !['on', 'off'].includes(value);
    if (!files.has(name + '/SKILL.md') || pin && !choices(name).includes(value)) {
      view.checks.push(layer + ': invalid skill switch ' + name + ' = ' + value);
      if (pin) switches.delete(name);
    }
  }
  const content = new Map(), rows = new Map();
  for (const key of files.keys()) {
    const name = key.slice(0, key.indexOf('/'));
    if (rows.has(name)) continue;
    const rule = switches.get(name) ?? { value: 'on', layer: null };
    const below = Object.hasOwn(machine.skills ?? {}, name) ? names : names.slice(0, -1);
    const source = below.findLast(l => Object.hasOwn(all.get(l).skills ?? {}, name));
    const available = choices(name);
    const lower = source && all.get(source).skills[name];
    const inherited = lower === 'off' || available.includes(lower) ? lower : 'on';
    rows.set(name, { name, rule, inherited, versions: available, enabled: rule.value !== 'off', layers: [], files: [],
      overrides: [], dependsOn: [], usedBy: [], providers: {} });
    content.set(name, new Map());
  }
  view.skills = [...rows.values()];
  return { root, rootFor, checkout, view, all, guides, entry, files, content, values, names, boundary, rows };
}

export function resolveStack(root, machine = {}, checkout = root, proposed) {
  const { names, boundary, rows, ...stack } = stackIndex(root, machine, checkout, proposed);
  const { files, all, content, values } = stack;
  for (const [key, versions] of files) {
    const [name, ...tail] = key.split('/');
    const file = tail.join('/');
    for (const [i, version] of versions.entries()) {
      const bytes = fs.readFileSync(version.file);
      versions[i] = { layer: version.layer, bytes, mode: stat(version.file).mode & 0o777, hash: blob(bytes) };
    }
    const row = rows.get(name);
    const { value } = row.rule;
    const limit = ['on', 'off'].includes(value) ? names.length : names.indexOf(value);
    const chosen = versions.findLast(v => names.indexOf(v.layer) <= limit);
    const sources = versions.map(v => v.layer);
    const reviewed = Object.fromEntries(sources.filter(layer => all.get(layer).reviewed?.[key])
      .map(layer => [layer, all.get(layer).reviewed[key]]));
    row.files.push({ path: file, layers: sources, layer: chosen?.layer ?? null, reviewed });
    for (const [i, version] of versions.entries()) {
      if (!row.layers.includes(version.layer)) row.layers.push(version.layer);
      if (names.indexOf(version.layer) < boundary) continue;
      const reviewed = all.get(version.layer).reviewed?.[key];
      const original = versions[i - 1]?.hash;
      if (reviewed !== original) row.overrides.push({ path: file, layer: version.layer,
        reviewed: reviewed ?? null, original: original ?? null });
    }
    if (!chosen) continue;
    const layer = slash(path.join(checkout, chosen.layer));
    const bytes = /\.md$/i.test(file)
      ? Buffer.from(render(chosen.bytes.toString(), { ...values, layer })) : chosen.bytes;
    content.get(name).set(file, { bytes, mode: chosen.mode });
    if (file === 'SKILL.md') row.layer = chosen.layer;
  }
  check(stack, rows);
  return stack;
}

export function editable(view, owner) {
  const index = view.layers.findIndex(l => l.name === owner && l.editable);
  if (index < 0) throw Error('Not an editable layer: ' + owner);
  return index;
}

export function edit(stack, command, target, owner = stack.view.owner, sourceLayer) {
  const { root, view, files } = stack;
  const index = editable(view, owner);
  const [name, ...tail] = parts(target);
  const dir = path.join(root, owner);
  const layerFile = inside(dir, 'layer.json');
  const data = config(layerFile);
  const marks = data.reviewed ??= {};
  const below = new Set(view.layers.slice(0, index).map(l => l.name));
  const lower = versions => versions.filter(v => below.has(v.layer));
  if (command === 'copy') {
    const versions = lower(files.get(target) ?? []);
    const row = view.skills.find(s => s.name === name);
    const active = row?.files.find(f => f.path === tail.join('/'))?.layer;
    const source = versions.find(v => v.layer === (sourceLayer ?? active)) ?? (!sourceLayer && versions.at(-1));
    if (!tail.length || !source) throw Error('Expected a lower-layer file: ' + target);
    const file = inside(dir, 'skills/' + target);
    mkdir(path.dirname(file));
    fs.writeFileSync(file, source.bytes, { flag: 'wx', mode: source.mode });
    marks[target] = source.hash;
  } else {
    if (command !== 'reviewed' || tail.length) throw Error('Expected a skill name');
    const owned = [...files].filter(([key, versions]) => key.startsWith(name + '/') && versions.some(v => v.layer === owner));
    if (!owned.length) throw Error('No files in ' + owner + ' for ' + name);
    for (const key of Object.keys(marks)) if (key.startsWith(name + '/')) delete marks[key];
    for (const [key, versions] of owned) {
      const original = lower(versions).at(-1);
      if (original) marks[key] = original.hash;
    }
  }
  // The machine's variant never changes the shared "on" field.
  atomic(layerFile, json(data));
  return owner + '/' + target;
}
