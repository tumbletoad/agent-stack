import fs from 'node:fs';
import path from 'node:path';
import { digest, json, stat } from './files.mjs';
import { git, ignoredPersonal, personalExclude, requireUntracked } from './git.mjs';
import { approve, plan } from './install.mjs';
import { resolveStack } from './layers.mjs';
import { machineFor } from './machine.mjs';
import { locked, state } from './transaction.mjs';

const head = root => git(root, 'rev-parse', 'HEAD');

function identity(root) {
  try {
    for (const who of ['AUTHOR', 'COMMITTER']) git(root, '-c', 'user.useConfigOnly=true', 'var', 'GIT_' + who + '_IDENT');
  } catch {
    return ['-c', 'user.name=Agent Stack', '-c', 'user.email=stack@example.invalid'];
  }
  return [];
}

function checkout(root) {
  if (!stat(path.join(root, '.git'))) throw Error('Run update in a Git checkout');
  const branch = git(root, 'branch', '--show-current');
  if (!branch) throw Error('Switch to a branch before updating');
  const dir = git(root, 'rev-parse', '--absolute-git-dir');
  for (const name of ['MERGE_HEAD', 'rebase-merge', 'rebase-apply', 'CHERRY_PICK_HEAD', 'REVERT_HEAD']) {
    if (stat(path.join(dir, name))) throw Error('Finish the current Git operation first');
  }
  return { branch, before: head(root), index: path.join(dir, 'index') };
}

// A private index preserves both versions of a partly staged file. Even
// write-tree may refresh the index, so use the copy from the first read.
function trees(root, copy, maintainer) {
  const old = process.env.GIT_INDEX_FILE;
  process.env.GIT_INDEX_FILE = copy;
  try {
    if (maintainer) requireUntracked(root);
    if ((maintainer || personalExclude(root).present) && !ignoredPersonal(root)) {
      throw Error('Git no longer ignores personal/. Check the rules in .gitignore.');
    }
    const staged = git(root, 'write-tree');
    git(root, 'add', '-A');
    return [staged, git(root, 'write-tree')];
  } finally {
    if (old === undefined) delete process.env.GIT_INDEX_FILE;
    else process.env.GIT_INDEX_FILE = old;
  }
}

function checkpoint(root, before, [staged, work]) {
  const base = git(root, 'rev-parse', before + '^{tree}');
  if (base === staged && staged === work) return before;
  const author = identity(root);
  const save = (tree, parent, message) => git(root, ...author, 'commit-tree', tree, '-p', parent, '-m', message);
  const first = base === staged ? before : save(staged, before, 'Save staged stack changes');
  return work === staged ? first : save(work, first, 'Save local stack changes before updating');
}

// Hold Git's index lock across the final comparison and publication. A
// concurrent git add must never be overwritten by our earlier snapshot.
function publish(root, { branch, before, index, maintainer }, local, saved) {
  const lock = index + '.lock';
  fs.copyFileSync(index, lock, fs.constants.COPYFILE_EXCL);
  try {
    const now = checkout(root);
    if (now.before !== before || now.branch !== branch || json(trees(root, lock, maintainer)) !== json(local)) {
      throw Error('Checkout changed. Preview update again.');
    }
    if (saved !== before) git(root, 'update-ref', 'HEAD', saved, before);
    fs.renameSync(lock, index);
  } catch (error) {
    fs.rmSync(lock, { force: true });
    throw error;
  }
}

function fetch(root, dir, checking, source, address, ref) {
  // Resolve relative URLs from the checkout, but isolate FETCH_HEAD and
  // leave remote-tracking branches alone during a check.
  try {
    git(root, '--git-dir=' + dir, '--work-tree=' + root, 'fetch', ...(checking ? ['--refmap='] : []),
      '--no-tags', '--no-recurse-submodules', '--', address, ref);
  } catch (error) {
    const name = source === 'own' ? 'your remote stack' : 'the underlying stack';
    throw Error('Git could not fetch updates from ' + name + '.\n' + error.message);
  }
  const sha = git(root, '--git-dir=' + dir, 'rev-parse', 'FETCH_HEAD^{commit}');
  const range = 'HEAD..' + sha;
  const commits = git(root, 'log', '--format=%h %s', range).split('\n').filter(Boolean);
  const names = git(root, 'log', '--format=', '--name-only', '-z', range).split('\0');
  const skills = [...new Set(names.map(s => /^[^/]+\/skills\/([^/]+)\//.exec(s.trim())?.[1]).filter(Boolean))];
  const name = path.basename(address.split(/[?#]/)[0], '.git');
  return { source, name, sha, commits, skills };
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
  git(dir, ...author, 'commit', '-m', source === 'own' ? "Merge changes from the stack's own remote" : 'Update the underlying stack');
}

export function update(root, home, options = {}) {
  function run() {
    const machine = machineFor(root, home);
    if (!machine) throw Error('Run setup in this checkout first');
    const start = checkout(root);
    const { branch, before, index } = start;
    const temp = fs.mkdtempSync(state(home, 'merge-'));
    const source = path.join(temp, 'stack');
    try {
      const current = plan(root, home);
      const copy = path.join(temp, 'index');
      fs.copyFileSync(index, copy);
      const maintainer = current.view.layers.some(layer => layer.local);
      const local = trees(root, copy, maintainer);
      const saved = checkpoint(root, before, local);
      git(root, 'worktree', 'add', '--detach', source, saved);
      const dir = git(source, 'rev-parse', '--absolute-git-dir');
      const incoming = [];
      function integrate(...args) {
        const item = fetch(root, dir, !options.yes, ...args);
        incoming.push(item);
        if (!item.commits.length) return;
        if (maintainer && git(source, 'log', '-1', '--full-history', '--format=%H', 'HEAD..' + item.sha, '--', ':(icase)personal')) {
          throw Error('The incoming changes track personal/. Update stopped to protect your personal layer.');
        }
        merge(source, item);
        if (maintainer && !ignoredPersonal(source)) throw Error('The update would stop Git from ignoring personal/.');
      }
      const tracking = git(root, 'for-each-ref', '--format=%(upstream:remotename) %(upstream:remoteref)', 'refs/heads/' + branch);
      if (tracking) integrate('own', ...tracking.split(' '));
      else if (git(root, 'remote').split('\n').includes('origin')) integrate('own', 'origin', 'refs/heads/' + branch);
      // The personal remote may itself change the address of the layer below.
      const { view } = resolveStack(source, machine, root);
      const from = view.layers.find(layer => layer.active && layer.editable && layer.from)?.from;
      if (from) integrate('from', from, 'HEAD');
      const result = plan(root, home, source);
      result.view.localApproval = current.approval;
      for (const change of result.view.changes) {
        change.updated = current.targets[change.path]?.hash !== result.targets[change.path]?.hash;
      }
      result.view.incoming = incoming;
      const tree = git(source, 'rev-parse', 'HEAD^{tree}');
      result.approval = digest(json([before, branch, local, incoming, tree, current.approval, result.approval]));
      return approve(home, 'update', result, options, () => {
        publish(root, { ...start, maintainer }, local, saved);
        if (head(source) !== saved) git(root, 'merge', '--ff-only', '--no-overwrite-ignore', head(source));
      });
    } finally {
      if (stat(path.join(source, '.git'))) git(root, 'worktree', 'remove', '--force', source);
      fs.rmSync(path.join(temp, 'index'), { force: true });
      fs.rmdirSync(temp);
    }
  }
  // Checking must not hold the install lock or recover an interrupted install.
  return options.yes ? locked(home, run) : run();
}
