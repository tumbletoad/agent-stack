import { node, button, select, countOf } from './ui.js';
import { icon, logo, svg, tone } from './visual.js';

function nextStep({ view, preview, go, openSkill }) {
  function card(signal, title, detail, action, route) {
    const open = typeof route === 'function' ? route : () => go({ page: route });
    return node('section', 'card ov-next',
      node('span', 'ov-signal ov-' + signal, icon(signal)),
      node('div', '', node('h2', '', title), node('p', '', detail)),
      button([action, icon('right')], open, signal === 'check' ? '' : 'primary'));
  }

  if (view.errors.length) return card('error', 'Check your setup', view.errors[0], 'Open editor', 'Editor');
  if (preview?.errors.length) return card('error', 'The update needs attention', preview.errors[0], 'Review update', 'Update');

  const incoming = preview?.incoming.some(item => item.commits.length);
  const updating = incoming && preview.conflicts.length > 0;
  const n = (updating ? preview : view).conflicts.length;
  if (view.registered && n) {
    return card('warning', n === 1 ? 'One file needs a decision' : n + ' files need decisions',
      'Choose what to do with existing files before you ' + (updating ? 'update.' : 'install.'),
      updating ? 'Review update' : 'Review files', updating ? 'Update' : 'Install');
  }

  const skill = view.skills.find(s => s.overrides.length);
  if (skill) {
    const { path, layer } = skill.overrides[0];
    return card('warning', 'An original changed', 'Review your copy of ' + skill.name + ' against the original.',
      'Review copy', () => openSkill(skill.name, path, layer));
  }
  if (!view.registered) return card('info', 'This checkout is for editing',
    'Use the checkout set up on this computer to install changes or get updates.', 'Browse skills', 'Skills');
  if (incoming) return card('update', 'An update is available',
    'Review the incoming changes before installing them.', 'Review update', 'Update');
  if (view.changes.length || view.adopt) return card('install', 'Ready to install',
    view.changes.length ? 'Review ' + countOf(view.changes.length, 'change') + ' on this computer.'
      : 'The files already match. Mark them as installed.', 'Review changes', 'Install');
  return card('check', 'Everything is up to date', 'There are no changes to install on this computer.',
    'Check for updates', 'Update');
}

function versions(app) {
  const { view, choose, api, refresh } = app;
  const options = view.layers.filter(l => view.registered ? l.name !== 'personal' :
    !view.layers.some(p => p.on === l.name)).map(l => l.name);
  if (options.length < 2) return;
  const other = options.filter(name => name !== (view.registered ? view.variant : view.owner));
  const control = select('Switch version', [['', 'Switch version'], ...other], '', async variant => {
    if (!view.registered) return choose(variant);
    const homes = view.homes.filter(p => p.registered).map(p => p.home);
    await api('setup', { variant, homes });
    app.preview = null;
    await refresh();
  });
  control.options[0].disabled = true;
  control.options[0].hidden = true;
  return node('span', 'ov-switch', control, icon('chevron-down'));
}

const paints = { blue: '#647eff', teal: '#36c4c6', purple: '#a283ef', pink: '#dc84be', amber: '#edac4b', green: '#38b88b' };

function diagram(view, layers, buttons) {
  const face = 'M12 34 77 2q8-4 16 0l65 32q10 5 0 10L93 76q-8 4-16 0L12 44q-10-5 0-10Z';
  const plates = layers.map(({ name, on, editable }, i) => {
    const color = paints[tone(view, name)];
    const id = 'ov-plate-' + i;
    const mark = icon(!on ? 'stack' : name === 'personal' ? 'person' : editable || i === layers.length - 2 ? 'building' : 'lock');
    mark.setAttribute('x', 71);
    mark.setAttribute('y', 30);
    mark.setAttribute('width', 28);
    mark.setAttribute('height', 28);
    const plate = svg('g', { transform: 'translate(0 ' + (i * 59 + 3) + ')' },
      svg('linearGradient', { id, x2: '95%', y2: '100%' },
        svg('stop', { 'stop-color': color }), svg('stop', { offset: 1, 'stop-color': color, 'stop-opacity': .64 })),
      svg('path', { fill: color, opacity: .72, d: 'M7 40v7q0 3 5 6l65 32q8 4 16 0l65-32q5-3 5-6v-8z' }),
      svg('path', { fill: 'var(--card)', d: face }),
      svg('path', { fill: 'url(#' + id + ')', stroke: color, d: face }),
      svg('path', { fill: 'none', stroke: 'white', opacity: .38, d: 'M15 42 79 73q6 3 12 0l64-31' }), mark);
    plate.onclick = () => buttons[i].click();
    return plate;
  });
  return svg('svg', { class: 'ov-art', viewBox: '0 0 178 ' + (92 + (layers.length - 1) * 59),
    'aria-hidden': true }, ...plates.reverse());
}

function setup(app) {
  const { view } = app;
  const layers = view.layers.filter(l => l.active).reverse();
  const buttons = layers.map(({ name, on, editable, uncommitted, unpushed }) => {
    const color = tone(view, name);
    const count = view.skills.filter(s => s.layers.includes(name)).length;
    const hints = [uncommitted && countOf(uncommitted, 'local change'),
      unpushed && countOf(unpushed, 'unpushed commit')].filter(Boolean);
    return button([
      node('span', 'ov-dot'),
      node('span', 'ov-label', node('b', '', name), node('span', '', on ? 'Based on ' + on : 'Base layer',
        ' · ', countOf(count, 'skill')), hints.length > 0 && node('span', 'ov-hint', hints.join(' · '))),
      node('span', 'ov-access', icon(editable ? 'edit' : 'lock'), editable ? 'Editable' : 'Read-only'),
    ], async () => {
      let path = 'guide.md';
      if (!view.guides.includes(name)) {
        const files = await app.api('files');
        path = files.layers.find(l => l.layer === name).files[0];
      }
      return app.go({ page: 'Editor', layer: name, path });
    }, 'ov-layer tone-' + color);
  });
  return node('section', 'card ov-setup',
    node('div', 'ov-heading', node('h2', '', 'Active setup'), versions(app)),
    node('div', 'ov-stack', layers.length > 1 && node('b', '', view.variant),
      node('div', 'ov-drawing', diagram(view, layers, buttons), node('div', '', buttons))),
    node('div', 'ov-foot', layers.length > 1 ? 'Higher layers take priority when instructions differ.' : 'Select the layer to open it in the editor.'));
}

const names = { codex: 'Codex', claude: 'Claude Code', cursor: 'Cursor', antigravity: 'Antigravity', grok: 'Grok' };

function providerState(view, provider) {
  if (!provider.registered) return ['info', 'Not used'];
  const applies = ({ path }) => path.startsWith('.agents/skills/') || path.startsWith(provider.home + '/') ||
    provider.shared && path.startsWith(provider.shared + '/');
  if (view.conflicts.some(applies)) return ['warning', 'Needs a decision'];
  if (!provider.found || view.changes.some(applies) || view.adopt && !view.backupId) return ['install', 'Not installed yet'];
  return ['check', 'Installed'];
}

function providers({ view, go }) {
  const rows = view.homes.map(p => {
    const [state, label] = providerState(view, p);
    return node('div', 'ov-provider',
      node('span', 'ov-logo', logo(p.tool)),
      node('div', 'ov-label', node('b', '', names[p.tool] ?? p.tool), node('code', '', '~/' + p.home)),
      node('span', 'ov-state ov-' + state, icon(state), label));
  });
  return node('section', 'card ov-providers',
    node('div', 'ov-heading', node('h2', '', 'Providers found', node('span', 'ov-count', rows.length))),
    node('div', 'ov-list', rows.length ? rows : node('p', '', 'No provider folders found on this computer.')),
    node('div', 'ov-foot', button(['Manage in Settings', icon('right')], () => go({ page: 'Settings' }), 'link')));
}

export function overview(app) {
  const { view } = app;
  return node('div', 'overview scroll', node('div', 'ov-wrap',
    node('h1', '', 'Overview'),
    node('p', '', view.registered ? 'These are the instructions for your agents on this computer.' : 'Explore the instructions in this checkout.'),
    nextStep(app),
    node('div', 'ov-columns', setup(app), providers(app)),
    view.checks.length > 0 && node('section', 'ov-checks',
      node('h2', '', icon('info'), 'Checks'), node('ul', '', view.checks.map(text => node('li', '', text))))));
}
