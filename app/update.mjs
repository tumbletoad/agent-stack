import fs from 'node:fs';
import path from 'node:path';
import { digest, json, stat } from './files.mjs';
import { git } from './git.mjs';
import { approve, plan } from './install.mjs';
import { resolveStack } from './layers.mjs';
import { machineFor } from './machine.mjs';
import { locked, state } from './transaction.mjs';

const dirty = root => git(root, 'status', '--porcelain', '-uall');
const head = root => git(root, 'rev-parse', 'HEAD');

function identity(root) {
  try {
    for (const who of ['AUTHOR', 'COMMITTER']) git(root, '-c', 'user.useConfigOnly=true', 'var', 'GIT_' + who + '_IDENT');
  } catch {
    return ['-c', 'user.name=Agent Stack', '-c', 'user.email=stack@example.invalid'];
  }
  return [];
}

function checkpoint(root) {
  if (!stat(path.join(root, '.git'))) throw Error('Run update in a Git checkout');
  const branch = git(root, 'branch', '--show-current');
  if (!branch) throw Error('Switch to a branch before updating');
  const dir = git(root, 'rev-parse', '--absolute-git-dir');
  for (const name of ['MERGE_HEAD', 'rebase-merge', 'rebase-apply', 'CHERRY_PICK_HEAD', 'REVERT_HEAD']) {
    if (stat(path.join(dir, name))) throw Error('Finish the current Git operation first');
  }
  if (dirty(root)) {
    const author = identity(root);
    // A staged file can contain edits no longer present in the working tree.
    if (git(root, 'diff', '--cached', '--name-only')) git(root, ...author, 'commit', '-m', 'Save staged stack changes');
    if (dirty(root)) {
      git(root, 'add', '-A');
      git(root, ...author, 'commit', '-m', 'Save local stack changes before updating');
    }
  }
  return branch;
}

function fetch(root, source, address, ref) {
  git(root, 'fetch', '--no-tags', '--no-recurse-submodules', '--', address, ref);
  const sha = git(root, 'rev-parse', 'FETCH_HEAD^{commit}');
  const range = 'HEAD..' + sha;
  const commits = git(root, 'log', '--format=%h %s', range).split('\n').filter(Boolean);
  const names = git(root, 'log', '--format=', '--name-only', '-z', range).split('\0');
  const skills = [...new Set(names.map(s => /^[^/]+\/skills\/([^/]+)\//.exec(s.trim())?.[1]).filter(Boolean))];
  return { source, sha, commits, skills };
}

// Merge away from the working checkout. Only a fully resolved commit can reach it.
function merge(dir, { source, sha }) {
  if (!git(dir, 'rev-list', '-1', 'HEAD..' + sha)) return;
  if (source === 'own' && !git(dir, 'rev-list', '-1', sha + '..HEAD')) {
    git(dir, 'merge', '--ff-only', sha);
    return;
  }
  const author = identity(dir);
  const docs = ['README.md', 'AGENTS.md'];
  let conflicts = [];
  try {
    git(dir, ...author, 'merge', '--no-ff', '--no-commit', sha);
  } catch (error) {
    conflicts = git(dir, 'diff', '--name-only', '--diff-filter=U').split('\n');
    if (!conflicts.every(name => docs.includes(name))) throw error;
  }
  const ours = source === 'from' ? docs : conflicts;
  for (const name of ours) {
    if (git(dir, 'ls-files', '--', name) || git(dir, 'ls-tree', '--name-only', 'HEAD', '--', name)) {
      git(dir, 'restore', '--source=HEAD', '--staged', '--worktree', '--', name);
    }
  }
  git(dir, ...author, 'commit', '-m', source === 'own' ? 'Merge personal stack changes' : 'Update the underlying stack');
}

export function update(root, home, options = {}) {
  return locked(home, () => {
    const machine = machineFor(root, home);
    if (!machine) throw Error('Run setup in this checkout first');
    const branch = checkpoint(root);
    const before = head(root);
    const incoming = [];
    let temp, source = root;
    function integrate(...args) {
      const item = fetch(root, ...args);
      incoming.push(item);
      if (!item.commits.length) return;
      if (!temp) {
        temp = fs.mkdtempSync(state(home, 'merge-'));
        source = path.join(temp, 'stack');
        git(root, 'worktree', 'add', '--detach', source, before);
      }
      merge(source, item);
    }
    try {
      const tracking = git(root, 'for-each-ref', '--format=%(upstream:remotename) %(upstream:remoteref)', 'refs/heads/' + branch);
      if (tracking) integrate('own', ...tracking.split(' '));
      else if (git(root, 'remote').split('\n').includes('origin')) integrate('own', 'origin', 'refs/heads/' + branch);
      // The personal remote may itself change the address of the layer below.
      const { view } = resolveStack(source, machine, root);
      const from = view.layers.find(layer => layer.active && layer.editable && layer.from)?.from;
      if (from) integrate('from', from, 'HEAD');
      const result = plan(root, home, source);
      result.view.incoming = incoming;
      const tree = git(source, 'rev-parse', 'HEAD^{tree}');
      result.approval = digest(json([before, branch, incoming, tree, result.approval]));
      return approve(home, 'update', result, options, () => {
        if (head(root) !== before || dirty(root) || git(root, 'branch', '--show-current') !== branch) {
          throw Error('Checkout changed. Preview update again.');
        }
        if (temp) git(root, 'merge', '--ff-only', '--no-overwrite-ignore', head(source));
      });
    } finally {
      if (temp) {
        if (stat(path.join(source, '.git'))) git(root, 'worktree', 'remove', '--force', source);
        fs.rmdirSync(temp);
      }
    }
  });
}
