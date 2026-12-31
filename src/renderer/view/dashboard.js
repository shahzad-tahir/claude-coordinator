import { D, v, STATIONS, count, clock, ago, line as rule } from './base.js';

const DAY = 864e5;
const GROUPS = { hold: ['Holding up a chat', 'Claude waits until you answer.'], bad: ['Problems', 'Failed checks, conflicts and chats that stopped.'], decide: ['Decide', 'Your choice moves these on.'], reply: ['Reply', 'Someone asked you in Linear.'], review: ['Review', 'Pull requests of others that ask for you.'] };
const kindOf = q => (q.source === 'live' ? 'hold' : q.kind === 'Problem' || /^gh:(conflict|checks):/.test(q.id) ? 'bad' : 'decide');

// Everything that waits for the person, from the same lists that Needs you, the menu bar and the badge count.
export function actions(d) {
  const t = id => d.tickets.find(x => x.id === id) || {};
  return [
    ...d.questions.map(q => ({ id: q.id, k: kindOf(q), tile: 'q', merge: q.id.startsWith('gh:merge:'), ticket: q.ticket, at: q.at, q, priority: t(q.ticket).priority, due: t(q.ticket).due })),
    ...d.comments.map(c => ({ id: `c:${c.id}`, k: 'reply', tile: 'c', ticket: c.ticket, at: Date.parse(c.at), c, priority: c.priority, due: c.due })),
    ...d.reviews.map(p => ({ id: `r:${p.key}`, k: 'review', tile: 'r', ticket: p.ticket || p.key, at: Date.parse(p.created), p, priority: t(p.ticket).priority, due: t(p.ticket).due })),
  ];
}
const PICK = { all: () => true, q: a => a.tile === 'q', r: a => a.tile === 'r', c: a => a.tile === 'c', merge: a => a.merge, bad: a => a.k === 'bad' };

// In the order of the groups, and the one that has waited longest first.
export function groupActions(list, pick = 'all') {
  return Object.keys(GROUPS).map(k => ({ k, rows: list.filter(a => a.k === k && PICK[pick](a)).sort((a, b) => a.at - b.at) })).filter(g => g.rows.length);
}

// Every chat that runs now, also one without a ticket.
export const active = d => [...d.chats, ...d.allChats.filter(c => !d.chats.some(x => x.id === c.id))].filter(c => c.state !== 'idle');

const start = (now, back = 0) => { const x = new Date(now); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() + back); return x.getTime(); };
export const daysTo = (due, now = Date.now()) => Math.round((start(`${due}T12:00`) - start(now)) / DAY);
const dueText = n => (n < -1 ? `${-n} days overdue` : n === -1 ? 'Due yesterday' : n === 0 ? 'Due today' : n === 1 ? 'Due tomorrow' : `Due in ${n} days`);
// The step a ticket is at now: the first one that is not done.
export const stage = t => { const i = t.line.findIndex(x => x[0] !== 'done'); return i < 0 ? 7 : i; };

// The one or two answers that fit in a row. Everything else opens the full question.
function buttons(app, a) {
  const { q, c, p } = a;
  if (c) return [{ l: 'Reply', cls: 'b p', go: () => app.go('needs', { tab: 'c', cid: c.id }) }];
  if (p) return [{ l: 'Review', cls: 'b p', go: () => app.openPr(p.key) }, { l: 'Let Claude read it', cls: 'b', go: () => app.readPr(p.key) }];
  const open = { l: q?.plan ? 'Read the plan' : 'Answer', cls: 'b p', go: () => app.go('needs', { tab: 'q', qid: q.id }) };
  const words = q.opts.filter(o => ['reply', 'say'].includes(o.act)).length;
  if (q.multi || q.plan || !q.opts.length || words > 2) return [open];
  return q.opts.map((o, i) => ({ ...o, i })).filter(o => o.act !== 'always' && o.act !== 'snooze').slice(0, 2).map(o => ({ l: o.l, tip: o.c, cls: o.rec ? 'b p' : 'b', go: () => app.answer(q, { option: o.i, label: o.l }, true) }));
}
const since = t => { const a = ago(t); return a === 'just now' ? 'a moment' : a.replace(/ ago$/, ''); };
function about(a) {
  const { q, c, p } = a;
  if (c) return [`${c.author} asked: ${c.short}`, `Waiting for ${since(c.at)}`];
  if (p) return [p.title, `Opened ${ago(p.created)} by ${p.by}`];
  return [q.source === 'live' && q.kind === 'Permission' ? q.q : q.short, `${q.source === 'github' ? 'Unchanged' : 'Waiting'} for ${since(q.at)}`];
}
const why = ({ q, c, p }) => (c ? 'Linear comment' : p ? `Asks for your review` : { live: q.kind === 'Permission' ? 'Permission' : 'Question', own: q.kind === 'Problem' ? 'Chat stopped' : 'Question at the end of its chat', mac: 'Question at the end of its chat', project: 'Claude project', github: 'Found on GitHub' }[q.source]);

export function dashboard(app) {
  const { s, d, fl } = app, all = actions(d), now = Date.now(), n = k => all.filter(PICK[k]).length;
  const running = active(d), gh = d.status.github, li = d.status.linear;
  const near = x => (x.due ? daysTo(x.due, now) : null), tone = x => (x < 0 ? 'bad' : x < 2 ? 'you' : 'mute');
  const pick = s.dp in PICK ? s.dp : 'all', groups = groupActions(all, pick);
  const tile = (k, l, nb, nc, tip) => ({ l, tip, n: n(k), on: pick === k ? 'true' : 'false', bd: v(pick === k ? 'ink' : 'line'), nb: v(n(k) ? nb : 'soft'), nc: v(n(k) ? nc : 'mute'), fl: fl(`dt${k}`, n(k), 'bump'), go: () => app.setState({ dp: pick === k ? 'all' : k }) });
  const due = d.tickets.filter(t => t.due && !['completed', 'canceled'].includes(t.statusType) && near(t) <= 7).sort((a, b) => (a.due < b.due ? -1 : 1));
  const today = d.events.filter(e => e.at >= start(now)).sort((a, b) => b.at - a.at), top = Math.max(1, ...STATIONS.map((_, i) => d.tickets.filter(t => stage(t) === i).length));
  const notes = [gh.state === 'loading' && 'GitHub has not answered yet, so pull requests can be missing here.', gh.state === 'bad' && `GitHub did not answer, so this can be out of date. ${gh.error}`, li.state === 'loading' && 'Linear has not answered yet, so comments and due dates are missing here.', li.state === 'bad' && `Linear did not answer, so this can be out of date. ${li.error}`, li.state === 'off' && 'Linear is not connected, so comments and due dates are missing here.'].filter(Boolean);
  return {
    date: new Date(now).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }), say: `${all.length ? `${count(all.length, 'thing')} ${all.length === 1 ? 'needs' : 'need'} you` : 'Nothing needs you'}, and ${running.length ? `${count(running.length, 'chat')} ${running.length === 1 ? 'is' : 'are'} working` : 'no chat is working'}.`,
    tiles: [tile('q', 'Questions', 'yous', 'you', 'Every question of Needs you, with merges and problems'), tile('merge', 'Ready to merge', 'oks', 'ok', 'Also counted in Questions'), tile('r', 'Reviews', 'yous', 'you', ''), tile('c', 'Comments', 'yous', 'you', ''), tile('bad', 'Problems', 'bads', 'bad', 'Also counted in Questions')],
    notes, more: pick === 'all' ? null : () => app.setState({ dp: 'all' }), dgk: fl('dp', pick, 'sw') || 'sw',
    empty: groups.length ? null : all.length ? { t: 'Nothing here', s: 'Other things still wait for you.' } : { t: 'Nothing needs you', s: gh.state === 'loading' ? 'The app is still reading GitHub.' : running.length ? 'Claude is working. The app notifies you when it needs an answer.' : 'You are up to date. Start a ticket, or pick one from the board.' }, goBoard: () => app.go('board', { flt: 'all' }),
    groups: groups.map(g => ({ key: g.k, name: GROUPS[g.k][0], sub: GROUPS[g.k][1], n: g.rows.length, rows: g.rows.map((a, i) => {
      const [text, wait] = about(a), x = near(a), busy = a.q && s.sending === a.q.id;
      return { key: a.id, bt: rule(i), t: a.ticket, text, why: why(a), wait, ib: v(g.k === 'bad' ? 'bads' : 'yous'), ic: v(g.k === 'bad' ? 'bad' : 'you'), d: D[a.c ? 'msg' : a.p ? 'pr' : a.q.icon], code: a.q?.code ? a.q.code.slice(0, 300) : '', pri: a.priority ? `${a.priority} priority` : '', due: x == null ? '' : dueText(x), dc: v(tone(x)),
        openT: () => (a.p && !a.p.ticket ? app.openPr(a.p.key) : app.openTicket(a.ticket)), open: () => (a.c ? app.go('needs', { tab: 'c', cid: a.c.id }) : a.p ? app.openPr(a.p.key) : app.go('needs', { tab: 'q', qid: a.q.id })), bs: buttons(app, a).map(b => ({ ...b, off: !!busy })) };
    }) })),
    work: running.slice(0, 5).map(c => { const plan = c.plan || [], at = plan.filter(p => p.k === 'completed').length, wait = c.state === 'waiting'; return { key: c.id, id: c.ticket || 'No ticket', c: v(wait ? 'gold' : 'act'), run: wait ? '' : 'run', t: wait ? 'Waits for you' : plan.length ? `Step ${Math.min(at + 1, plan.length)} of ${plan.length}: ${(plan.find(p => p.k === 'in_progress') || plan[Math.min(at, plan.length - 1)]).t}` : c.recent?.at(-1)?.t || (c.ticket ? 'Claude is getting started' : c.title), go: () => app.openChat(c.id, c.ticket) }; }), noWork: running.length ? '' : 'No chat is running.', goLive: () => app.go('live'),
    due: due.slice(0, 6).map(t => ({ key: t.id, id: t.id, t: t.title, w: dueText(near(t)), c: v(tone(near(t))), go: () => app.openTicket(t.id) })), noDue: due.length ? '' : li.state === 'ok' ? 'No ticket is due in the next 7 days.' : 'Due dates come from Linear.',
    steps: STATIONS.map((l, i) => { const c = d.tickets.filter(t => stage(t) === i).length; return { l, n: c, w: `${c / top * 100}%`, c: v(c ? 'ink' : 'mute'), go: () => app.go('board', { flt: 'all', repo: null, stg: i }) }; }),
    past: today.slice(0, 5).map(e => ({ h: clock(e.at), t: e.title })), noPast: today.length ? '' : 'Nothing has happened yet today.', goPast: () => app.go('history', { day: 0 }),
  };
}
