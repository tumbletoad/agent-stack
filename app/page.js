import { app } from './app.js';
import { node, bar, button, code, note, countOf } from './ui.js';
import { skills } from './skills.js';
import { overview } from './overview.js';
import { editor, load, changed } from './editor.js';
import { settings } from './settings.js';
import { changes, update } from './changes.js';

Object.assign(app, { run, navigation, refresh });
const { main, footer, go, warn, choose, api } = app;
const $ = selector => document.querySelector(selector);
const tabs = ['Overview', 'Skills', 'Editor', 'Settings', 'Update', 'Install'];
let queue = Promise.resolve(), activity = 0, edited = false;
main.addEventListener('input', () => { edited = true; });
for (const event of ['pointerdown', 'keydown']) window.addEventListener(event, () => { activity++; });

function theme(dark) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('#theme').textContent = dark ? 'Light' : 'Dark';
  $('#theme').onclick = () => theme(!dark);
}
theme(!matchMedia('(prefers-color-scheme: light)').matches);

// User actions run in order. A focus read can finish only while the page is idle.
function run(action) {
  activity++;
  document.body.setAttribute('aria-busy', 'true');
  const job = queue = queue.then(() => {
    edited = false;
    return action();
  }).catch(error => {
    if (app.view) navigation();
    warn(error.message);
    if (!main.childElementCount) main.append(bar(button('Retry', () => refresh())));
  }).finally(() => {
    if (queue === job) document.body.removeAttribute('aria-busy');
  });
}

function navigation() {
  const { view, preview, route } = app;
  const pending = preview?.incoming.reduce((sum, item) => sum + item.commits.length, 0);
  const counts = { Install: view.changes.length, Update: pending };
  $('nav').replaceChildren(...tabs.map(name => {
    const tab = button(name, () => go({ page: name }));
    if (name === route.page) tab.setAttribute('aria-current', 'page');
    if (counts[name] != null && view.registered) tab.append(node('span', 'count', counts[name]));
    return tab;
  }));
  footer.replaceChildren(view.registered ? 'Registered' : 'Developer checkout',
    code(view.layers.filter(l => l.active).map(l => l.name).join(' → ')),
    note(view.checks.length ? countOf(view.checks.length, 'check') + ' in Stack' : ''));
}

async function refresh(next = app.route, focus) {
  const latest = await api('status');
  if (focus && focus !== activity) return;
  if (latest.options) {
    if (app.dirty) return warn('Choose a variant after saving your edits.');
    main.replaceChildren(bar('Choose a variant', ...latest.options.map(name => button(name, () => choose(name)))));
    return;
  }
  if (!latest.layers) throw Error(latest.errors.join('\n'));
  const file = next.page === 'Editor' ? await load(app, latest, next) : null;
  // Replacing a pressed button before release cancels its click.
  while ($('button:active')) await new Promise(requestAnimationFrame);
  if (focus ? focus !== activity : edited && app.dirty) return;
  if (focus && app.dirty) {
    if (file && file.revision !== app.file.revision) changed(app, file);
    return;
  }
  if (focus && file?.revision === app.file?.revision && JSON.stringify(app.view) === JSON.stringify(latest)) return;
  const list = $('.skills');
  if (list) app.skillScroll = list.scrollTop;
  const active = document.activeElement;
  const control = active.getAttribute('aria-label');
  const cursor = focus && active === $('textarea') ? [active.selectionStart, active.selectionEnd, active.scrollTop] : null;
  const view = app.view = latest;
  app.route = next;
  app.dirty = false;
  warn(view.errors.join('\n'));
  navigation();
  app.file = file;
  if (next.page === 'Editor') editor(app);
  else if (next.page === 'Overview') main.replaceChildren(overview(app));
  else if (next.page === 'Skills') skills(app);
  else if (next.page === 'Settings') settings(app);
  else if (!view.registered) main.replaceChildren(bar('Only the checkout registered with setup can update or install.'));
  else if (next.page === 'Install') changes(app, view);
  else update(app);
  if (control && active !== document.activeElement) {
    main.querySelector(active.tagName + '[aria-label="' + CSS.escape(control) + '"]')?.focus({ preventScroll: true });
  }
  if (cursor && $('textarea')) {
    $('textarea').setSelectionRange(cursor[0], cursor[1]);
    $('textarea').scrollTop = cursor[2];
  }
}

window.addEventListener('beforeunload', e => {
  if (app.dirty) { e.preventDefault(); e.returnValue = true; }
});
window.addEventListener('focus', () => {
  if (document.body.hasAttribute('aria-busy')) return;
  const focus = ++activity;
  refresh(app.route, focus).catch(error => { if (activity === focus) warn(error.message); });
});
run(() => refresh());
