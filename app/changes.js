import { node, bar, note, code, button, select, table, countOf } from './ui.js';

export function checks(plan) {
  return plan.checks.length ? [bar(node('strong', '', 'Checks'), note('For information only')),
    node('ul', '', plan.checks.map(text => node('li', '', text)))] : [];
}

export function targets(plan) {
  const rows = plan.changes.map(c => [node('span', c.action === 'conflict' ? 'Conflict' : '', c.action), code(c.path)]);
  return rows.length ? table(['Action', 'Target'], rows, 'targets') : bar('No files to change.');
}

async function checkUpdate(app) {
  app.footer.textContent = 'Saving local edits and fetching updates…';
  app.preview = await app.api('update');
  app.navigation();
  changes(app, app.preview);
}

export function update(app) {
  if (app.preview) return changes(app, app.preview);
  app.main.replaceChildren(bar(button('Check for updates', () => checkUpdate(app), 'primary'),
    'Commits pending edits locally and fetches changes. Nothing is pushed.'));
}

export function changes(app, plan) {
  const { view, main, footer, api, refresh, warn } = app;
  const updating = app.route.page === 'Update';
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
      app.preview = null;
      await refresh({ page: 'Install' });
      footer.textContent = updating ? 'Updated and installed.' : 'Installed.';
    } else {
      if (updating) app.preview = result;
      changes(app, result);
      warn(result.stale ? 'The preview changed. Check it again before continuing.' : 'Check the conflicts and errors.');
    }
  }, 'primary');
  if (updating) {
    actions.append(button('Check again', () => checkUpdate(app)));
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
