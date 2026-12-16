#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { json } from './files.mjs';
import { apply, status } from './install.mjs';
import { edit, resolveStack } from './layers.mjs';
import { machineFor, setup } from './machine.mjs';
import { locked, restore } from './transaction.mjs';
import { update } from './update.mjs';

const root = path.dirname(import.meta.dirname);
const home = fs.realpathSync(os.homedir());
const [command = 'status', ...args] = process.argv.slice(2);
const list = { type: 'string', multiple: true };
const install = { yes: { type: 'boolean' }, replace: list, append: list };

function show(view) {
  if (command === 'status' && view.layers) {
    console.log(view.registered ? 'Registered' : 'Developer checkout', root);
    for (const l of view.layers) console.log('Layer', l.name, l.active ? l.editable ? 'editable' : 'read-only' : 'inactive');
    for (const [k, s] of Object.entries(view.settings)) console.log('Setting', k, '=', s.value, '(' + s.layer + ')');
    for (const p of view.homes) console.log('Home', p.home, p.registered ? 'registered' : 'found');
    for (const s of view.skills) console.log('Skill', s.name, s.layer, s.enabled ? s.state : 'off');
    for (const s of view.outside) console.log('Outside', s.path);
  }
  for (const item of view.incoming ?? []) {
    console.log(item.source, item.sha, ...item.skills);
    for (const commit of item.commits) console.log(' ', commit);
  }
  for (const s of view.skills ?? []) for (const o of s.overrides) console.log('Review', o.layer, s.name + '/' + o.path);
  if (!view.installed) {
    for (const c of view.changes ?? []) console.log(c.action, c.path);
    for (const c of view.conflicts ?? []) console.log(c.reason, '--replace', c.path, c.canAppend ? 'or --append ' + c.path : '');
    if (view.blocked) console.error('Nothing installed. Choose an action for each conflict.');
    if (!view.changes?.length && !view.checks.length) console.log('No install changes.');
  }
  for (const error of view.checks) console.error('Check failed:', error);
  if (view.stale) console.error('Preview missing or changed. Check this preview before running --yes again.');
  if (view.installed) console.log(view.backup ? 'Installed. Backup in ' + view.backup : 'Already up to date.');
}

try {
  const options = { status: { json: { type: 'boolean' } }, setup: { variant: { type: 'string' }, home: list },
    apply: install, update: install, restore: {}, copy: {}, reviewed: {}, open: {} };
  if (!Object.hasOwn(options, command)) throw Error('Choose a command: ' + Object.keys(options).join(', '));
  const edits = command === 'copy' || command === 'reviewed';
  const { values, positionals } = parseArgs({ args, options: options[command], allowPositionals: edits });
  if (edits) {
    if (positionals.length !== 1) throw Error('Expected ' + (command === 'copy' ? '<skill>/<file>' : '<skill>'));
    const result = locked(home, () => edit(resolveStack(root, machineFor(root, home)), command, positionals[0]));
    console.log(command, result);
  } else if (command === 'setup') {
    console.log(json(setup(root, home, { variant: values.variant, homes: values.home })));
  } else if (command === 'restore') console.log('Restored', restore(home));
  else if (command === 'open') console.log('The page comes next.');
  else {
    const view = { status, apply, update }[command](root, home, values);
    if (values.json) console.log(json(view));
    else show(view);
    if (view.checks.length || view.stale || view.blocked) process.exitCode = 2;
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
