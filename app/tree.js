import { node, note, button, iconButton } from './ui.js';
import { icon, layerIcon, tone } from './visual.js';

const expanded = new Set(), phone = matchMedia('(max-width: 780px)');
let hidden = false, filter = '', last;

export function tree({ file, view, go }, page) {
  const { layers, outside } = file.inventory;
  const { layer, path } = file.route;
  const selected = file.route.outside ?? layer + '/' + path;
  const groups = [], higher = new Map(), changed = new Set();
  for (const skill of view.skills) {
    for (const o of skill.overrides) changed.add(o.layer + '/skills/' + skill.name + '/' + o.path);
  }
  for (const group of layers.toReversed()) {
    const root = { name: group.layer, key: group.layer, children: new Map(), locked: !group.editable };
    groups.push(root);
    for (const path of group.files) {
      let parent = root;
      for (const name of path.split('/')) {
        const key = parent.key + '/' + name;
        if (!parent.children.has(name)) parent.children.set(name, { name, key, children: new Map() });
        parent = parent.children.get(name);
      }
      parent.route = { layer: group.layer, path };
      if (changed.has(parent.key)) parent.mark = 'Original changed';
      else if (higher.has(path)) parent.mark = 'Overridden by ' + higher.get(path);
      if (!higher.has(path)) higher.set(path, group.layer);
    }
    const skills = root.children.get('skills')?.children;
    for (const [name, folder] of skills ?? []) {
      const file = folder.children.get('SKILL.md');
      if (file?.route && folder.children.size === 1) skills.set(name, { ...file, name });
    }
  }
  if (outside.length) {
    const children = new Map(outside.map(({ name, path }) => [path, {
      name, key: path, route: { skill: name, outside: path },
    }]));
    groups.push({ name: 'Outside skills', key: '/outside', children, locked: true });
  }
  if (last !== selected) {
    if (file.route.outside) expanded.add('/outside');
    else {
      const parts = selected.split('/');
      while (parts.pop() && parts.length) expanded.add(parts.join('/'));
    }
    if (!selected.toLowerCase().includes(filter.toLowerCase())) filter = '';
    last = selected;
  }

  const search = node('input', '');
  search.type = 'search';
  search.placeholder = 'Filter files…';
  search.setAttribute('aria-label', 'Filter files');
  search.value = filter;
  const list = node('div', 'file-tree');
  list.setAttribute('role', 'tree');
  list.setAttribute('aria-label', 'Layer files');
  const collapsed = new Set();
  function draw(focus) {
    const query = filter.toLowerCase(), rows = [];
    let targetRow;
    function visit(item, depth, parent) {
      const { name, key, route, children, locked, mark } = item;
      const folder = !route, open = folder && (query ? !collapsed.has(key) : expanded.has(key));
      const matches = !query || key.toLowerCase().includes(query);
      if (!matches && (!folder || ![...children.values()].some(match))) return;
      const kind = folder ? (open ? 'folder-open' : 'folder') :
        route.path?.endsWith('/SKILL.md') && name !== 'SKILL.md' ? 'skill' :
        name.endsWith('.json') ? 'json' : name.endsWith('.md') ? 'markdown' : 'text';
      const row = button([folder && icon(open ? 'chevron-down' : 'chevron-right'),
        depth ? icon(kind) : key === '/outside' ? icon('stack') : layerIcon(view, key),
        node('span', '', name), locked && icon('lock'),
        mark && icon(mark === 'Original changed' ? 'warning' : 'stack')], () => {
        if (route) return go({ page: 'Editor', ...route });
        if (query) open ? collapsed.add(key) : collapsed.delete(key);
        else open ? expanded.delete(key) : expanded.add(key);
        draw(key);
      }, 'tree-row');
      row.title = key + (mark ? ' · ' + mark : locked ? ' · Read-only' : '');
      row.style.setProperty('--depth', depth);
      row.tabIndex = -1;
      row.setAttribute('role', 'treeitem');
      row.setAttribute('aria-level', depth + 1);
      row.setAttribute('aria-selected', key === selected);
      if (folder) row.setAttribute('aria-expanded', open);
      if (!depth) row.classList.add('group', key === '/outside' ? 'outside' : 'tone-' + tone(view, key));
      if (mark) row.lastChild.classList.add(mark === 'Original changed' ? 'changed' : 'overridden');
      if (key === focus) targetRow = row;
      const i = rows.push(row) - 1;
      row.onfocus = () => {
        list.querySelector('[tabindex="0"]').tabIndex = -1;
        row.tabIndex = 0;
      };
      row.onkeydown = e => {
        let target;
        switch (e.key) {
          case 'ArrowDown': target = rows[i + 1]; break;
          case 'ArrowUp': target = rows[i - 1]; break;
          case 'Home': target = rows[0]; break;
          case 'End': target = rows.at(-1); break;
          case 'ArrowLeft': if (open) row.click(); else target = parent; break;
          case 'ArrowRight': if (folder && !open) row.click(); else if (open && rows[i + 1]?.getAttribute('aria-level') > depth + 1) target = rows[i + 1]; break;
          default: return;
        }
        e.preventDefault();
        target?.focus();
      };
      if (open) for (const child of children.values()) visit(child, depth + 1, row);
    }
    function match(item) {
      return item.key.toLowerCase().includes(query) || item.children && [...item.children.values()].some(match);
    }
    for (const group of groups) visit(group, 0);
    list.replaceChildren(...rows);
    if (!rows.length) return list.append(note('No matching files'));
    const active = targetRow ?? list.querySelector('[aria-selected=true]') ?? rows[0];
    active.tabIndex = 0;
    if (focus) active.focus();
  }
  search.oninput = () => { filter = search.value; collapsed.clear(); draw(); };
  search.onkeydown = e => { if (e.key === 'ArrowDown') list.querySelector('button')?.focus(); };
  const show = iconButton('folder', 'Show files', () => toggle(true));
  const hide = iconButton('chevron-left', 'Hide files', () => toggle(false));
  const sidebar = node('aside', 'files', node('div', 'files-heading', node('strong', '', 'Files'), hide),
    node('label', 'file-filter', icon('search'), search), list);
  const scrim = node('div', 'scrim');
  function reveal() { list.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }
  function toggle(open) {
    if (!phone.matches) hidden = !open;
    page.classList.toggle('drawer', phone.matches && open);
    page.classList.toggle('hide-files', hidden);
    if (open) { search.focus(); reveal(); }
    else show.focus();
  }
  scrim.onclick = () => toggle(false);
  sidebar.onkeydown = e => { if (e.key === 'Escape') toggle(false); };
  page.classList.toggle('hide-files', hidden);
  page.append(scrim, sidebar);
  draw();
  requestAnimationFrame(reveal);
  return show;
}
