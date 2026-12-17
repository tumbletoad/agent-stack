#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { json } from './files.mjs';
import { apply, change, fileInventory, status } from './install.mjs';
import { setup } from './machine.mjs';
import { restore } from './transaction.mjs';
import { update } from './update.mjs';

const root = path.dirname(import.meta.dirname);
const home = fs.realpathSync(os.homedir());
const [command = 'status', ...args] = process.argv.slice(2);
const list = { type: 'string', multiple: true };
const flag = { type: 'boolean' }, variant = { type: 'string' };
const install = { yes: flag, json: flag, replace: list, append: list, 'replace-all': flag };
const edit = { variant, layer: { type: 'string' } };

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
    if (!view.changes?.length && !view.errors.length) console.log('No install changes.');
  }
  for (const note of view.checks) console.error('Check:', note);
  for (const error of view.errors) console.error('Error:', error);
  if (view.stale) console.error('Preview missing or changed. Check this preview before running --yes again.');
  if (view.installed) console.log(view.backup ? 'Installed. Backup in ' + view.backup : 'Already up to date.');
}

try {
  const options = { status: { json: flag, variant }, setup: { variant, home: list, maintainer: flag },
    apply: install, update: install, restore: {}, import: { ...edit, from: { type: 'string' }, json: flag },
    copy: edit, reviewed: edit, open: { 'no-browser': flag, variant } };
  if (!Object.hasOwn(options, command)) throw Error('Choose a command: ' + Object.keys(options).join(', '));
  const edits = command === 'copy' || command === 'reviewed';
  const { values, positionals } = parseArgs({ args, options: options[command], allowPositionals: edits || command === 'import' });
  if (command === 'import') {
    if (positionals.length) {
      const result = change(root, home, command, positionals.map(name => ({ name, from: values.from })), values);
      console.log(values.json ? json(result) : 'Imported into ' + result.layer + ': ' + result.imported.join(', '));
    } else {
      const { outside } = fileInventory(root, home, values.variant);
      const skills = outside.filter(s => values.from == null || s.from === values.from);
      if (values.json) console.log(json(skills));
      else if (!skills.length) console.log('No outside skills found.');
      else for (const s of skills) console.log(s.name, s.path, s.error ?? s.reason ?? '');
    }
  } else if (edits) {
    if (positionals.length !== 1) throw Error('Expected ' + (command === 'copy' ? '<skill>/<file>' : '<skill>'));
    const result = change(root, home, command, positionals[0], values);
    console.log(command, result);
  } else if (command === 'setup') {
    const homes = values.home?.map(value => {
      const split = value.indexOf('=');
      return split < 0 ? value : { tool: value.slice(0, split), home: value.slice(split + 1) };
    });
    console.log(json(setup(root, home, { variant: values.variant, homes, maintainer: values.maintainer })));
  } else if (command === 'restore') console.log('Restored', restore(home));
  else if (command === 'open') {
    const { open } = await import('./server.mjs');
    await open(root, home, values);
  }
  else {
    const view = { status, apply, update }[command](root, home, values);
    if (values.json) console.log(json(view));
    else show(view);
    if (view.errors.length || view.stale || view.blocked) process.exitCode = 2;
  }
} catch (error) {
  if (args.includes('--json')) console.log(json({ errors: [error.message], checks: [] }));
  else console.error(error.message);
  process.exitCode = 1;
}
