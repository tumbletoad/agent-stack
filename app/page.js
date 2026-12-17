import { app } from './app.js';
import { icon } from './visual.js';
import { node, bar, button, iconButton, countOf } from './ui.js';
import { skills } from './skills.js';
import { overview } from './overview.js';
import { editor, load, changed } from './editor.js';
import { settings } from './settings.js';
import { changes, selection, nextStep } from './changes.js';

Object.assign(app, { run, navigation, refresh, checkUpdates });
const { main, go, warn, choose, api } = app;
const $ = selector => document.querySelector(selector);
const tabs = { Overview: 'stack', Skills: 'skill', Editor: 'edit', Settings: 'settings' };
$('header strong').prepend(icon('mark'));
for (const [page, symbol] of Object.entries(tabs)) {
  $('nav').append(button([icon(symbol), page], () => go({ page })));
}
const pending = $('#pending');
pending.onclick = () => run(() => go({ page: 'Changes' }));
let queue = Promise.resolve(), activity = 0, edited = false;
main.addEventListener('input', () => { edited = true; });
for (const event of ['pointerdown', 'keydown']) window.addEventListener(event, () => { activity++; });

// A new local port is assigned on every launch. Cookies follow the host.
function theme(name) {
  document.documentElement.dataset.theme = name;
  for (const el of $('#theme').children) el.setAttribute('aria-pressed', el.value === name);
}
for (const name of ['Light', 'Dark']) {
  const el = iconButton(name === 'Light' ? 'sun' : 'moon', name + ' theme', () => {
    theme(el.value);
    document.cookie = 'agent-stack-theme=' + el.value + '; Max-Age=31536000; SameSite=Strict; Path=/';
  });
  el.value = name.toLowerCase();
  $('#theme').append(el);
}
theme(document.cookie.match(/(?:^|; )agent-stack-theme=(dark|light)/)?.[1] ??
  (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));

// User actions run in order. A focus read can finish only while the page is idle.
function run(action) {
  activity++;
  document.body.setAttribute('aria-busy', 'true');
  const job = queue = queue.then(() => {
    $('#notice').textContent = '';
    edited = false;
    return action();
  }).catch(error => {
    $('#notice').textContent = '';
    if (app.view) navigation();
    warn(error.message);
    if (!main.childElementCount) main.append(bar(button('Retry', () => refresh())));
  }).finally(() => {
    if (queue === job) document.body.removeAttribute('aria-busy');
  });
}

function navigation() {
  const { view, route } = app;
  document.title = route.page + ' · Agent Stack';
  for (const el of $('nav').children) {
    if (el.textContent === route.page) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  }
  pending.hidden = !view.registered;
  const count = view.registered ? selection(app).rows.length : 0;
  pending.replaceChildren(icon('install'), 'Changes', count ? node('span', 'count', count) : '');
  pending.title = countOf(count, 'change') + ' to install';
  pending.classList.toggle('current', route.page === 'Changes');
}

// Checks run outside the action queue. Only the header and the two places
// showing the preview need repainting. Never rebuild a live editor.
function checkUpdates() {
  const preview = app.preview = { approval: app.view.approval, checking: true };
  api('update').then(plan => {
    if (plan.localApproval !== preview.approval) throw Error('Your stack changed. Check again.');
    preview.plan = plan;
    preview.checked = new Date();
  }).catch(error => {
    preview.error = error.message;
  }).finally(async () => {
    while (document.body.hasAttribute('aria-busy') || $('button:active')) await new Promise(requestAnimationFrame);
    if (app.preview !== preview) return;
    preview.checking = false;
    navigation();
    if (app.route.page === 'Overview') $('.ov-next')?.replaceWith(nextStep(app));
    if (app.route.page === 'Changes') changes(app, true);
  });
}

async function refresh(next = app.route, focus) {
  const latest = await api('status');
  if (focus && focus !== activity) return;
  if (latest.options) {
    if (app.dirty) return warn('Choose a version after saving your edits.');
    main.replaceChildren(bar('Choose a version', ...latest.options.map(name => button(name, () => choose(name)))));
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
  if (view.registered && view.approval !== app.preview?.approval) checkUpdates();
  warn(view.errors.join('\n'));
  navigation();
  app.file = file;
  if (next.page === 'Editor') editor(app);
  else if (next.page === 'Overview') main.replaceChildren(overview(app));
  else if (next.page === 'Skills') skills(app);
  else if (next.page === 'Settings') settings(app);
  else if (!view.registered) main.replaceChildren(bar('Use the checkout set up on this computer to update or install.'));
  else changes(app);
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
