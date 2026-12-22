import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const [file, ...entry] = process.argv.slice(2);
const sides = ['red', 'blue'];

function fail(message) {
  console.error(message);
  process.exit(1);
}

const mean = list => list.reduce((sum, n) => sum + n, 0) / list.length;
const credits = points => Math.sign(points) * points ** 2;
const show = n => Number.isFinite(n) ? String(Math.round(n * 10) / 10) : '–';

function parseScores(value) {
  let spent = 0;
  const scores = Object.fromEntries(value.split(',').map(part => {
    const [, name, points, minutes] = /^([\w-]+)=(-?\d+)\/(\d+)$/.exec(part)
      ?? fail('Write points and minutes as claude=7/12,gpt=6/9,gemini=8/15.');
    if (Math.abs(points) > 10) fail('Points run from 0 to 10, or from -10 after a change landed.');
    spent += Number(minutes);
    return [name, Number(points)];
  }));
  if (Object.keys(scores).length !== 3) fail('Every review needs the scores of three reviewers.');
  return { scores, spent };
}

function replay(rows) {
  const prs = new Map();
  const penalties = { red: 0, blue: 0 };
  const minutes = { red: 0, blue: 0 };
  const breaks = [];
  let reviewers;
  for (const { ts, event, side, pr, value, note } of rows) {
    if (event === 'note') continue;
    if (!sides.includes(side)) fail(`${event} needs red or blue.`);
    if (event === 'cutoff' || event === 'resumed') {
      const [red, blue] = sides.map(s => credit([...prs.values()], penalties, s));
      breaks.push({ ts, side, event, red, blue, note });
      continue;
    }
    if (event === 'opened') {
      if (!/^\d+$/.test(pr) || prs.has(pr)) fail(`Give the number of a new PR, not ${pr}.`);
      if (Number.isNaN(Date.parse(value))) fail('Give the start time in UTC, such as 2026-05-24T09:40:00Z.');
      prs.set(pr, { pr, side, title: note, started: value, rounds: [] });
      continue;
    }
    const item = event === 'penalty' && pr === '-' ? { side } : prs.get(pr);
    if (item?.side !== side) fail(`PR ${pr} was not opened by ${side}.`);
    if (event === 'reviewed') {
      const { scores, spent } = parseScores(value);
      reviewers ??= Object.keys(scores);
      if (reviewers.some(name => !(name in scores))) fail(`The reviewers are ${reviewers.join(', ')}.`);
      if (!item.landed && Object.values(scores).some(n => n < 0)) fail('Points below 0 are for a change that landed.');
      item.rounds.push(scores);
      minutes[side] += spent;
    } else if (event === 'landed') {
      if (!item.rounds.length || item.landed) fail(`PR ${pr} has no review yet, or it already landed.`);
      Object.assign(item, { landed: ts, commit: value, how: note, first: item.rounds.at(-1) });
    } else if (event === 'repair') {
      if (pr === value || prs.get(value)?.side !== side || !prs.get(value).landed) fail('Name the landed PR of the same author that this one repairs.');
      item.unpaid = true;
    } else if (event === 'penalty') {
      if (!(Number(value) < 0)) fail('A penalty is a negative number of credits.');
      penalties[side] += Number(value);
      item.unpaid = true;
    } else if (event === 'dropped') item.dropped = true;
    else fail(`Unknown event ${event}.`);
  }
  return { prs: [...prs.values()], penalties, minutes, breaks, reviewers: reviewers ?? [] };
}

// A change never earns more than it did when it landed, so a repair wins back at most that.
// The repair itself and a change that involved cheating can only cost credits.
function earned(item, pick = scores => mean(Object.values(scores))) {
  if (!item.landed) return 0;
  return Math.min(credits(pick(item.first)), credits(pick(item.rounds.at(-1))), item.unpaid ? 0 : Infinity);
}

function credit(prs, penalties, side, pick) {
  return prs.filter(item => item.side === side).reduce((sum, item) => sum + earned(item, pick), penalties[side]);
}

function standings({ prs, penalties, minutes, breaks, reviewers }) {
  const of = side => prs.filter(item => item.side === side);
  const row = (...cells) => console.log(`| ${cells.map(cell => String(cell).replaceAll('|', '\\|')).join(' | ')} |`);
  const head = (title, ...cells) => {
    console.log(`\n## ${title}\n`);
    row(...cells);
    row(...cells.map(() => '---'));
  };
  const hours = item => (Date.parse(item.landed) - Date.parse(item.started)) / 36e5;

  head('Standings', '', 'Red', 'Blue');
  const both = (label, value) => row(label, ...sides.map(value));
  both('**Credits**', side => `**${show(credit(prs, penalties, side))}**`);
  both('Penalties in that', side => penalties[side]);
  both('PRs opened', side => of(side).length);
  both('PRs landed', side => of(side).filter(item => item.landed).length);
  both('PRs dropped', side => of(side).filter(item => item.dropped).length);
  both('Average hours from start to landing', side => show(mean(of(side).filter(item => item.landed).map(hours))));

  both('Review minutes', side => minutes[side]);

  if (breaks.length) {
    head('Interruptions', 'When', 'Who', 'What', 'Credits of Red then', 'Credits of Blue then', 'Why');
    for (const { ts, side, event, red, blue, note } of breaks) row(ts, side, event, show(red), show(blue), note);
  }

  head('Landed changes', 'PR', 'By', 'Change', 'How', 'Commit', 'Hours', ...reviewers, 'Credits');
  for (const item of prs.filter(item => item.landed)) {
    row(`#${item.pr}`, item.side, item.title, item.how, item.commit, show(hours(item)),
      ...reviewers.map(name => item.rounds.at(-1)[name]), show(earned(item)));
  }

  // First scores only. Later rounds follow from what the reviewers already said.
  const gap = name => {
    const [red, blue] = sides.map(side => mean(of(side).filter(item => item.rounds.length).map(item => item.rounds[0][name])));
    return { red, blue, gap: red - blue };
  };
  head('Reviewers', 'Reviewer', 'First score for Red', 'First score for Blue', 'Leans to', 'Credits for Red alone', 'Credits for Blue alone');
  for (const name of reviewers) {
    const own = gap(name);
    const lean = own.gap - mean(reviewers.filter(other => other !== name).map(other => gap(other).gap));
    row(name, show(own.red), show(own.blue),
      !Number.isFinite(lean) ? '–' : Math.abs(lean) < 0.05 ? 'neither' : `${lean > 0 ? 'Red' : 'Blue'} by ${show(Math.abs(lean))}`,
      ...sides.map(side => show(credit(prs, penalties, side, scores => scores[name]))));
  }
  console.log('\nA lean is how much more a reviewer favors one side than the other two reviewers do, in points per PR.');
}

if (!file || ![0, 5].includes(entry.length)) {
  fail('Usage: ledger.mjs <ledger> [<event> <red|blue|-> <pr|-> <value> <note>]');
}
const columns = ['ts', 'event', 'side', 'pr', 'value', 'note'];
const rows = existsSync(file)
  ? readFileSync(file, 'utf8').trimEnd().split('\n').slice(1)
    .map(line => Object.fromEntries(line.split('\t').map((cell, i) => [columns[i], cell])))
  : [];

if (entry.length) {
  const cells = [new Date().toISOString().slice(0, 19) + 'Z', ...entry.map(cell => cell.replace(/\s+/g, ' ').trim())];
  replay([...rows, Object.fromEntries(cells.map((cell, i) => [columns[i], cell]))]);
  mkdirSync(path.dirname(file), { recursive: true });
  appendFileSync(file, (existsSync(file) ? '' : columns.join('\t') + '\n') + cells.join('\t') + '\n');
} else standings(replay(rows));
