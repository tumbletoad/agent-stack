import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { json, mkdir, read, stat } from './files.mjs';

export const repo = path.dirname(import.meta.dirname);
export function fixture(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stack café ')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 }));
  const root = path.join(home, 'my stack');
  const at = file => path.resolve(root, file);
  const put = (file, data) => {
    mkdir(path.dirname(at(file)));
    fs.writeFileSync(at(file), data);
  };
  const layer = (name, data) => put(name + '/layer.json', json(data));
  const skill = (name, body, layer = 'base', header = '') => put(layer + '/skills/' + name + '/SKILL.md',
    '---\nname: ' + name + '\ndescription: "Read this"\n' + header + '---\n' + body);
  const env = { ...process.env, HOME: home, USERPROFILE: home, GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: path.join(home, '.gitconfig'), GIT_TERMINAL_PROMPT: '0' };
  const run = (cwd, program, args, code = 0) => {
    const r = spawnSync(program, args, { cwd, env, encoding: 'utf8' });
    assert.equal(r.status, code, args.join(' ') + '\n' + (r.error ?? '') + r.stderr + r.stdout);
    return r.stdout.trimEnd();
  };
  const git = (...args) => run(root, 'git', args);
  const cli = (code, ...args) => run(root, process.execPath, [path.join(root, 'app/stack.mjs'), ...args], code);
  const commit = message => {
    git('add', '-A');
    git('commit', '-qm', message);
    return git('rev-parse', 'HEAD');
  };
  layer('base', {});
  return { home, root, at, put, layer, skill, env, run, git, cli, commit,
    get: file => read(at(file)), has: file => !!stat(at(file)) };
}
