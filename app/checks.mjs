import path from 'node:path';
import { inside, read, stat } from './files.mjs';

export function metadata(bytes) {
  const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(bytes?.toString())?.[1] ?? '';
  const match = /^description:[ \t]*(.*)$/m.exec(header);
  let description = match?.[1].trim().replace(/^(['"])(.*)\1$/, '$2') ?? '';
  if (/^[>|][-+]?$/.test(description)) {
    const rest = header.slice(match.index + match[0].length).trimEnd().split(/\r?\n/).slice(1);
    const stop = rest.findIndex(line => /^\S/.test(line));
    description = rest.slice(0, stop < 0 ? rest.length : stop).map(line => line.trim())
      .join(description[0] === '>' ? ' ' : '\n').trim();
  }
  return { description, manual: /^disable-model-invocation:[ \t]*true\s*$/m.test(header) };
}

export function check({ view, rootFor, entry, guides, content, files: versions }, rows) {
  const failures = new Set(view.checks);
  function inspect(body, source, layer, skill) {
    const miss = ref => failures.add(source + ': ' + ref);
    function dependency(name, file = '') {
      const row = rows.get(name);
      if (name !== skill?.name) {
        if (skill && !skill.dependsOn.includes(name)) skill.dependsOn.push(name);
        const user = skill?.name ?? source;
        if (row && !row.usedBy.includes(user)) row.usedBy.push(user);
      }
      if (!row) miss('missing skill ' + name);
      else if (!row.enabled) return;
      else if (file && ![...content.get(name).keys()].some(key => key === file || key.startsWith(file + '/'))) {
        miss('missing ' + name + '/' + file);
      }
    }
    for (const [, name, label] of body.matchAll(/\*\*([a-z0-9]+(?:-[a-z0-9]+)*)\*\*(\s+skill\b)?/g)) {
      if (rows.has(name) || name.includes('-') || label) dependency(name);
    }
    for (const [, ref] of body.matchAll(/\{\{skills\}\}\/([\w./-]+)/g)) {
      const [name, ...tail] = ref.split('/');
      dependency(name, tail.join('/'));
    }
    const refs = new Set();
    for (const [ref] of body.matchAll(/\{\{(?:layer|stack)\}\}\/[\w./-]+/g)) refs.add(ref.replace(/\.$/, ''));
    for (const [, ref] of body.matchAll(/\b(?:run|read|see|open)\s+`([\w-]+\.[\w-]+)`/gi)) refs.add(ref);
    for (const [ref] of body.matchAll(/(?<![\w./~:-])(?:\.\.\/)+(?:[\w.-]+\/)*[\w.-]*/g)) refs.add(ref);
    for (const [, ref] of body.matchAll(/`((?:\{\{(?:layer|stack)\}\}\/)?[\w.-]+(?:\/[\w.-]+)*\/?)`/g)) {
      if (/^(?:\{\{|\.\/|roles\/|playbooks\/|scripts\/|references\/|assets\/)/.test(ref)
        || !skill && ref.includes('/')) refs.add(ref);
    }
    for (const [, ref] of body.matchAll(/\]\(([^)#:\n]+)(?:#[^)]*)?\)/g)) if (!ref.startsWith('/')) refs.add(ref);
    for (const ref of refs) {
      const local = ref.replace(/\/$/, '');
      if (skill && !local.startsWith('{{')) {
        const target = path.posix.join(path.posix.dirname(source), local);
        const [name, ...tail] = target.split('/');
        if (name === '..' || name === '.') miss(ref + ' leaves skills. Use {{layer}}');
        else dependency(name, tail.join('/'));
      } else {
        const global = local.startsWith('{{stack}}/');
        const target = path.posix.normalize(local.replace(/^\{\{(?:stack|layer)\}\}\//, ''));
        if (target.startsWith('../') || target === '..') miss(ref + ' leaves the layer');
        else {
          try {
            const dir = global ? rootFor(target.split('/')[0]) : path.join(rootFor(layer), layer);
            if (!stat(inside(dir, target))) miss(ref);
          } catch { miss(ref); }
        }
      }
    }
  }

  if (entry) inspect(entry.body, entry.layer + '/entry.md', entry.layer);
  for (const layer of guides) inspect(read(path.join(rootFor(layer), layer, 'guide.md')), layer + '/guide.md', layer);
  for (const row of rows.values()) {
    const files = content.get(row.name);
    Object.assign(row, metadata(files.get('SKILL.md')?.bytes));
    if (!row.enabled) continue;
    if (!row.layer) view.errors.push(row.name + ': missing SKILL.md');
    const policy = files.get('agents/openai.yaml')?.bytes.toString() ?? '';
    if (row.manual && !/^\s*allow_implicit_invocation:\s*false\s*$/m.test(policy)) {
      failures.add(row.name + ': manual-only skill needs its Codex policy');
    }
    for (const { path: file, layer } of row.files) {
      if (!layer || !/\.md$/i.test(file)) continue;
      const key = row.name + '/' + file;
      inspect(versions.get(key).find(v => v.layer === layer).bytes.toString(), key, layer, row);
    }
  }
  view.checks = [...failures];
}
