import fs from 'node:fs';
import path from 'node:path';
import { isUtf8 } from 'node:buffer';
import { atomic, digest, inside, json, parts } from './files.mjs';
import { original } from './git.mjs';
import { outsideFolder, status } from './install.mjs';
import { editable, resolveStack } from './layers.mjs';
import { machineFor } from './machine.mjs';
import { locked, state } from './transaction.mjs';

function document(file, bytes) {
  const binary = bytes.includes(0) || !isUtf8(bytes);
  return { path: file, revision: digest(bytes), size: bytes.length, binary, text: binary ? null : bytes.toString() };
}

function locate(stack, { layer, skill, file }) {
  if (!stack.view.layers.some(l => l.name === layer && l.active)) throw Error('Unknown layer');
  if (skill == null) {
    if (file !== 'guide.md' || !stack.guides.includes(layer)) throw Error('Unknown guide');
    return inside(stack.root, layer + '/guide.md');
  }
  if (parts(skill).length !== 1 || !stack.files.get(skill + '/' + file)?.some(v => v.layer === layer)) {
    throw Error('Unknown skill file');
  }
  return inside(stack.root, layer + '/skills/' + skill + '/' + file);
}

export function readFile(root, home, request) {
  const { skill, layer, file, variant, outside, reviewed } = request;
  if (outside) {
    const item = status(root, home, { variant }).outside.find(s => s.path === outside && s.name === skill);
    if (!item || file !== 'SKILL.md') throw Error('Unknown outside skill');
    const target = path.join(outsideFolder(home, outside), file);
    return document(target, fs.readFileSync(target));
  }
  const stack = resolveStack(root, machineFor(root, home) ?? { variant });
  const target = locate(stack, request);
  if (!reviewed) return document(target, fs.readFileSync(target));
  const hash = stack.all.get(layer).reviewed?.[skill + '/' + file];
  if (!hash) throw Error('No review mark for this file');
  return document(hash, original(root, hash));
}

export function saveFile(root, home, request) {
  return locked(home, () => {
    const { variant, layer, revision, text } = request;
    const stack = resolveStack(root, machineFor(root, home) ?? { variant });
    editable(stack.view, layer);
    const target = locate(stack, request);
    const current = document(target, fs.readFileSync(target));
    if (current.revision !== revision) throw Error('File changed on disk. Reload before saving.');
    if (request.outside || request.reviewed || current.binary || typeof text !== 'string' || text.includes('\0')) {
      throw Error('Only editable text can be saved');
    }
    // A textarea exposes LF regardless of the file's line endings.
    const eol = current.text.match(/\r\n|\r|\n/)?.[0] ?? '\n';
    const bytes = Buffer.from(text.replace(/\r\n|\r|\n/g, eol));
    if (digest(bytes) !== revision) atomic(target, bytes, revision);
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
