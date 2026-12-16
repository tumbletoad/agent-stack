#!/usr/bin/env node
// Installs a stack on this machine: the entry point every agent loads, links to the skills, and plain files.
// Run it from the folder that holds the stack's manifest.json.
// Usage: node ../agent-stack/scripts/sync.mjs [--stack <dir>] [--machine <id>] [--only instructions,files,skills] [--apply] [--migrate]
// Without --apply it only reports. Exit code 2 means something differs or a reference is broken.
// A broken reference stops the install before the first write.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const flag = name => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const apply = args.includes('--apply');
const migrate = args.includes('--migrate');
const only = flag('--only')?.split(',') ?? ['instructions', 'files', 'skills'];

function fail(message) {
  console.error(message);
  process.exit(1);
}

const stack = path.resolve(flag('--stack') ?? '.');
const manifestFile = path.join(stack, 'manifest.json');
if (!fs.existsSync(manifestFile)) fail(`No manifest.json in ${stack}. Run this from your stack or pass --stack <dir>.`);
const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));

const expand = p => path.normalize(p.replace(/^~(?=$|[\\/])/, os.homedir()));
const show = p => p.replace(os.homedir(), '~').replace(/\\/g, '/');
// Paths written into installed files use forward slashes, which every shell and tool here accepts.
const posix = p => p.replace(/\\/g, '/');
const lstat = p => fs.lstatSync(p, { throwIfNoEntry: false });
const pathKey = p => {
  const resolved = path.resolve(p).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
};
// Where a symlink or a Windows junction points, or null for anything else.
function linkedTo(p) {
  if (!lstat(p)?.isSymbolicLink()) return null;
  return pathKey(path.resolve(path.dirname(p), fs.readlinkSync(p).replace(/^\\\\\?\\/, '')));
}

function detectMachine() {
  const ids = Object.keys(manifest.machines);
  const wanted = flag('--machine');
  if (wanted) return ids.includes(wanted) ? wanted : fail(`Unknown machine "${wanted}".`);
  const host = os.hostname().toLowerCase();
  return ids.find(id => manifest.machines[id].hostname?.toLowerCase() === host)
    ?? fail(`Host "${os.hostname()}" is not in manifest.json. Pass --machine <${ids.join('|')}>.`);
}
const machine = detectMachine();
const spec = manifest.machines[machine];

const report = [];
const broken = new Set();
// Writes are collected first and run only when every reference resolves.
const writes = [];

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupRoot = path.join(os.homedir(), '.cache', 'agent-stack', 'backups', stamp);
function backupPath(target) {
  const rel = path.relative(os.homedir(), target);
  const dest = path.join(backupRoot, rel.startsWith('..') ? target.replace(/[:\\/]+/g, '_') : rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
  return dest;
}

// Skills come from the real folders of every layer. A later layer replaces a skill of the same name.
const layers = (manifest.layers ?? ['.']).map(dir => path.resolve(stack, dir, 'skills'));
const skills = new Map();
for (const root of layers) {
  if (!fs.existsSync(root)) fail(`Missing layer ${root}. Clone that stack first.`);
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const dir = path.join(root, entry.name);
    if (entry.isDirectory() && fs.existsSync(path.join(dir, 'SKILL.md'))) skills.set(entry.name, dir);
  }
}
const rules = manifest.skills ?? {};
for (const name of Object.keys(rules)) if (!skills.has(name)) fail('Unknown skill in manifest: ' + name);
const toolsFor = name => ((rules[name]?.machines ?? [machine]).includes(machine)
  ? spec.tools.filter(tool => (rules[name]?.tools ?? spec.tools).includes(tool))
  : []);
const available = name => skills.has(name) && toolsFor(name).length > 0;
const ownedLink = p => layers.some(root => linkedTo(p) === pathKey(path.join(root, path.basename(p))));

// Every tool home on this machine. A tool with several homes keeps its own skills in the first one (`source`).
// In the other homes the skills folder is a link to it.
const homes = [];
for (const tool of spec.tools) {
  const def = manifest.tools[tool];
  let source = null;
  for (const home of spec.homes?.[tool] ?? [def.home]) {
    const root = expand(`${home}/${def.skills}`);
    source ??= root;
    homes.push({ tool, home: expand(home), skills: root, source, instructions: def.instructions });
  }
}
// The folders that list every common skill. The first one is the skills folder the entry point names.
const indexes = [spec.skill_index].flat().map(expand);

function writeIfChanged(kind, dst, content, mode) {
  if (lstat(dst)?.isSymbolicLink()) {
    broken.add(show(dst) + ': unexpected link at managed file');
    return;
  }
  const state = !fs.existsSync(dst) ? 'missing' : content.equals(fs.readFileSync(dst)) ? 'ok' : 'differs';
  report.push({ state, kind, name: show(dst) });
  if (state === 'ok') return;
  writes.push(() => {
    if (state === 'differs') fs.cpSync(dst, backupPath(dst));
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, content);
    if (mode && process.platform !== 'win32') fs.chmodSync(dst, parseInt(mode, 8));
  });
}

// Reports paths and skill names in a guide that lead nowhere on this machine.
function checkGuide(file) {
  const text = fs.readFileSync(file, 'utf8');
  const root = layers.find(dir => !path.relative(dir, file).startsWith('..'));
  const miss = ref => broken.add(show(file) + ': ' + ref);
  for (const [ref] of text.matchAll(/(?<![\w./~:-])(?:\.\.\/)+(?:[\w.-]+\/)*[\w.-]*/g)) {
    const target = path.resolve(path.dirname(file), ref);
    const [name, ...rest] = root ? path.relative(root, target).split(path.sep) : ['..'];
    if (name === '..' ? !fs.existsSync(target) : !available(name) || !fs.existsSync(path.join(skills.get(name), ...rest))) miss(ref);
  }
  const local = root ? /^(?:roles|playbooks|scripts|references)\// : /^[\w.-]+\//;
  for (const [, ref] of text.matchAll(/`([\w.-]+(?:\/[\w.-]+)*\/?)`/g)) {
    if (local.test(ref) && !fs.existsSync(path.resolve(path.dirname(file), ref))) miss(ref);
  }
  for (const [, name] of text.matchAll(/\*\*([a-z0-9]+(?:-[a-z0-9]+)+)\*\*/g)) if (!available(name)) miss('skill ' + name);
}

function checkSkill(name, dir) {
  for (const rel of fs.readdirSync(dir, { recursive: true })) if (rel.endsWith('.md')) checkGuide(path.join(dir, rel));
  const manual = /^disable-model-invocation:\s*true\s*$/m.test(fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8'));
  const policy = path.join(dir, 'agents', 'openai.yaml');
  if (manual && !(fs.existsSync(policy) && /^\s*allow_implicit_invocation:\s*false\s*$/m.test(fs.readFileSync(policy, 'utf8')))) {
    broken.add(name + ': manual-only skill needs its Codex policy');
  }
}

function linkSkillsFolder(h) {
  const state = linkedTo(h.skills) === pathKey(h.source) ? 'ok' : 'missing';
  report.push({ state, kind: h.tool + ' skills link', name: show(h.skills) });
  if (state === 'ok') return;
  if (lstat(h.skills)) {
    broken.add(show(h.skills) + ': reconcile secondary home before linking');
    return;
  }
  writes.push(() => {
    fs.mkdirSync(h.source, { recursive: true });
    fs.mkdirSync(path.dirname(h.skills), { recursive: true });
    fs.symlinkSync(h.source, h.skills, 'junction');
  });
}

// Points dst at source, or retires dst when source is null. Only our own links and, with --migrate, our old copies move.
function linkSkill(dst, source, mayMigrate) {
  const stat = lstat(dst);
  if (!stat && !source) return;
  if (source && linkedTo(dst) === pathKey(source)) {
    report.push({ state: 'ok', kind: 'skill', name: show(dst) });
    return;
  }
  const guide = path.join(dst, 'SKILL.md');
  const managedCopy = mayMigrate && stat?.isDirectory() && lstat(guide)?.isFile()
    && fs.readFileSync(guide, 'utf8').match(/^name:\s*(\S+)\s*$/m)?.[1] === path.basename(dst);
  if (stat && !ownedLink(dst) && !managedCopy) {
    broken.add(show(dst) + ': conflicting skill. Reconcile this path before migrating copies.');
    return;
  }
  report.push({ state: source ? 'link' : 'retire', kind: 'skill', name: show(dst) });
  writes.push(() => {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    const saved = stat && backupPath(dst);
    if (saved) fs.renameSync(dst, saved);
    try {
      if (source) fs.symlinkSync(source, dst, 'junction');
    } catch (error) {
      if (saved) fs.renameSync(saved, dst);
      throw error;
    }
  });
}

function linkSkills() {
  const own = homes.map(h => h.source);
  const targets = new Map();
  for (const name of skills.keys()) {
    const tools = toolsFor(name);
    if (!tools.length) continue;
    targets.set(name, rules[name]?.tools ? homes.filter(h => tools.includes(h.tool)).map(h => h.source) : indexes);
  }
  for (const root of new Set([...indexes, ...own, ...(spec.scan_roots ?? []).map(expand)])) {
    if (fs.existsSync(root) && pathKey(fs.realpathSync(root)) !== pathKey(root)) {
      broken.add(show(root) + ': unexpected redirected skill root');
      continue;
    }
    const mayMigrate = migrate && (own.includes(root) || indexes.includes(root));
    for (const [name, roots] of targets) linkSkill(path.join(root, name), roots.includes(root) ? skills.get(name) : null, mayMigrate);
    // A removed source may leave a dangling link. Retire only links we own.
    for (const name of fs.existsSync(root) ? fs.readdirSync(root) : []) {
      if (!targets.has(name) && ownedLink(path.join(root, name))) linkSkill(path.join(root, name), null, false);
    }
  }
}

// 1. The entry point, generated from one template for every tool home.
if (only.includes('instructions')) {
  const template = fs.readFileSync(path.join(stack, manifest.instructions), 'utf8');
  for (const [, name] of template.matchAll(/\{\{skills\}\}\/([\w-]+)\/SKILL\.md/g)) {
    if (!available(name) || rules[name]?.tools) broken.add('missing entry guide ' + name);
  }
  for (const [, guide] of template.matchAll(/\{\{stack\}\}\/([\w./-]+\.md)/g)) {
    if (fs.existsSync(path.join(stack, guide))) checkGuide(path.join(stack, guide));
    else broken.add('missing entry guide ' + guide);
  }
  for (const h of homes) {
    const vars = { stack: posix(stack), skills: posix(indexes[0]), machine, tool: h.tool };
    const text = template.replace(/\{\{(\w+)\}\}/g, (all, key) => vars[key] ?? fail(`Unknown variable ${all} in ${manifest.instructions}.`));
    const header = h.instructions.endsWith('.mdc') ? '---\nalwaysApply: true\n---\n\n' : '';
    writeIfChanged('instructions', path.join(h.home, h.instructions), Buffer.from(header + text));
  }
}

// 2. Plain files.
for (const f of (only.includes('files') && manifest.files) || []) {
  if (!f.machines.includes(machine) || (f.tool && !spec.tools.includes(f.tool))) continue;
  writeIfChanged('file', expand(f.target), fs.readFileSync(path.join(stack, f.source)), f.mode);
}

// 3. Skills.
if (only.includes('skills')) {
  for (const [name, dir] of skills) if (available(name)) checkSkill(name, dir);
  for (const h of homes) if (h.skills !== h.source) linkSkillsFolder(h);
  linkSkills();
}

console.log(`machine: ${machine}${apply ? ' (apply)' : ' (check only)'}`);
for (const r of report) if (r.state !== 'ok') console.log(`${r.state.padEnd(10)} ${r.kind.padEnd(18)} ${r.name}`);
console.log(`${report.filter(r => r.state === 'ok').length} of ${report.length} items already match.`);
for (const b of broken) console.log(`broken     reference          ${b}`);
if (broken.size) {
  console.log('Nothing was installed. Fix the broken references first.');
  process.exit(2);
}
if (apply) {
  for (const write of writes) write();
  if (writes.length) console.log(`Updated ${writes.length} items. Backups: ${show(backupRoot)}`);
}
process.exit(!apply && writes.length ? 2 : 0);
