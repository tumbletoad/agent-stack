import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

export const stat = file => fs.lstatSync(file, { throwIfNoEntry: false });
export const slash = file => file.replaceAll('\\', '/');
export const read = file => fs.readFileSync(file, 'utf8');
export const json = data => JSON.stringify(data, null, 2) + '\n';
export const digest = data => createHash('sha256').update(data).digest('hex');
export const mkdir = dir => fs.mkdirSync(dir, { recursive: true, mode: 0o700 });

export function atomic(file, data, expected) {
  const temp = file + '.' + randomUUID();
  try {
    fs.writeFileSync(temp, data, { flag: 'wx', mode: 0o600 });
    if (expected) {
      fs.chmodSync(temp, stat(file).mode & 0o777);
      if (!stat(file).isFile() || digest(fs.readFileSync(file)) !== expected) throw Error('File changed on disk. Reload before saving.');
    }
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

// A relative name in the stack or our journal. Reject aliases on every platform.
export function parts(name) {
  if (typeof name !== 'string' || name.split('/').some(s =>
    !s || /[\\:*?"<>|\x00-\x1f]|[ .]$/.test(s) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s))) {
    throw Error('Invalid path: ' + name);
  }
  return name.split('/');
}

// Never walk through links, even a dangling junction. A target may itself be a link.
export function inside(root, name, allowLeaf = false) {
  let file = root;
  const segments = parts(name);
  for (const [i, part] of segments.entries()) {
    file = path.join(file, part);
    if (allowLeaf && i === segments.length - 1) break;
    const info = stat(file);
    if (info?.isSymbolicLink()) throw Error('Unexpected link: ' + file);
    if (info && i < segments.length - 1 && !info.isDirectory()) throw Error('Expected folder: ' + file);
  }
  return file;
}

export function blob(bytes) {
  // Git's text=auto with LF. Binary files keep their original bytes.
  if (!bytes.subarray(0, 8000).includes(0)) bytes = Buffer.from(bytes.toString('latin1').replaceAll('\r\n', '\n'), 'latin1');
  return createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
}
