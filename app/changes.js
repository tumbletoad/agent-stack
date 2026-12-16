import { node, note, code, button, select, table, countOf } from './ui.js';
import { icon } from './visual.js';

function frame(app, ...steps) {
  const updating = app.route.page === 'Update';
  const other = updating ? 'Install' : 'Update';
  const heading = node('div', 'heading', node('h1', '', app.route.page),
    button([icon(other.toLowerCase()), updating ? 'Local changes' : 'Updates'], () => app.go({ page: other }), 'link'));
  app.main.replaceChildren(node('div', 'scroll', node('div', 'changes-page', heading, steps)));
}

function step(symbol, title, detail, action) {
  return node('section', 'card step', node('span', 'symbol ' + symbol, icon(symbol)),
    node('div', '', node('h2', '', title), node('div', 'detail', detail)), action);
}

async function checkUpdate(app) {
  app.notice.textContent = 'Saving local edits and fetching updates…';
  app.preview = await app.api('update');
  app.notice.textContent = '';
  app.warn('');
  app.navigation();
  changes(app, app.preview);
}

export function update(app) {
  if (app.preview) return changes(app, app.preview);
  frame(app, step('update', 'Check for updates',
    'This commits your edits locally and fetches changes for review. Nothing is pushed.',
    button([icon('reload'), 'Check for updates'], () => checkUpdate(app), 'primary')));
}

function incoming(app, plan) {
  const commits = plan.incoming.flatMap(item => item.commits);
  const title = commits.length ? countOf(commits.length, 'incoming commit') : 'No incoming changes';
  const detail = plan.incoming.map(item => node('div', 'source',
    node('b', '', item.source === 'own' ? 'Your remote' : 'Underlying stack'),
    note(countOf(item.commits.length, 'commit')), item.skills.length > 0 && code(item.skills.join(', ')),
    item.commits.length > 0 && node('ul', '', item.commits.map(text => node('li', '', text)))));
  return step('update', title, detail.length ? detail : 'No remote configured.',
    button([icon('reload'), 'Check again'], () => checkUpdate(app)));
}

function decisions(plan, choices, enable, confirm) {
  const rows = plan.conflicts.map(c => {
    const options = [['', 'Choose…'], ['replace', 'Replace']];
    if (c.canAppend) options.push(['append', 'Append']);
    const choice = select(c.path, options, '');
    choice.onchange = enable;
    choices.set(c.path, choice);
    return [code(c.path), c.reason, choice];
  });
  const first = plan.conflicts.every(c => ['existing instructions', 'outside the stack'].includes(c.reason));
  const all = button('Replace all', () => {
    for (const el of choices.values()) el.value = 'replace';
    enable();
    if (!confirm.disabled) {
      confirm.focus();
      confirm.scrollIntoView({ block: 'nearest' });
    }
  });
  const card = step('warning', rows.length === 1 ? 'One file needs a decision' : rows.length + ' files need decisions',
    first ? 'Agent Stack didn’t create these files and will back them up before replacing them.'
      : 'Agent Stack will back up the existing files before replacing them.', all);
  card.append(node('details', '', node('summary', '', 'Choose file by file'),
    plan.conflicts.some(c => c.canAppend) && node('p', '', 'Append keeps the existing instructions and adds yours below them.'),
    table(['File', 'Reason', 'Decision'], rows)));
  return card;
}

export function changes(app, plan) {
  const { view, api, refresh, warn, notice } = app;
  const updating = app.route.page === 'Update';
  const choices = new Map();
  const confirm = button([icon(updating ? 'update' : 'install'), updating ? 'Update and install' : 'Install changes'], async () => {
    const chosen = value => Array.from(choices).filter(([, el]) => el.value === value).map(([name]) => name);
    notice.textContent = updating ? 'Checking and updating…' : 'Checking and installing…';
    const result = await api(updating ? 'update' : 'apply', {
      expected: plan.approval, replace: chosen('replace'), append: chosen('append'),
    });
    notice.textContent = '';
    if (result.installed) {
      app.preview = null;
      await refresh({ page: 'Install' });
      notice.textContent = updating ? 'Updated and installed.' : 'Installed.';
    } else {
      if (updating) app.preview = result;
      else app.view = { ...view, ...result };
      app.navigation();
      changes(app, result);
      warn(result.stale ? 'The preview changed. Check it again before continuing.' : 'Check the files that need a decision and fix any errors.');
    }
  }, 'primary');
  const steps = [];
  if (updating) steps.push(incoming(app, plan));
  const review = plan.skills.flatMap(s => s.overrides.map(o => o.layer + '/' + s.name + '/' + o.path));
  if (review.length) steps.push(step('warning', 'Original changed', [
    updating && 'You have your own copy and can compare it with the original in the Editor after updating.',
    ...review.map(name => node('code', 'original', name)),
  ]));
  if (plan.errors.length) steps.push(step('error', 'Fix these issues before installing', plan.errors.join(' ')));
  const progress = note('');
  const pending = plan.changes.length || plan.adopt || plan.incoming?.some(i => i.commits.length);
  function enable() {
    const remaining = [...choices.values()].filter(el => !el.value).length;
    progress.textContent = plan.errors.length ? 'Fix the issues above' : remaining ? countOf(remaining, 'decision') + ' left'
      : choices.size ? 'Next, select ' + confirm.textContent + '.' : 'Ready to install';
    confirm.disabled = !!plan.errors.length || remaining > 0 || !pending;
  }
  if (plan.conflicts.length) steps.push(decisions(plan, choices, enable, confirm));
  if (plan.changes.length) {
    const rows = plan.changes.map(c => [node('span', 'tag', c.action), code(c.path)]);
    steps.push(node('details', 'card files', node('summary', '', icon('file'), countOf(rows.length, 'file') + ' to change'),
      table(['Action', 'File'], rows)));
  } else if (plan.adopt) steps.push(step('info', 'The files already match', 'Install to mark these files as part of your stack.'));
  if (plan.checks.length) steps.push(step('info', 'Checks', node('ul', '', plan.checks.map(text => node('li', '', text)))));
  enable();
  if (pending) steps.push(node('div', 'actions', progress, confirm));
  else if (!updating) steps.push(step('check', 'No changes to install', 'The files on this computer match your stack.'));
  if (!updating && view.backupId) steps.push(step('restore', 'Last install',
    'Restore the files as they were before your last install.', button('Restore last install', async () => {
      if (!window.confirm('Restore the files from before the last install?')) return;
      await api('restore', { expected: view.backupId });
      app.preview = null;
      await refresh();
      notice.textContent = 'Restored the previous install.';
    })));
  frame(app, ...steps);
}
