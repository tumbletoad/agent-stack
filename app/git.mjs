import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { read, stat } from './files.mjs';

function run(root, args, encoding, input) {
  const result = spawnSync('git', args, {
    cwd: root, encoding, input, maxBuffer: 16 * 1024 * 1024, windowsHide: true, timeout: 60000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_ASKPASS: '',
      GIT_SSH_COMMAND: 'ssh -o BatchMode=yes -o ConnectTimeout=10', GIT_MERGE_AUTOEDIT: 'no' },
  });
  if (result.error) throw result.error;
  if (args[0] === 'check-ignore' && result.status === 1) return '';
  if (result.status !== 0) throw Error('git ' + args[0] + ': ' + String(result.stderr || result.stdout).trim());
  return result.stdout;
}

export function git(root, ...args) {
  return run(root, args, 'utf8').trimEnd();
}

export function ignoredPersonal(root) {
  return !!stat(root + '/.git') && !!git(root, 'check-ignore', '--no-index', 'personal/');
}

export function personalExclude(root) {
  const file = path.resolve(root, git(root, 'rev-parse', '--git-path', 'info/exclude'));
  const rules = stat(file) ? read(file) : '';
  return { file, rules, present: rules.split(/\r?\n/).includes('/personal/') };
}

export function requireUntracked(root) {
  if (git(root, 'ls-files', '--', ':(icase)personal')) {
    throw Error('This repository tracks personal/. Use a checkout without a tracked personal layer.');
  }
}

export function committed(root, path) {
  // Batch mode distinguishes a new file from a failed Git command.
  const result = run(root, ['cat-file', '--batch'], null, 'HEAD:' + path + '\n');
  const end = result.indexOf(10);
  const header = result.toString('utf8', 0, end);
  if (header.endsWith(' missing')) return Buffer.alloc(0);
  if (!header.includes(' blob ')) throw Error('No file at this path in the last commit');
  return result.subarray(end + 1, -1);
}

export function original(root, hash) {
  try {
    return run(root, ['cat-file', 'blob', hash], null);
  } catch {
    throw Error('The last reviewed original is unavailable in this Git checkout.');
  }
}

export function counts(root, view) {
  if (!stat(root + '/.git')) return;
  const changed = git(root, 'status', '--porcelain', '-z', '--no-renames', '-uall').split('\0');
  const branch = git(root, 'branch', '--show-current');
  const upstream = branch && git(root, 'for-each-ref', '--format=%(upstream)', 'refs/heads/' + branch);
  const pending = upstream && git(root, 'for-each-ref', '--format=%(objectname)', upstream);
  const files = pending ? git(root, 'log', '--format=%x00%H', '--name-only', '-z', pending + '..HEAD') : '';
  for (const layer of view.layers) {
    if (layer.local) continue;
    const prefix = layer.name + '/';
    layer.uncommitted = changed.filter(line => line.startsWith(prefix, 3)).map(line => line.slice(3 + prefix.length));
    layer.unpushed = pending ? files.split(/\0(?=[a-f0-9]{40}\0)/).filter(commit =>
      commit.split('\0').some(file => file.trimStart().startsWith(layer.name + '/'))).length : null;
  }
}
