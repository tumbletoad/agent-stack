import { spawnSync } from 'node:child_process';
import { stat } from './files.mjs';

export function git(root, ...args) {
  const result = spawnSync('git', args, {
    cwd: root, encoding: 'utf8', windowsHide: true, timeout: 60000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_ASKPASS: '',
      GIT_SSH_COMMAND: 'ssh -o BatchMode=yes -o ConnectTimeout=10', GIT_MERGE_AUTOEDIT: 'no' },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error('git ' + args[0] + ': ' + (result.stderr || result.stdout).trim());
  return result.stdout.trimEnd();
}

export function counts(root, view) {
  if (!stat(root + '/.git')) return;
  const changed = git(root, 'status', '--porcelain', '-z', '--no-renames', '-uall').split('\0');
  const branch = git(root, 'branch', '--show-current');
  const upstream = branch && git(root, 'for-each-ref', '--format=%(upstream)', 'refs/heads/' + branch);
  const pending = upstream && git(root, 'for-each-ref', '--format=%(objectname)', upstream);
  const files = pending ? git(root, 'log', '--format=%x00%H', '--name-only', '-z', pending + '..HEAD') : '';
  for (const layer of view.layers) {
    layer.uncommitted = changed.filter(line => line.slice(3).startsWith(layer.name + '/')).length;
    layer.unpushed = pending ? files.split(/\0(?=[a-f0-9]{40}\0)/).filter(commit =>
      commit.split('\0').some(file => file.trimStart().startsWith(layer.name + '/'))).length : null;
  }
}
