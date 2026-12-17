import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { atomic, blob, digest, inside, json, mkdir, read, stat } from './files.mjs';

export const state = (home, name) => inside(home, '.agent-stack/' + name);
export const load = (home, name) => {
  const file = state(home, name);
  return stat(file) ? JSON.parse(read(file)) : null;
};

// Publish a nonempty directory in one rename. Only the owner (or a later
// process that found that exact PID dead) can empty it.
export function locked(home, action) {
  const lock = state(home, 'lock');
  const claim = state(home, randomUUID());
  mkdir(claim);
  fs.writeFileSync(path.join(claim, String(process.pid)), '');
  try {
    try {
      fs.renameSync(claim, lock);
    } catch (error) {
      if (!stat(lock)) throw error;
      const [pid] = fs.readdirSync(lock);
      try {
        process.kill(Number(pid), 0);
        throw Error('Another stack command is running');
      } catch (busy) {
        if (busy.code !== 'ESRCH') throw busy;
      }
      fs.unlinkSync(path.join(lock, pid));
      fs.rmdirSync(lock);
      fs.renameSync(claim, lock);
    }
  } catch (error) {
    fs.rmSync(claim, { recursive: true });
    throw error;
  }
  try {
    const interrupted = load(home, 'pending.json');
    if (interrupted) {
      rollback(home, interrupted);
      throw Error('Recovered the interrupted install. Preview again.');
    }
    return action();
  } finally {
    fs.unlinkSync(path.join(lock, String(process.pid)));
    fs.rmdirSync(lock);
  }
}

// A file, link or directory has the same representation in memory and on disk.
// Links are leaves, including junctions and links buried in a foreign skill.
export function snapshot(file) {
  const info = stat(file);
  if (!info) return null;
  if (info.isSymbolicLink()) return { link: fs.readlinkSync(file).replace(/^\\\\\?\\/, '') };
  if (info.isFile()) return { bytes: fs.readFileSync(file), mode: info.mode & 0o777 };
  if (!info.isDirectory()) throw Error('Unsupported file: ' + file);
  const children = new Map();
  for (const name of fs.readdirSync(file)) children.set(name, snapshot(path.join(file, name)));
  return { children };
}

// Ignore checkout line endings when comparing Markdown. The journal always
// uses exact bytes so an external edit cannot slip through recovery.
export function signature(item, compare = false, name = '') {
  if (!item) return null;
  if (item.link != null) return 'link:' + item.link;
  if (item.bytes) {
    const hash = compare && /\.md$/i.test(name) ? blob(item.bytes) : digest(item.bytes);
    return hash + ':' + (process.platform === 'win32' ? 0 : item.mode & 0o111);
  }
  return digest(json([...item.children.keys()].sort().map(key => [key, signature(item.children.get(key), compare, key)])));
}

export function writeTree(file, item) {
  if (item.link != null) fs.symlinkSync(item.link, file, 'junction');
  else if (item.bytes) fs.writeFileSync(file, item.bytes, { mode: item.mode, flag: 'wx' });
  else {
    mkdir(file);
    for (const [name, child] of item.children) writeTree(path.join(file, name), child);
  }
}

function backup(home, id) {
  if (!/^[\da-f-]{36}$/.test(id)) throw Error('Invalid backup ID');
  return state(home, 'backups/' + id);
}

// Move each item at most twice. Its location tells recovery which renames
// completed even if the process died between a rename and the next line.
function rollback(home, id) {
  const dir = backup(home, id);
  const { changes, created } = JSON.parse(read(inside(dir, 'journal.json')));
  for (const [i, change] of [...changes.entries()].reverse()) {
    const target = inside(home, change.path, true);
    const old = path.join(dir, 'old-' + i);
    const staged = path.join(dir, 'new-' + i);
    if (change.after && !stat(staged)) {
      if (signature(snapshot(target)) !== change.after) throw Error('Changed during recovery: ' + target);
      fs.renameSync(target, staged);
    }
    if (stat(old)) {
      if (stat(target)) throw Error('Occupied during recovery: ' + target);
      fs.renameSync(old, target);
    }
  }
  for (const name of created.reverse()) {
    try { fs.rmdirSync(inside(home, name)); }
    catch (error) { if (!['ENOENT', 'ENOTEMPTY'].includes(error.code)) throw error; }
  }
  fs.unlinkSync(state(home, 'pending.json'));
}

export function restore(home, expected) {
  return locked(home, () => {
    const id = load(home, 'installed.json')?.id;
    if (!id) throw Error('No install to restore');
    if (expected && id !== expected) throw Error('The last install changed. Refresh first.');
    const dir = backup(home, id);
    const { changes } = JSON.parse(read(inside(dir, 'journal.json')));
    for (const [i, change] of changes.entries()) {
      if (signature(snapshot(inside(home, change.path, true))) !== change.after ||
        signature(snapshot(path.join(dir, 'old-' + i))) !== change.before) {
        throw Error('Changed since install: ' + change.path);
      }
    }
    atomic(state(home, 'pending.json'), json(id));
    rollback(home, id);
    return id;
  });
}

// Call under locked(). Stage everything including the ownership record before
// publishing the journal. Nothing in a provider home is recursively removed.
export function install(home, changes, targets, adopt = false) {
  if (!changes.length && !adopt) return;
  const id = randomUUID();
  const dir = backup(home, id);
  mkdir(dir);
  const manifest = '.agent-stack/installed.json';
  const installed = {};
  for (const [name, { item, hash, block }] of Object.entries(targets)) {
    const copy = inside(dir, 'copy/' + name);
    mkdir(path.dirname(copy));
    writeTree(copy, item);
    installed[name] = { hash, block };
  }
  const record = { bytes: Buffer.from(json({ id, time: Date.now(), targets: installed })), mode: 0o600 };
  const writes = [...changes, { path: manifest, before: signature(snapshot(state(home, 'installed.json'))), item: record }];
  const created = new Set();
  const journal = writes.map(({ path: name, before, item }, i) => {
    inside(home, name, true);
    const parents = name.split('/');
    for (let n = 1; n < parents.length; ++n) {
      const parent = parents.slice(0, n).join('/');
      if (!stat(path.join(home, parent))) created.add(parent);
    }
    if (item) writeTree(path.join(dir, 'new-' + i), item);
    return { path: name, before, after: signature(item) };
  });
  atomic(path.join(dir, 'journal.json'), json({ changes: journal, created: [...created] }));
  atomic(state(home, 'pending.json'), json(id));
  try {
    for (const [i, change] of journal.entries()) {
      const target = inside(home, change.path, true);
      mkdir(path.dirname(target));
      if (signature(snapshot(target)) !== change.before) throw Error('Target changed: ' + target);
      if (change.before) fs.renameSync(target, path.join(dir, 'old-' + i));
      if (change.after) fs.renameSync(path.join(dir, 'new-' + i), target);
    }
    fs.unlinkSync(state(home, 'pending.json'));
    return dir;
  } catch (error) {
    rollback(home, id);
    throw error;
  }
}
