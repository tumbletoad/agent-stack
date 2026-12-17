import { candidates, importDialog } from './imports.js';
import { icon, logo, tone } from './visual.js';
import { node, note, button, select, table, countOf, tooltip } from './ui.js';

let query = '', filter = '', sort = 'Skill', direction = 1;

const explain = {
  Mode: 'Auto: agents load this skill by themselves when it fits the task. Manual: only when you or another skill asks for it.',
  'Used by': 'How many other skills refer to this skill.',
  State: 'What is installed on this computer and what will change at the next install.',
  Layers: 'Layers that contain this skill. The filled label shows which version is in use.',
  Auto: 'Agents load this skill by themselves when it fits the task.',
  Manual: 'Agents load this skill only when you or another skill asks for it.',
  Outside: 'This skill is on this computer, outside the stack.',
  Review: 'The original changed. Compare it with your copy in the editor.',
  Off: 'The next install leaves this skill out.',
  Conflict: 'Choose what to do with existing files on the Changes page.',
  New: 'The next install adds this skill.',
  Changed: 'The next install updates this skill.',
  Installed: 'The installed skill matches the stack.',
  Absent: 'This skill is not installed on this computer.',
};

function state(s) {
  if (s.path) return 'Outside';
  if (s.overrides.length) return 'Review';
  if (!s.enabled) return 'Off';
  if (Object.values(s.providers).includes('conflict')) return 'Conflict';
  return ({ add: 'New', replace: 'Changed', conflict: 'Conflict', installed: 'Installed' })[s.state] ?? 'Absent';
}

export async function switchSkill(app, name, value) {
  if (!app.discard()) return;
  const s = app.view.skills.find(row => row.name === name);
  const key = JSON.stringify([app.view.variant, name]);
  const previous = sessionStorage.getItem(key) ?? s.inherited;
  value ??= s.enabled ? 'off' : (s.versions.includes(previous) ? previous : 'on');
  await app.api('switch', { key: name, value, previous: s.rule });
  if (value === 'off') sessionStorage.setItem(key, s.rule.value);
  else sessionStorage.removeItem(key);
  await app.refresh();
}

export function skillSwitch(app, s) {
  const toggle = button('', () => switchSkill(app, s.name), 'switch');
  toggle.setAttribute('role', 'switch');
  toggle.setAttribute('aria-label', s.name);
  toggle.setAttribute('aria-checked', s.enabled);
  return toggle;
}

function tags(view, s) {
  if (s.path) return node('div', 'tags', s.copies.map(copy => {
    const p = view.homes.find(p => p.home === copy.from);
    const tag = node('span', 'source', logo(p?.tool), copy.from);
    tag.title = '~/' + copy.path;
    return tag;
  }));
  const source = s.rule.value === 'on' ? s.versions.findLast(l => s.layers.includes(l)) : s.rule.value;
  return node('div', 'tags', view.layers.filter(l => l.name === source || s.layers.includes(l.name)).map(l => {
    const active = l.name === source;
    const tag = node('span', 'tag tone-' + tone(view, l.name) + (active ? ' active' : ''), l.name);
    if (active) tag.title = 'In use';
    return tag;
  }));
}

export function skills(app) {
  const { view, main, openSkill } = app;
  const outside = candidates(view);
  const available = outside.filter(s => !s.disabled).length;
  const rows = [...view.skills, ...outside];
  const conflicts = view.skills.filter(s => state(s) === 'Conflict').length;
  const states = new Set(view.skills.map(state));
  const common = !outside.length && states.size === 1 ? state(view.skills[0]) : null;
  const summary = conflicts > view.skills.length / 2
    ? countOf(conflicts, 'skill') + (conflicts === 1 ? ' has' : ' have') + ' files that need a decision.'
    : common && 'All skills: ' + common.toLowerCase();
  const heading = node('div', 'heading', node('h1', '', 'Skills'),
    available > 0 && button([icon('install'), 'Import ' + countOf(available, 'skill')], () => importDialog(app)),
    summary && node('div', 'summary', icon('info'), tooltip(note(summary), explain[common]),
      view.registered && view.changes.length > 0 && button(['Changes', icon('right')], () => app.go({ page: 'Changes' }), 'link')));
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
  count.setAttribute('role', 'status');
  const columns = {
    Skill: s => s.name, Description: s => s.description, Layers: s => s.layers?.join(' ') ?? s.copies.map(c => c.from).join(' '),
    Mode: s => s.manual ? 'Manual' : 'Auto', 'Used by': s => s.usedBy?.length ?? 0,
    State: state, On: s => Number(!!s.enabled),
  };
  const order = select('Sort by', Object.keys(columns).flatMap(name => [
    [name, name + ' ↑'], ['-' + name, name + ' ↓'],
  ]), '');
  order.onchange = () => {
    direction = order.value.startsWith('-') ? -1 : 1;
    sort = order.value.replace(/^-/, '');
    draw();
  };
  function draw(position = 0) {
    const text = query.toLowerCase();
    const matches = rows.filter(s => (!filter || (filter === '/outside' ? s.path : s.layers?.includes(filter))) &&
      (s.name + ' ' + s.description).toLowerCase().includes(text));
    const key = columns[sort];
    matches.sort((a, b) => direction * (String(key(a)).localeCompare(String(key(b)), undefined, { numeric: true }) ||
      a.name.localeCompare(b.name)));
    count.textContent = matches.length + ' of ' + rows.length;
    order.value = (direction < 0 ? '-' : '') + sort;
    const head = Object.keys(columns).map(name => tooltip(button([name,
      sort === name && icon(direction > 0 ? 'chevron-up' : 'chevron-down')], () => {
      direction = sort === name ? -direction : 1;
      sort = name;
      draw();
      panel.querySelectorAll('th button')[Object.keys(columns).indexOf(name)].focus();
    }, 'link'), explain[name]));
    const body = matches.map(s => {
      const title = button(s.name, () => openSkill(s.name, null, null, s.path), 'link name');
      title.title = s.name;
      title.disabled = !!s.error;
      const description = node('span', 'description', s.disabled || s.description);
      description.title = description.textContent;
      const used = note(s.usedBy?.length ?? '–');
      used.title = s.usedBy?.join(', ') ?? '';
      const toggle = s.path ? button('Import', () => importDialog(app, s.name), 'link') : skillSwitch(app, s);
      if (s.path) {
        toggle.disabled = !!s.disabled;
        toggle.setAttribute('aria-label', 'Import ' + s.name);
      }
      const status = state(s);
      const badge = status === common ? null : node('span', summary && status === 'Conflict' ? 'state quiet' : 'state ' + status,
        status === 'Conflict' ? 'Needs a decision' : status);
      const mode = columns.Mode(s);
      return [title, description, tags(view, s), tooltip(note(mode), explain[mode]), used, tooltip(badge, explain[status]), toggle];
    });
    const grid = table(head, body, common ? 'uniform' : '');
    grid.tHead.rows[0].cells[Object.keys(columns).indexOf(sort)].setAttribute('aria-sort', direction > 0 ? 'ascending' : 'descending');
    panel.replaceChildren(grid);
    if (!body.length) panel.append(node('p', 'empty', 'No matching skills'));
    panel.scrollTop = position;
  }
  search.oninput = () => { query = search.value; draw(); };
  layers.onchange = () => { filter = layers.value; draw(); };
  const tools = node('div', 'tools', node('div', 'find', icon('search'), search),
    node('div', 'filter', icon('filter'), layers), node('div', 'order', icon('sort'), order), count);
  main.replaceChildren(node('div', 'skills-page', heading, node('div', 'card', tools, panel)));
  draw(app.skillScroll ?? 0);
}
