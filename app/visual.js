export function svg(tag, attributes, ...children) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  element.append(...children);
  return element;
}

const circle = 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0';
const file = 'M5 2h9l5 5v15H5zM14 2v5h5';
const paths = {
  sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4m0-14.2-1.4 1.4M6.3 17.7l-1.4 1.4',
  moon: 'M20.9 14.1A9.1 9.1 0 0 1 9.8 3a9.1 9.1 0 1 0 11.1 11.1Z',
  search: 'M17.3 10.5a6.8 6.8 0 1 1-13.6 0 6.8 6.8 0 1 1 13.6 0M16 16l5 5',
  filter: 'M3 5h18M6 12h12M9 19h6',
  sort: 'M7 20V4L3 8m4-4 4 4m6-4v16l-4-4m4 4 4-4',
  lock: 'M7 10h10q2 0 2 2v7q0 2-2 2H7q-2 0-2-2v-7q0-2 2-2M8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  edit: 'M3 21l1-5L17 3q1-1 2 0l2 2q1 1 0 2L8 20zM14 6l4 4',
  save: 'M3 3h14l4 4v14H3zM7 3v6h9V3M7 21v-7h10v7',
  reload: 'M20 4v5h-5m-11 11v-5h5m-5.3-5A8.5 8.5 0 0 1 19 6.7L20 9M4 15l1 2.3A8.5 8.5 0 0 0 20.3 14',
  copy: 'M9 9h12v12H9zM15 5V3H3v12h2',
  compare: 'M3 7h17l-4-4m5 14H4l4 4',
  close: 'M6 6l12 12M18 6 6 18',
  back: 'M20 12H4l6-6m-6 6 6 6',
  right: 'M4 12h15m-6-6 6 6-6 6',
  'chevron-right': 'M9 6l6 6-6 6',
  'chevron-left': 'M15 6l-6 6 6 6',
  'chevron-down': 'M6 9l6 6 6-6',
  'chevron-up': 'M6 15l6-6 6 6',
  folder: 'M2 4h7l3 3h10v13H2z',
  'folder-open': 'M2 20V4h7l3 3h8v3M2 20l3-9h18l-3 9z',
  file,
  markdown: file + 'M8.5 17v-6l3.5 4 3.5-4v6',
  json: file + 'M10 10q-1 0-1 2t-1.5 2Q9 14 9 16t1 2m4-8q1 0 1 2t1.5 2Q15 14 15 16t-1 2',
  text: file + 'M9 12h6m-6 4h5',
  check: circle + 'M8 12l3 3 5-6',
  warning: circle + 'M12 7.5V13m0 3.3v.1',
  error: circle + 'M9 9l6 6m0-6-6 6',
  info: circle + 'M12 11v5m0-8v.1',
  update: circle + 'M8 12l4-4 4 4m-4-4v8',
  install: 'M12 3v12l-5-5m5 5 5-5M3 15v5h18v-5',
  restore: 'M3 4v6h6M3 10a9 9 0 1 1 2 8M12 7v5l3 2',
  settings: 'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
  computer: 'M4 4h16v13H4zM2 20h20',
  skill: 'M10 4q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9zM19 2v6m-3-3h6',
  person: 'M16 7.5a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0',
  building: 'M5 3h14v18H5zM9 7h1m4 0h1m-6 4h1m4 0h1M10 21v-6h4v6',
  stack: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
};

function symbol(size, ...children) {
  return svg('svg', { viewBox: '0 0 ' + size + ' ' + size, width: 17, height: 17,
    'aria-hidden': true, fill: 'none', stroke: 'none', 'stroke-width': 1.75,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, ...children);
}

const fill = (color, d) => svg('path', { d, fill: color });
const line = (stroke, d, width) => svg('path', { d, stroke, 'stroke-width': width });

export function icon(name) {
  if (name === 'mark') return symbol(32,
    fill('#4659e9', 'M1 21.3 16 14l15 7.3v3L16 32 1 24.3z'),
    fill('var(--card)', 'm1 18 15-7.5L31 18v2.5L16 28 1 20.5z'),
    fill('#788afb', 'm1 14 15-7.5L31 14v3L16 24.5 1 17z'),
    fill('var(--card)', 'm1 10.5 15-7.4 15 7.4V13l-15 7.5L1 13z'),
    fill('#4559eb', 'M1 7.5 16 0l15 7.5v3L16 18 1 10.5z'),
    fill('#a9baff', 'M16 0 31 7.5 16 15 1 7.5z'),
    fill('#4659ed', 'm16 0 7.4 3.7-15 7.5L1 7.5z'));
  return symbol(24, svg('path', { stroke: 'currentColor', d: Object.hasOwn(paths, name) ? paths[name] : paths.info }));
}

export function logo(tool) {
  switch (tool) {
    case 'claude':
      return symbol(24, ...Array.from({ length: 12 }, (_, i) =>
        svg('path', { d: 'M12 2v9', stroke: '#dd7748', 'stroke-width': 2.4, transform: 'rotate(' + i * 30 + ' 12 12)' })));
    case 'codex':
      return symbol(24, svg('rect', { fill: '#4862da', x: 1, y: 2.5, width: 22, height: 19, rx: 6 }),
        line('white', 'm6 8 4.5 4-4.5 4m7 0h4.5', 2));
    case 'cursor':
      return symbol(24, fill('currentColor', 'm12 1 10 5.5v11L12 23 2 17.5v-11z'),
        fill('var(--card)', 'm4 7 15 1-7 12V12z'));
    case 'antigravity':
      return symbol(24, line('#5185f4', 'M2 18c5 0 6-12 10-12', 3.6),
        line('#da4847', 'M11 6.4c3-2.2 5 3.9 6 6.4', 3.6),
        line('#f4b400', 'm17 12.8 2 3.8', 3.6), line('#15ad82', 'M19 16.6q1 1.4 3 1.4', 3.6));
    case 'grok':
      return symbol(24, fill('currentColor', 'M2 22 17 5l6-4-15 17zM3 16A10 10 0 0 1 16 3l-2 2A8 8 0 0 0 5 14zM21 8A10 10 0 0 1 8 21l2-2a8 8 0 0 0 9-9z'));
    default:
      return icon('computer');
  }
}

export function layerIcon(view, name) {
  const active = view.layers.filter(l => l.active);
  const layer = active.find(l => l.name === name);
  if (!layer.on) return icon('stack');
  if (name === 'personal') return icon('person');
  return icon(layer.editable || layer === active[1] ? 'building' : 'lock');
}

export function tone(view, layer) {
  const active = view.layers.filter(l => l.active);
  const index = active.findIndex(l => l.name === layer);
  if (index <= 0) return 'blue';
  if (index === active.length - 1 && active[index].editable) return 'teal';
  return ['purple', 'pink', 'amber', 'green'][(index - 1) % 4];
}
