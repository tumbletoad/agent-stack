import { icon } from './visual.js';
import { app } from './app.js';

export const providerNames = { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity', cursor: 'Cursor', grok: 'Grok' };
export const providerFolder = ({ home, tool, custom }) => custom ? { home, tool } : home;

export const countOf = (n, noun) => n + ' ' + noun + (n === 1 ? '' : 's');
export const node = (tag, cls, ...children) => {
  const el = document.createElement(tag);
  el.className = cls;
  el.append(...children.flat().filter(c => c != null && c !== false));
  return el;
};
export const bar = (...items) => node('div', 'bar', ...items);
export const note = text => node('span', 'muted', text);
export const label = (name, control) => node('label', '', name, control);
export const code = text => node('code', '', text);
export const button = (text, action, cls = '') => {
  const el = node('button', cls, text);
  el.onclick = () => app.run(action);
  return el;
};
export function iconButton(symbol, title, action, cls = '') {
  const el = button(typeof symbol === 'string' ? icon(symbol) : symbol, action, 'icon-button ' + cls);
  el.setAttribute('aria-label', title);
  el.title = title;
  return el;
}

const tip = node('span', 'tooltip');
tip.setAttribute('role', 'tooltip');
tip.setAttribute('aria-hidden', 'true');
document.addEventListener('scroll', () => tip.remove(), true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') tip.remove(); });

export function tooltip(el, text) {
  if (!el || !text) return el;
  el.setAttribute('aria-description', text);
  el.tabIndex = 0;
  el.onmouseenter = el.onfocus = () => {
    const rect = el.getBoundingClientRect();
    tip.textContent = text;
    el.append(tip);
    const x = rect.left + (rect.width - tip.offsetWidth) / 2;
    tip.style.left = Math.max(8, Math.min(x, innerWidth - tip.offsetWidth - 8)) + 'px';
    tip.style.top = (rect.bottom + tip.offsetHeight + 16 > innerHeight
      ? rect.top - tip.offsetHeight - 8 : rect.bottom + 8) + 'px';
  };
  el.onmouseleave = el.onblur = () => { if (tip.parentNode === el) tip.remove(); };
  return el;
}

// Keep native selection, type-ahead and keyboard navigation for rich options too.
export function menu(title, options, value, change) {
  const el = select(title, [], value, change);
  el.className = 'menu';
  if ('HTMLSelectedContentElement' in window) {
    el.append(node('button', '', node('selectedcontent', '')));
  }
  for (const option of options) {
    const item = node('option', '', option.content);
    item.value = option.value;
    el.append(item);
  }
  el.value = value;
  return el;
}

export function select(title, options, value, change) {
  const el = node('select', '');
  el.setAttribute('aria-label', title);
  for (const pair of options) {
    const [key, text] = typeof pair === 'string' ? [pair, pair] : pair;
    el.add(new Option(text, key));
  }
  el.value = value;
  if (change) el.onchange = () => {
    const next = el.value;
    el.value = value;
    app.run(() => change(next));
  };
  return el;
}
export function table(head, rows, cls = '') {
  return node('table', cls, node('thead', '', node('tr', '', head.map(h => node('th', '', h)))),
    node('tbody', '', rows.map(row => node('tr', '', row.map(v => node('td', '', v))))));
}
