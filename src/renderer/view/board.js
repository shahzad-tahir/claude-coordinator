import { D, v, st, ST, STATIONS, WHAT, PR_TAG, linearColor, line as rule, when } from './base.js';
import { question } from './needs.js';
import { markdown } from '../markdown.js';
import { picker } from './chat.js';
import { waiting, sent } from '../attach.js';
import { stage } from './dashboard.js';
import { ticketChats } from './chats.js';
import { cutMarkdown } from '../../core/text.js';

const GROUPS = { you: ['Needs you', 'you'], work: ['Working', 'act'], oth: ['Waiting for others', 'vio'], hold: ['Nothing running', 'mute'] };

export function prTag(app, key) {
  const p = app.d.prs.find(x => x.key === key);
  if (!p) return { n: key, s: '', url: '#', bg: v('soft'), c: v('mute'), tip: '' };
  const [s, b, c, tip] = PR_TAG(p);
  const k = p.checks;
  return { key, n: key, s, url: p.url, bg: v(b), c: v(c), tip, see: () => app.openPr(key),
    k: k.bad ? `${k.bad} failed` : k.run ? `${k.ok} passed, ${k.run} running` : k.ok ? `${k.ok} passed` : 'none', kc: v(k.bad ? 'bad' : k.run ? 'act' : k.ok ? 'ok' : 'mute'),
    b: p.bot ? `${p.bot.passed ? 'signed off' : 'wants a person'}${p.bot.score ? `, ${p.bot.score}` : ''}` : p.botAsked ? 'asked' : app.d.settings.reviewBot ? 'not asked' : 'none set up', bcx: v(p.bot ? (p.bot.passed ? 'ok' : 'you') : 'mute'),
    h: p.approved.length ? `approved by ${p.approved.join(', ')}` : p.changes.length ? `${p.changes.join(', ')} asked for changes` : p.waiting.length ? `waiting for ${p.waiting.join(', ')}` : 'nobody asked', hc: v(p.approved.length ? 'ok' : p.changes.length ? 'you' : p.waiting.length ? 'vio' : 'mute') };
}

const linear = t => { const [b, c] = linearColor(t.status, t.statusType); return { linear: t.status, lbg: v(b), lc: v(c), lurl: t.url, mis: t.mismatch?.short || '', misWhy: t.mismatch?.why || '' }; };

function stationsOf(app, t) {
  const { s } = app;
  return t.line.map(([k, why], i) => { const z = st(k), key = t.id + i; return { ...z, n: STATIONS[i], what: WHAT[i], why, aria: `${STATIONS[i]}: ${z.word}. ${why}`, wc: v(k === 'wait' ? 'mute' : 'ink'),
    rail: v(t.line[i - 1]?.[0] === 'done' ? 'ok' : 'line'), rd: i ? 'block' : 'none', rk: k === 'now' ? 'flow' : 'rl', dl: `${i * 0.06}s`, dl2: `${i * 0.06 + 0.03}s`, fx: i ? '1 1 0' : '0 0 auto', px: i < 2 ? '-190px' : i > 4 ? '-24px' : '-107px',
    show: s.tip === key, over: () => app.setState({ tip: key }), out: () => app.setState({ tip: null }) }; });
}

// Open pull requests one by one. Merged ones are counted together when there are many.
function tags(app, t) {
  const all = t.prs.map(k => prTag(app, k)), done = all.filter(p => p.s === 'Merged');
  if (done.length < 3) return all;
  return [...all.filter(p => p.s !== 'Merged'), { ...done[0], n: `${done.length} PRs`, tip: done.map(p => p.key).join(', '), url: '#', tap: e => { e.preventDefault(); app.openTicket(t.id); } }];
}

export function board(app) {
  const { s, d, fl } = app;
  const vis = d.tickets.filter(t => (!s.repo || t.repos.includes(s.repo)) && (s.stg == null || stage(t) === s.stg));
  const n = k => vis.filter(t => t.group === k).length;
  const row = (t, i) => { const q = d.questions.find(x => x.ticket === t.id), g = GROUPS[t.group]; return { key: t.id, ...linear(t), id: t.id, title: t.title, where: (n => (n > 1 ? `${t.where}, ${n} chats` : t.where))(d.allChats.filter(c => c.tickets.includes(t.id)).length), prs: tags(app, t), line: stationsOf(app, t), bt: rule(i),
    open: () => app.openTicket(t.id), nh: g[0], nc: v(g[1]), nx: t.next, al: q ? 'Answer' : 'Open', bc: 'b', act: q ? () => app.setState({ scr: 'needs', tab: 'q', qid: q.id }) : () => app.openTicket(t.id), showChat: () => app.openChat(t.chat, t.id) }; };
  return {
    tiles: [['all', 'All tickets', vis.length, 'soft', 'ink'], ['you', 'Need you', n('you'), 'yous', 'you'], ['work', 'Working', n('work'), 'acts', 'act'], ['oth', 'With others', n('oth'), 'vios', 'vio']].map(([k, l, c, nb, nc]) => ({ l, n: c, nb: v(nb), nc: v(nc), fl: fl(`tile${k}`, c, 'bump'), on: s.flt === k, bd: v(s.flt === k ? 'ink' : 'line'), bg: v('card'), go: () => app.setState({ flt: k }) })),
    stg: s.stg == null ? null : { t: `At the step ${STATIONS[s.stg]}`, go: () => app.setState({ stg: null }) },
    legend: ['done', 'now', 'you', 'oth', 'bad', 'wait'].map(k => ({ ...st(k), n: ST[k][3] })),
    noTickets: vis.length ? null : d.status.github.state === 'loading' ? 'Reading your tickets and pull requests.' : s.stg != null ? 'No ticket is at this step right now.' : s.repo ? `No ticket touches ${s.repo} right now.` : 'No tickets yet. They come from Linear, your pull requests and the chats on this Mac.',
    groups: Object.keys(GROUPS).filter(k => s.flt === 'all' || s.flt === k).map(k => ({ key: k, name: GROUPS[k][0], rows: vis.filter(t => t.group === k).map(row) })).filter(g => g.rows.length),
  };
}

// The proof of a ticket: compare slider, screenshots, checks and what is not checked.
export function proof(app, t) {
  const { s } = app;
  const saved = t?.evidence?.verification, chat = t && app.d.chats.find(c => c.id === t.chat);
  const x = saved || (chat?.verification ? { ...chat.verification, kind: '', at: chat.at, shots: [], note: 'Read from the last reply in the chat.' } : null);
  const shots = x?.shots || [], url = f => app.fileUrl(f);
  const b = shots.find(h => h.role === 'before'), a = shots.find(h => h.role === 'after');
  const cp = s.cp;
  return {
    none: !x, kind: x?.kind || '', kb: v(x?.kind === 'Frontend' ? 'vios' : 'teals'), kc: v(x?.kind === 'Frontend' ? 'vio' : 'teal'), at: x ? `Checked ${when(x.at)}` : '',
    cmp: a && b ? { b: url(b.file), a: url(a.file), ba: b.title, aa: a.title } : null, cp, left: `${cp}%`, clip: `inset(0 0 0 ${cp}%)`, setCp: e => app.setState({ cp: +e.target.value }),
    shots: shots.length ? shots.map((h, i) => ({ u: url(h.file), t: h.title, open: () => app.setState({ lb: { shots, i } }) })) : null, note: x?.note || '',
    rows: x?.rows?.length ? x.rows.map(w => { const z = st(w.ok ? 'done' : 'bad'); return { n: w.name, r: w.result, w: w.where || 'In the chat', bg: z.bg, c: z.c, d: z.d }; }) : null, not: x?.not?.length ? x.not : null,
    again: t?.chat ? () => app.confirm({ title: `Check ${t.id} again?`, text: 'Claude runs the related tests again and takes new screenshots if the change shows on a screen. It changes no code.', ok: 'Verify again', run: () => app.api('verify', { ticket: t.id }), done: r => { if (r.reply) app.reply(r.reply.chat, r.reply.text); return r.reply ? null : `The ${t.id} chat is checking it now.`; } }) : null,
  };
}

export function files(app, t) {
  const list = t?.evidence?.artifacts || [], pics = list.filter(f => f.image).map(f => ({ file: f.file, title: f.title || f.name }));
  return { none: !list.length, rows: list.map(f => { const csv = /\.(csv|xlsx?|tsv)$/i.test(f.name); return { key: f.file, n: f.title || f.name, t: f.title ? f.name : '', w: when(f.at), d: D[f.image ? 'img' : csv ? 'csv' : 'file'], bg: v(f.image ? 'vios' : csv ? 'oks' : 'soft'), c: v(f.image ? 'vio' : csv ? 'ok' : 'mute'),
    open: () => (f.image ? app.setState({ lb: { shots: pics, i: pics.findIndex(p => p.file === f.file) } }) : app.run('openEvidence', { file: f.file })) }; }) };
}

export function ticket(app) {
  const { s, d, fl } = app;
  const t = d.tickets.find(x => x.id === s.tid);
  if (!t) return null;
  const chat = app.chatView(t.chat), folder = d.folders.find(f => f.path === t.dir), talks = ticketChats(app, t.id);
  return {
    tk: fl('t', t.id, 'sw'), goBoard: () => app.go('board'), tmsg: s.tmsg, setTmsg: e => app.setState({ tmsg: e.target.value }),
    k: { ...linear(t), vf: proof(app, t), ar: files(app, t), mp: picker(app, t.chat), dir: folder?.short || null, folder: () => app.run('openFolder', { path: t.dir }), menu: s.menu, linMenu: () => app.linearMenu(t),
      stats: (s.stats[t.id] || []).map(x => { const [b, c] = linearColor(x.name, x.type); return { n: x.name, bg: v(b), c: v(c), go: () => app.confirm({ title: `Move ${t.id} to ${x.name}?`, text: `Linear says ${t.status} now.`, ok: `Move to ${x.name}`, run: () => app.api('setStatus', { ticket: t.id, stateId: x.id, name: x.name }), done: `${t.id} is in ${x.name}.`, after: { menu: false } }) }; }),
      line: stationsOf(app, t).map(x => ({ ...x, n: x.n })), qs: d.questions.filter(q => q.ticket === t.id).map(q => question(app, q)),
      done: t.done.map(([k, x]) => { const z = st(k === 'ok' ? 'done' : k); return { t: x, bg: z.bg, c: z.c, d: z.d }; }), hasPr: t.prs.length > 0, prs: t.prs.map(k => prTag(app, k)),
      talks: talks.n || talks.also ? talks : null, chatH: talks.n > 1 ? 'Newest chat' : 'Chat', chat: !!t.chat, chatL: t.chat ? 'Show full chat' : 'Start a chat', showChat: () => (t.chat ? app.openChat(t.chat, t.id) : app.startDialog({ ticket: t.id })), begin: () => app.startDialog({ ticket: t.id }),
      nochat: t.chat ? null : 'No chat on this Mac works on this ticket. Cloud chats of the project are not listed here.',
      msgs: (chat?.items || []).filter(i => i.who !== 'steps').slice(-4).map(i => ({ att: sent(app, t.chat, i), t: i.text && markdown(cutMarkdown(i.text, 900)), al: i.who === 'you' ? 'flex-end' : 'flex-start', bg: v(i.who === 'you' ? 'pris' : 'soft') })),
      route: app.d.chats.find(c => c.id === t.chat)?.project ? 'Starts a new chat that knows this one' : app.d.chats.find(c => c.id === t.chat)?.own ? 'Goes into this chat' : 'Continues this chat here',
      sendMsg: () => app.sayTo(t.chat, s.tmsg, () => app.setState({ tmsg: '' }), `t:${t.chat}`), at: waiting(app, t.chat ? `t:${t.chat}` : null) },
  };
}
