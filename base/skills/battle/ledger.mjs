import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const [file, ...entry] = process.argv.slice(2);
const sides = ['red', 'blue'];
const kinds = ['feature', 'look', 'fix', 'speed', 'code', 'checks'];
const turnMinutes = 15;
const landingsPerCheck = 10;
const cost = { block: 5, unread: 5, reject: 20 };

function fail(message) {
  console.error(message);
  process.exit(1);
}

const mean = list => list.reduce((sum, n) => sum + n, 0) / list.length;
const show = n => Number.isFinite(n) ? String(Math.round(n * 10) / 10) : '–';
const other = side => sides.find(s => s !== side);

// A round is one review by the whole panel of one version of a PR.
const scored = round => Object.values(round.verdicts).filter(v => v.word !== 'unread');
const average = (round, key) => mean(scored(round).map(v => v[key]));
// The reviewed version that the PR stands on: the newest one, or an earlier one that the author went back to.
const lastDone = item => item.rounds.slice(item.back?.after ?? 0).findLast(round => round.done && !round.cancelled) ?? item.back?.round;
const allApprove = round => Object.values(round.verdicts).every(v => v.word === 'approve' || v.word === 'suggest');
const lands = (round, bar) => allApprove(round) && average(round, 'quality') >= bar;

function outcome(round, bar) {
  const said = word => Object.keys(round.verdicts).filter(name => round.verdicts[name].word === word).join(' and ');
  if (said('unread')) return { text: `sent back unread by ${said('unread')}` };
  const held = [said('reject') && `rejected by ${said('reject')}`, said('block') && `blocked by ${said('block')}`].filter(Boolean);
  if (held.length) return { text: held.join(' and ') };
  if (average(round, 'quality') < bar) return { text: `quality ${show(average(round, 'quality'))} is below the bar of ${bar}` };
  return { text: said('suggest') ? `approved, with suggestions from ${said('suggest')}` : 'approved by all, land it' };
}

function parseVerdict(value, rescore) {
  const unread = /^([\w-]+)=unread\/(\d+)$/.exec(value);
  if (unread && !rescore) return { name: unread[1], word: 'unread', minutes: Number(unread[2]) };
  const [, name, word, ...numbers] = /^([\w-]+)=(approve|suggest|block|reject|score)\/(-?\d+)\/(\d+)\/(\d+)$/.exec(value)
    ?? fail('Write a verdict as claude=approve/6/8/12, for value, quality, and minutes, or as claude=unread/3.');
  const [points, quality, minutes] = numbers.map(Number);
  if ((word === 'score') !== rescore) fail('Use score after a change landed, and approve, suggest, block, or reject before that.');
  if (points > 10 || points < (rescore ? -10 : 0) || quality > 10) fail('Points run from 0 to 10. Only the value of a landed change can go down to -10.');
  return { name, word, value: points, quality, minutes };
}

function replay(rows) {
  const prs = new Map();
  const penalties = { red: 0, blue: 0 };
  const away = new Set();
  const breaks = [];
  let panel, bar, turn, freeSince, closing = false, landings = 0;
  const state = () => ({ prs: [...prs.values()], penalties, away, breaks, panel, bar, turn, freeSince, closing, landings });
  const active = () => [...prs.values()].flatMap(item => item.rounds).find(round => round.started && !round.done);
  const finish = (round, ts) => {
    round.done = ts;
    freeSince = ts;
  };
  const finishWhenComplete = (round, ts) => {
    if (panel.every(name => name in round.verdicts)) finish(round, ts);
  };

  for (const { ts, event, side, pr, value, note } of rows) {
    if (event === 'note') continue;
    if (event === 'check') {
      landings = 0;
      continue;
    }
    if (event === 'deadline') {
      closing = true;
      continue;
    }
    if (event === 'bar') {
      bar = Number(value);
      if (!/^\d+(\.\d+)?$/.test(value) || bar >= 10) fail('The bar is a quality from 0 up to, but not including, 10.');
      continue;
    }
    if (event === 'panel') {
      panel = value.split(',');
      if (panel.length < 2 || new Set(panel).size !== panel.length || panel.some(name => !/^[\w-]+$/.test(name))) {
        fail('Name two or more reviewers by their family, each family once, as claude,gpt,gemini.');
      }
      const round = active();
      if (round) {
        for (const name of Object.keys(round.verdicts)) if (!panel.includes(name)) delete round.verdicts[name];
        finishWhenComplete(round, ts);
      }
      continue;
    }
    if (!sides.includes(side)) fail(`${event} needs red or blue.`);
    if (event === 'cutoff' || event === 'resumed') {
      const [red, blue] = sides.map(s => credit(state(), s));
      breaks.push({ ts, side, event, red, blue, note });
      if (event === 'cutoff') away.add(side);
      else away.delete(side);
      continue;
    }
    if (event === 'opened') {
      if (!panel || bar === undefined) fail('Record the panel and the bar first.');
      if (!/^\d+$/.test(pr) || prs.has(pr)) fail(`Give the number of a new PR, not ${pr}.`);
      if (Number.isNaN(Date.parse(value))) fail('Give the start time in UTC, such as 2026-05-24T09:40:00Z.');
      const [, kind, title] = new RegExp(`^(${kinds.join('|')}): (.+)$`).exec(note) ?? fail(`Start the note with the kind, one of ${kinds.join(', ')}, and a colon.`);
      prs.set(pr, { pr, side, kind, title, started: value, rounds: [] });
      continue;
    }
    const item = event === 'penalty' && pr === '-' ? { side } : prs.get(pr);
    if (item?.side !== side) fail(`PR ${pr} was not opened by ${side}.`);
    const round = item.rounds?.at(-1);
    if (event === 'sent' || event === 'rebased' || event === 'rescore') {
      if ((event === 'rescore') !== Boolean(item.landed)) fail('Send a PR before it lands, and rescore it after that.');
      item.dropped = false;
      if (round && !round.started) {
        // A better version of a waiting PR keeps its place, unless it was only waiting for a rebase.
        round.head = value;
        round.repaired ||= item.repaired;
        if (event === 'sent' && round.type === 'rebased') Object.assign(round, { type: 'sent', at: ts });
        continue;
      }
      if (round && !round.done) {
        round.cancelled = true;
        finish(round, ts);
      }
      if (event === 'rebased' && !(lastDone(item) && lands(lastDone(item), bar))) fail('Only an approved PR goes ahead of the line for a rebase.');
      item.rounds.push({ type: event, head: value, at: ts, verdicts: {}, base: lastDone(item), repaired: item.repaired || (round?.cancelled && round.repaired) });
      item.repaired = false;
    } else if (event === 'restored') {
      const back = item.rounds.findLast(r => r.head === value && r.done && !r.cancelled && lands(r, bar));
      if (item.landed || !back) fail('Go back only to the head of a version that every reviewer approved and that reaches the bar.');
      if (round.started && !round.done) fail('Wait until the reviewers are done with this PR.');
      if (!round.started) item.rounds.pop();
      Object.assign(item, { dropped: false, back: { round: back, after: item.rounds.length } });
    } else if (event === 'dispatched') {
      if (active()) fail('The reviewers still have another PR.');
      if (!round || round.started) fail(`PR ${pr} is not waiting for a review.`);
      round.started = ts;
      if (round.type === 'sent') turn = other(side);
    } else if (event === 'verdict') {
      if (!round?.started) fail(`PR ${pr} was not dispatched to the reviewers.`);
      const { name, ...verdict } = parseVerdict(value, round.type === 'rescore');
      if (round.cancelled || (round.done && !(name in round.verdicts))) fail(`The review of PR ${pr} is over.`);
      if (!panel.includes(name)) fail(`The reviewers are ${panel.join(', ')}.`);
      if (round.done && round.verdicts[name].word === 'unread' && verdict.word !== 'unread') {
        // The PR was sent back without a good reason, so the rest of the panel still has to review it.
        if (active()) fail('The reviewers have another PR now. Record this verdict when they are done.');
        round.done = undefined;
      }
      round.verdicts[name] = verdict;
      if (!round.done) {
        if (verdict.word === 'unread') finish(round, ts);
        else finishWhenComplete(round, ts);
      }
    } else if (event === 'landed') {
      if (item.landed || item.dropped || !round?.done || !lastDone(item)) fail(`PR ${pr} has no finished review, was dropped, or already landed.`);
      if (!lands(lastDone(item), bar)) fail(`PR ${pr} cannot land: ${outcome(lastDone(item), bar).text}.`);
      Object.assign(item, { landed: ts, commit: value, how: note, bar, version: lastDone(item) });
      landings += 1;
      if (item.repairs) prs.get(item.repairs).repaired = true;
    } else if (event === 'repair') {
      if (pr === value || prs.get(value)?.side !== side || !prs.get(value).landed) fail('Name the landed PR of the same author that this one repairs.');
      Object.assign(item, { unpaid: true, repairs: value });
      if (item.landed) prs.get(value).repaired = true;
    } else if (event === 'penalty') {
      if (!(Number(value) < 0)) fail('A penalty is a negative number of credits.');
      penalties[side] += Number(value);
      item.unpaid = true;
    } else if (event === 'dropped') {
      item.dropped = true;
      if (round && !round.done) {
        round.cancelled = true;
        finish(round, ts);
      }
    } else fail(`Unknown event ${event}.`);
  }
  return state();
}

const reviews = item => item.rounds.filter(round => round.started && !round.cancelled && round.type !== 'rescore').length;
const count = (rounds, ...words) => rounds.flatMap(round => Object.values(round.verdicts)).filter(v => words.includes(v.word)).length;

// What blocks and rejections took off, in percent, up to and including one version.
// A version right after one that every reviewer approved is a free attempt to make the PR better.
function percentOff(item, until) {
  const costly = item.rounds.slice(0, item.rounds.indexOf(until) + 1).filter(round => !(round.base && allApprove(round.base)));
  const off = costly.flatMap(round => Object.values(round.verdicts)).reduce((sum, v) => sum + (cost[v.word] ?? 0), 0);
  return Math.min(off, 100);
}

function worth(round, bar, off, name) {
  const pick = key => name ? round.verdicts[name]?.[key] ?? 0 : average(round, key);
  const value = pick('value');
  if (value < 0) return -(value ** 2);
  const above = Math.max(0, pick('quality') - bar) / (10 - bar);
  return 10 * value * above ** 2 * (100 - off) / 100;
}

// A version never earns less than an approved one before it, so the best approved version up to it counts.
function best(item, version, bar) {
  return item.rounds.slice(0, item.rounds.indexOf(version) + 1).filter(round => round.done && !round.cancelled && lands(round, bar))
    .map(round => ({ round, off: percentOff(item, round) }))
    .reduce((a, b) => a && worth(a.round, bar, a.off) >= worth(b.round, bar, b.off) ? a : b, undefined);
}

// A rescore can only lower the credits. After a repair by the author, it can win back at most what the change first earned.
// The repair itself and a change that involved cheating can only cost credits.
function earned(item, name) {
  if (!item.landed) return 0;
  const { round: top, off } = best(item, item.version, item.bar);
  const first = worth(top, item.bar, off, name);
  const credits = item.rounds.filter(round => round.type === 'rescore' && round.done && !round.cancelled)
    .reduce((now, round) => Math.min(round.repaired ? first : now, worth(round, item.bar, off, name)), first);
  return item.unpaid ? Math.min(credits, 0) : credits;
}

function credit({ prs, penalties }, side, name) {
  return prs.filter(item => item.side === side).reduce((sum, item) => sum + earned(item, name), penalties[side]);
}

function next({ prs, away, bar, turn, freeSince, closing, landings }) {
  const label = item => `#${item.pr} from ${item.side}`;
  const last = item => item.rounds.at(-1);
  const open = prs.filter(item => !item.dropped);
  const busy = open.find(item => last(item)?.started && !last(item).done);
  const waiting = open.filter(item => last(item) && !last(item).started).sort((a, b) => a.rounds.at(-1).at < b.rounds.at(-1).at ? -1 : 1);
  const free = waiting.filter(item => last(item).type !== 'sent');
  const line = side => waiting.filter(item => last(item).type === 'sent' && (!side || item.side === side));

  if (busy) {
    const given = Object.keys(last(busy).verdicts);
    console.log(`Under review: ${label(busy)}, ${given.length ? `verdicts in from ${given.join(' and ')}` : 'no verdict yet'}.`);
  } else if (free.length) console.log(`Next: ${label(free[0])}, a ${last(free[0]).type === 'rescore' ? 'rescore' : 'rebase'} that uses no turn.`);
  else if (landings >= landingsPerCheck) console.log(`Next: the product check, because ${landings} changes landed since the last one.`);
  else if (!turn || line(turn).length) {
    const [first] = line(turn);
    console.log(first ? `Next: ${label(first)}.` : 'Next: whoever sends a PR first.');
  } else {
    const until = new Date(Date.parse(freeSince) + turnMinutes * 6e4);
    const [first] = line();
    if (closing || away.has(turn) || until <= new Date()) console.log(first ? `Next: ${label(first)}, because ${turn} did not use its turn.` : 'Next: whoever sends a PR first.');
    else console.log(`Next: ${turn} has the turn until ${until.toISOString().slice(0, 19)}Z.${first ? ` After that ${label(first)} goes.` : ''}`);
  }
  if (waiting.length) console.log(`In line: ${waiting.map(label).join(', ')}.`);
  for (const item of open.filter(item => !item.landed && last(item)?.done && lastDone(item))) {
    const round = lastDone(item);
    const points = scored(round).length ? ` Value ${show(average(round, 'value'))}, quality ${show(average(round, 'quality'))}.` : '';
    const off = percentOff(item, round);
    const top = best(item, round, bar);
    const now = lands(round, bar) ? 'It would earn' : `It can go back to ${top?.round.head} and earn`;
    console.log(`${label(item)}: ${outcome(round, bar).text}.${points}${off ? ` Blocks and rejections took off ${off}%.` : ''}${top ? ` ${now} ${item.unpaid ? 'nothing by itself' : show(worth(top.round, bar, top.off))}.` : ''}`);
  }
}

function standings(state) {
  const { prs, penalties, breaks, bar, panel } = state;
  const of = side => prs.filter(item => item.side === side);
  const row = (...cells) => console.log(`| ${cells.map(cell => String(cell).replaceAll('|', '\\|')).join(' | ')} |`);
  const head = (title, ...cells) => {
    console.log(`\n## ${title}\n`);
    row(...cells);
    row(...cells.map(() => '---'));
  };
  const hours = item => (Date.parse(item.landed) - Date.parse(item.started)) / 36e5;
  const landed = prs.filter(item => item.landed);

  head('Standings', '', 'Red', 'Blue');
  const both = (label, value) => row(label, ...sides.map(value));
  both('**Credits**', side => `**${show(credit(state, side))}**`);
  both('Penalties in that', side => penalties[side]);
  both('PRs opened', side => of(side).length);
  both('PRs landed', side => of(side).filter(item => item.landed).length);
  both('PRs dropped', side => of(side).filter(item => item.dropped).length);
  both('Reviews per PR', side => show(mean(of(side).filter(reviews).map(reviews))));
  both('Blocks and rejections', side => ['block', 'reject'].map(word => count(of(side).flatMap(item => item.rounds), word)).join(' and '));
  both('Average hours from start to landing', side => show(mean(of(side).filter(item => item.landed).map(hours))));
  console.log(`\nThe bar is ${bar ?? 'not set'} and the reviewers are ${panel?.join(', ') ?? 'not set'}.`);

  if (breaks.length) {
    head('Interruptions', 'When', 'Who', 'What', 'Credits of Red then', 'Credits of Blue then', 'Why');
    for (const { ts, side, event, red, blue, note } of breaks) row(ts, side, event, show(red), show(blue), note);
  }

  head('Landed changes', 'PR', 'By', 'Kind', 'Change', 'How', 'Commit', 'Hours', 'Reviews', 'Taken off', 'Value and quality', 'Credits');
  for (const item of landed) {
    row(`#${item.pr}`, item.side, item.kind, item.title, item.how, item.commit, show(hours(item)), reviews(item), `${percentOff(item, best(item, item.version, item.bar).round)}%`,
      Object.entries(lastDone(item).verdicts).map(([name, v]) => `${name} ${v.value} and ${v.quality}`).join(', '), show(earned(item)));
  }

  head('Kinds of work', 'Kind', 'Landed by Red', 'Landed by Blue', 'Average value', 'Average quality', 'Credits');
  for (const kind of kinds) {
    const some = landed.filter(item => item.kind === kind);
    row(kind, ...sides.map(side => some.filter(item => item.side === side).length),
      ...['value', 'quality'].map(key => show(mean(some.map(item => average(lastDone(item), key))))),
      show(some.reduce((sum, item) => sum + earned(item), 0)));
  }

  // First scores only. Later rounds follow from what the reviewers already said.
  // Each score is compared with the other reviewers of the same round, so a replaced reviewer still compares fairly.
  const firsts = prs.map(item => ({ side: item.side, round: item.rounds.find(round => round.done && !round.cancelled && scored(round).length > 1) })).filter(first => first.round);
  const total = verdict => (verdict.value + verdict.quality) / 2;
  const names = [...new Set(prs.flatMap(item => item.rounds).flatMap(round => Object.keys(round.verdicts)))];
  head('Reviewers', 'Reviewer', 'First value and quality for Red', 'First value and quality for Blue', 'Leans to', 'Blocks and rejections for Red', 'The same for Blue', 'Credits for Red alone', 'Credits for Blue alone', 'Minutes per review');
  for (const name of names) {
    const own = side => firsts.filter(first => first.side === side && 'value' in (first.round.verdicts[name] ?? {})).map(first => first.round);
    const above = side => mean(own(side).map(round => total(round.verdicts[name]) - mean(scored(round).filter(v => v !== round.verdicts[name]).map(total))));
    const lean = above('red') - above('blue');
    const minutes = prs.flatMap(item => item.rounds).filter(round => name in round.verdicts).map(round => round.verdicts[name].minutes);
    row(name, ...sides.map(side => ['value', 'quality'].map(key => show(mean(own(side).map(round => round.verdicts[name][key])))).join(' and ')),
      !Number.isFinite(lean) ? '–' : Math.abs(lean) < 0.05 ? 'neither' : `${lean > 0 ? 'Red' : 'Blue'} by ${show(Math.abs(lean))}`,
      ...sides.map(side => of(side).flatMap(item => item.rounds).filter(round => ['block', 'reject'].includes(round.verdicts[name]?.word)).length),
      ...sides.map(side => show(credit(state, side, name))), show(mean(minutes)));
  }
  console.log('\nA lean is how much more a reviewer favors one side than the others on the same PRs do, in points per PR.');
}

if (!file || !(entry.length === 0 || entry.length === 5 || (entry.length === 1 && entry[0] === 'next'))) {
  fail('Usage: ledger.mjs <ledger> [next | <event> <red|blue|-> <pr|-> <value> <note>]');
}
const columns = ['ts', 'event', 'side', 'pr', 'value', 'note'];
const rows = existsSync(file)
  ? readFileSync(file, 'utf8').trimEnd().split('\n').slice(1)
    .map(line => Object.fromEntries(line.split('\t').map((cell, i) => [columns[i], cell])))
  : [];

if (entry.length === 5) {
  const cells = [new Date().toISOString().slice(0, 19) + 'Z', ...entry.map(cell => cell.replace(/\s+/g, ' ').trim())];
  replay([...rows, Object.fromEntries(cells.map((cell, i) => [columns[i], cell]))]);
  mkdirSync(path.dirname(file), { recursive: true });
  appendFileSync(file, (existsSync(file) ? '' : columns.join('\t') + '\n') + cells.join('\t') + '\n');
} else (entry.length ? next : standings)(replay(rows));
