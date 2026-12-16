const $ = selector => document.querySelector(selector);
const main = $('main'), footer = $('footer'), message = $('#message');
const token = location.hash.slice(1);
const tabs = ['Skills', 'Settings', 'Stack', 'Update', 'Install'];
let view, variant, preview, route = { page: 'Skills' }, dirty = false;
const countOf = (n, noun) => n + ' ' + noun + (n === 1 ? '' : 's');
let queue = Promise.resolve(), activity = 0, edited = false;
main.addEventListener('input', () => { edited = true; });
for (const event of ['pointerdown', 'keydown']) window.addEventListener(event, () => { activity++; });
let query = '', filter = '', sort = 'Skill', direction = 1, scroll = 0;
const node = (tag, cls, ...children) => {
  const el = document.createElement(tag);
  el.className = cls;
  el.append(...children.flat().filter(c => c != null && c !== false));
  return el;
};
const bar = (...items) => node('div', 'bar', ...items);
const note = text => node('span', 'muted', text);
const label = (name, control) => node('label', '', name, control);
const code = text => node('code', '', text);
const button = (text, action, cls = '') => {
  const el = node('button', cls, text);
  el.onclick = () => run(action);
  return el;
};
function select(title, options, value, change) {
  const el = node('select', '');
  el.setAttribute('aria-label', title);
  for (const pair of options) {
    const [key, text] = typeof pair === 'string' ? [pair, pair] : pair;
    el.add(new Option(text, key));
  }
  el.value = value;
  if (change) el.onchange = () => {
    const next = el.value;
    el.value = value;
    run(() => change(next));
  };
  return el;
}
function table(head, rows, cls = '') {
  return node('table', cls, node('thead', '', node('tr', '', head.map(h => node('th', '', h)))),
    node('tbody', '', rows.map(row => node('tr', '', row.map(v => node('td', '', v))))));
}

function theme(dark) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('#theme').textContent = dark ? 'Light' : 'Dark';
  $('#theme').onclick = () => theme(!dark);
}
theme(!matchMedia('(prefers-color-scheme: light)').matches);

async function api(op, args) {
  let res;
  try {
    res = await fetch('/api', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Stack-Token': token },
      body: JSON.stringify({ op, variant, ...args }) });
  } catch {
    throw Error('Server unreachable. Keep this tab open and copy any unsaved text before restarting.');
  }
  const data = await res.json();
  if (!res.ok) throw Error(data.error);
  return data;
}

function warn(text) {
  message.hidden = !text;
  message.textContent = text;
}

// User actions run in order. A focus read can finish only while the page is idle.
function run(action) {
  activity++;
  document.body.setAttribute('aria-busy', 'true');
  const job = queue = queue.then(() => {
    edited = false;
    return action();
  }).catch(error => {
    if (view) navigation();
    warn(error.message);
    if (!main.childElementCount) main.append(bar(button('Retry', () => refresh())));
  }).finally(() => {
    if (queue === job) document.body.removeAttribute('aria-busy');
  });
}

function navigation() {
  const pending = preview?.incoming.reduce((sum, item) => sum + item.commits.length, 0);
  const counts = { Install: view.changes.length, Update: pending };
  $('nav').replaceChildren(...tabs.map(name => {
    const tab = button(name, () => go({ page: name }));
    if (name === route.page) tab.setAttribute('aria-current', 'page');
    if (counts[name] != null && view.registered) tab.append(node('span', 'count', counts[name]));
    return tab;
  }));
  footer.replaceChildren(view.registered ? 'Registered' : 'Developer checkout',
    code(view.layers.filter(l => l.active).map(l => l.name).join(' → ')),
    note(view.checks.length ? countOf(view.checks.length, 'check') + ' in Stack' : ''));
}

function discard() {
  return !dirty || confirm('Discard unsaved changes?');
}
async function go(next) {
  if (!discard()) return;
  await refresh(next);
}

function originalLayer(row, path, layer) {
  const sources = row?.files.find(f => f.path === path)?.layers ?? [];
  return sources[sources.indexOf(layer) - 1];
}

async function refresh(next = route, focus) {
  const latest = await api('status');
  if (focus && focus !== activity) return;
  if (latest.options) {
    if (dirty) return warn('Choose a variant after saving your edits.');
    main.replaceChildren(bar('Choose a variant', ...latest.options.map(name => button(name, () => choose(name)))));
    return;
  }
  if (!latest.layers) throw Error(latest.errors.join('\n'));
  const { skill, file, layer, compare } = next;
  const source = compare === '/changes' ? originalLayer(latest.skills.find(s => s.name === skill), file, layer) : layer;
  const detail = file && await api('read', { ...next, layer: source });
  const other = compare && await api('read', compare.startsWith('/') ? { ...next, reviewed: true } : { ...next, layer: compare });
  // Replacing a pressed button before release cancels its click.
  while ($('button:active')) await new Promise(requestAnimationFrame);
  if (focus ? focus !== activity : edited && dirty) return;
  if (focus && dirty) {
    if (detail && detail.revision !== main.dataset.revision) $('textarea').showDisk(detail);
    return;
  }
  if (focus && JSON.stringify(view) === JSON.stringify(latest) && (!detail ||
    detail.revision === main.dataset.revision && other?.revision === (main.dataset.other || undefined))) return;
  const list = $('.skills');
  if (list) scroll = list.scrollTop;
  const active = document.activeElement;
  const control = active.getAttribute('aria-label');
  const cursor = focus && active === $('textarea') ? [active.selectionStart, active.selectionEnd, active.scrollTop] : null;
  view = latest;
  route = next;
  dirty = false;
  warn(view.errors.join('\n'));
  navigation();
  main.dataset.revision = detail?.revision ?? '';
  main.dataset.other = other?.revision ?? '';
  if (detail) fileView(detail, other, source);
  else if (route.page === 'Skills') skills();
  else if (route.page === 'Settings') settings();
  else if (route.page === 'Stack') stack();
  else if (!view.registered) main.replaceChildren(bar('Only the checkout registered with setup can update or install.'));
  else if (route.page === 'Install') changes(view);
  else update();
  if (control && active !== document.activeElement) {
    main.querySelector(active.tagName + '[aria-label="' + CSS.escape(control) + '"]')?.focus({ preventScroll: true });
  }
  if (cursor && $('textarea')) {
    $('textarea').setSelectionRange(cursor[0], cursor[1]);
    $('textarea').scrollTop = cursor[2];
  }
}

async function choose(name) {
  variant = name;
  await refresh({ page: 'Skills' });
}

function openSkill(name, file, layer, outside) {
  const skill = view.skills.find(s => s.name === name);
  const version = skill?.files.find(f => f.path === (file ?? 'SKILL.md')) ?? skill?.files[0];
  return go({ page: 'Skills', skill: name, file: version?.path ?? 'SKILL.md',
    layer: layer ?? version?.layer ?? version?.layers.at(-1), outside });
}

function state(s) {
  if (s.path) return 'Outside';
  if (s.overrides.length) return 'Review';
  if (!s.enabled) return 'Off';
  if (Object.values(s.providers).includes('conflict')) return 'Conflict';
  return ({ add: 'New', replace: 'Changed', conflict: 'Conflict', installed: 'Installed' })[s.state] ?? 'Absent';
}

async function switchSkill(name, value) {
  const s = view.skills.find(row => row.name === name);
  const key = JSON.stringify([view.variant, name]);
  const previous = sessionStorage.getItem(key) ?? s.inherited;
  value ??= s.enabled ? 'off' : (s.versions.includes(previous) ? previous : 'on');
  await api('switch', { key: name, value, previous: s.rule });
  if (value === 'off') sessionStorage.setItem(key, s.rule.value);
  else sessionStorage.removeItem(key);
  await refresh();
}

function tags(s) {
  if (s.path) return note('Outside');
  const source = s.rule.value === 'on' ? s.versions.findLast(l => s.layers.includes(l)) : s.rule.value;
  return node('div', 'tags', view.layers.filter(l => l.name === source || s.layers.includes(l.name)).map(l => {
    const active = l.name === source;
    const tag = node('span', active ? 'tag active' : 'tag', l.name);
    if (active) tag.title = 'In use';
    return tag;
  }));
}

function skills() {
  const rows = [...view.skills];
  const known = new Set(rows.map(s => s.name));
  for (const s of view.outside) {
    if (!known.has(s.name)) rows.push(s);
    known.add(s.name);
  }
  const search = node('input', 'search');
  search.type = 'search';
  search.placeholder = 'Filter skills…';
  search.setAttribute('aria-label', 'Filter skills');
  search.value = query;
  const options = [['', 'All layers'], ...view.layers.filter(l => l.active).map(l => l.name), ['/outside', 'Outside']];
  if (!options.some(o => (Array.isArray(o) ? o[0] : o) === filter)) filter = '';
  const layers = select('Filter by layer', options, filter);
  const count = note('');
  const panel = node('div', 'scroll skills');
  const columns = {
    Skill: s => s.name, Description: s => s.description, Layers: s => s.layers?.join(' ') ?? 'Outside',
    Mode: s => s.manual ? 'Manual' : 'Auto', 'Used by': s => s.usedBy?.length ?? 0,
    State: state, On: s => Number(!!s.enabled),
  };
  function draw(position = 0) {
    const text = query.toLowerCase();
    const matches = rows.filter(s => (!filter || (filter === '/outside' ? s.path : s.layers?.includes(filter))) &&
      (s.name + ' ' + s.description).toLowerCase().includes(text));
    const key = columns[sort];
    matches.sort((a, b) => direction * (String(key(a)).localeCompare(String(key(b)), undefined, { numeric: true }) ||
      a.name.localeCompare(b.name)));
    count.textContent = matches.length + ' of ' + rows.length;
    const head = Object.keys(columns).map(name => button(name + (sort === name ? direction > 0 ? ' ↑' : ' ↓' : ''), () => {
      direction = sort === name ? -direction : 1;
      sort = name;
      draw();
      panel.querySelectorAll('th button')[Object.keys(columns).indexOf(name)].focus();
    }, 'link'));
    const body = matches.map(s => {
      const title = button(s.name, () => openSkill(s.name, null, null, s.path), 'link name');
      title.title = s.name;
      const description = node('span', 'description', s.description);
      description.title = s.description;
      const used = note(s.usedBy?.length ?? '–');
      used.title = s.usedBy?.join(', ') ?? '';
      const toggle = s.path ? null : button('', () => switchSkill(s.name), 'switch');
      if (toggle) {
        toggle.setAttribute('role', 'switch');
        toggle.setAttribute('aria-label', s.name);
        toggle.setAttribute('aria-checked', s.enabled);
      }
      return [title, description, tags(s), note(columns.Mode(s)), used, node('span', state(s), state(s)), toggle];
    });
    panel.replaceChildren(table(head, body, 'grid'));
    if (!body.length) panel.append(bar('No matching skills'));
    panel.scrollTop = position;
  }
  search.oninput = () => { query = search.value; draw(); };
  layers.onchange = () => { filter = layers.value; draw(); };
  main.replaceChildren(bar(search, layers, count), panel);
  draw(scroll);
}

function links(title, names) {
  if (!names?.length) return [];
  return [note(title), ...names.map(name => {
    const guide = view.guides.find(layer => name === layer + '/guide.md');
    if (guide) return button(guide, () => go({ page: 'Stack', layer: guide, file: 'guide.md' }), 'link');
    return view.skills.some(s => s.name === name) ? button(name, () => openSkill(name), 'link') : code(name);
  })];
}

function fileView(detail, other, source) {
  const { page, skill, layer, file, outside, compare } = route;
  const row = view.skills.find(s => s.name === skill);
  const versions = row?.files.find(f => f.path === file);
  const layers = skill ? versions?.layers : view.guides;
  const editable = !outside && view.layers.some(l => l.name === layer && l.editable);
  const controls = bar(button('‹ ' + page, () => go({ page }), 'link'), node('strong', '', skill ?? 'Guide'));
  if (row) controls.append(
    label('Use', select('Use version', [['on', 'Highest layer'], ...row.versions, ['off', 'Off']],
      row.rule.value, value => discard() && switchSkill(skill, value))),
    select('File', row.files.map(f => f.path), file, name => {
      const same = row.files.find(f => f.path === name).layers.includes(layer);
      return openSkill(skill, name, same ? layer : undefined);
    }));
  if (outside) {
    const copies = view.outside.filter(s => s.name === skill).map(s => s.path);
    controls.append(copies.length > 1 ? select('Outside copy', copies, outside, path => openSkill(skill, file, null, path)) : note('Outside'));
  }
  else controls.append(label('View', select('View layer', layers, layer, name => go({ page, skill, layer: name, file }))));
  const alternatives = layers?.filter(l => l !== layer) ?? [];
  if (versions?.reviewed[layer]) alternatives.push(['/reviewed', 'Last reviewed original']);
  if (versions?.reviewed[layer] && layers.indexOf(layer) > 0) alternatives.push(['/changes', 'Changes to original']);
  if (alternatives.length && !detail.binary) {
    controls.append(label('Compare with', select('Compare with', [['', 'None'], ...alternatives], compare ?? '',
      value => go({ ...route, compare: value }))));
  }
  const access = note(!editable ? 'Read-only' : other ? 'Comparison · read-only' : detail.binary ? 'Binary' : 'Editable');
  controls.append(access);
  const paths = node('div', 'paths', code(detail.path), other && code(other.path));
  main.replaceChildren(controls, paths);
  if (row?.overrides.length) {
    const changes = row.overrides.filter(o => o.layer === layer);
    const review = button('Mark as reviewed', async () => {
      if (!discard()) return;
      if (changes.length > 1 && !confirm('Mark all ' + changes.length + ' changed originals in ' + skill + ' as reviewed?')) return;
      await api('reviewed', { skill, layer, overrides: row.overrides });
      await refresh({ page, skill, layer, file });
    });
    main.append(bar(node('span', 'Review', 'Original changed'), row.overrides.map(o => {
      const action = !o.reviewed ? 'Compare new original' : !o.original ? 'Original removed' : 'See changes';
      const compare = !o.reviewed ? originalLayer(row, o.path, o.layer) : !o.original ? '/reviewed' : '/changes';
      return button(action + ' · ' + o.layer + '/' + o.path,
        () => go({ page, skill, layer: o.layer, file: o.path, compare }), 'link');
    }), changes.length > 0 && review));
  }
  if (skill) {
    const current = view.layers.findIndex(l => l.name === layer);
    const targets = view.layers.filter((l, i) => i > current && l.editable && !versions?.layers.includes(l.name));
    if (targets.length) {
      const dest = select('Copy destination', targets.map(l => l.name), targets.at(-1).name);
      if (targets.length > 1) controls.append(dest);
      controls.append(button('Copy to my layer', async () => {
        if (!discard()) return;
        await api('copy', { skill, layer: dest.value, source: outside || layer, file: outside ? undefined : file });
        await refresh({ page, skill, layer: dest.value, file });
      }, 'primary'));
    } else if (!editable) controls.append(button('Open my copy', () => openSkill(skill, file, view.owner)));
  }
  if (detail.binary || other?.binary) {
    main.append(bar('Binary file', note(detail.size + ' bytes')));
  } else if (other) {
    main.append(comparison(detail.text, other.text, compare === '/changes' ? 'Current original · ' + source : layer,
      compare.startsWith('/') ? 'Last reviewed original' : compare));
  } else {
    const editor = node('textarea', '');
    editor.setAttribute('aria-label', 'File text');
    editor.readOnly = !editable;
    editor.spellcheck = false;
    editor.value = detail.text;
    main.append(editor);
    if (editable) {
      let saved = editor.value, revision = detail.revision, conflict;
      const save = button('Save', async () => {
        if (save.disabled || !editor.isConnected) return;
        const text = editor.value;
        const result = await api('save', { skill, layer, file, revision, text }).catch(async error => {
          const disk = await api('read', { skill, layer, file });
          if (disk.revision === revision) throw error;
          editor.showDisk(disk);
        });
        if (!result) return;
        revision = main.dataset.revision = result.revision;
        saved = text;
        warn('');
        editor.oninput();
        const latest = await api('status');
        if (!latest.layers) throw Error(latest.errors.join('\n'));
        view = latest;
        navigation();
      }, 'primary');
      save.disabled = true;
      editor.oninput = () => {
        dirty = !!conflict || editor.value !== saved;
        save.disabled = !!conflict || !dirty;
        access.textContent = dirty ? 'Unsaved' : 'Editable';
      };
      editor.showDisk = disk => {
        if (disk.binary) return warn('File is now binary. Copy your draft before reloading.');
        warn('File changed on disk. Bring any changes you want to keep into your draft before saving.');
        conflict?.remove();
        conflict = button('Continue editing', () => {
          saved = disk.text.replace(/\r\n?/g, '\n');
          revision = main.dataset.revision = disk.revision;
          conflict.remove();
          conflict = null;
          box.replaceWith(editor);
          editor.oninput();
          editor.focus();
          warn('');
        });
        const box = $('.compare') ?? node('div', 'compare');
        if (!box.isConnected) editor.replaceWith(box);
        box.replaceChildren(pane('Your draft', editor), pane('On disk', node('pre', '', disk.text)));
        controls.append(conflict);
        editor.oninput();
      };
      editor.onkeydown = event => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
          event.preventDefault();
          save.click();
        }
      };
      controls.append(save);
    }
  }
  controls.append(button('Reload', () => go(route)));
  const refs = [...links('Used by', row?.usedBy), ...links('Depends on', row?.dependsOn)];
  if (refs.length) main.append(node('div', 'bar refs', refs));
}

const pane = (title, body = node('pre', '')) => node('section', '', node('strong', '', title), body);

// Align equal lines with bounded lookahead so a large rewrite cannot stall the editor.
// Build a span per changed run, not per character or per line.
function comparison(left, right, name, against) {
  const first = pane(name), second = pane(against);
  const a = first.lastChild, b = second.lastChild;
  const lines = text => text.replace(/\r\n?/g, '\n').split('\n');
  const x = lines(left), y = lines(right);
  let i = 0, j = 0;
  while (i < x.length || j < y.length) {
    if (x[i] === y[j]) {
      const start = i;
      while (i < x.length && x[i] === y[j]) { i++; j++; }
      const text = x.slice(start, i).join('\n') + '\n';
      a.append(text);
      b.append(text);
      continue;
    }
    const start = i, other = j;
    while ((i < x.length || j < y.length) && x[i] !== y[j]) {
      let d = 1;
      while (d <= 200 && x[i + d] !== y[j] && y[j + d] !== x[i]) d++;
      if (d <= 200 && j < y.length && x[i + d] === y[j]) i += d;
      else if (d <= 200 && i < x.length && y[j + d] === x[i]) j += d;
      else { if (i < x.length) i++; if (j < y.length) j++; }
    }
    const n = Math.max(i - start, j - other);
    const block = list => list.join('\n') + '\n'.repeat(n - list.length + (list.length ? 1 : 0));
    a.append(node('span', 'added', block(x.slice(start, i))));
    b.append(node('span', 'removed', block(y.slice(other, j))));
  }
  a.onscroll = () => { b.scrollTop = a.scrollTop; };
  b.onscroll = () => { a.scrollTop = b.scrollTop; };
  return node('div', 'compare', first, second);
}

function settings() {
  const entries = Object.entries(view.settings);
  const rows = entries.map(([key, current]) => {
    const field = node('input', '');
    field.setAttribute('aria-label', key);
    if (typeof current.value === 'number') field.type = 'number';
    field.value = current.value;
    const change = async value => {
      await api('setting', { key, previous: current, value });
      await refresh();
    };
    const save = button('Save', () => change(field.type === 'number' ? field.valueAsNumber : field.value), 'primary');
    save.disabled = true;
    const reset = button('Reset', () => discard() && change(null));
    reset.disabled = !view.resettable.includes(key);
    field.oninput = () => {
      dirty = field.value !== String(current.value);
      save.disabled = !dirty || field.type === 'number' && field.value === '';
      for (const input of main.querySelectorAll('input')) if (input !== field) input.disabled = dirty;
    };
    field.onkeydown = e => { if (e.key === 'Enter') save.click(); };
    return [code(key), field, node('span', 'tag', current.layer), note(current.about), node('div', 'actions', save, reset)];
  });
  main.replaceChildren(bar('Save in', code(view.owner)), node('div', 'scroll',
    table(['Setting', 'Value', 'Layer', 'Description', ''], rows, 'settings')));
  if (!entries.length) main.append(bar('No settings in this stack.'));
}

function stack() {
  const rows = view.layers.map(l => [
    code(l.name), l.on ?? '–', l.active ? l.editable ? 'Editable' : 'Read-only' : 'Inactive',
    view.guides.includes(l.name) && button('guide.md', () => go({ page: 'Stack', layer: l.name, file: 'guide.md' }), 'link'),
    l.uncommitted, l.unpushed ?? '–',
  ]);
  const box = node('div', 'scroll', bar(node('strong', '', 'Layers')),
    table(['Layer', 'Based on', 'Access', 'Guide', 'Local files changed', 'Unpushed commits'], rows));
  const options = view.layers.filter(l => view.registered ? l.name !== 'personal' :
    !view.layers.some(p => p.on === l.name)).map(l => l.name);
  if (!view.registered) {
    box.append(bar('Developer checkout', options.length > 1 &&
      label('Variant', select('Variant', options, view.owner, choose)), note('Only the registered checkout can install.')));
  }
  const parent = select('Variant', options, view.variant);
  const homes = view.homes.map(p => {
    const input = node('input', '');
    input.type = 'checkbox';
    input.checked = p.registered;
    input.disabled = !view.registered || !p.found && !p.registered;
    input.value = p.home;
    return [label(p.home, input), p.tool, code(p.instructions), !p.found ? 'Missing' : p.registered ? 'Registered' : 'Found'];
  });
  const selected = () => Array.from(box.querySelectorAll('input:checked'), el => el.value);
  const save = button('Save machine', async () => {
    await api('setup', { variant: parent.value, homes: selected() });
    preview = null;
    await refresh();
  }, 'primary');
  save.disabled = true;
  box.onchange = () => {
    if (!view.registered) return;
    dirty = parent.value !== view.variant || selected().join() !== view.homes.filter(p => p.registered).map(p => p.home).join();
    save.disabled = !dirty;
  };
  if (view.registered) box.append(bar(label('Variant', parent), save));
  box.append(bar(node('strong', '', 'Provider homes')), table(['Home', 'Provider', 'Instructions', 'State'], homes));
  if (!homes.length) box.append(bar('No provider homes found.'));
  if (view.registered) box.append(bar(node('strong', '', 'Install changes'), button(countOf(view.changes.length, 'target'),
    () => go({ page: 'Install' }), 'link')), targets(view));
  box.append(...checks(view));
  main.replaceChildren(box);
}

function checks(plan) {
  return plan.checks.length ? [bar(node('strong', '', 'Checks'), note('For information only')),
    node('ul', '', plan.checks.map(text => node('li', '', text)))] : [];
}

function targets(plan) {
  const rows = plan.changes.map(c => [node('span', c.action === 'conflict' ? 'Conflict' : '', c.action), code(c.path)]);
  return rows.length ? table(['Action', 'Target'], rows, 'targets') : bar('No files to change.');
}

async function checkUpdate() {
  footer.textContent = 'Saving local edits and fetching updates…';
  preview = await api('update');
  navigation();
  changes(preview);
}

function update() {
  if (preview) return changes(preview);
  main.replaceChildren(bar(button('Check for updates', checkUpdate, 'primary'),
    'Commits pending edits locally and fetches changes. Nothing is pushed.'));
}

function changes(plan) {
  const updating = route.page === 'Update';
  const actions = bar(node('strong', '', updating ? 'Update' : 'Install'), note(countOf(plan.changes.length, 'target')));
  const box = node('div', 'scroll');
  const choices = new Map();
  const confirm = button(updating ? 'Update and install' : 'Install changes', async () => {
    const chosen = value => Array.from(choices).filter(([, el]) => el.value === value).map(([name]) => name);
    footer.textContent = updating ? 'Checking and updating…' : 'Checking and installing…';
    const result = await api(updating ? 'update' : 'apply', {
      expected: plan.approval, replace: chosen('replace'), append: chosen('append'),
    });
    if (result.installed) {
      preview = null;
      await refresh({ page: 'Install' });
      footer.textContent = updating ? 'Updated and installed.' : 'Installed.';
    } else {
      if (updating) preview = result;
      changes(result);
      warn(result.stale ? 'The preview changed. Check it again before continuing.' : 'Check the conflicts and errors.');
    }
  }, 'primary');
  if (updating) {
    actions.append(button('Check again', checkUpdate));
    for (const item of plan.incoming) {
      box.append(bar(node('strong', '', item.source === 'own' ? 'Your remote' : 'Underlying stack'),
        note(countOf(item.commits.length, 'commit')), code(item.skills.join(', '))));
      if (item.commits.length) box.append(node('ul', '', item.commits.map(text => node('li', '', code(text)))));
    }
    if (!plan.incoming.length) box.append(bar('No remote configured.'));
  }
  actions.append(confirm);
  if (!updating && view.backupId) actions.append(button('Restore last install', async () => {
    if (!window.confirm('Restore the files from before the last install?')) return;
    await api('restore', { expected: view.backupId });
    await refresh();
    footer.textContent = 'Restored the previous install.';
  }));
  function enable() {
    confirm.disabled = !!plan.errors.length || [...choices.values()].some(el => !el.value) ||
      !plan.changes.length && !plan.adopt && !plan.incoming?.some(i => i.commits.length);
  }
  if (plan.conflicts.length) {
    const rows = plan.conflicts.map(c => {
      const options = [['', 'Choose…'], ['replace', 'Replace']];
      if (c.canAppend) options.push(['append', 'Append']);
      const choice = select(c.path, options, '');
      choice.onchange = enable;
      choices.set(c.path, choice);
      return [code(c.path), c.reason, choice];
    });
    box.append(bar(node('strong', 'Conflict', countOf(rows.length, 'conflict')), button('Replace all shown', () => {
      for (const el of choices.values()) el.value = 'replace';
      enable();
    }), note('Replaced files are backed up. Append keeps existing instructions.')),
    table(['Target', 'Reason', 'Decision'], rows), bar(node('strong', '', 'All changes')));
  }
  const review = plan.skills.flatMap(s => s.overrides.map(o => o.layer + '/' + s.name + '/' + o.path));
  if (review.length) box.append(bar(node('strong', 'Review', 'Original changed'), review.map(code)));
  if (plan.errors.length) box.append(bar(node('strong', 'Conflict', plan.errors.join(' '))));
  if (plan.adopt && !plan.changes.length) box.append(bar('Record matching targets as installed.'));
  box.append(targets(plan), ...checks(plan));
  enable();
  main.replaceChildren(actions, box);
}

window.addEventListener('beforeunload', e => {
  if (dirty) { e.preventDefault(); e.returnValue = true; }
});
window.addEventListener('keydown', e => {
  if (e.key === 'Escape' && route.file) run(() => go({ page: route.page }));
});
window.addEventListener('focus', () => {
  if (document.body.hasAttribute('aria-busy')) return;
  const focus = ++activity;
  refresh(route, focus).catch(error => { if (activity === focus) warn(error.message); });
});
run(() => refresh());
