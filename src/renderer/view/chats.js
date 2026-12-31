import { v, count, clock, when, ago, line as rule } from './base.js';

const DAY = 864e5;
const midnight = (now, back = 0) => { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - back); return d.getTime(); };
export const TIMES = { today: ['Today', now => [midnight(now), Infinity]], yday: ['Yesterday', now => [midnight(now, 1), midnight(now)]], week: ['Last 7 days', now => [midnight(now, 6), Infinity]], all: ['Any time', () => [0, Infinity]] };
const ONLY = { all: ['All', () => true], now: ['Active now', c => c.state !== 'idle'], you: ['Needs you', c => c.st === 'you'], project: ['Project', c => c.project], app: ['App', c => c.own] };
const BY = { day: 'Day', ticket: 'Ticket', source: 'Source', status: 'Status' };
const SORT = { last: ['Last active', c => c.last], start: ['Started', c => c.started], ticket: ['Ticket number', c => (c.ticket ? Number(c.ticket.split('-')[1]) : null)], status: ['Status', c => -['you', 'working', 'idle'].indexOf(c.st)] };
const STATE = { you: ['Needs you', 'yous', 'you'], working: ['Working', 'acts', 'act'], idle: ['Idle', 'soft', 'mute'] };
export const source = c => (c.why ? c.why : c.project ? 'Project' : c.own ? 'App' : 'Outside the app');

// The part of a chat's activity inside a time range. A chat counts on every day it has messages, not only on its last one.
export function within(c, [from, to]) {
  const spans = (c.spans || [[c.at, c.at]]).filter(([a, b]) => b >= from && a < to).map(([a, b]) => [Math.max(a, from), Math.min(b, to - 1)]);
  return spans.length ? { last: spans.at(-1)[1], ms: spans.reduce((n, [a, b]) => n + b - a, 0) } : null;
}

export function chatGroups(list, { by = 'day', time = 'all', only = 'all', sort = 'last', up = false, words = '', hits = {}, asks = new Set(), now = Date.now() }) {
  const range = (TIMES[time] || TIMES.all)[1](now), w = words.trim().toLowerCase(), value = (SORT[sort] || SORT.last)[1];
  const rows = list.map(c => { const x = within(c, range); return x && { ...c, ...x, last: c.state !== 'idle' && range[1] === Infinity ? Math.max(x.last, c.at) : x.last, st: asks.has(c.id) || c.state === 'waiting' ? 'you' : c.state === 'working' ? 'working' : 'idle' }; }).filter(c => c && (!w || `${c.ticket || 'no ticket'} ${c.title}`.toLowerCase().includes(w) || hits[c.id]));
  const counts = Object.fromEntries(Object.entries(ONLY).map(([k, [, f]]) => [k, rows.filter(f).length]));
  const day = c => (c.state !== 'idle' && range[1] === Infinity ? 0 : c.last >= midnight(now) ? 1 : c.last >= midnight(now, 1) ? 2 : c.last >= midnight(now, 6) ? 3 : 4);
  const key = { day: c => [day(c), ['Active now', 'Today', 'Yesterday', 'Last 7 days', 'Older'][day(c)]], ticket: c => [c.ticket ? 0 : 1, c.ticket || 'No ticket'], source: c => [['Project', 'App', 'Outside the app', source(c)].indexOf(source(c)), source(c)], status: c => [Object.keys(STATE).indexOf(c.st), STATE[c.st][0]] }[by] || (() => [0, 'All chats']);
  // Rows without a value come last in both directions.
  const order = (a, b) => { const x = value(a), y = value(b); return x == null || y == null ? (x == null) - (y == null) || b.last - a.last : (up ? x - y : y - x) || b.last - a.last; };
  const groups = new Map();
  for (const c of rows.filter((ONLY[only] || ONLY.all)[1]).sort(order)) { const [n, name] = key(c); if (!groups.has(name)) groups.set(name, { n, name, rows: [] }); groups.get(name).rows.push(c); }
  return { counts, total: rows.length, groups: [...groups.values()].sort((a, b) => a.n - b.n) };
}

export const long = ms => { const m = Math.round(ms / 6e4); return m < 1 ? 'under a minute' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
export const modelName = m => { const x = String(m || '').replace(/^claude-/, '').replace(/-\d{8}$/, '').match(/^([a-z]+)-?([\d-]*)/); return x ? `${x[1][0].toUpperCase()}${x[1].slice(1)} ${x[2].replace(/-/g, '.')}`.trim() : ''; };
const at = t => (new Date(t).toDateString() === new Date().toDateString() ? clock(t) : `${when(t).replace(/ \d.*M$/, '')}, ${clock(t)}`);

const tint = src => ({ srb: v({ Project: 'vios', App: 'pris' }[src] || 'soft'), src2: v({ Project: 'vio', App: 'prt' }[src] || 'mute') });

// All chats of one ticket, newest first, and apart from them the ones that only name it.
export function ticketChats(app, id) {
  const { s, d } = app, asks = new Set(d.questions.map(q => q.chat).filter(Boolean));
  const row = c => {
    const st = asks.has(c.id) || c.state === 'waiting' ? 'you' : c.state === 'working' ? 'working' : 'idle', [word, sb, sc] = STATE[st], src = source(c), on = !!s.co && s.chatT === c.id;
    return { key: c.id, title: c.title || 'No title', word, sb: v(sb), sc: v(sc), src, ...tint(src), last: `Active ${at(c.at)}`, start: `Started ${at(c.started)}`, say: c.say ? `${c.say.you ? 'You' : 'Claude'}: ${c.say.text}` : '', on: on ? 'true' : 'false', bd: v(on ? 'prt' : 'line'), bg: v(on ? 'pris' : 'card'), other: c.ticket && c.ticket !== id ? `On ${c.ticket}` : '', open: () => app.openChat(c.id, c.ticket || id) };
  };
  const newest = (a, b) => b.at - a.at, rows = d.allChats.filter(c => c.tickets.includes(id)).sort(newest).map(row), also = d.allChats.filter(c => c.mentions.includes(id)).sort(newest), k = `also:${id}`, open = !!s.unfold[k];
  const threads = d.threads.filter(t => t.ticket === id).reverse().map(t => ({ key: `t${t.at}`, title: t.title || 'No title', word: 'In the cloud', sb: v('soft'), sc: v('mute'), src: 'Project', ...tint('Project'), last: `Started ${at(t.at)}`, start: t.url ? 'Its status is only in Claude' : 'Not clear if it started', say: '', on: 'false', bd: v('line'), bg: v('card'), other: '', open: () => (t.url ? app.openInClaude(t.url) : app.go('claude')) }));
  return { n: rows.length + threads.length, rows: [...rows, ...threads], also: also.length ? { l: `Also mentions ${id}`, n: also.length, open: open ? 'true' : 'false', turn: open ? 'none' : 'rotate(-90deg)', tog: () => app.setState({ unfold: { ...s.unfold, [k]: !open } }), rows: open ? also.map(row) : null } : null };
}

export function chats(app) {
  const { s, d, fl } = app, p = { by: 'day', time: 'all', only: 'all', sort: 'last', up: false, ...d.settings.chatList, ...s.cl };
  const set = x => { const next = { ...p, ...x }; app.setState({ cl: next }); app.run('setting', { name: 'chatList', value: next }); };
  const asks = new Set(d.questions.map(q => q.chat).filter(Boolean)), hits = s.hits?.q === s.cq ? s.hits.ids : {}, find = { ...p, words: s.cq, hits, asks }, { groups, counts, total } = chatGroups(s.auto ? [...d.allChats, ...d.autoRuns] : d.allChats, find), auto = chatGroups(d.autoRuns, { ...find, only: 'all' }).total;
  const chip = (on, l, go, n) => ({ l, n: n == null ? '' : String(n), on: on ? 'true' : 'false', bg: v(on ? 'ink' : 'card'), bd: v(on ? 'ink' : 'rim'), c: v(on ? 'w1' : 'ink'), nc: v(on ? 'w1' : 'mute'), go });
  const small = (on, l, go) => ({ l, on: on ? 'true' : 'false', bg: v(on ? 'pris' : 'soft'), c: v(on ? 'prt' : 'mute'), go });
  const repo = c => d.folders.filter(f => c.dir === f.path || c.dir?.startsWith(`${f.path}/`)).sort((a, b) => b.path.length - a.path.length)[0]?.repo;
  const row = (c, i) => {
    const [word, sb, sc] = STATE[c.st], src = source(c), model = modelName(c.model);
    return { key: c.id, bt: rule(i), word, sb: v(sb), sc: v(sc), run: c.st === 'working' ? 'run' : '', title: c.title || 'No title', cur: s.co && s.chatT === c.id ? v('soft') : '', open: () => app.openChat(c.id, c.ticket),
      tk: c.ticket || '', openT: () => (d.tickets.some(t => t.id === c.ticket) || d.prs.some(x => x.ticket === c.ticket) ? app.openTicket(c.ticket) : app.say(`${c.ticket} is not on your board any more.`)), noTk: !c.ticket,
      src, ...tint(src), hit: hits[c.id] || '', more: c.tickets.length > 1 ? `Also ${c.tickets.slice(1).join(', ')}` : '', repo: repo(c) || '',
      last: at(c.last), ago: p.time === 'all' || c.last > Date.now() - DAY ? ago(c.last) : '', start: `Started ${at(c.started)}`, long: c.spans ? `Active ${long(c.ms)}` : 'Active time not known', model };
  };
  return {
    threads: d.threads.length ? d.threads.slice(-20).reverse().map((t, i) => ({ key: `${t.at}`, bt: rule(i), title: t.title || 'No title', tk: t.ticket || '', at: at(t.at), s: t.url ? 'In the cloud, status only in Claude' : 'Not clear if it started. Look in Claude.', open: t.url ? () => app.openInClaude(t.url) : () => app.go('claude') })) : null,
    clk: fl('cl', `${p.by}${p.time}${p.only}${p.sort}${p.up}`, 'sw'), cq: s.cq, setCq: e => app.searchChats(e.target.value), auto: auto ? { t: `${count(auto, 'automatic run')} ${s.auto ? 'shown' : 'hidden'}`, why: 'Tests, helpers and programs that nobody talks to.', l: s.auto ? 'Hide' : 'Show', go: () => app.setState({ auto: !s.auto }) } : null,
    times: Object.entries(TIMES).map(([k, [l]]) => chip(p.time === k, l, () => set({ time: k }))), only: Object.entries(ONLY).map(([k, [l]]) => chip(p.only === k, l, () => set({ only: k }), counts[k])),
    bys: Object.entries(BY).map(([k, l]) => small(p.by === k, l, () => set({ by: k }))), sorts: Object.entries(SORT).map(([k, [l]]) => small(p.sort === k, l, () => set({ sort: k }))),
    dir: () => set({ up: !p.up }), dirL: p.sort === 'ticket' ? (p.up ? 'Lowest first' : 'Highest first') : p.sort === 'status' ? (p.up ? 'Idle first' : 'Needs you first') : p.up ? 'Oldest first' : 'Newest first', dirD: p.up ? 'M8 13V3M4 7l4-4 4 4' : 'M8 3v10M4 9l4 4 4-4',
    none: groups.length ? null : !d.allChats.length && d.status.claude.state === 'loading' ? 'Reading the chats on this Mac.' : d.status.claude.state === 'bad' ? d.status.claude.error : d.allChats.length ? 'No chat matches these filters.' : 'No chats on this Mac in the last 30 days.',
    clear: d.allChats.length && !groups.length ? () => { set({ time: 'all', only: 'all' }); app.setState({ cq: '' }); } : null,
    groups: groups.map(g => { const k = `cg:${p.by}:${g.name}`, shut = !!s.unfold[k]; return { key: k, name: g.name, n: g.rows.length, open: shut ? 'false' : 'true', turn: shut ? 'rotate(-90deg)' : 'none', tog: () => app.setState({ unfold: { ...s.unfold, [k]: !shut } }), rows: shut ? null : g.rows.map(row) }; }),
    foot: `${count(total, 'chat')} from the last 30 days on this Mac, and older ones you used in this app. Breaks over 10 minutes don't count as active time. Chats that your project runs in the cloud can't be listed here.`, goProject: () => app.go('claude'),
  };
}
