const $ = selector => document.querySelector(selector);
const main = $('main'), notice = $('#notice'), message = $('#message');
const token = location.hash.slice(1);
let variant;

export const app = {
  main, notice, view: undefined, preview: undefined, route: { page: 'Overview' }, dirty: false,
  api, warn, discard, go, choose, openSkill,
};

async function api(op, args) {
  let res;
  try {
    res = await fetch('/api', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Stack-Token': token },
      body: JSON.stringify({ op, variant, ...args }) });
  } catch {
    throw Error('Server unreachable. Keep this tab open and copy any unsaved text before restarting.');
  }
  const data = await res.json();
  if (!res.ok) throw Error(data.error);
  return data;
}

function warn(text) {
  message.hidden = !text;
  message.textContent = text;
}

function discard() {
  return !app.dirty || confirm('Discard unsaved changes?');
}
async function go(next) {
  if (!discard()) return;
  await app.refresh(next);
}

async function choose(name) {
  variant = name;
  await app.refresh({ page: 'Overview' });
}

function openSkill(name, file, layer, outside) {
  if (outside) return go({ page: 'Editor', skill: name, outside });
  const skill = app.view.skills.find(s => s.name === name);
  const version = skill.files.find(f => f.path === (file ?? 'SKILL.md')) ?? skill.files[0];
  return go({ page: 'Editor', layer: layer ?? version.layer ?? version.layers.at(-1),
    path: 'skills/' + name + '/' + version.path });
}
