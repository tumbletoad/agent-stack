import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';

const [file, ...entry] = process.argv.slice(2);
const sides = ['red', 'blue'];
const kinds = ['feature', 'look', 'fix', 'speed', 'code', 'checks'];
const landingsPerCheck = 10;
const cost = { block: 5, unread: 5, reject: 20 };

function fail(message) {
  console.error(message);
  process.exit(1);
}

const mean = list => list.reduce((sum, n) => sum + n, 0) / list.length;
const median = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const show = n => Number.isFinite(n) ? String(Math.round(n * 10) / 10) : '–';
const list = names => names.join(', ').replace(/, ([^,]*)$/, ' and $1');
const minutes = (from, to) => (Date.parse(to) - Date.parse(from)) / 6e4;
const other = side => sides.find(s => s !== side);

// A reviewer is one of its family, such as claude-1 and claude-2. Each version needs one verdict from every family.
const family = reviewer => reviewer.split('-')[0];
const families = panel => [...new Set(panel.map(family))];

// A round is the review of one version of a PR. Each family starts on it when one of its reviewers is free.
// It is done when every family gave its verdict, or when one found a fault and nobody is at work on it anymore.
// It is closed when the author moved on to another version or dropped the PR.
const last = item => item.rounds.at(-1);
const pending = round => Boolean(round) && !round.done && !round.closed;
const atWork = round => pending(round) ? Object.keys(round.started).filter(name => !(name in round.verdicts)) : [];
const faulty = round => Object.values(round.verdicts).some(v => v.word in cost);
const scored = round => Object.values(round.verdicts).filter(v => v.word !== 'unread');
const average = (round, key) => mean(scored(round).map(v => v[key]));
// The reviewed version that the PR stands on: the newest one, or an earlier one that the author went back to.
const lastDone = item => item.rounds.slice(item.back?.after ?? 0).findLast(round => round.done) ?? item.back?.round;
const allApprove = round => Object.values(round.verdicts).every(v => v.word === 'approve' || v.word === 'suggest');
const join = (...notes) => notes.filter(note => note !== '-').join(' ') || '-';
const lands = (round, bar) => allApprove(round) && average(round, 'quality') >= bar;

const missing = (round, panel) => families(panel).filter(name => !(name in round.verdicts));
// Every review has its own number, as 60.3 for the third one of PR 60, so that a late verdict never counts for another version.
const id = item => `${item.pr}.${item.rounds.length}`;

// Whether a family still has to start on this PR. After a fault nobody starts, because the author has to change it first.
const openTo = (item, name) => !item.held && pending(last(item)) && !(name in last(item).started) && !faulty(last(item));
const assigned = (prs, reviewer) => prs.find(item => atWork(last(item)).some(name => last(item).started[name].reviewer === reviewer));

// Each family alternates between the contestants by itself. When one side has nothing for it, it goes on with the other side.
function choose({ prs, turn }, name) {
  const rank = item => last(item).type !== 'sent' ? 0 : item.side === turn[name] ? 1 : 2;
  return prs.filter(item => openTo(item, name)).sort((a, b) => rank(a) - rank(b) || last(a).at.localeCompare(last(b).at))[0];
}

function outcome(round, bar) {
  const said = word => list(Object.keys(round.verdicts).filter(name => round.verdicts[name].word === word));
  if (said('unread')) return { text: `sent back unread by ${said('unread')}` };
  const held = [said('reject') && `rejected by ${said('reject')}`, said('block') && `blocked by ${said('block')}`].filter(Boolean);
  if (held.length) return { text: held.join(' and ') };
  if (average(round, 'quality') < bar) return { text: `quality ${show(average(round, 'quality'))} is below the bar of ${bar}` };
  return { text: said('suggest') ? `approved, with suggestions from ${said('suggest')}` : 'approved by all, land it' };
}

function parseVerdict(value, rescore) {
  const unread = /^([a-z]+(?:-\d+)?)=unread\/(\d+)$/.exec(value);
  if (unread && !rescore) return { reviewer: unread[1], word: 'unread', minutes: Number(unread[2]) };
  const [, reviewer, word, ...numbers] = /^([a-z]+(?:-\d+)?)=(approve|suggest|block|reject|score)\/(-?\d+)\/(\d+)\/(\d+)$/.exec(value)
    ?? fail('Write a verdict as claude-1=approve/6/8/12, for value, quality, and minutes, or as claude-1=unread/3.');
  const [points, quality, minutes] = numbers.map(Number);
  if ((word === 'score') !== rescore) fail('Use score after a change landed, and approve, suggest, block, or reject before that.');
  if (points > 10 || points < (rescore ? -10 : 0) || quality > 10) fail('Points run from 0 to 10. Only the value of a landed change can go down to -10.');
  return { reviewer, word, value: points, quality, minutes };
}

function replay(rows) {
  const prs = new Map();
  const penalties = { red: 0, blue: 0 };
  const breaks = [];
  const turn = {};
  let panel, bar, landings = 0;
  const panels = [];
  const state = () => ({ prs: [...prs.values()], penalties, breaks, panel, panels, bar, turn, landings });
  const settle = round => {
    round.done = false;
    round.done = !atWork(round).length && (!missing(round, panel).length || faulty(round));
  };
  // The author moved on to another version or dropped the PR. A fault that was found still counts.
  const close = round => {
    if (round) Object.assign(round, { done: round.done || faulty(round), closed: true });
  };

  for (const { ts, event, side, pr: target, value, note } of rows) {
    const [pr] = event === 'verdict' ? target.split('.') : [target];
    if (event === 'note') continue;
    if (event === 'check') {
      landings = 0;
      continue;
    }
    if (event === 'bar') {
      bar = Number(value);
      if (!/^\d+(\.\d+)?$/.test(value) || bar >= 10) fail('The bar is a quality from 0 up to, but not including, 10.');
      continue;
    }
    if (event === 'panel') {
      panel = value.split(',');
      if (families(panel).length < 2 || new Set(panel).size !== panel.length || panel.some(name => !/^[a-z]+(-\d+)?$/.test(name))) {
        fail('Name the reviewers by their family, from two or more families, with a number when a family has more, as gpt,claude-1,claude-2.');
      }
      panels.push({ ts, panel });
      // A version that did not land yet needs every family of the new panel.
      for (const item of prs.values()) {
        const round = last(item);
        if (!round || round.closed || (item.landed && round.done)) continue;
        for (const name of atWork(round)) if (!panel.includes(round.started[name].reviewer)) delete round.started[name];
        settle(round);
      }
      continue;
    }
    if (!sides.includes(side)) fail(`${event} needs red or blue.`);
    if (event === 'cutoff' || event === 'resumed') {
      const [red, blue] = sides.map(s => credit(state(), s));
      breaks.push({ ts, side, event, red, blue, note });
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
    const round = item.rounds && last(item);
    if (event === 'sent' || event === 'rebased' || event === 'rescore') {
      if ((event === 'rescore') !== Boolean(item.landed)) fail('Send a PR before it lands, and rescore it after that.');
      item.dropped = false;
      const waiting = pending(round);
      if (waiting && !Object.keys(round.started).length) {
        // A better version of a waiting PR keeps its place, unless it was only waiting for a rebase.
        Object.assign(round, { head: value, note: join(round.note, note), repaired: round.repaired || item.repaired });
        item.repaired = false;
        if (event === 'sent' && round.type === 'rebased') Object.assign(round, { type: 'sent', at: ts });
        continue;
      }
      if (event === 'rebased' && !(lastDone(item) && lands(lastDone(item), bar))) fail('Only an approved PR goes ahead of the line for a rebase.');
      close(round);
      item.rounds.push({ type: event, head: value, note: waiting && event === 'rescore' ? join(round.note, note) : note, at: waiting && event === round.type ? round.at : ts, started: {}, verdicts: {}, base: lastDone(item), repaired: item.repaired || (waiting && round.repaired) });
      item.repaired = false;
    } else if (event === 'restored') {
      const back = item.rounds.findLast(r => r.head === value && r.done && lands(r, bar));
      if (item.landed || !back) fail('Go back only to the head of a version that every reviewer approved and that reaches the bar.');
      if (atWork(round).length) fail('Wait until the reviewers are done with this PR.');
      if (Object.keys(round.started).length) close(round);
      else item.rounds.pop();
      Object.assign(item, { dropped: false, back: { round: back, after: item.rounds.length } });
    } else if (event === 'hold' || event === 'released') {
      item.held = event === 'hold' && note;
    } else if (event === 'started') {
      const name = family(value);
      if (!panel.includes(value)) fail(`The reviewers are ${list(panel)}.`);
      if (assigned([...prs.values()], value)) fail(`${value} is still at work on another PR.`);
      if (!openTo(item, name)) fail(`PR ${pr} is not waiting for ${name}.`);
      round.started[name] = { reviewer: value, ts };
      if (round.type === 'sent') turn[name] = other(side);
    } else if (event === 'verdict') {
      if (item.landed && round.type !== 'rescore') fail(`PR ${pr} landed. Record a rescore first.`);
      const verdict = parseVerdict(value, round?.type === 'rescore');
      const name = family(verdict.reviewer);
      if (!panel.includes(verdict.reviewer)) fail(`The reviewers are ${list(panel)}.`);
      if (!round || round.closed || !(name in round.verdicts || round.started[name]?.reviewer === verdict.reviewer)) {
        fail(`${verdict.reviewer} is not at work on the current version of PR ${pr}. Take a PR first.`);
      }
      if (target !== id(item)) fail(`Name the review, as take gave it. The current one of PR ${pr} is ${id(item)}, and an earlier one is over.`);
      // A verdict that was wrong is replaced. When that removes the only fault, the other families still have to review the version.
      const settled = round.done && !faulty(round);
      const { reviewer } = round.started[name];
      if (reviewer !== verdict.reviewer && panel.includes(reviewer)) fail(`${reviewer} reviewed this version of PR ${pr}, not ${verdict.reviewer}.`);
      round.verdicts[name] = { ...verdict, ts: round.verdicts[name]?.ts ?? ts };
      if (!settled) settle(round);
    } else if (event === 'landed') {
      if (item.landed || item.dropped || pending(round) || !lastDone(item)) fail(`PR ${pr} has no finished review, was dropped, or already landed.`);
      if (item.held) fail(`PR ${pr} is on hold: ${item.held}`);
      const names = missing(lastDone(item), panel);
      if (names.length && !faulty(lastDone(item))) fail(`PR ${pr} still needs a review by ${list(names)}. Record sent with the same head.`);
      if (!lands(lastDone(item), bar)) fail(`PR ${pr} cannot land: ${outcome(lastDone(item), bar).text}.`);
      Object.assign(item, { held: false, landed: ts, commit: value, how: note, bar, version: lastDone(item) });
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
      close(round);
    } else fail(`Unknown event ${event}.`);
  }
  return state();
}

const reviews = item => item.rounds.filter(round => round.done && round.type !== 'rescore').length;
const count = (rounds, ...words) => rounds.flatMap(round => Object.values(round.verdicts)).filter(v => words.includes(v.word)).length;

// What blocks and rejections took off, in percent, up to and including one version.
// The first version after one that every family approved is a free attempt to make the PR better, once per approved version.
function percentOff(item, until) {
  const costly = item.rounds.slice(0, item.rounds.indexOf(until) + 1).filter(round => !(round.base && allApprove(round.base) && item.rounds.find(r => r.done && r.base === round.base) === round));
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
  return item.rounds.slice(0, item.rounds.indexOf(version) + 1).filter(round => round.done && lands(round, bar))
    .map(round => ({ round, off: percentOff(item, round) }))
    .reduce((a, b) => a && worth(a.round, bar, a.off) >= worth(b.round, bar, b.off) ? a : b, undefined);
}

// A rescore can only lower the credits. After a repair by the author, it can win back at most what the change first earned.
// The repair itself and a change that involved cheating can only cost credits.
function earned(item, name) {
  if (!item.landed) return 0;
  const { round: top, off } = best(item, item.version, item.bar);
  const first = worth(top, item.bar, off, name);
  const credits = item.rounds.filter(round => round.type === 'rescore' && round.done)
    .reduce((now, round) => Math.min(round.repaired ? first : now, worth(round, item.bar, off, name)), first);
  return item.unpaid ? Math.min(credits, 0) : credits;
}

function credit({ prs, penalties }, side, name) {
  return prs.filter(item => item.side === side).reduce((sum, item) => sum + earned(item, name), penalties[side]);
}

function next(state) {
  const { prs, panel, bar, landings } = state;
  const label = item => `#${item.pr} from ${item.side}`;
  const open = prs.filter(item => !item.dropped);
  const busy = open.flatMap(item => atWork(last(item)).map(name => ({ item, ...last(item).started[name] })));
  const free = panel.filter(reviewer => !busy.some(work => work.reviewer === reviewer));
  const wake = families(panel).flatMap(name => free.filter(reviewer => family(reviewer) === name).slice(0, open.filter(item => openTo(item, name)).length));

  for (const { item, reviewer, ts } of busy) console.log(`At work: ${reviewer} on ${label(item)}, for ${show(minutes(ts, new Date().toISOString()))} minutes.`);
  if (wake.length) console.log(`Wake ${list(wake)}: there is work.`);
  else if (!busy.length) console.log('Nothing to review.');
  for (const item of open) {
    const names = families(panel).filter(name => openTo(item, name));
    if (names.length) console.log(`In line: ${label(item)}, for ${list(names)}.`);
    if (item.held) console.log(`On hold: ${label(item)}. ${item.held}`);
  }
  const age = (Date.now() - (statSync(`${file}.lock`, { throwIfNoEntry: false })?.mtimeMs ?? Date.now())) / 1e3;
  if (age > 10) console.log(`Stuck: a write was cut off ${show(age)} seconds ago. Check that no ledger command still runs, and remove the folder ${file}.lock.`);
  if (landings >= landingsPerCheck) console.log(`Due: the product check, because ${landings} changes landed since the last one.`);
  for (const item of open.filter(item => !item.landed && !item.held && !pending(last(item)) && lastDone(item))) {
    const round = lastDone(item);
    const names = faulty(round) ? [] : missing(round, panel);
    if (names.length) {
      console.log(`${label(item)}: ${round.head} still needs a review by ${list(names)}. Record sent with the same head.`);
      continue;
    }
    const points = scored(round).length ? ` Value ${show(average(round, 'value'))}, quality ${show(average(round, 'quality'))}.` : '';
    const off = percentOff(item, round);
    const top = best(item, round, bar);
    const now = lands(round, bar) ? 'It would earn' : `It can go back to ${top?.round.head} and earn`;
    console.log(`${label(item)}: ${outcome(round, bar).text}.${points}${off ? ` Blocks and rejections took off ${off}%.` : ''}${top ? ` ${now} ${item.unpaid ? 'nothing by itself' : show(worth(top.round, bar, top.off))}.` : ''}`);
  }
}

function standings(state, end) {
  const { prs, penalties, breaks, bar, panel, panels } = state;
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
  // Each score is compared with the other families in the same round, so a changed panel still compares fairly.
  const rounds = prs.flatMap(item => item.rounds);
  const firsts = prs.map(item => ({ side: item.side, round: item.rounds.find(round => round.done && scored(round).length > 1) })).filter(first => first.round);
  const total = verdict => (verdict.value + verdict.quality) / 2;
  const names = [...new Set(rounds.flatMap(round => Object.keys(round.verdicts)))];
  head('Reviewing families', 'Family', 'First value and quality for Red', 'First value and quality for Blue', 'Leans to', 'Blocks and rejections for Red', 'The same for Blue', 'Credits for Red alone', 'Credits for Blue alone');
  for (const name of names) {
    const own = side => firsts.filter(first => first.side === side && 'value' in (first.round.verdicts[name] ?? {})).map(first => first.round);
    const above = side => mean(own(side).map(round => total(round.verdicts[name]) - mean(scored(round).filter(v => v !== round.verdicts[name]).map(total))));
    const lean = above('red') - above('blue');
    row(name, ...sides.map(side => ['value', 'quality'].map(key => show(mean(own(side).map(round => round.verdicts[name][key])))).join(' and ')),
      !Number.isFinite(lean) ? '–' : Math.abs(lean) < 0.05 ? 'neither' : `${lean > 0 ? 'Red' : 'Blue'} by ${show(Math.abs(lean))}`,
      ...sides.map(side => of(side).flatMap(item => item.rounds).filter(round => ['block', 'reject'].includes(round.verdicts[name]?.word)).length),
      ...sides.map(side => show(credit(state, side, name))));
  }
  console.log('\nA lean is how much more a reviewer favors one side than the others on the same PRs do, in points per PR.');

  const work = rounds.flatMap(round => Object.entries(round.verdicts).map(([name, verdict]) => ({ ...verdict, minutesTaken: minutes(round.started[name].ts, verdict.ts) })));
  const reviewed = rounds.filter(round => round.type !== 'rescore' && Object.keys(round.started).length);
  const begin = rounds.flatMap(round => Object.values(round.started)).map(start => start.ts).sort()[0];
  // Only the time on the panel counts, so a reviewer that joined late is not shown as idle before that.
  const onPanel = reviewer => panels.reduce((sum, { ts, panel: on }, i) => {
    const [from, to] = [ts > begin ? ts : begin, panels[i + 1]?.ts ?? end];
    return on.includes(reviewer) && to > from ? sum + minutes(from, to) : sum;
  }, 0);
  head('Reviewers', 'Reviewer', 'Verdicts', 'Average value and quality', 'Minutes at work per review', 'Minutes from start to verdict', 'Busy');
  for (const reviewer of [...new Set(work.map(v => v.reviewer))].sort()) {
    const own = work.filter(v => v.reviewer === reviewer);
    row(reviewer, own.length, ['value', 'quality'].map(key => show(mean(own.filter(v => key in v).map(v => v[key])))).join(' and '),
      show(mean(own.map(v => v.minutes))), show(mean(own.map(v => v.minutesTaken))), `${show(100 * own.reduce((sum, v) => sum + v.minutesTaken, 0) / onPanel(reviewer))}%`);
  }
  const first = median(reviewed.map(round => minutes(round.at, Object.values(round.started).map(start => start.ts).sort()[0])));
  const verdict = median(reviewed.filter(round => round.done).map(round => minutes(round.at, Object.values(round.verdicts).map(v => v.ts).sort().at(-1))));
  console.log(`\nHalf of the versions waited longer than ${show(first)} minutes for the first reviewer, and ${show(verdict)} minutes for the last verdict.`);
}

function assignment(item, reviewer) {
  const round = last(item);
  const name = family(reviewer);
  const before = item.rounds.findLast(r => r !== round && name in r.verdicts);
  const text = value => value === '-' ? '' : ` ${value}`;
  if (round.type === 'rescore') console.log(`Review ${id(item)}: score #${item.pr} from ${item.side} again, without a verdict: ${item.title}. What turned out to be wrong:${text(round.note)}`);
  else console.log(`Review ${id(item)}: #${item.pr} from ${item.side} at ${round.head}: ${item.title}.${text(round.note)}`);
  if (before) console.log(`${before.verdicts[name].reviewer} reviewed it before at ${before.head}.`);
  if (round.type !== 'rescore' && Object.keys(round.started).length === 1) console.log(`You are the first on this version, so tell ${item.side} that the review started.`);
  console.log(`Record it with: verdict ${item.side} ${id(item)} ${reviewer}=${round.type === 'rescore' ? 'score' : '<word>'}/<value>/<quality>/<minutes> "<reason>"`);
}

// Several agents write here, so each write reads the newest rows and adds its own as one step.
function lock() {
  const folder = `${file}.lock`;
  mkdirSync(path.dirname(file), { recursive: true });
  for (let tries = 0; ; tries += 1) {
    try {
      mkdirSync(folder);
      break;
    } catch (error) {
      if (!['EEXIST', 'EPERM'].includes(error.code)) throw error;
      // A write takes milliseconds. Never remove the lock here, because it can belong to someone else by the time it is gone.
      if (tries > 200) fail(`Nothing was recorded, because ${folder} is still there. Try again, and tell the Lead when it stays.`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
  process.on('exit', () => rmSync(folder, { recursive: true, force: true }));
}

const columns = ['ts', 'event', 'side', 'pr', 'value', 'note'];
const read = () => existsSync(file)
  ? readFileSync(file, 'utf8').trimEnd().split('\n').slice(1)
    .map(line => Object.fromEntries(line.split('\t').map((cell, i) => [columns[i], cell])))
  : [];

// Checks the event against everything before it, and only then writes it.
function add(rows, ...entry) {
  const cells = [new Date().toISOString().slice(0, 19) + 'Z', ...entry.map(cell => cell.replace(/\s+/g, ' ').trim())];
  const state = replay([...rows, Object.fromEntries(cells.map((cell, i) => [columns[i], cell]))]);
  appendFileSync(file, (existsSync(file) ? '' : columns.join('\t') + '\n') + cells.join('\t') + '\n');
  return state;
}

const [command, reviewer] = entry;
if (!file || !(entry.length === 0 || entry.length === 5 || (entry.length === 1 && command === 'next') || (entry.length === 2 && command === 'take'))) {
  fail('Usage: ledger.mjs <ledger> [next | take <reviewer> | <event> <red|blue|-> <pr|-> <value> <note>]');
}
if (entry.length === 5) {
  lock();
  const state = add(read(), ...entry);
  const item = command === 'verdict' && state.prs.find(item => item.pr === entry[2].split('.')[0]);
  if (command === 'started') assignment(state.prs.find(item => item.pr === entry[2]), entry[3]);
  if (item && !item.landed) {
    const round = last(item);
    const names = faulty(round) ? atWork(round) : missing(round, state.panel);
    console.log(round.done ? `The review of #${item.pr} is finished, so ${item.side} may send a new version.` : `The review of #${item.pr} goes on with ${list(names)}, so ${item.side} waits with a new version.`);
  }
} else if (command === 'take') {
  lock();
  const rows = read();
  const state = replay(rows);
  if (!state.panel?.includes(reviewer)) fail(`The reviewers are ${list(state.panel ?? [])}.`);
  let item = assigned(state.prs, reviewer);
  if (!item) {
    const { side, pr } = choose(state, family(reviewer)) ?? {};
    if (pr) item = add(rows, 'started', side, pr, reviewer, '-').prs.find(item => item.pr === pr);
  }
  if (item) assignment(item, reviewer);
  else console.log('Nothing to review now. End your turn. The Lead wakes you.');
} else if (command === 'next') next(replay(read()));
else {
  const rows = read();
  standings(replay(rows), rows.at(-1)?.ts);
}
