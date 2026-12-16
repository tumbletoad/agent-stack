import { node, note, label, code, button, iconButton, select } from './ui.js';
import { icon, logo, tone } from './visual.js';

function values(app, machine) {
  const { view, api, refresh, discard } = app;
  const card = node('fieldset', 'card values', node('div', 'heading',
    node('h2', '', icon('settings'), 'Values'), note('Saved in ' + view.owner)));
  for (const [key, current] of Object.entries(view.settings)) {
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
    const reset = view.resettable.includes(key) &&
      iconButton('restore', 'Reset ' + key, () => discard() && change(null));
    field.oninput = () => {
      machine.disabled = app.dirty = field.value !== String(current.value);
      save.disabled = !app.dirty || field.type === 'number' && field.value === '';
      for (const input of card.querySelectorAll('input')) if (input !== field) input.disabled = app.dirty;
    };
    field.onkeydown = e => { if (e.key === 'Enter') save.click(); };
    card.append(node('div', 'setting',
      node('div', '', node('strong', '', key), node('span', 'tag tone-' + tone(view, current.layer), current.layer),
        node('p', '', current.about)), field, node('div', 'actions', save, reset)));
  }
  if (!Object.keys(view.settings).length) card.append(note('No settings in this stack.'));
  return card;
}

export function settings(app) {
  const { view, main, choose, api, refresh } = app;
  const options = view.layers.filter(l => view.registered ? l.name !== 'personal' :
    !view.layers.some(p => p.on === l.name)).map(l => l.name);
  const variant = select('Version', options, view.registered ? view.variant : view.owner, view.registered ? null : choose);
  const machine = node('fieldset', 'card machine');
  const fields = values(app, machine);
  const selected = () => Array.from(machine.querySelectorAll('input:checked'), el => el.value);
  const save = button('Save setup', async () => {
    await api('setup', { variant: variant.value, homes: selected() });
    app.preview = null;
    await refresh();
  }, 'primary');
  save.disabled = true;
  machine.append(node('div', 'heading', node('h2', '', icon('computer'), 'This computer'), view.registered && save),
    node('div', 'variant', label('Version', variant),
      note('This determines which layers yours builds on.'),
      !view.registered && note('Developer checkout. Use the checkout set up on this computer to install.')));
  for (const p of view.homes) {
    const input = node('input', '');
    input.type = 'checkbox';
    input.checked = p.registered;
    input.disabled = !view.registered || !p.found && !p.registered;
    input.value = p.home;
    input.setAttribute('aria-label', p.home);
    machine.append(node('label', 'provider', input, logo(p.tool), node('b', '', p.tool),
      code('~/' + p.instructions), note(!p.found ? 'Missing' : p.registered ? 'In use' : 'Found')));
  }
  if (!view.homes.length) machine.append(note('No provider folders found.'));
  const initial = selected().join();
  machine.onchange = () => {
    if (!view.registered) return;
    fields.disabled = app.dirty = variant.value !== view.variant || selected().join() !== initial;
    save.disabled = !app.dirty;
  };
  main.replaceChildren(node('div', 'scroll', node('div', 'settings-page', node('h1', '', 'Settings'), fields, machine)));
}
