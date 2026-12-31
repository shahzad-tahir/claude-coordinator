import { D, v, st } from './base.js';
import { markdown } from '../markdown.js';
import { proof, files } from './board.js';
import { waiting, sent, enter } from '../attach.js';

export const MODELS = [['opus', 'Opus 5.6', 'Everyday tickets and hard bugs'], ['fable', 'Fable 5.2', 'The longest and hardest work'], ['sonnet', 'Sonnet 5.6', 'Fast and good for most changes'], ['haiku', 'Haiku 5.5', 'Quick lookups and small edits']];
export const EFFORTS = [['low', 'Low', 'Short, simple jobs'], ['medium', 'Medium', 'The normal setting'], ['high', 'High', 'Tricky bugs'], ['xhigh', 'Extra high', 'Big changes across files'], ['max', 'Max', 'Slowest, thinks the most']];

// The modes of Claude Code, with its own names.
export const MODES = [['default', 'Manual', 'Asks before it changes a file or runs a command'], ['acceptEdits', 'Accept edits', 'Changes files by itself, asks before most commands'], ['plan', 'Plan', 'Reads and makes a plan, changes nothing'], ['auto', 'Auto', 'A second check by Claude decides, and asks you when unsure'], ['dontAsk', "Don't ask", 'Never asks: refuses what is not allowed already'], ['bypassPermissions', 'Bypass permissions', 'Runs everything without asking']];
const CYCLE = ['default', 'acceptEdits', 'plan', 'auto'];
export async function setMode(app, id, mode, sure) {
  const chat = app.chat(id);
  if (mode === 'bypassPermissions' && !sure) return app.confirm({ title: 'Turn on Bypass permissions in this chat?', text: "Claude then edits files and runs commands here without asking you, also ones that delete files or use the internet.\n\nYour own rules still apply: merges and Claude credit stay blocked, and pushes, pull requests, writes in Linear or Slack and production commands still ask you first. The rules read the command, so a command hidden inside a script can get past them.", ok: 'Turn it on', run: () => app.api('setMode', { chat: id, mode, sure: true }), done: r => (r.later ? 'Bypass permissions starts with your next message.' : 'Bypass permissions is on in this chat.') });
  return app.run('setMode', { chat: id, mode }, chat?.project ? null : `This chat is in ${MODES.find(m => m[0] === mode)[1]} mode.`);
}
const next = (app, id) => setMode(app, id, CYCLE[(CYCLE.indexOf(app.chat(id)?.mode) + 1) % CYCLE.length]);

// The model, effort and mode picker. `id` is a chat, 'co' for the coordinator, 'start' for the start dialog, or 'new' for the default.
export function picker(app, id) {
  const { s, d } = app;
  const chat = app.chat(id);
  const cur = id === 'new' ? d.settings : id === 'start' ? { model: s.dialog?.model || d.settings.model, effort: s.dialog?.effort || d.settings.effort, mode: s.dialog?.mode || d.settings.mode } : id === 'co' ? s.coInfo : chat || {};
  const m = MODELS.find(x => x[0] === cur.model), e = EFFORTS.findIndex(x => x[0] === cur.effort), open = s.mo === id;
  const set = (what, val) => {
    if (id === 'start') return app.setState({ dialog: { ...s.dialog, [what]: val } });
    if (id === 'co') app.setState({ coInfo: { ...s.coInfo, [what]: val } });
    return app.run(what === 'model' ? 'setModel' : 'setEffort', { chat: id === 'new' ? null : id === 'co' ? s.coInfo.id : id, [what]: val });
  };
  const mode = id === 'co' ? null : MODES.find(x => x[0] === (cur.mode || 'acceptEdits')), pick = k => (id === 'start' ? set('mode', k) : id === 'new' ? app.run('setMode', { chat: null, mode: k }) : setMode(app, id, k));
  const outside = chat && !chat.own, copy = chat?.project;
  return {
    open: open ? true : false, tog: () => app.setState({ mo: open ? null : id }), ar: open ? 'M3.5 10L8 5.5 12.5 10' : 'M3.5 6L8 10.5 12.5 6', m: m ? m[1] : 'Same model as before', e: e < 0 ? '' : EFFORTS[e][1], eh: e < 0 ? 'Same as before' : EFFORTS[e][2], fl: app.fl(`mp${id}`, `${cur.model}${cur.effort}`, 'pop'),
    tb: v('oks'), tc: v('ok'), tag: 'Works', note: id === 'new' ? 'Chats that already run keep their own setting.' : copy ? 'Used for the new chat that your message starts.' : outside ? 'Used when you continue this chat from the app.' : 'Starts with the next message, in this chat only. The first reply after a change can be slower and cost more.',
    md: mode ? mode[1] : '', mc: v(mode?.[0] === 'bypassPermissions' ? 'bad' : 'mute'), mw: mode?.[0] === 'bypassPermissions' ? 650 : 400, mh: id === 'start' || id === 'new' ? 'Bypass permissions can only be turned on inside a chat.' : 'Shift+Tab in the message box switches between the first four.',
    modes: mode ? MODES.filter(x => x[0] !== 'bypassPermissions' || !['start', 'new'].includes(id)).map(x => { const on = x === mode; return { n: x[1], t: x[2], on: on ? 'true' : 'false', bg: on ? v('pris') : '', d: on ? D.ok : D.wait, pk: on ? 'pop1' : '', c: v(x[0] === 'bypassPermissions' ? 'bad' : 'ink'), go: () => pick(x[0]) }; }) : null,
    models: MODELS.map(x => { const on = x === m; return { n: x[1], t: x[2], on: on ? 'true' : 'false', bg: on ? v('pris') : '', d: on ? D.ok : D.wait, pk: on ? 'pop1' : '', go: () => set('model', x[0]) }; }),
    efs: EFFORTS.map((x, i) => ({ n: x[1], on: i === e ? 'true' : 'false', h: `${11 + i * 5.5}px`, bg: v(i <= e ? 'pri' : 'soft'), go: () => set('effort', x[0]) })),
  };
}

const bubble = (who, x) => ({ al: who === 'u' ? 'flex-end' : 'stretch', bg: v(who === 'u' ? 'pris' : who === 'q' ? 'card' : 'soft'), bd: who === 'q' ? v('gold') : who === 'e' ? v('bad') : 'transparent', who: { u: 'You', q: 'Needs you', e: 'Problem', x: 'Not allowed' }[who] || 'Claude', wc: v(who === 'q' ? 'you' : who === 'e' ? 'bad' : 'mute'), steps: null, opts: null, ...x });

export function chatItems(app, id, view, limit = 120) {
  const { s, d } = app;
  const all = view.items, from = Math.max(0, all.length - (s.more[id] || limit)), out = [];
  if (from) out.push(bubble('a', { key: 'more', who: '', t: `${from} older messages are hidden.`, opts: [{ l: 'Show older messages', c: '', cls: 'b', go: () => app.setState({ more: { ...s.more, [id]: (s.more[id] || limit) + 200 } }) }] }));
  all.slice(from).forEach((m, n) => {
    const key = `${from + n}`;
    if (m.who === 'refused') { out.push(bubble('x', { key, t: m.md ||= markdown(m.text), bd: v('gold'), wc: v('you') })); return; }
    if (m.who !== 'steps') { out.push(bubble(m.who === 'you' && !m.from ? 'u' : 'a', { key, ...(m.from ? { who: `From the ${m.from.toLowerCase()}`, bg: v('vios'), wc: v('vio') } : {}), att: sent(app, id, m), t: m.text ? m.md ||= markdown(m.text) : '' })); return; }
    const last = from + n === all.length - 1, k = `${id}:${key}`, exp = s.steps[k] ?? (last && view.busy);
    out.push(bubble('a', { key, who: '', t: '', exp: !!exp, togL: `${exp ? 'Hide' : 'Show'} ${m.steps.length} ${m.steps.length === 1 ? 'step' : 'steps'}`, tog: () => app.setState({ steps: { ...s.steps, [k]: !exp } }),
      steps: (exp ? m.steps.slice(-40) : m.steps.slice(-1)).map(x => { const z = st(x.done || !view.busy ? 'done' : 'now'); return { t: x.t, bg: z.bg, c: z.c, d: z.d }; }) }));
  });
  for (const q of d.questions.filter(x => x.chat === id)) {
    if (q.source !== 'live' && !q.opts.length) continue;
    const opts = q.multi ? [{ l: 'Answer these questions', c: '', cls: 'b p', go: () => app.setState({ scr: 'needs', tab: 'q', qid: q.id }) }] : q.opts.map((o, i) => ({ l: o.l, c: o.c, cls: o.rec ? 'b p' : 'b', go: () => app.answer(q, { option: i, label: o.l }, true) }));
    out.push(bubble('q', { key: q.id, t: [q.q, q.ctx, q.plan].filter(Boolean).join('\n\n').split('\n\n').map(p => markdown(p)), code: q.code || '', opts }));
  }
  if (view.error) out.push(bubble('e', { key: 'error', t: view.error }));
  return out;
}

export function chatPanel(app) {
  const { s, d } = app;
  const id = s.chatT, c = app.chat(id), tid = c?.ticket || s.chatFor, t = d.tickets.find(x => x.id === tid);
  const view = app.chatView(id), vf = proof(app, t), ar = files(app, t), pad = s.wide ? 'max(14px, calc(50% - 390px))' : '14px';
  const tab = (k, l, n) => ({ l, n: n ? String(n) : '', on: ct === k, w: ct === k ? 650 : 500, bg: ct === k ? v('pris') : '', c: v(ct === k ? 'prt' : 'mute'), go: () => app.setState({ ct: k }) });
  const link = c?.link || d.settings.claudeProject, exact = /[?&]thread=/.test(link), ct = s.ct === 'p' && id && !c?.project ? 'm' : s.ct;
  const lone = !!c && !c.ticket; // the app only writes into chats of a ticket
  const send = () => app.sayTo(id, s.msgs[id] || '', () => app.setState(p => ({ msgs: { ...p.msgs, [id]: '' } })), id);
  const waits = d.questions.some(q => q.chat === id && q.source === 'live');
  return {
    name: c && tid !== c.title ? c.title : '', place: c ? () => app.placeDialog(id) : null, placeL: c?.ticket ? 'Move to another ticket' : 'Put it on a ticket',
    move: d.settings.claudeProject && id && c && !c.project && !c.moved ? () => app.moveDialog(id) : null, moved: c?.moved ? () => app.openInClaude(c.moved.url) : null,
    mine: !(c?.project && d.place === 'project'), // the app doesn't set the model of a chat in the project
    key: `chat:${id}`, id: tid || 'Chat', vf, ar, mp: picker(app, id), none: !id, noForm: !id || ct === 'p' || lone, begin: () => app.startDialog({ ticket: tid }), inApp: () => app.openInClaude(link), here: () => app.setState({ ct: 'p' }),
    isM: ct === 'm', isV: ct === 'v', isA: ct === 'a', isP: ct === 'p', web: ct === 'p' ? app.webView(link) : null, again: () => app.run('ui.webAgain'), againL: exact ? 'Back to the thread' : 'Back to the project',
    webNote: s.web?.state === 'signin' ? 'Sign in to Claude once. The app keeps it, and never reads this page.' : exact ? '' : 'The app did not find the exact thread, so this is the whole project.',
    tabs: [tab('m', 'Chat'), ...((!id && d.settings.claudeProject) || c?.project ? [tab('p', exact ? 'Thread' : 'Project')] : []), tab('v', 'Verification', vf.rows?.length), tab('a', 'Artifacts', ar.rows.length)],
    sub: !id ? 'No chat on this Mac' : c?.project ? (ct === 'p' ? "Your Claude project, on Claude's own page" : 'From your Claude project, read only') : lone ? `${c.title}. Without a ticket, so read only.` : c?.own ? 'Runs on this Mac, started here' : 'Runs on this Mac, started outside the app', start: c ? `Started ${new Date(c.started).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })}` : '',
    items: view ? chatItems(app, id, view) : id ? [bubble('a', { key: 'wait', who: '', t: 'Reading the chat.' })] : [], typing: !!view?.busy && !waits,
    open: () => t && app.openTicket(t.id), back: () => app.setState({ chatT: null, chatFor: null, wide: false, co: true }), size: () => app.setState({ wide: !s.wide }), pad, sizeL: s.wide ? 'Show beside the page' : 'Show full size',
    ph: c?.project ? (d.place === 'project' ? 'Write to its thread' : 'Go on in a new chat') : waits ? 'Write to this chat, or answer above' : 'Write to this chat', route: c?.project ? (d.place === 'project' ? "This chat runs in your project. Send copies your text and opens its thread here. You paste it there, because Claude has no way in for other apps." : 'Your project runs this chat, so the app only reads it. Your message starts a new chat here that knows what was said. To answer the project itself, use Thread.') : c?.own ? '' : 'You can write here to continue this chat. Do not write to it in Claude at the same time.',
    stop: view?.busy ? () => app.run('stop', { chat: id }, 'Claude stops after the current step.') : null,
    send: e => { e.preventDefault(); send(); }, key1: e => { if (e.key === 'Tab' && e.shiftKey) { e.preventDefault(); next(app, id); } else enter(send)(e); }, red: c?.mode === 'bypassPermissions' ? 'Bypass permissions' : '', text: s.msgs[id] || '', setText: e => { const x = e.target.value; app.setState(p => ({ msgs: { ...p.msgs, [id]: x } })); }, at: waiting(app, !id || ct === 'p' || lone ? null : id),
  };
}
