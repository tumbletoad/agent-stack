import { nextStep } from './changes.js';
import { node, button, countOf, providerNames, providerFolder } from './ui.js';
import { icon, layerIcon, logo, svg, tone } from './visual.js';

function versions(app) {
  const { view, choose, api, refresh } = app;
  const options = view.layers.filter(l => view.registered ? l.name !== 'personal' :
    !view.layers.some(p => p.on === l.name)).map(l => l.name);
  if (options.length < 2) return;
  const current = view.registered ? view.variant : view.owner;
  const control = node('div', 'ov-switch', options.map(name => {
    const option = button(name, async () => {
      if (name === current) return;
      if (!view.registered) return choose(name);
      const homes = view.homes.filter(p => p.registered).map(providerFolder);
      await api('setup', { variant: name, homes });
      app.preview = null;
      await refresh();
    });
    option.setAttribute('aria-pressed', name === current);
    return option;
  }));
  control.setAttribute('role', 'group');
  control.setAttribute('aria-label', 'Version');
  return control;
}

const paints = { blue: '#647eff', teal: '#36c4c6', purple: '#a283ef', pink: '#dc84be', amber: '#edac4b', green: '#38b88b' };

function diagram(view, layers, rows) {
  const face = 'M12 34 77 2q8-4 16 0l65 32q10 5 0 10L93 76q-8 4-16 0L12 44q-10-5 0-10Z';
  const plates = layers.map(({ name }, i) => {
    const color = paints[tone(view, name)];
    const id = 'ov-plate-' + i;
    const mark = layerIcon(view, name);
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
    plate.onclick = () => rows[i].querySelector('.ov-name').click();
    return plate;
  });
  return svg('svg', { class: 'ov-art', viewBox: '0 0 178 ' + (92 + (layers.length - 1) * 59),
    'aria-hidden': true }, ...plates.reverse());
}

function setup(app) {
  const { view } = app;
  const layers = view.layers.filter(l => l.active).reverse();
  const rows = layers.map(({ name, on, editable, local, uncommitted, unpushed }) => {
    const count = view.skills.filter(s => s.layers.includes(name)).length;
    async function open(changed) {
      let path = 'guide.md';
      if (changed || !view.guides.includes(name)) {
        const { layers } = await app.api('files');
        const { files } = layers.find(l => l.layer === name);
        path = changed ? uncommitted.find(file => files.includes(file)) : files[0];
        if (!path) return app.warn('None of the changed files can be opened in the editor.');
      }
      return app.go({ page: 'Editor', layer: name, path });
    }
    const changes = uncommitted.length > 0 && button(countOf(uncommitted.length, 'file') + ' changed since the last commit',
      () => open(true), 'link ov-hint');
    return node('div', 'ov-layer tone-' + tone(view, name),
      node('span', 'ov-dot'),
      node('span', 'ov-label', button(name, () => open(false), 'ov-name'),
        node('span', '', on ? 'Based on ' + on : 'Base layer', ' · ', countOf(count, 'skill')),
        local && node('span', '', 'Only on this computer')),
      node('span', 'ov-access', icon(editable ? 'edit' : 'lock'), editable ? 'Editable' : 'Read-only'),
      changes, !!unpushed && node('span', 'ov-hint', countOf(unpushed, 'unpushed commit')));
  });
  return node('section', 'card ov-setup',
    node('div', 'ov-heading', node('h2', '', 'Active setup'), versions(app)),
    node('div', 'ov-stack', node('div', 'ov-drawing',
      diagram(view, layers, rows), node('div', '', rows))),
    node('div', 'ov-foot', layers.length > 1 ? 'Higher layers take priority when instructions differ.' : 'Select the layer to open it in the editor.'));
}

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
      node('div', 'ov-label', node('b', '', providerNames[p.tool]), node('code', '', '~/' + p.home)),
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
