import { node, bar, note, label, code, button, select } from './ui.js';
import { switchSkill } from './skills.js';
import { diff } from './diff.js';

export function originalLayer(row, path, layer) {
  const sources = row?.files.find(f => f.path === path)?.layers ?? [];
  return sources[sources.indexOf(layer) - 1];
}

function links({ view, go, openSkill }, title, names) {
  if (!names?.length) return [];
  return [note(title), ...names.map(name => {
    const guide = view.guides.find(layer => name === layer + '/guide.md');
    if (guide) return button(guide, () => go({ page: 'Stack', layer: guide, file: 'guide.md' }), 'link');
    return view.skills.some(s => s.name === name) ? button(name, () => openSkill(name), 'link') : code(name);
  })];
}

export function editor(app) {
  const { detail, other, source } = app.file;
  const { main, route, view, go, openSkill, api, refresh, discard, warn, navigation } = app;
  const { page, skill, layer, file, outside, compare } = route;
  const row = view.skills.find(s => s.name === skill);
  const versions = row?.files.find(f => f.path === file);
  const layers = skill ? versions?.layers : view.guides;
  const editable = !outside && view.layers.some(l => l.name === layer && l.editable);
  const controls = bar(button('‹ ' + page, () => go({ page }), 'link'), node('strong', '', skill ?? 'Guide'));
  if (row) controls.append(
    label('Use', select('Use version', [['on', 'Highest layer'], ...row.versions, ['off', 'Off']],
      row.rule.value, value => discard() && switchSkill(app, skill, value))),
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
        app.view = latest;
        navigation();
      }, 'primary');
      save.disabled = true;
      editor.oninput = () => {
        app.dirty = !!conflict || editor.value !== saved;
        save.disabled = !!conflict || !app.dirty;
        access.textContent = app.dirty ? 'Unsaved' : 'Editable';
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
        const box = main.querySelector('.compare') ?? node('div', 'compare');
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
  const refs = [...links(app, 'Used by', row?.usedBy), ...links(app, 'Depends on', row?.dependsOn)];
  if (refs.length) main.append(node('div', 'bar refs', refs));
}

const pane = (title, body = node('pre', '')) => node('section', '', node('strong', '', title), body);

// Build a span per changed run, not per character or per line.
function comparison(left, right, name, against) {
  const first = pane(name), second = pane(against);
  const a = first.lastChild, b = second.lastChild;
  for (const run of diff(left, right)) {
    a.append(run.changed ? node('span', 'added', run.left) : run.left);
    b.append(run.changed ? node('span', 'removed', run.right) : run.right);
  }
  a.onscroll = () => { b.scrollTop = a.scrollTop; };
  b.onscroll = () => { a.scrollTop = b.scrollTop; };
  return node('div', 'compare', first, second);
}
