import { node, bar, note, label, code, button, select, table, countOf } from './ui.js';
import { checks, targets } from './changes.js';

export function settings(app) {
  const { view, main, api, refresh, discard } = app;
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
      app.dirty = field.value !== String(current.value);
      save.disabled = !app.dirty || field.type === 'number' && field.value === '';
      for (const input of main.querySelectorAll('input')) if (input !== field) input.disabled = app.dirty;
    };
    field.onkeydown = e => { if (e.key === 'Enter') save.click(); };
    return [code(key), field, node('span', 'tag', current.layer), note(current.about), node('div', 'actions', save, reset)];
  });
  main.replaceChildren(bar('Save in', code(view.owner)), node('div', 'scroll',
    table(['Setting', 'Value', 'Layer', 'Description', ''], rows, 'settings')));
  if (!entries.length) main.append(bar('No settings in this stack.'));
}

export function stack(app) {
  const { view, main, go, choose, api, refresh } = app;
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
    app.preview = null;
    await refresh();
  }, 'primary');
  save.disabled = true;
  box.onchange = () => {
    if (!view.registered) return;
    app.dirty = parent.value !== view.variant || selected().join() !== view.homes.filter(p => p.registered).map(p => p.home).join();
    save.disabled = !app.dirty;
  };
  if (view.registered) box.append(bar(label('Variant', parent), save));
  box.append(bar(node('strong', '', 'Provider homes')), table(['Home', 'Provider', 'Instructions', 'State'], homes));
  if (!homes.length) box.append(bar('No provider homes found.'));
  if (view.registered) box.append(bar(node('strong', '', 'Install changes'), button(countOf(view.changes.length, 'target'),
    () => go({ page: 'Install' }), 'link')), targets(view));
  box.append(...checks(view));
  main.replaceChildren(box);
}
