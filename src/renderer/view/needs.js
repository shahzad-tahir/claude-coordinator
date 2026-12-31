import { D, v, ST, STATIONS, linearColor, count, when, ago } from './base.js';
import { comment } from './comments.js';
import { waiting, enter } from '../attach.js';
import { markdown } from '../markdown.js';

const ROUTE = {
  live: ['oks', 'ok', 'Works', 'Your answer goes straight into this chat, and Claude goes on.'],
  own: ['oks', 'ok', 'Works', 'The app started this chat. Your answer continues it.'],
  mac: ['yous', 'you', 'On this Mac', 'This chat was started outside the app. Your answer continues it here. Do not write to it in Claude at the same time.'],
  project: ['vios', 'vio', 'Claude project', 'Your project takes the answer in its own thread. You press or write it there yourself, here in the app or in the Claude app.'],
  github: ['oks', 'ok', 'Works', 'No chat asked this. The app saw it on GitHub.'],
};

export function question(app, q) {
  const { s, d } = app;
  const t = d.tickets.find(x => x.id === q.ticket);
  const sel = s.sel[q.id] ?? q.opts.findIndex(o => o.rec);
  const r = ROUTE[q.source];
  const free = s.free[q.id] || '', spot = `q:${q.id}`, some = (s.att[spot] || []).length > 0;
  const multi = q.multi?.map(m => ({ q: m.question, raw: m, opts: m.options.map(o => {
    const have = s.multi[q.id]?.[m.question] || [], on = have.includes(o.label);
    return { l: o.label, c: o.description, on: !!on, bd: v(on ? 'prt' : 'rim'), bg: v(on ? 'pris' : 'card'),
      go: () => app.setState({ multi: { ...s.multi, [q.id]: { ...s.multi[q.id], [m.question]: m.multiSelect ? (on ? have.filter(x => x !== o.label) : [...have, o.label]) : [o.label] } } }) };
  }) }));
  const send = () => {
    const files = app.att.ready(spot);
    if (!files) return undefined;
    if (multi) {
      const got = s.multi[q.id] || {};
      const missing = q.multi.find(m => !got[m.question]?.length);
      if (missing && !free && !some) return app.say(`Pick an answer for "${missing.question}" first.`);
      return app.answer(q, { answers: Object.fromEntries(q.multi.map(m => [m.question, (got[m.question] || [free || 'See the attached files.']).join(', ')])), files, label: free || Object.values(got).flat().join(', '), text: '' });
    }
    if (!free.trim() && !some && sel < 0) return app.say(q.opts.length ? 'Pick an option or write an answer first.' : 'Write an answer first.');
    return app.answer(q, free.trim() || some ? { text: free, label: free || 'Attached files', files } : { option: sel, label: q.opts[sel].l });
  };
  const chatOpen = s.co && s.chatT === (q.chat || t?.chat);
  const chat = q.chat || t?.chat;
  return {
    id: q.id, t: q.ticket, tt: t?.title || '', kind: q.kind, q: q.q, short: q.short, ctx: q.ctx, code: q.code || '', plan: q.plan ? q.planMd ||= markdown(q.plan) : null, facts: q.facts?.map(f => ({ c: v(f[0]), t: f[1] })) || null,
    where: q.source === 'github' ? 'GitHub' : q.source === 'project' ? 'Claude project' : 'This Mac', multi, openT: () => app.openTicket(q.ticket),
    line: t ? t.line.map(([k], i) => ({ n: STATIONS[i], c: k === 'wait' ? v('line') : k === 'you' ? v('gold') : v(ST[k][1]), tc: k === 'wait' ? v('mute') : v('ink'), w: ['you', 'now', 'bad', 'oth'].includes(k) ? 650 : 450 })) : null,
    lineLabel: t ? `${t.id} progress: ${t.line.map(([k], i) => `${STATIONS[i]} ${ST[k][3]}`).join(', ')}` : '',
    opts: multi ? [] : q.opts.map((o, i) => { const on = i === sel && !free && !some; return { l: o.l, c: o.c, rec: o.rec, on: on ? 'true' : 'false', bd: v(on ? 'prt' : 'line'), bg: v(on ? 'pris' : 'card'), pk: on ? 'pop1' : '', dot: v(on ? 'pri' : 'mute'), fill: on ? v('pri') : 'transparent', tick: on ? D.ok : D.wait, cls: o.rec ? 'b p' : 'b',
      pick: () => app.setState({ sel: { ...s.sel, [q.id]: i }, free: { ...s.free, [q.id]: '' } }), quick: () => app.answer(q, { option: i, label: o.l }) }; }),
    canWrite: q.source !== 'project', canSend: true, busy: s.sending === q.id, freeLabel: q.kind === 'Permission' ? 'Reason or extra instruction, if you deny it' : q.opts.length ? 'Or write your own answer' : 'Your answer', freeHint: q.hint,
    sendLabel: s.sending === q.id ? 'Sending' : q.source === 'project' && ['project', 'claude'].includes(q.opts[sel]?.act) ? q.opts[sel].l : q.source === 'project' ? 'Done' : d.questions.length > 1 ? 'Send and go to next' : 'Send answer', send, enter: enter(send), at: waiting(app, q.source === 'project' ? null : spot), later: () => app.nextQuestion(q.id),
    openPr: q.pr ? () => app.openPr(q.pr) : null, showChat: chat ? (chatOpen ? () => app.setState({ co: false, chatT: null }) : () => app.openChat(chat, q.ticket)) : null, chatL: chatOpen ? 'Hide chat' : 'Show full chat',
    showVf: t?.evidence?.verification && chat ? () => app.openChat(chat, q.ticket, 'v') : null,
    rbg: v(r[0]), rcol: v(r[1]), rtag: r[2], route: r[3], ans: '', pk: '',
    pick: () => app.pickQuestion(q, { tab: 'q', scr: 'needs' }), cur: s.qid === q.id ? 'true' : undefined, bg: s.qid === q.id ? v('soft') : '', ibg: v('yous'), icol: v('you'), d: D[q.icon],
  };
}

function answered(app, a) {
  const cur = app.s.qid === a.id;
  const held = app.d.held?.includes(a.id);
  const t = app.d.tickets.find(x => x.id === a.ticket);
  return { id: a.id, t: a.ticket, tt: t?.title || '', kind: when(a.at), q: a.short, short: a.short, ctx: `You said: ${a.answer}`, ans: `You said: ${a.answer}`, where: when(a.at), pk: 'pop1',
    opts: [], canWrite: false, canSend: false, openT: () => app.openTicket(a.ticket), undo: /^(gh|project):/.test(a.id) || held ? () => app.run('unsnooze', { id: a.id }) : null,
    showChat: t?.chat ? () => app.openChat(t.chat, a.ticket) : null, chatL: 'Show full chat', rbg: v('oks'), rcol: v('ok'), rtag: 'Sent', route: 'Your answer is on its way. Follow the work under Live.',
    pick: () => app.setState({ tab: 'q', qid: a.id }), cur: cur ? 'true' : undefined, bg: cur ? v('soft') : '', ibg: v('oks'), icol: v('ok'), d: D.ok };
}

export function needs(app) {
  const { s, d, fl } = app;
  const Q = d.questions, A = d.answered.filter(a => !Q.some(q => q.id === a.id)), total = Q.length + A.length;
  const row = (cur, hot, pick, icon) => ({ pick, cur: cur ? 'true' : undefined, bg: cur ? v('soft') : '', ibg: v(hot ? 'yous' : 'soft'), icol: v(hot ? 'you' : 'mute'), d: D[icon], ac: v(hot ? 'you' : 'mute') });
  const tabs = [['q', 'Questions', Q.length], ['r', 'Reviews', d.reviews.length], ['c', 'Comments', d.comments.length]].map(([k, l, n]) => ({ l, n, on: s.tab === k, go: () => app.setState({ tab: k, toast: '' }), bd: v(s.tab === k ? 'ink' : 'line'), bg: v('card'), nb: v(n ? 'yous' : 'oks'), nc: v(n ? 'you' : 'ok'), fl: fl(`tab${k}`, n, 'bump') }));
  const curQ = Q.find(q => q.id === s.qid), curA = !curQ && A.find(a => a.id === s.qid);
  const near = p => (p.merge === 'conflict' ? 2 : 0) + (p.checks.bad ? 1 : 0) + (Date.now() - Date.parse(p.updated) > 30 * 864e5 ? 4 : 0) - (p.bot?.passed ? 1 : 0);
  const reviews = [...d.reviews].sort((a, b) => near(a) - near(b) || (a.updated < b.updated ? 1 : -1));
  const R = reviews.find(p => p.key === s.rid) || reviews[0], C = d.comments.find(c => c.id === s.cid) || d.comments[0];
  const gh = d.status.github, li = d.status.linear;
  const calm = s.tab === 'q' ? null
    : s.tab === 'r' && !R ? (gh.state === 'ok' ? { t: 'No reviews wait for you', s: 'New review requests show up here.' } : { t: gh.state === 'bad' ? 'GitHub did not answer' : 'Reading GitHub', s: gh.error || 'This takes a few seconds.' })
    : s.tab === 'c' && !C ? (li.state === 'off' ? { t: 'Linear is not connected yet', s: 'Connect it to see comments that wait for your reply.', go: () => app.go('conn'), l: 'Connect Linear' } : li.state === 'ok' ? { t: 'No comment waits for you', s: 'Comments that ask you something show up here.' } : { t: li.state === 'bad' ? 'Linear did not answer' : 'Reading Linear', s: li.error || 'This takes a few seconds.' }) : null;
  const old = R && Date.now() - Date.parse(R.updated) > 60 * 864e5;
  const revN = d.prs.filter(p => p.rel === 'rev').length;

  return {
    tabs, tq: s.tab === 'q', tr: s.tab === 'r', tc: s.tab === 'c', calm, fly: s.fly, bits: app.bits, goLive: () => app.go('live'),
    qk: fl('q', s.qid, 'sw'), rk: fl('r', R?.key, 'sw'), ck: fl('c', C?.id, 'sw'),
    doneN: A.length, totalN: total, segs: [...A.map(() => ({ k: 'pop1', c: v('ok') })), ...Q.map(q => ({ k: '', c: v(q.id === s.qid ? 'gold' : 'line') }))],
    qs: [...Q.map(q => question(app, q)), ...A.map(a => answered(app, a))], q: curQ ? question(app, curQ) : curA ? answered(app, curA) : null,
    hasQ: s.tab === 'q' && !!(curQ || curA), noQ: s.tab === 'q' && !curQ && !curA,
    free: s.free[s.qid] || '', setFree: e => app.setState({ free: { ...s.free, [s.qid]: e.target.value } }),
    closed: d.closed.length ? d.closed.slice(0, 6).map(c => ({ t: c.ticket, short: c.short, why: `${c.why} ${when(c.at)}` })) : null,
    rvs: reviews.map(p => ({ key: p.key, n: p.key, by: `by ${p.by}`, title: p.title, age: `updated ${ago(p.updated)}`, ...row(R?.key === p.key, near(p) < 1, () => app.setState({ rid: p.key }), near(p) >= 4 ? 'clock' : 'pr') })),
    revN: revN ? `${count(revN, 'open PR')} where your review is already in. You find ${revN === 1 ? 'it' : 'them'} under Pull requests.` : 'PRs where your review is already in show up under Pull requests.',
    rv: s.tab === 'r' && R ? {
      url: R.url, n: R.key, author: R.by, title: R.title, sum: `${count(R.files, 'file')}, ${R.add.toLocaleString('en-US')} lines added and ${R.del.toLocaleString('en-US')} removed. Opened ${when(R.created)}.`,
      facts: [['Checks', R.checks.bad ? `${R.checks.bad} failed` : R.checks.run ? `${R.checks.run} running` : R.checks.ok ? `${R.checks.ok} passed` : 'None', R.checks.bad ? 'bad' : R.checks.run ? 'act' : R.checks.ok ? 'ok' : 'mute'], ['Review bot', R.bot ? `${R.bot.passed ? 'Signed off' : 'Wants a person'}${R.bot.score ? `, ${R.bot.score}` : ''}` : 'Not asked', R.bot ? (R.bot.passed ? 'ok' : 'you') : 'mute'], ['Conflicts', R.merge === 'conflict' ? `With ${R.base}` : R.merge === 'ok' ? 'None' : 'Not known yet', R.merge === 'conflict' ? 'bad' : R.merge === 'ok' ? 'ok' : 'mute'], ['Other reviewers', R.people.filter(p => p.name !== 'You').map(p => p.name).join(', ') || 'Only you', 'ink']].filter(([l]) => l !== 'Review bot' || d.settings.reviewBot).map(([l, x, c]) => ({ l, v: x, c: v(c) })),
      tipT: old ? 'This one is old' : R.merge === 'conflict' ? 'It cannot merge yet' : R.checks.bad ? 'The checks fail' : 'Ready to read', tip: old ? `Nothing has changed since ${when(R.updated)}. Ask ${R.by.split(' ')[0]} if it is still needed.` : R.merge === 'conflict' ? `It conflicts with ${R.base}, so the code may still change.` : R.checks.bad ? 'The author probably has to push again. You can wait for that.' : 'Claude can read it first and tell you which lines matter. Nothing is posted on the PR.',
      first: () => app.readPr(R.key), firstL: 'Let Claude read it first', open: () => app.openPr(R.key), approve: () => app.confirmReview(R, 'APPROVE', ''), change: () => app.openPr(R.key), off: () => app.confirm({ title: `Take you off ${R.key}?`, text: `${R.by} will no longer wait for your review.`, ok: 'Take me off', run: () => app.api('leaveReview', { key: R.key }), done: `You are off ${R.key}.` }),
    } : null,
    cms: d.comments.map(c => ({ key: c.id, t: c.ticket, by: `from ${c.author}`, short: c.short, age: ago(c.at), ...row(C?.id === c.id, Date.now() - Date.parse(c.at) < 3 * 864e5, () => app.setState({ cid: c.id }), 'msg') })),
    cm: s.tab === 'c' && C ? comment(app, C) : null, plainPane: !(s.tab === 'c' && C),
  };
}
