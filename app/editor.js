import { node, note, code, button, select, iconButton, menu, tooltip } from './ui.js';
import { icon, tone } from './visual.js';
import { importDialog } from './imports.js';
import { skillSwitch, switchSkill } from './skills.js';
import { diff, scrollPosition } from './diff.js';
import { tree } from './tree.js';

let last;
const lf = text => text.replace(/\r\n?/g, '\n');
const modified = (view, layer, path) => view.layers.find(l => l.name === layer)?.uncommitted.includes(path);

export async function load({ api }, view, route) {
  const inventory = await api('files');
  if (!route.path && !route.outside) {
    const groups = inventory.layers.toReversed().filter(g => g.files.length);
    const first = groups.find(g => g.editable) ?? groups[0];
    const exists = last?.outside ? inventory.outside.some(s => s.path === last.outside)
      : groups.some(g => g.layer === last?.layer && g.files.includes(last.path));
    if (exists) route = last;
    else if (first) route = { page: 'Editor', layer: first.layer, path: first.files[0] };
    else return { inventory, route, revision: JSON.stringify(inventory) };
  }
  // The editable pane always comes first, even when comparing from a locked layer.
  if (route.compare === view.owner && !inventory.layers.find(g => g.layer === route.layer)?.editable &&
    inventory.layers.some(g => g.layer === view.owner && g.files.includes(route.path))) {
    route = { ...route, layer: view.owner, compare: route.layer };
  }
  const { layer, path } = route;
  const detail = await api('read', route);
  const versions = new Map([[layer, detail]]);
  const alternatives = detail.layers.filter(name => layer !== name);
  if (detail.reviewed) alternatives.push('/reviewed');
  if (modified(view, layer, path)) alternatives.push('/commit');
  if (!detail.binary) await Promise.all(alternatives.map(async name => {
    const request = name === '/reviewed' ? { layer, path, reviewed: true } :
      name === '/commit' ? { layer, path, committed: true } : { layer: name, path };
    try { versions.set(name, await api('read', request)); }
    catch (error) { versions.set(name, { error: error.message }); }
  }));
  return {
    inventory, route, detail, versions,
    get revision() {
      return JSON.stringify([inventory, ...[...versions.keys()].sort().map(name => [name, versions.get(name).revision])]);
    },
  };
}

export function changed(app, file) {
  if (file.detail.revision !== app.file.detail.revision) app.file.showDisk(file.detail);
  else app.warn('Other files changed on disk. Save your edits and reload to see the latest versions.');
}

function links({ view, go, openSkill }, title, names) {
  if (!names?.length) return;
  const items = names.map(name => {
    const layer = view.guides.find(layer => name === layer + '/guide.md');
    if (layer) return button(layer, () => go({ page: 'Editor', layer, path: 'guide.md' }), 'link');
    return view.skills.some(s => s.name === name) ? button(name, () => openSkill(name), 'link') : code(name);
  });
  if (names.length <= 3 && names.join(' ').length <= 50) return node('div', 'references', note(title), items);
  return node('details', '', node('summary', '', title + ' (' + names.length + ')'), node('div', 'references', items));
}

function review(app, row, layer) {
  const changes = row.overrides.filter(o => o.layer === layer);
  return node('div', 'review', icon('warning'), 'Original changed', row.overrides.map(o => {
    const action = !o.reviewed ? 'Compare new original' : !o.original ? 'Original removed' : 'See what changed';
    const sources = row.files.find(f => f.path === o.path).layers;
    const compare = !o.reviewed ? sources[sources.indexOf(o.layer) - 1] : !o.original ? '/reviewed' : '/changes';
    return button(action + (o.layer !== layer || row.overrides.length > 1 ? ' · ' + o.layer + '/' + o.path : ''),
      () => app.go({ page: 'Editor', layer: o.layer, path: 'skills/' + row.name + '/' + o.path, compare }), 'link');
  }), changes.length > 0 && button('Mark as reviewed', async () => {
    if (!app.discard()) return;
    if (changes.length > 1 && !confirm('Mark all ' + changes.length + ' changed originals in ' + row.name + ' as reviewed?')) return;
    await app.api('reviewed', { skill: row.name, layer, overrides: row.overrides });
    await app.refresh({ ...app.route, compare: '' });
  }));
}

function copyTo(app, controls, skill, file, editable) {
  const { layer, outside } = app.route;
  if (outside) {
    const item = app.view.outside.find(s => s.path === outside);
    if (item?.reason || item?.error) controls.append(note(item.reason || item.error));
    else controls.append(button('Import', () => importDialog(app, skill, outside), 'primary'));
    return;
  }
  const { layers } = app.file.detail;
  const groups = app.file.inventory.layers;
  const targets = groups.slice(groups.findIndex(g => g.layer === layer) + 1)
    .filter(g => g.editable && !layers.includes(g.layer)).map(g => g.layer);
  if (!targets.length) return;
  const dest = select('Copy destination', targets, targets.at(-1));
  if (targets.length > 1) controls.append(dest);
  const copy = iconButton('copy', 'Copy to my layer', async () => {
    if (!app.discard()) return;
    await app.api('copy', { skill, layer: dest.value, source: layer, file });
    await app.refresh({ page: 'Editor', layer: dest.value, path: 'skills/' + skill + '/' + (file ?? 'SKILL.md') });
  }, editable ? '' : 'primary');
  if (!editable) copy.append('Copy to my layer');
  controls.append(copy);
}

function pane(text, readonly, label) {
  const input = node('textarea', '');
  input.setAttribute('aria-label', label);
  input.spellcheck = false;
  input.readOnly = readonly;
  input.value = text;
  const title = node('div', 'pane-title'), backdrop = node('div', 'backdrop');
  backdrop.setAttribute('aria-hidden', true);
  const el = node('section', 'pane', title, node('div', 'sheet', backdrop, input));
  // Mirror the browser's soft wraps. Leave unchanged blocks laid out while typing.
  const rows = [];
  function mirror() {
    if (readonly && rows.length) return;
    const lines = input.value.split('\n');
    let start = 0;
    while (start < rows.length && rows[start].textContent === lines[start]) start++;
    if (rows.length > lines.length) {
      for (const row of rows.splice(start, rows.length - lines.length)) row.remove();
    }
    const before = rows[start] ?? null;
    for (let i = start; rows.length < lines.length; i++) {
      const row = node('div', '');
      rows.splice(i, 0, row);
      backdrop.insertBefore(row, before);
    }
    for (let i = start; i < lines.length; i++) {
      if (rows[i].textContent !== lines[i]) rows[i].textContent = lines[i];
    }
  }
  function paint(chunks, reverse) {
    mirror();
    const colors = Array(rows.length).fill('');
    for (const { left, right, added, removed } of chunks) {
      const start = reverse ? right : left, count = reverse ? removed : added;
      if (count) colors.fill(reverse ? 'removed' : 'added', start, start + count);
      else if (start < rows.length) colors[start] = 'gap';
      else colors[start - 1] = 'gap-end';
    }
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].className !== colors[i]) rows[i].className = colors[i];
    }
  }
  function scroll() { backdrop.scrollTop = input.scrollTop; }
  return { el, title, input, paint, scroll, rows };
}

function sync(a, b, chunks, reverse) {
  let expected;
  a.align = () => {
    a.scroll();
    if (b) {
      const { scrollTop, scrollHeight, clientHeight } = a.input;
      if (!scrollTop) return b.move(0);
      if (scrollTop + clientHeight >= scrollHeight) return b.move(b.input.scrollHeight);
      const y = scrollPosition(chunks, a.rows, b.rows, scrollTop + clientHeight / 2, reverse);
      b.move(y - b.input.clientHeight / 2);
    }
  };
  a.input.onscroll = () => {
    if (a.input.scrollTop !== expected) a.align();
    expected = undefined;
  };
  a.move = top => {
    a.input.scrollTop = top;
    expected = a.input.scrollTop;
    a.scroll();
  };
}

function totals({ added, removed }) {
  return added || removed ? node('span', 'totals', node('span', 'plus', '+' + added), ' ',
    node('span', 'minus', '−' + removed)) : note('same');
}

export function editor(app) {
  const { main, view, file, go, api, warn } = app;
  const { route, detail, versions } = file;
  const { path, layer, outside } = route;
  app.route = route;
  const page = node('div', 'editor-page');
  const show = tree(app, page);
  const controls = node('div', 'tools', show);
  const panel = node('div', 'document', controls);
  page.append(panel);
  main.replaceChildren(page);
  if (!detail) return controls.append(note('Choose a file'));
  last = route;
  const [, name, relative] = path?.match(/^skills\/([^/]+)\/(.+)$/) ?? [];
  const row = view.skills.find(s => s.name === name);
  const skill = row?.name ?? route.skill;
  const editable = file.inventory.layers.some(g => g.layer === layer && g.editable);
  const filename = path?.split('/').at(-1) ?? 'SKILL.md';
  const heading = node('strong', '', !editable && icon('lock'), skill && filename === 'SKILL.md' ? skill : filename);
  const info = node('div', 'file-name', node('div', 'file-title', heading, row && skillSwitch(app, row)), note(outside || path));
  info.title = detail.path;
  controls.append(info);
  const tabs = node('div', 'versions');
  const used = row?.enabled && row.files.find(f => f.path === relative)?.layer;
  for (const version of detail.layers.toReversed()) {
    const cls = 'tone-' + tone(view, version);
    if (detail.layers.length === 1) {
      tabs.append(node('span', 'tag ' + cls, version));
      break;
    }
    const tab = button([version, version === used && icon('check')], () => go({ page: 'Editor', path, layer: version }), cls);
    tab.setAttribute('aria-pressed', version === layer);
    if (version === used) tooltip(tab, 'In use');
    else tab.title = 'View ' + version;
    tabs.append(tab);
  }
  if (row?.enabled && detail.layers.length > 1 && layer !== used && row.versions.includes(layer)) {
    const choice = layer === detail.layers.at(-1) ? 'on' : layer;
    const use = button('Use this version', () => switchSkill(app, name, choice), 'use');
    use.title = 'Use ' + layer + ' for ' + name;
    tabs.append(use);
  }
  if (tabs.childElementCount) controls.append(tabs);
  const reload = iconButton('reload', 'Reload from disk', () => go(app.route));
  if (row?.overrides.length) panel.append(review(app, row, layer));
  if (detail.binary) {
    controls.append(reload);
    if (skill) copyTo(app, controls, skill, relative, editable);
    return panel.append(node('div', 'binary', 'Binary file · ' + detail.size + ' bytes'));
  }

  const source = detail.layers[detail.layers.indexOf(layer) - 1];
  const options = [];
  function option(value, title, left, right) {
    const a = versions.get(left), b = versions.get(right);
    if (a?.text == null || b?.text == null) return;
    options.push({ value, title, left, right, count: node('span', 'stat') });
  }
  for (const other of detail.layers) {
    if (other === layer) continue;
    if (!editable && other === view.owner) option(other, other, other, layer);
    else option(other, other, layer, other);
  }
  option('/reviewed', 'Last reviewed original', layer, '/reviewed');
  if (source) option('/changes', 'Changes to original', source, '/reviewed');
  option('/commit', 'Last commit', layer, '/commit');
  let active = options.find(o => o.value === route.compare);
  const changes = active?.value === '/changes';
  const left = pane(changes ? versions.get(source).text : detail.text, !editable || changes, 'File text');
  const input = left.input;
  const area = node('div', 'panes', left.el);
  function choose(value) {
    const next = options.find(o => o.value === value);
    if (changes || value === '/changes' || next?.left === view.owner && !editable) {
      picker.value = active?.value ?? '';
      return go({ ...route, compare: value });
    }
    active = next;
    route.compare = value;
    compare();
  }
  function compareMenu() {
    const items = options.map(o => ({ value: o.value, content: [icon('compare'), node('span', '', o.title), ' ', o.count] }));
    items.unshift({ value: '', content: [icon('compare'), 'Compare'] });
    const picker = menu('Compare with', items, active?.value ?? '', choose);
    picker.hidden = !options.length;
    return picker;
  }
  let picker = compareMenu();
  controls.append(picker);
  controls.append(reload);
  if (skill) copyTo(app, controls, skill, relative, editable);
  const save = button([icon('save'), 'Save'], saveFile, 'primary');
  save.title = 'Save file (Ctrl+S)';
  if (!input.readOnly) controls.append(save);
  panel.append(area);
  const refs = node('div', 'refs', links(app, 'Depends on', row?.dependsOn), links(app, 'Used by', row?.usedBy));
  if (refs.childElementCount) panel.append(refs);
  const failed = [...versions.values()].find(v => v.error);
  if (failed) warn('Comparison unavailable. ' + failed.error);

  let saved = input.value, conflict, right, frame;
  function paint() {
    const text = key => key === layer && !changes ? input.value : versions.get(key).text;
    for (const o of options) {
      if (!o.result || !input.readOnly && o.left === layer) {
        o.result = diff(text(o.left), text(o.right));
        o.count.replaceChildren(totals(o.result));
      }
    }
    const result = conflict && !conflict.binary ? diff(input.value, conflict.text) : active?.result;
    const chunks = result?.chunks ?? [];
    left.paint(chunks, false);
    if (right) {
      right.paint(chunks, true);
      left.title.replaceChildren(icon(input.readOnly ? 'lock' : 'edit'),
        conflict ? 'Your draft' : changes ? 'Current original · ' + source : layer,
        node('span', 'plus', '+' + result.added));
      right.title.replaceChildren(icon('lock'), conflict ? 'On disk' :
        active.right === '/reviewed' ? 'Last reviewed original' : active.right === '/commit' ? 'Last commit' : active.right,
        node('span', 'minus', '−' + result.removed));
    } else left.title.replaceChildren();
    sync(left, right, chunks, false);
    if (right) sync(right, left, chunks, true);
    left.align();
  }
  function compare() {
    picker.options[0].hidden = !active;
    picker.options[0].lastChild.textContent = active ? 'Stop comparing' : 'Compare';
    picker.value = active?.value ?? '';
    right?.el.remove();
    right = null;
    if (active || conflict) {
      right = pane(conflict?.text ?? versions.get(active.right).text, true, 'Comparison text');
      area.append(right.el);
    }
    paint();
  }

  function dirty() {
    app.dirty = !!conflict || input.value !== saved;
    save.disabled = !!conflict || !app.dirty;
    heading.classList.toggle('unsaved', app.dirty);
  }
  async function saveFile() {
    if (!input.isConnected || save.disabled) return;
    const text = input.value;
    let result;
    try {
      result = await api('save', { layer, path, text, revision: detail.revision });
    } catch (error) {
      const disk = await api('read', { layer, path });
      if (disk.revision === detail.revision) throw error;
      return file.showDisk(disk);
    }
    saved = text;
    Object.assign(detail, result);
    dirty();
    warn('');
    const latest = await api('status');
    if (!latest.layers) throw Error(latest.errors.join('\n'));
    app.view = latest;
    app.navigation();
    file.updateTree(latest);
    // Keep the textarea, its undo history and any further typing intact.
    const committed = options.find(o => o.value === '/commit');
    const local = modified(latest, layer, path);
    if (local && !committed) {
      versions.set('/commit', await api('read', { layer, path, committed: true }));
      option('/commit', 'Last commit', layer, '/commit');
    } else if (!local && committed) {
      versions.delete('/commit');
      options.splice(options.indexOf(committed), 1);
      if (active === committed) {
        active = undefined;
        route.compare = '';
      }
    } else return;
    const next = compareMenu();
    picker.replaceWith(next);
    picker = next;
    compare();
  }
  const resume = button('Continue editing', () => {
    saved = lf(conflict.text);
    Object.assign(detail, conflict);
    conflict = null;
    resume.remove();
    picker.disabled = false;
    compare();
    dirty();
    input.focus();
    warn('');
  });
  file.showDisk = disk => {
    conflict = disk;
    picker.disabled = true;
    dirty();
    if (disk.binary) {
      resume.remove();
      return warn('File is now binary. Copy your draft before reloading.');
    }
    warn('File changed on disk. Bring any changes you want to keep into your draft before saving.');
    controls.append(resume);
    compare();
  };
  input.oninput = () => {
    dirty();
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(paint);
  };
  page.onkeydown = event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      if (!input.readOnly) save.click();
    }
  };
  dirty();
  compare();
  const resize = new ResizeObserver(() => {
    if (!input.isConnected) return resize.disconnect();
    left.align();
  });
  resize.observe(input);
}
