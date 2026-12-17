import { icon, logo } from './visual.js';
import { node, note, button, select, countOf, providerNames } from './ui.js';

export function candidates(view) {
  return Array.from(Map.groupBy(view.outside, s => s.name), ([name, copies]) => {
    const first = copies.find(s => !s.error) ?? copies[0];
    return { ...first, name, copies, disabled: first.reason || first.error };
  });
}

export function importDialog(app, selected, path) {
  const { view } = app;
  const layers = view.layers.filter(l => l.editable).map(l => l.name);
  const dest = select('Import into layer', layers, view.owner);
  const message = node('p', 'problem');
  message.setAttribute('role', 'alert');
  const list = node('div', 'import-list');
  const submit = button('Import', save, 'primary');
  const title = node('h2', '', 'Import skills');
  title.id = 'import-title';
  const dialog = node('dialog', 'card imports',
    node('div', 'intro', title, node('p', '', 'Copy skills to your ', layers.length > 1 ? 'chosen' : view.owner,
      ' layer to edit them, keep them in Git and install them for all your agents. Originals stay in place until you install.')),
    list, message, node('div', 'actions', layers.length > 1 && node('label', '', 'Layer', dest),
      button('Cancel', () => dialog.close()), submit));
  dialog.setAttribute('aria-labelledby', title.id);
  dialog.onclose = () => dialog.remove();
  const picks = new Map();
  function update() {
    submit.disabled = !picks.size || [...picks.values()].includes(undefined);
    submit.textContent = picks.size ? 'Import ' + countOf(picks.size, 'skill') : 'Import';
  }
  async function save() {
    if (submit.disabled) return;
    submit.disabled = true;
    const skills = [...picks.values()].map(({ name, from, hash }) => ({ name, from, hash }));
    try {
      await app.api('import', { skills, layer: dest.value });
    } catch (error) {
      message.textContent = error.message;
      update();
      return;
    }
    dialog.close();
    await app.refresh({ page: 'Skills' });
    app.notice.append('Imported ' + countOf(skills.length, 'skill') + ' into ' + dest.value + '. ');
    if (view.registered) {
      const review = button(['Review changes', icon('right')], () => app.go({ page: 'Changes' }), 'link');
      app.notice.append(review);
      review.focus();
    }
  }

  const rows = candidates(view);
  rows.sort((a, b) => Number(!!a.disabled) - Number(!!b.disabled) || a.name.localeCompare(b.name));
  for (const skill of rows) {
    const { name, copies, disabled } = skill;
    const different = new Set(copies.filter(s => !s.error).map(s => s.hash)).size > 1;
    let source = different ? copies.find(s => s.path === path) : skill;
    const check = node('input', '');
    check.type = 'checkbox';
    check.setAttribute('aria-label', name);
    check.disabled = !!disabled;
    check.checked = !disabled && name === selected;
    check.autofocus = check.checked;
    const description = node('p', '');
    const preview = node('pre', '');
    preview.hidden = true;
    const read = button(name, async () => {
      if (!preview.hidden) return collapse();
      const item = source ?? skill;
      try {
        const file = await app.api('read', { skill: name, outside: item.path });
        if (item !== (source ?? skill)) return;
        preview.textContent = (different ? '~/' + item.path + '/SKILL.md\n\n' : '') + (file.text ?? 'Binary file');
      } catch (error) { preview.textContent = error.message; }
      preview.hidden = false;
      read.setAttribute('aria-expanded', 'true');
    }, 'link');
    function collapse() {
      preview.hidden = true;
      read.setAttribute('aria-expanded', 'false');
    }
    collapse();
    read.disabled = !!skill.error;
    const providers = node('div', 'sources');
    if (different && !disabled) {
      providers.setAttribute('role', 'radiogroup');
      providers.setAttribute('aria-label', 'Version of ' + name);
    }
    for (const copy of copies) {
      const p = view.homes.find(p => p.home === copy.from);
      const label = node('span', '', logo(p?.tool), p ? providerNames[p.tool] : 'Shared');
      if (p && (p.custom || view.homes.filter(h => h.tool === p.tool).length > 1)) label.append(' ' + p.home);
      label.title = '~/' + copy.path;
      if (different && !disabled && !copy.error) {
        const radio = node('input', '');
        radio.type = 'radio';
        radio.name = name;
        radio.checked = source === copy;
        radio.onchange = () => {
          source = copy;
          check.checked = true;
          collapse();
          sync();
        };
        providers.append(node('label', '', radio, label));
      } else providers.append(label);
    }
    const detail = node('div', 'detail', read, description,
      skill.reason && note(skill.reason),
      copies.filter(s => s.error).map(s => node('p', 'problem', s.from + ' · ' + s.error)));
    const row = node('div', 'import-row', check, detail, providers, preview);
    function sync() {
      if (check.checked) picks.set(name, source);
      else picks.delete(name);
      description.textContent = different && !source && !disabled ? 'Choose a version to import.' : (source ?? skill).description;
      update();
    }
    check.onchange = sync;
    sync();
    list.append(row);
  }
  document.body.append(dialog);
  dialog.showModal();
  dialog.querySelector('[autofocus]')?.scrollIntoView({ block: 'center' });
}
