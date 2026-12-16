import fs from 'node:fs';
import path from 'node:path';
import { isUtf8 } from 'node:buffer';
import { atomic, digest, inside, json, parts, stat } from './files.mjs';
import { git, original } from './git.mjs';
import { fileInventory, outsideFolder } from './install.mjs';
import { editable, resolveStack, stackIndex } from './layers.mjs';
import { machineFor } from './machine.mjs';
import { locked, state } from './transaction.mjs';

function document(file, bytes) {
  const binary = bytes.includes(0) || !isUtf8(bytes);
  return { path: file, revision: digest(bytes), size: bytes.length, binary, text: binary ? null : bytes.toString() };
}

// Git knows about ignores and tracked exceptions. Directory entries exclude
// deleted files and links, even when the index still lists their old contents.
function tree(root, layers, only, legacy = false) {
  const active = layers.filter(l => l.active && l.name.toLowerCase() !== '.git');
  const visible = stat(path.join(root, '.git')) && new Set(git(root, '--literal-pathspecs', 'ls-files',
    '-z', '--cached', '--others', '--exclude-standard', '--', ...active.map(l => l.name + '/')).split('\0'));
  if (visible) {
    // The iterator visits added parents too, so the walk can skip whole ignored folders.
    for (const file of visible) {
      const end = file.lastIndexOf('/', file.length - 2);
      if (end > 0) visible.add(file.slice(0, end + 1));
    }
  }
  return active.map(({ name: layer, editable }) => {
    const files = [];
    function walk(prefix) {
      for (const item of fs.readdirSync(path.join(root, layer, prefix), { withFileTypes: true })) {
        const key = prefix + item.name;
        if (item.name.toLowerCase() === '.git') continue;
        if (visible && !visible.has(layer + '/' + key + (item.isDirectory() ? '/' : ''))) continue;
        if (item.isDirectory() && (!only || only.startsWith(key + '/'))) walk(key + '/');
        if (item.isFile() && (!only || only === key) && (legacy || /\.(md|json|txt)$/i.test(key))) {
          try { parts(key); } catch { continue; }
          files.push(key);
        }
      }
    }
    walk('');
    return { layer, editable, files: files.sort() };
  });
}

export function files(root, home, { variant }) {
  const { layers, outside } = fileInventory(root, home, variant);
  return { layers: tree(root, layers), outside };
}

function legacyPath(stack, { layer, skill, file }) {
  if (skill == null) {
    if (file !== 'guide.md' || !stack.guides.includes(layer)) throw Error('Unknown guide');
    return file;
  }
  if (parts(skill).length !== 1 || !stack.files.get(skill + '/' + file)?.some(v => v.layer === layer)) {
    throw Error('Unknown skill file');
  }
  return 'skills/' + skill + '/' + file;
}

function locate(stack, request) {
  const { layer } = request;
  const legacy = !Object.hasOwn(request, 'path');
  const file = legacy ? legacyPath(stack, request) : request.path;
  parts(file);
  const layers = tree(stack.root, stack.view.layers, file, legacy).filter(l => l.files.length).map(l => l.layer);
  if (!layers.includes(layer)) throw Error('Unknown layer file');
  const reviewed = file.startsWith('skills/') && stack.all.get(layer).reviewed?.[file.slice(7)];
  return { target: inside(stack.root, layer + '/' + file), layers, reviewed: reviewed || null };
}

export function readFile(root, home, request) {
  const { skill, file = 'SKILL.md', variant, outside, reviewed } = request;
  if (outside) {
    const item = fileInventory(root, home, variant).outside.find(s => s.path === outside && s.name === skill);
    if (!item || file !== 'SKILL.md') throw Error('Unknown outside skill');
    const target = path.join(outsideFolder(home, outside), file);
    return { ...document(target, fs.readFileSync(target)), layers: [], reviewed: null };
  }
  const stack = stackIndex(root, machineFor(root, home) ?? { variant });
  const { target, layers, reviewed: hash } = locate(stack, request);
  if (reviewed && !hash) throw Error('No review mark for this file');
  const data = reviewed ? document(hash, original(root, hash)) : document(target, fs.readFileSync(target));
  return { ...data, layers, reviewed: hash };
}

export function saveFile(root, home, request) {
  return locked(home, () => {
    const { variant, layer, revision, text } = request;
    const machine = machineFor(root, home) ?? { variant };
    const stack = stackIndex(root, machine);
    editable(stack.view, layer);
    const { target } = locate(stack, request);
    const current = document(target, fs.readFileSync(target));
    if (current.revision !== revision) throw Error('File changed on disk. Reload before saving.');
    if (request.outside || request.reviewed || current.binary || typeof text !== 'string' || text.includes('\0')) {
      throw Error('Only editable text can be saved');
    }
    // A textarea exposes LF regardless of the file's line endings.
    const eol = current.text.match(/\r\n|\r|\n/)?.[0] ?? '\n';
    const bytes = Buffer.from(text.replace(/\r\n|\r|\n/g, eol));
    if (digest(bytes) !== revision) {
      if (request.path?.toLowerCase() === 'layer.json') {
        resolveStack(root, machine, root, { layer, text: bytes.toString() });
      }
      atomic(target, bytes, revision);
    }
    return document(target, bytes);
  });
}

export function configure(root, home, { variant, key, value, op, previous }) {
  return locked(home, () => {
    const machine = machineFor(root, home);
    const { view } = resolveStack(root, machine ?? { variant });
    const section = op === 'switch' ? 'skills' : 'settings';
    const skill = op === 'switch' && view.skills.find(s => s.name === key);
    const current = op === 'switch' ? skill?.rule : view.settings[key];
    if (!current || typeof key !== 'string' || json(current) !== json(previous)) throw Error('Setting changed. Refresh first.');
    const local = skill && Object.hasOwn(machine?.skills ?? {}, key);
    const file = local ? state(home, 'machine.json') : inside(root, view.owner + '/layer.json');
    const raw = fs.readFileSync(file);
    const data = JSON.parse(raw);
    const entries = data[section] ??= {};
    if (skill ? !['off', 'on', ...skill.versions].includes(value) :
      value === null ? !view.resettable.includes(key) : typeof value !== typeof current.value) {
      throw Error('Invalid setting');
    }
    if (value === null || skill && value === skill.inherited) {
      delete entries[key];
      if (skill && !local && !Object.keys(entries).length) delete data.skills;
    } else data[section] = { ...entries, [key]: value };
    atomic(file, json(data), digest(raw));
  });
}
