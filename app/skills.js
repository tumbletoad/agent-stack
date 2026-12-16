import { node, bar, note, button, select, table } from './ui.js';

let query = '', filter = '', sort = 'Skill', direction = 1;

function state(s) {
  if (s.path) return 'Outside';
  if (s.overrides.length) return 'Review';
  if (!s.enabled) return 'Off';
  if (Object.values(s.providers).includes('conflict')) return 'Conflict';
  return ({ add: 'New', replace: 'Changed', conflict: 'Conflict', installed: 'Installed' })[s.state] ?? 'Absent';
}

export async function switchSkill(app, name, value) {
  const s = app.view.skills.find(row => row.name === name);
  const key = JSON.stringify([app.view.variant, name]);
  const previous = sessionStorage.getItem(key) ?? s.inherited;
  value ??= s.enabled ? 'off' : (s.versions.includes(previous) ? previous : 'on');
  await app.api('switch', { key: name, value, previous: s.rule });
  if (value === 'off') sessionStorage.setItem(key, s.rule.value);
  else sessionStorage.removeItem(key);
  await app.refresh();
}

function tags(view, s) {
  if (s.path) return note('Outside');
  const source = s.rule.value === 'on' ? s.versions.findLast(l => s.layers.includes(l)) : s.rule.value;
  return node('div', 'tags', view.layers.filter(l => l.name === source || s.layers.includes(l.name)).map(l => {
    const active = l.name === source;
    const tag = node('span', active ? 'tag active' : 'tag', l.name);
    if (active) tag.title = 'In use';
    return tag;
  }));
}

export function skills(app) {
  const { view, main, openSkill } = app;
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
      const toggle = s.path ? null : button('', () => switchSkill(app, s.name), 'switch');
      if (toggle) {
        toggle.setAttribute('role', 'switch');
        toggle.setAttribute('aria-label', s.name);
        toggle.setAttribute('aria-checked', s.enabled);
      }
      return [title, description, tags(view, s), note(columns.Mode(s)), used, node('span', state(s), state(s)), toggle];
    });
    panel.replaceChildren(table(head, body, 'grid'));
    if (!body.length) panel.append(bar('No matching skills'));
    panel.scrollTop = position;
  }
  search.oninput = () => { query = search.value; draw(); };
  layers.onchange = () => { filter = layers.value; draw(); };
  main.replaceChildren(bar(search, layers, count), panel);
  draw(app.skillScroll ?? 0);
}
