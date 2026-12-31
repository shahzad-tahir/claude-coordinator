import config from '../../../app.config.js';
import { D, v, initials, count, ago } from './base.js';
import { markdown } from '../markdown.js';
import { chatPanel, picker } from './chat.js';
import { sizes, SIDE, PANEL } from '../sizes.js';
import { waiting, sent, enter } from '../attach.js';

const SUN = 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8 1.5v1.3M8 13.2v1.3M1.5 8h1.3M13.2 8h1.3M3.4 3.4l.9.9M11.7 11.7l.9.9M12.6 3.4l-.9.9M4.3 11.7l-.9.9';
const MOON = 'M13.5 9.3A5.8 5.8 0 0 1 6.7 2.5a5.8 5.8 0 1 0 6.8 6.8z';

export function shell(app) {
  const { s, d, fl } = app;
  const { github, linear, claude } = d.status;
  const Q = d.questions.length, total = Q + d.reviews.length + d.comments.length, dark = d.settings.dark;
  const cs = s.scr === 'ticket' ? 'board' : s.scr === 'pr' ? 'prs' : s.scr;
  const NAV = [['dash', 'Dashboard', 'M2.5 2.5h4.5v6H2.5zM9 2.5h4.5v3.5H9zM9 8h4.5v5.5H9zM2.5 10.5h4.5v3H2.5z', 0], ['needs', 'Needs you', 'M2.5 9.5h3l1 2h3l1-2h3M2.5 9.5L4.3 3h7.4l1.8 6.5V13h-11z', total], ['board', 'Board', 'M2.5 4h11M2.5 8h11M2.5 12h11M5 2.8v2.4M10 6.8v2.4M7 10.8v2.4', d.tickets.length], ['live', 'Live', 'M2 8h2.6l1.8-4.5 3 9L11.2 8H14', d.chats.filter(c => c.state !== 'idle').length], ['chats', 'Chats', 'M2.5 3h8.5v6H6.5L4 11V9H2.5zM13.5 6v6H12v1.8L9.8 12H7.5', 0], ['prs', 'Pull requests', D.pr, d.prs.filter(p => p.state === 'OPEN' && p.rel !== 'rev').length], ['history', 'History', 'M3 4h10v9.5H3zM3 7h10M5.6 2.5V5M10.4 2.5V5', 0], ['claude', 'Claude project', 'M2.5 3.5h11v7.5H8L5 13.5V11H2.5z', 0], ['conn', 'Connections', 'M6 4.5V2.5M10 4.5V2.5M4.5 4.5h7V8a3.5 3.5 0 0 1-7 0zM8 11.5v2.5', 0]];
  const t = d.tickets.find(x => x.id === s.tid);
  const [title, sub] = { dash: ['Dashboard', 'Everything that needs you, and how the day is going'], chats: ['Chats', 'Every chat on this Mac, and when it was active'], needs: ['Needs you', total ? `${count(Q, 'question')}, ${count(d.reviews.length, 'review')} and ${count(d.comments.length, 'comment')}` : 'All done'], board: ['Board', s.repo ? `Only tickets that touch ${s.repo}` : 'Every ticket, from started to verified'], ticket: [t ? `${t.id} ${t.title}` : 'Ticket', t?.where === 'This Mac' ? 'Its chat is on this Mac' : t?.where === 'Claude project' ? 'Your Claude project works on it' : 'No chat on this Mac yet'], live: ['Live', 'What Claude is doing right now'], prs: ['Pull requests', 'Open PRs you made, and the ones that ask for your review'], pr: ['Pull request', s.pn || ''], history: ['History', 'What happened on each day'], claude: ['Claude project', 'Every thread of your project, also the ones in the cloud'], conn: ['Connections', 'What the app reads, and what it can and cannot do'] }[s.scr];
  const repos = [...new Set([...d.tickets.flatMap(x => x.repos), ...d.prs.filter(p => p.state === 'OPEN').map(p => p.repo)])].map(r => ({ r, n: d.tickets.filter(x => x.repos.includes(r)).length })).sort((a, b) => b.n - a.n).slice(0, 9);
  const lamp = (x, ok, name) => ({ c: v({ ok: 'ok', bad: 'bad', off: 'gold' }[x.state] || 'mute'), t: { ok, bad: `${name} has a problem`, off: `${name} not connected`, loading: `Connecting ${name}` }[x.state] });
  const bad = [[github, 'GitHub'], [linear, 'Linear'], [claude, 'Claude']].find(x => x[0].state === 'bad');
  const ch = s.co && (s.chatT || s.chatFor) ? chatPanel(app) : {};
  const co = coordinator(app), loading = github.state === 'loading';
  const lb = s.lb && { ...s.lb.shots[s.lb.i], n: `${s.lb.i + 1} of ${s.lb.shots.length}` };
  const flip = n => () => app.setState({ lb: { ...s.lb, i: (s.lb.i + n + s.lb.shots.length) % s.lb.shots.length } });
  const full = s.co && s.chatFor && s.wide, wide = k => (k in s.sz ? s.sz[k] : d.settings[k]);
  const w = sizes({ side: wide('sideW'), panel: wide('panelW'), kind: !s.chatFor ? 'co' : s.ct === 'p' ? 'thread' : 'chat', win: innerWidth, open: s.co && !full });
  return {
    appName: config.name, sideW: `${w.side}px`, g1: grip(app, 'sideW', 'Width of the side menu', w.side, SIDE.min, w.sideMax, 1), g2: s.co && !full ? grip(app, 'panelW', 'Width of the right panel', w.panel, PANEL.min, w.panelMax, -1) : null,
    theme: dark ? 'dk' : 'lt', title, sub, ...co,
    nav: NAV.map(([k, name, dd, n]) => ({ name, d: dd, count: n ? String(n) : '', go: () => app.go(k, k === 'board' ? { stg: null } : {}), cur: cs === k ? 'page' : undefined, bg: cs === k ? v('soft') : '', w: cs === k ? 650 : 500, fl: fl(`nav${k}`, n, 'bump'), col: v(cs === k ? 'prt' : 'mute'), cbg: v(k === 'needs' ? 'yous' : 'soft'), ccol: v(k === 'needs' ? 'you' : 'mute') })),
    repos: repos.map(({ r, n }) => ({ name: r, n, on: s.repo === r, bg: s.repo === r ? v('pris') : '', go: () => app.go(cs === 'prs' ? 'prs' : 'board', { repo: s.repo === r ? null : r }) })),
    lamps: [lamp(claude, 'Claude Code connected', 'Claude'), lamp(github, 'GitHub connected', 'GitHub'), lamp(linear, 'Linear connected', 'Linear')], goConn: () => app.go('conn'),
    refresh: () => app.refresh(), spin: s.refreshing || loading ? 'turn' : '', stamp: s.refreshing || loading ? 'Reading' : github.at ? `Updated ${ago(github.at)}` : 'Refresh',
    trouble: s.scr !== 'conn' && bad ? { t: bad[0].error.startsWith(bad[1]) ? bad[0].error : `${bad[1]}: ${bad[0].error}`, l: 'Open Connections', go: () => app.go('conn') } : null,
    newWork: () => app.startDialog({}), flip: () => app.run('setting', { name: 'dark', value: !dark }), flipLabel: dark ? 'Use light colours' : 'Use dark colours', flipC: fl('flip', dark, 'spin'), flipD: dark ? SUN : MOON,
    co: s.co, toggleCo: () => app.setState({ co: !s.co, chatT: null, chatFor: null, wide: false }), isCo: !s.chatFor && !s.chatT, isChat: !!(s.chatT || s.chatFor), capsule: !s.co && s.scr !== 'claude' && !(s.scr === 'needs' && s.tab === 'c' && d.comments.length),
    panelName: s.chatFor ? `${s.chatFor} chat` : 'Coordinator chat', panelW: full ? 'auto' : `${w.panel}px`, panelF: s.chatFor && s.wide ? '1 1 0' : 'none', mainD: s.co && s.chatFor && s.wide ? 'none' : 'flex',
    ch, panelAt: s.chatT || s.chatFor ? ch.at?.key || null : 'co', panelNo: (s.chatT || s.chatFor) && !ch.at?.key ? s.ct === 'p' ? 'Click into the page below first, then paste.' : 'The app only reads this chat, so files cannot be added here.' : null,
    toast: s.toast, toastGo: s.toastGo, toastK: fl('toast', s.toast, 'pop') || 'up', closeToast: () => app.setState({ toast: '', toastGo: null }),
    lb: lb ? { u: lb.src || app.fileUrl(lb.file), t: lb.title, n: lb.n, prev: flip(-1), next: flip(1), close: () => app.setState({ lb: null }) } : null,
  };
}

// An edge that can be dragged. `dir` is 1 when dragging to the right makes the part wider.
function grip(app, k, l, now, min, max, dir) {
  const put = x => app.setState({ sz: { ...app.s.sz, [k]: x === null ? null : Math.min(Math.max(Math.round(x), min), max) } });
  const save = () => app.run('setting', { name: k, value: app.s.sz[k] ?? null });
  return {
    l, now, min, max, on: app.s.drag?.k === k ? 'on' : '',
    down: e => { if (e.button) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); app.setState({ drag: { k, x: e.clientX, from: now } }); },
    move: e => { const g = app.s.drag; if (g?.k === k) put(g.from + (e.clientX - g.x) * dir); },
    up: e => { const g = app.s.drag; if (g?.k !== k) return; app.setState({ drag: null }); if (e.clientX !== g.x && k in app.s.sz) save(); },
    std: () => { put(null); app.run('setting', { name: k, value: null }); },
    key: e => { const to = { ArrowLeft: now - 16 * dir, ArrowRight: now + 16 * dir, Home: min, End: max }[e.key]; if (to == null) return; e.preventDefault(); put(to); clearTimeout(app.sizeTimer); app.sizeTimer = setTimeout(save, 400); },
  };
}

function coordinator(app) {
  const { s, d } = app;
  const Q = d.questions, view = s.coInfo.id ? app.chatView(s.coInfo.id) : null;
  const bub = (who, t, links = null, att = null) => ({ att, al: who === 'you' ? 'flex-end' : 'flex-start', bg: v(who === 'you' ? 'pris' : 'soft'), t, links });
  const first = bub('a', Q.length ? `${Q.length === 1 ? 'One question waits' : `${Q.length} questions wait`} for you. ${Q.length > 3 ? 'The newest:' : ''}` : 'No question waits for you.', Q.length ? Q.slice(0, 3).map(q => { const chat = q.chat || d.tickets.find(t => t.id === q.ticket)?.chat; return { t: `${q.ticket}: ${q.short}`, go: () => app.go('needs', { tab: 'q', qid: q.id }), chat: chat ? () => app.openChat(chat, q.ticket) : null, chatA: `Show the ${q.ticket} chat` }; }) : null);
  const R = d.reviews.length, C = d.comments.length;
  const more = R || C ? [bub('a', `${R ? `${count(R, 'PR')} ${R === 1 ? 'waits' : 'wait'} for your review` : ''}${R && C ? ', and ' : ''}${C ? `${count(C, 'Linear comment')} ${C === 1 ? 'has' : 'have'} no reply from you` : ''}.`, [R && { t: 'See the reviews', go: () => app.go('needs', { tab: 'r' }) }, C && { t: 'See the comments', go: () => app.go('needs', { tab: 'c' }) }].filter(Boolean))] : [];
  const talk = (view?.items || []).filter(i => i.who !== 'steps').slice(-60).map(i => bub(i.who, i.text ? i.md ||= markdown(i.text) : null, null, sent(app, s.coInfo.id, i)));
  if (view?.error) talk.push(bub('a', view.error));
  const targets = [null, ...d.tickets.filter(t => t.chat).map(t => t.id)];
  return {
    target: s.tgt || 'Coordinator', cycle: () => app.setState({ tgt: targets[(targets.indexOf(s.tgt) + 1) % targets.length] }), cmd: s.cmd, setCmd: e => app.setState({ cmd: e.target.value }), sendCo: e => { e.preventDefault(); app.tell(); }, coKey: enter(() => app.tell()), coAt: waiting(app, 'co'),
    coMsgs: [first, ...more, ...talk], coBusy: !!view?.busy, cp: { mp: picker(app, 'co') },
  };
}

// Where new work runs: as a thread in the Claude project, or as a chat on this Mac.
function where(app, g, set) {
  const { d } = app, cloud = app.toProject(g), key = d.threadKey, sent = cloud ? app.threadText(g) : '';
  const option = (k, n, t) => { const on = (cloud ? 'project' : 'mac') === k; return { n, t, on: on ? 'true' : 'false', bd: v(on ? 'prt' : 'rim'), bg: v(on ? 'pris' : 'card'), go: () => { set({ place: k }); app.run('setting', { name: 'place', value: k }); } }; };
  return {
    places: g.move || !d.settings.claudeProject ? null : [option('project', 'Claude project', 'Runs in the cloud, also when this Mac is off. You follow and answer it in Claude, on every device.'), option('mac', 'This Mac', g.chat ? `Goes on in the ${g.ticket} chat, with your local files. You answer it here.` : 'Runs in a work folder here, with your local files. You answer it here.')],
    fresh: !cloud && !g.chat, repoOn: cloud || !g.chat, files: !cloud, cloud: cloud ? {
      folder: g.folder, setFolder: e => set({ folder: e.target.value }), folders: [{ v: '', n: 'In the cloud' }, ...d.folders.filter(f => !g.repo || f.repo === g.repo).map(f => ({ v: f.short, n: `On my computer, in ${f.short}` }))].map(f => ({ ...f, on: f.v === g.folder })),
      sent, size: `${sent.length.toLocaleString('en-US')} of 65,536 characters`,
      note: [g.move && 'The chat on this Mac stays and is marked. Files that were not pushed to GitHub stay here too.', g.busyChat && '**This chat is still working.** Stop it first, or both could do the same work.', key ? 'A start cannot be taken back. Claude has no way to tell this app if the run shows up as a thread inside the project. If you do not see it there, use "Open it" after the start.' : 'The app has no token for the project yet. It copies this text and opens your project here. **Paste it and press Return.** To start with one press, add the token in Connections.', 'This text cannot approve a push, a merge or a message to others. Claude asks you for that in the thread.'].filter(Boolean).map(markdown),
    } : null,
  };
}

export function dialog(app) {
  const { s, d } = app, g = s.dialog;
  if (!g) return null;
  const set = x => app.setState({ dialog: { ...s.dialog, ...x, error: '' } });
  const cloud = app.toProject(g);
  const out = { title: g.move ? 'Move this chat to the project?' : cloud ? 'Start a thread in the project' : g.title, text: g.text && !cloud ? markdown(g.text) : null, quote: g.quote, width: g.start ? '520px' : '440px', error: g.error, off: g.busy, ok: g.busy ? (!cloud && g.busyL) || 'One moment' : cloud ? (d.threadKey ? 'Start in the project' : 'Copy and open the project') : g.ok, close: () => { if (!g.busy) app.setState({ dialog: null, mo: null }); }, hold: e => e.stopPropagation(), submit: e => { e.preventDefault(); e.stopPropagation(); app.submit(); } };
  if (g.place) out.place = { ticket: g.ticket, set: e => set({ ticket: e.target.value }), tickets: d.tickets.map(t => ({ id: t.id, title: t.title })) };
  if (g.start) {
    const names = [...new Set(d.folders.map(f => f.repo))].sort();
    out.start = { ticket: g.ticket, setTicket: e => set({ ticket: e.target.value }), text: g.words, setText: e => set({ words: e.target.value }), at: waiting(app, 'start'), tickets: d.tickets.map(t => ({ id: t.id, title: t.title })), mp: picker(app, 'start'), ...where(app, g, set),
      repos: names.map(n => { const on = g.repo === n; return { n, on: on ? 'true' : 'false', bd: v(on ? 'prt' : 'rim'), bg: v(on ? 'pris' : 'card'), go: () => set({ repo: n }) }; }) };
  }
  if (g.people) {
    const p = d.prs.find(x => x.key === g.key), q = g.q.toLowerCase();
    const past = new Map(d.prs.flatMap(x => x.people.filter(y => y.name !== 'You').map(y => y.login)).reduce((m, l) => m.set(l, (m.get(l) || 0) + 1), new Map()));
    const asked = new Set(p?.people.filter(x => x.state === 'ASKED').map(x => x.login));
    out.people = { q: g.q, setQ: e => set({ q: e.target.value }), wait: g.list ? (g.list.length ? '' : 'Nobody else can review in this repository.') : 'Reading who can review.',
      rows: (g.list || []).filter(u => `${u.name} ${u.login}`.toLowerCase().includes(q)).sort((a, b) => (past.get(b.login) || 0) - (past.get(a.login) || 0) || a.name.localeCompare(b.name)).map(u => { const on = g.picked.includes(u.login); return { key: u.login, n: u.name, i: initials(u.name), on: on ? 'true' : 'false', bg: on ? v('pris') : '', l: on ? 'Picked' : asked.has(u.login) ? 'Already asked' : u.login, go: () => set({ picked: on ? g.picked.filter(x => x !== u.login) : [...g.picked, u.login] }) }; }) };
    out.off = g.busy || !g.picked.length;
  }
  return out;
}
