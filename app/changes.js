import { node, note, code, button, select, table, countOf, providerNames } from './ui.js';
import { icon, logo } from './visual.js';

const time = date => new Date(date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

// Group the installed skill and its provider links together. An incoming
// original also deserves a row when a personal copy masks the entire change.
export function selection({ view, preview, include }) {
  const update = !preview?.checking && preview?.plan;
  const sources = update ? update.incoming.filter(i => i.commits.length) : [];
  const updating = sources.length > 0 && include !== false;
  const plan = updating ? update : view;
  const groups = new Map();
  for (const change of plan.changes) {
    const key = change.skill ?? change.path;
    if (!groups.has(key)) groups.set(key, { skill: change.skill, files: [] });
    groups.get(key).files.push(change);
  }
  if (updating) {
    for (const skill of plan.skills) {
      if (!skill.overrides.length) continue;
      const previous = view.skills.find(s => s.name === skill.name)?.overrides;
      if (JSON.stringify(previous) === JSON.stringify(skill.overrides)) continue;
      const row = groups.get(skill.name) ?? { skill: skill.name, files: [] };
      row.original = true;
      groups.set(skill.name, row);
    }
  }
  const rows = [...groups.values()];
  for (const row of rows) row.update = row.original || row.files.some(f => f.updated);
  return { plan, sources, rows, updating, pending: updating || !!rows.length || view.adopt };
}

export function nextStep(app) {
  const { view, preview, go } = app;
  function card(signal, title, detail, action = 'Review changes', page = 'Changes') {
    return node('section', 'card ov-next',
      node('span', 'ov-signal ov-' + signal, icon(signal)),
      node('div', '', node('h2', '', title), node('p', '', detail)),
      button([action, icon('right')], () => go({ page }), signal === 'check' ? '' : 'primary'));
  }
  if (view.errors.length) return card('error', 'Check your setup', view.errors[0], 'Open editor', 'Editor');
  if (!view.registered) return card('info', 'This checkout is for editing',
    'Use the checkout set up on this computer to install changes or get updates.', 'Browse skills', 'Skills');
  const { plan, rows, pending, sources } = selection(app);
  if (pending) {
    const title = rows.length ? countOf(rows.length, 'change') + ' to install' : 'Ready to install';
    if (plan.conflicts.length) return card('warning', title, 'Choose how to handle existing files before installing.');
    return card('install', title, 'Review what will change for your agents on this computer.');
  }
  if (sources.length) return card('update', 'Updates left out', 'You can include these updates when you install.');
  if (view.skills.some(s => s.overrides.length)) return card('warning', 'An original changed',
    'Compare your copy with the updated original.', 'Review copies');
  if (preview?.error) return card('warning', 'Couldn’t check for updates', 'Your installed files match your stack.', 'View details');
  if (!preview?.checked) return card('info', 'Checking for updates…', 'Your installed files match your stack.', 'View changes');
  return card('check', 'Everything is up to date', 'Your agents are using the latest installed files.', 'View changes');
}

function checkbox(text, checked, change) {
  const input = node('input', '');
  input.type = 'checkbox';
  input.checked = checked;
  input.onchange = () => change(input.checked);
  return node('label', '', input, text);
}

function previewRow(plan, row, controls) {
  const { files, skill, original } = row;
  const provider = !skill && plan.homes.find(p => p.instructions === files[0].path);
  const title = skill || (provider ? providerNames[provider.tool] + ' instructions' : 'Provider instructions');
  const existing = files.some(f => f.action === 'conflict');
  const removed = files.length && files.every(f => f.removing) && !plan.skills.find(s => s.name === skill)?.enabled;
  const edited = files.some(f => plan.conflicts.some(c => c.path === f.path && c.reason.startsWith('edited')));
  const added = files.length && files.every(f => f.action === 'add' || f.from) &&
    (!skill || files.some(f => f.action === 'add' && f.path.startsWith('.agents/skills/')));
  const [tone, action] = removed ? ['red', 'Removed'] : existing ? ['amber', 'Replaces existing']
    : added ? ['green', 'New'] : ['blue', original && !files.length ? 'Original changed' : 'Changed'];
  const copies = files.filter(f => f.from).map(f => {
    const p = plan.homes.find(p => p.home === f.from);
    const where = p ? providerNames[p.tool] + ' (' + p.home + ')' : 'the shared skills folder';
    const detail = f.removing ? 'Removes the separate copy in ' : 'Replaces the copy in ';
    return node('p', f.action === 'conflict' ? 'edited' : '', detail, where,
      f.action === 'conflict' ? '. Its contents differ from the stack.' : '.');
  });
  const choices = files.filter(f => controls.has(f.path)).map(f => node('div', 'choice',
    (skill || files.length > 1) && code(f.path), controls.get(f.path)));
  return node('div', 'change-row',
    node('div', 'line', provider ? logo(provider.tool) : icon(skill ? 'skill' : 'file'),
      node('b', '', title), !skill && note(provider?.home ?? files[0].path),
      node('span', 'tag ' + tone, action)),
    original && node('p', '', 'You have your own copy. Compare it with the updated original after installing.'),
    edited && node('p', 'edited', 'Edited after installation. Agent Stack will back up this version.'),
    copies, row.compare, choices);
}

function group(title, symbol, rows, plan, controls, commits) {
  if (!rows.length) return;
  return node('section', 'card group',
    node('h2', '', icon(symbol), title, node('span', 'count', rows.length)),
    commits, rows.map(row => previewRow(plan, row, controls)));
}

function history(app) {
  const { view, api, refresh } = app;
  if (!view.backupId) return;
  return node('section', 'card history', node('h2', '', icon('restore'), 'Last install'),
    node('p', '', time(view.installedAt)),
    node('p', '', 'Undo restores the files your agents used before this install. Your stack stays as it is.'),
    button('Undo last install', async () => {
      if (!window.confirm('Restore the files your agents used before this install?')) return;
      await api('restore', { expected: view.backupId });
      app.preview = null;
      await refresh();
      app.notice.textContent = 'Restored the previous files.';
    }, 'link'));
}

function originals(app, rows) {
  const reviews = [];
  for (const s of app.view.skills) {
    if (!s.overrides.length) continue;
    const row = rows.find(r => r.skill === s.name);
    if (row?.original) continue;
    const { layer, path, original } = s.overrides[0];
    const layers = s.files.find(f => f.path === path).layers;
    const compare = original ? layers[layers.indexOf(layer) - 1] : '/reviewed';
    const link = button([icon('compare'), 'Compare'], () => app.go({
      page: 'Editor', layer, path: 'skills/' + s.name + '/' + path, compare,
    }), 'link');
    if (row) row.compare = node('p', '', 'The original changed. ', link);
    else reviews.push(node('div', 'line review', icon('skill'), node('b', '', s.name), note('You have your own copy.'), link));
  }
  return reviews;
}

export function changes(app, checked = false) {
  const { view, preview, api, refresh, notice } = app;
  const { plan, updating, pending, sources, rows } = selection(app);
  const { conflicts, errors } = plan;
  const check = button([icon('reload'), 'Check again'], () => {
    app.checkUpdates();
    app.navigation();
    changes(app);
  });
  check.disabled = preview.checking;
  const status = preview.checking ? 'Checking for updates…' : preview.error ? 'Couldn’t check for updates'
    : 'Last checked ' + time(preview.checked);
  const heading = node('div', 'heading',
    node('h1', '', 'Changes', rows.length > 0 && node('span', 'count', rows.length)),
    node('span', preview.error ? 'failure' : 'muted', status), check);
  // Finishing a background check must not clear choices for the same local plan.
  const current = app.main.querySelector('.changes-page .heading');
  if (checked && current && !sources.length && !preview.error) return current.replaceWith(heading);
  const commits = sources.map(item => node('div', 'source',
    node('b', '', (item.source === 'own' ? 'Your remote stack' : 'Underlying stack') + ' · ' + item.name),
    item.commits.map(text => node('div', '', code(text.split(' ')[0]), text.slice(text.indexOf(' ') + 1)))));
  const include = sources.length > 0 && checkbox('Include these updates', updating, value => {
    app.include = value;
    app.navigation();
    changes(app);
  });

  const controls = new Map();
  const reason = node('p', 'reason');
  const install = button([icon('install'), 'Install'], async () => {
    const chosen = value => [...controls].filter(([, el]) => el.value === value).map(([name]) => name);
    notice.textContent = 'Installing…';
    const result = await api(updating ? 'update' : 'apply', {
      expected: plan.approval, replace: chosen('replace'), append: chosen('append'),
    });
    notice.textContent = '';
    app.preview = null;
    app.include = true;
    await refresh();
    if (!result.installed) app.warn(result.stale ? 'The preview changed. Review it again before installing.' :
      'Check the files that need a decision and fix any errors.');
    else if (!updating && sources.length) notice.textContent = 'Installed your edits. Updates were left out.';
  }, 'primary');
  function enable() {
    const remaining = [...controls.values()].filter(el => !el.value).length;
    install.disabled = !!errors.length || remaining > 0 || !pending;
    reason.textContent = errors.length ? 'Fix the issues before installing.' : remaining ?
      'Choose what to do with existing files.' : !pending ? 'No changes selected.' : '';
  }
  function updateTag(control) {
    const tag = control.closest('.change-row').querySelector('.tag');
    tag.textContent = control.value === 'append' ? 'Adds below' : 'Replaces existing';
  }
  const removing = conflicts.some(c => plan.changes.find(f => f.path === c.path).removing);
  const replace = checkbox(removing ? 'Allow all listed changes' : 'Replace all listed files', false, checked => {
    for (const el of controls.values()) {
      el.value = checked ? 'replace' : '';
      if (el.querySelector('option[value=append]')) updateTag(el);
    }
    enable();
  });
  for (const c of conflicts) {
    const remove = plan.changes.find(f => f.path === c.path).removing;
    const options = [['', 'Choose…'], ['replace', remove ? 'Remove' : 'Replace']];
    if (c.canAppend) options.push(['append', 'Keep and add below']);
    const control = select(c.path, options, '');
    control.onchange = () => {
      if (c.canAppend) updateTag(control);
      replace.firstChild.checked = [...controls.values()].every(el => el.value === 'replace');
      enable();
    };
    controls.set(c.path, control);
  }
  enable();
  const individual = button('Choose one by one', () => {
    const open = page.classList.toggle('individual');
    individual.setAttribute('aria-expanded', open);
    individual.textContent = open ? 'Hide individual choices' : 'Choose one by one';
    if (open) page.querySelector('.choice select').focus();
  }, 'link');
  individual.setAttribute('aria-expanded', 'false');
  const review = originals(app, rows);
  const edits = rows.filter(r => !r.update), updates = rows.filter(r => r.update);
  const own = group(view.backupId ? 'Your edits' : 'First install', view.backupId ? 'edit' : 'install', edits, plan, controls);
  const incoming = group('Updates', 'update', updates, plan, controls, commits);
  const [problem, ...detail] = preview.error?.split('\n') ?? [];
  const page = node('div', 'changes-page', heading,
    node('p', 'intro', 'Your agents use an installed copy of your stack. Install these changes to update that copy.'),
    problem && node('div', 'card problem', node('b', '', problem), ' You can still install your edits.',
      detail.length > 0 && node('details', '', node('summary', '', 'Show details'), node('p', '', detail.join('\n')))),
    node('div', 'columns', node('div', 'list',
      !pending && !sources.length && node('section', 'card done', icon('check'),
        node('div', '', node('h2', '', view.backupId ? 'Installed' : 'No changes to install'),
          node('p', '', 'Your agents’ files match your stack.'))),
      errors.length > 0 && node('div', 'card problem', errors.join(' ')),
      sources.length > 0 && !incoming && node('section', 'card group', node('h2', '', icon('update'),
        updating ? 'Stack update' : 'Updates left out'), commits),
      incoming, own,
      plan.adopt && !rows.length && node('p', '', 'The files already match. Install to manage them with Agent Stack.'),
      review.length > 0 && node('section', 'card group', node('h2', '', icon('compare'), 'Updated originals'), review),
      plan.checks.length > 0 && node('ul', '', plan.checks.map(text => node('li', '', text))),
      plan.changes.length > 0 && node('details', 'card files', node('summary', '', icon('file'), 'File details'),
        table(['Action', 'File'], plan.changes.map(c => [c.action, code(c.path)])))),
    node('aside', '', (pending || sources.length > 0) && node('section', 'card confirm',
      node('h2', '', icon('computer'), 'On this computer'), include,
      updating && node('p', '', 'Installing updates also commits your edits locally. Nothing is pushed.'),
      conflicts.length > 0 && node('div', 'decisions',
        node('p', '', 'Agent Stack will back up existing files before changing them.'), replace, individual),
      install, reason), history(app))));
  app.main.replaceChildren(node('div', 'scroll', page));
}
