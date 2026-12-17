import fs from 'node:fs';
import path from 'node:path';
import { inside, mkdir, parts, stat } from './files.mjs';
import { metadata } from './checks.mjs';
import { editable } from './layers.mjs';
import { signature, snapshot, writeTree } from './transaction.mjs';

const fold = name => name.normalize().toLowerCase();

// Only the installed skill itself can be a link. Never copy a linked subtree.
export function outsideFolder(home, key) {
  const file = inside(home, key, true);
  const dir = stat(file)?.isSymbolicLink() ? path.resolve(path.dirname(file), fs.readlinkSync(file)) : file;
  if (!stat(dir)?.isDirectory()) throw Error('The link must point directly to a skill folder: ' + key);
  if (!stat(inside(dir, 'SKILL.md'))?.isFile()) throw Error('Missing SKILL.md in ' + key);
  return dir;
}

// Inspect exactly what will enter the layer. Git data stays in the original.
// Empty folders do not contribute files to a stack or a Git tree.
function tree(dir) {
  const children = new Map(), seen = new Set();
  for (const name of fs.readdirSync(dir)) {
    if (fold(name) === '.git') continue;
    parts(name);
    if (seen.has(fold(name))) throw Error('Names differ only in case: ' + name);
    seen.add(fold(name));
    const file = path.join(dir, name);
    const info = stat(file);
    if (!info?.isFile() && !info?.isDirectory()) throw Error('Unexpected link or special file: ' + name);
    const item = info.isDirectory() ? tree(file) : snapshot(file);
    if (!item || item.link) throw Error('File changed during import: ' + name);
    if (item.bytes || item.children.size) children.set(name, item);
  }
  return { children };
}

export function outside(home, view, last) {
  const roots = new Map([['.agents/skills', '.agents']]);
  for (const p of view.homes) if (!p.shared) roots.set(p.skills, p.home);
  const known = new Set(view.skills.map(s => fold(s.name)));
  const skills = [];
  for (const [folder, from] of roots) {
    const dir = inside(home, folder, true);
    if (!stat(dir)?.isDirectory()) continue;
    for (const child of fs.readdirSync(dir, { withFileTypes: true })) {
      const name = child.name, key = folder + '/' + name;
      if (name.startsWith('.') || !child.isDirectory() && !child.isSymbolicLink()) continue;
      if (Object.hasOwn(last, key)) {
        if (from === '.agents') continue;
        if (child.isSymbolicLink() && signature(snapshot(path.join(dir, name))) === last[key].hash) continue;
      }
      const skill = { name, path: key, from, link: child.isSymbolicLink(), description: '' };
      try {
        if (!skill.link && !known.has(fold(name)) && !stat(path.join(dir, name, 'SKILL.md'))) continue;
        const item = tree(outsideFolder(home, key));
        const header = item.children.get('SKILL.md')?.bytes;
        if (!header) throw Error('Missing SKILL.md');
        Object.assign(skill, metadata(header), { hash: signature(item, true) });
      } catch (error) { skill.error = error.message; }
      if (known.has(fold(name))) skill.reason = 'Already in the stack';
      skills.push(skill);
    }
  }
  return skills;
}

export function importSkills(root, home, view, skills, layer = view.owner) {
  editable(view, layer);
  if (!Array.isArray(skills) || !skills.length) throw Error('Choose skills to import.');
  const seen = new Set();
  const selected = skills.map(({ name, from, hash }) => {
    if (parts(name).length !== 1 || seen.has(fold(name))) throw Error('Invalid or repeated skill name: ' + name);
    seen.add(fold(name));
    const matches = view.outside.filter(s => s.name === name && (from == null || s.from === from));
    const source = matches[0];
    if (!source) throw Error('No outside skill found: ' + name + (from ? ' in ' + from : ''));
    if (source.reason) throw Error(source.reason + ': ' + name);
    if (matches.some(s => s.hash !== source.hash)) {
      throw Error('Choose a version of ' + name + ' with --from ' + matches.map(s => s.from).join(' or --from '));
    }
    if (source.error) throw Error(name + ': ' + source.error);
    if (hash != null && source.hash !== hash) throw Error(name + ' changed. Refresh and choose again.');
    const dest = inside(root, layer + '/skills/' + name);
    if (stat(dest)) throw Error('Already exists: ' + dest);
    return { source, dest };
  });
  const temp = fs.mkdtempSync(path.join(root, layer, '.import-'));
  const published = [];
  try {
    for (const { source } of selected) {
      const item = tree(outsideFolder(home, source.path));
      if (signature(item, true) !== source.hash) throw Error(source.name + ' changed during import.');
      writeTree(path.join(temp, source.name), item);
    }
    mkdir(path.dirname(selected[0].dest));
    for (const { source, dest } of selected) {
      fs.renameSync(path.join(temp, source.name), dest);
      published.push(dest);
    }
  } catch (error) {
    for (const dest of published) fs.renameSync(dest, path.join(temp, path.basename(dest)));
    throw error;
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  return { layer, imported: selected.map(s => s.source.name) };
}
