import config from '../../app.config.js';
import { h, render, Component } from 'preact';
import Shell from './screens/shell.tpl.html';
import Needs from './screens/needs.tpl.html';
import Board from './screens/board.tpl.html';
import Ticket from './screens/ticket.tpl.html';
import Live from './screens/live.tpl.html';
import Prs from './screens/prs.tpl.html';
import Pr from './screens/pr.tpl.html';
import History from './screens/history.tpl.html';
import Chats from './screens/chats.tpl.html';
import Dashboard from './screens/dashboard.tpl.html';
import Connections from './screens/connections.tpl.html';
import Claude from './screens/claude.tpl.html';
import Dialog from './screens/dialog.tpl.html';
import { needs } from './view/needs.js';
import { board, ticket } from './view/board.js';
import { prs, pr } from './view/prs.js';
import { live, history, claude, connections } from './view/other.js';
import { chats } from './view/chats.js';
import { dashboard } from './view/dashboard.js';
import { shell, dialog } from './view/shell.js';
import { threadText } from '../core/thread-text.js';
import { v } from './view/base.js';
import { Web } from './web.js';
import { markdown } from './markdown.js';
import { Waiting } from './attach.js';

const bridge = window.coordinator;
const SCREENS = { dash: [Dashboard, dashboard], needs: [Needs, needs], board: [Board, board], ticket: [Ticket, ticket], live: [Live, live], chats: [Chats, chats], prs: [Prs, prs], pr: [Pr, pr], history: [History, history], claude: [Claude, claude], conn: [Connections, connections] };
const KEYS = ['dash', 'needs', 'board', 'live', 'chats', 'prs', 'history', 'claude', 'conn'];
const COLORS = ['pri', 'ok', 'act', 'vio', 'you', 'teal'];

class App extends Component {
  constructor(props) {
    super(props);
    this.state = {
      d: null, scr: 'dash', tab: 'q', co: false, chatT: null, chatFor: null, ct: 'm', wide: false, tid: null, qid: null, rid: null, cid: null, pn: null, pt: 'c',
      sel: {}, free: {}, multi: {}, drafts: {}, notes: {}, steps: {}, more: {}, prd: {}, diff: {}, stats: {}, views: {}, prefs: {}, coInfo: {},
      flt: 'all', repo: null, pf: 'mine', pc: 'all', pq: '', po: 0, day: 0, cp: 50, tip: null, menu: false, mo: null, lb: null, fly: null, dialog: null, web: null, iss: {}, unfold: {}, sz: {}, drag: null, dp: 'all', cl: null, cq: '', stg: null,
      toast: '', toastGo: null, cmd: '', msgs: {}, att: {}, tmsg: '', tgt: null, key: '', keyBusy: false, sending: null, drafting: null, refreshing: false,
    };
    this.marks = {};
    this.watched = new Map();
    this.bits = Array.from({ length: 18 }, (_, i) => { const a = i / 18 * 6.283, r = 70 + (i * 37 % 60); return { c: v(COLORS[i % 6]), x: `${Math.round(Math.cos(a) * r)}px`, y: `${Math.round(Math.sin(a) * r - 20)}px`, w: `${5 + i % 3 * 2}px`, dl: `${0.3 + i % 4 * 0.04}s` }; });
    // Plays an animation again when the value behind it changes.
    this.fl = (k, x, c) => { const o = this.marks[k]; if (!o) { this.marks[k] = { x, n: 0 }; return ''; } if (o.x !== x) { o.x = x; o.n = o.n === 2 ? 1 : 2; } return o.n ? c + o.n : ''; };
  }

  get s() { return this.state; }
  get d() { return this.state.d; }

  componentDidMount() {
    this.att = new Waiting(this);
    bridge.on((event, x) => this.take(event, x));
    bridge.call('ui.ready').then(d => d && this.take('data', d), e => this.setState({ fatal: e.message }));
    this.api('coordinatorId').then(coInfo => this.setState({ coInfo }), () => {});
    setInterval(() => this.forceUpdate(), 60e3);
    window.addEventListener('keydown', e => this.keys(e));
    window.addEventListener('resize', () => this.forceUpdate());
    document.addEventListener('scroll', e => { const x = e.target; if (x.dataset?.stick) x.away = x.scrollHeight - x.scrollTop - x.clientHeight > 80; }, true);
  }

  take(event, x) {
    if (event === 'data') {
      const s = this.state, open = x.questions;
      const keep = open.some(q => q.id === s.qid) || (s.scr === 'needs' && x.answered.some(a => a.id === s.qid) && !s.fly);
      this.setState({ d: x, qid: keep ? s.qid : open[0]?.id || null });
      if (s.scr === 'pr') this.loadPr(s.pn);
    } else if (event === 'chat') this.setState(p => ({ views: { ...p.views, [x.id]: x } }));
    else if (event === 'web') this.setState({ web: x });
    else if (event === 'show') this.show(x);
  }

  show(x) {
    const { screen, ticket: t, pr: p, question: q, thread } = x;
    if (q) { this.go('needs', { tab: 'q', qid: q }); const from = thread && this.d?.questions.find(y => y.id === q); return from ? this.openChat(from.chat, from.ticket, 'p') : null; }
    if (screen === 'pr' && p) return this.openPr(p);
    if (screen === 'ticket' && t) return this.openTicket(t);
    if (screen === 'chat' && t) { const c = this.d?.tickets.find(x => x.id === t)?.chat; return this.openChat(c || null, t); }
    if (screen === 'start') return this.startDialog({ ticket: t, repo: x.repo, text: x.text });
    if (screen === 'reply') return this.confirm({ title: `Send this to the ${t} thread?`, text: x.text, ok: 'Copy and open the thread', run: () => this.reply(x.chat, x.text) });
    if (screen === 'reviews' || screen === 'comments') return this.go('needs', { tab: screen[0] });
    return SCREENS[screen] && screen !== 'pr' && screen !== 'ticket' ? this.go(screen) : null;
  }

  componentDidUpdate(_, old) {
    const s = this.state;
    document.documentElement.style.colorScheme = s.d?.settings.dark ? 'dark' : 'light';
    // Read a chat when it comes on screen, and again when its file changed outside the app.
    const want = new Set([s.co && s.chatT, s.co && !s.chatT && !s.chatFor && s.coInfo.id, s.scr === 'ticket' && s.d?.tickets.find(t => t.id === s.tid)?.chat].filter(Boolean));
    for (const id of want) {
      const c = this.chat(id), at = c && !c.running ? c.file ?? c.at : 0;
      if (this.watched.get(id) === at) continue;
      this.watched.set(id, at);
      this.api('watchChat', { id }).then(x => this.take('chat', { id, ...x }), e => this.take('chat', { id, items: [], plan: [], pending: [], busy: false, error: e.message }));
    }
    for (const id of this.watched.keys()) if (!want.has(id)) { this.watched.delete(id); this.api('unwatchChat', { id }).catch(() => {}); }
    if (s.scr === 'needs' && s.tab === 'c' && s.d?.comments.length) this.loadIssue(s.d.comments.find(c => c.id === s.cid) || s.d.comments[0]);
    for (const x of document.querySelectorAll('[data-seek]')) if (x.seen !== x.dataset.seek) { x.seen = x.dataset.seek; x.scrollIntoView({ block: x.offsetHeight > x.closest('.sc').clientHeight * 0.8 ? 'start' : 'center' }); }
    for (const x of document.querySelectorAll('[data-stick]')) if (x.seen !== x.dataset.stick || !x.away) { x.seen = x.dataset.stick; x.away = false; x.scrollTop = x.scrollHeight; }
    if (s.dialog && !old.dialog) { this.before = document.activeElement; document.querySelector('[role=dialog] input, [role=dialog] textarea, [role=dialog] button[type=submit]')?.focus(); }
    if (!s.dialog && old.dialog) this.before?.focus?.();
    if (s.toast && s.toast !== old.toast) { clearTimeout(this.toastTimer); this.toastTimer = setTimeout(() => this.setState({ toast: '', toastGo: null }), s.toastGo ? 12000 : 7000); }
  }

  keys(e) {
    const { s } = this;
    if (e.key === 'Escape') {
      if (s.lb) this.setState({ lb: null });
      else if (s.dialog) { if (!s.dialog.busy) this.setState({ dialog: null, mo: null }); }
      else if (s.mo || s.menu || s.tip) this.setState({ mo: null, menu: false, tip: null });
    } else if (s.lb && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) this.setState({ lb: { ...s.lb, i: (s.lb.i + (e.key === 'ArrowRight' ? 1 : -1) + s.lb.shots.length) % s.lb.shots.length } });
    else if (e.key === 'Tab' && (s.dialog || s.lb)) {
      const all = [...document.querySelectorAll('[role=dialog] button:not(:disabled), [role=dialog] input, [role=dialog] textarea, [role=dialog] a')];
      const at = all.indexOf(document.activeElement);
      if (all.length && (at < 0 || (e.shiftKey ? at === 0 : at === all.length - 1))) { e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0].focus(); }
    } else if (e.metaKey && /^[1-9]$/.test(e.key)) { e.preventDefault(); this.go(KEYS[e.key - 1]); }
  }

  // ---- What the screens use ----
  api(method, args) { return bridge.call(method, args); }
  say(toast, toastGo = null) { this.setState({ toast, toastGo }); }
  async run(method, args, done) { try { const r = await this.api(method, args); if (done) this.say(done); return r; } catch (e) { this.say(e.message); return undefined; } }
  go(scr, x) { this.setState({ ...(scr === 'claude' && this.s.ct === 'p' ? { ct: 'm' } : {}), scr, tip: null, menu: false, wide: false, mo: null, fly: null, ...x }); }
  fileUrl(f) { return `files/${f.split('/').map(encodeURIComponent).join('/')}`; }
  // Every chat, also one without a ticket or an older one that only the Chats screen lists.
  chat(id) { return this.d?.chats.find(c => c.id === id) || this.d?.allChats.find(c => c.id === id) || this.d?.autoRuns.find(c => c.id === id); }
  // Titles and tickets are searched while typing, the messages a moment later.
  searchChats(cq) {
    this.setState({ cq }); clearTimeout(this.finding);
    if (cq.trim().length > 2) this.finding = setTimeout(() => this.api('searchChats', { words: cq }).then(ids => this.setState({ hits: { q: cq, ids } }), e => this.say(e.message)), 220);
  }
  placeDialog(id) {
    const c = this.chat(id);
    this.confirm({ place: true, ticket: c.ticket || '', title: 'Which ticket does this chat belong to?', text: `**${c.title || 'No title'}**\n\nYour choice stays, also when the chat goes on. Nothing changes in Linear or in the chat itself.`, ok: 'Save',
      check: g => (g.ticket.trim() && !/^[a-z]{2,5}-\d{1,5}$/i.test(g.ticket.trim()) ? 'Write the ticket like ABC-123.' : null),
      run: async g => { const r = await this.api('placeChat', { chat: id, ticket: g.ticket }); if (this.s.chatT === id) this.setState({ chatFor: r.ticket || 'Chat' }); return r; }, done: r => [r.ticket ? `This chat belongs to ${r.ticket} now.` : 'This chat belongs to no ticket now.'] });
  }
  chatView(id) { return this.s.views[id] || null; }
  openTicket(id) { if (this.d.tickets.some(t => t.id === id)) this.go('ticket', { tid: id, tmsg: '' }); else { const p = this.d.prs.find(x => x.key === id || x.ticket === id); if (p) this.openPr(p.key); } }
  openChat(chat, ticketId, ct = 'm') { this.setState({ co: true, chatT: chat, chatFor: ticketId || this.chat(chat)?.ticket || 'Chat', ct, mo: null }); }
  // A thread of a Claude project: here in the window, or in the Claude app.
  webView(url) { return !url ? h('div', { style: 'flex:1;display:grid;place-content:center;padding:20px;text-align:center;color:var(--mute)' }, 'No Claude project is set up. Add its address under Connections. The rest of the app works without it.') : h(Web, { url, web: this.s.web, off: !!(this.s.dialog || this.s.lb || this.s.drag), call: this.api, again: () => this.run('ui.webAgain'), fail: error => this.setState({ web: { state: 'error', error } }) }); }
  async openInClaude(url) { const r = await this.run('ui.openClaude', { url }); if (r?.where === 'browser') this.say(`The Claude app is not at ${this.d.settings.claudeApp}, so it opened in your browser.`); }
  pickQuestion(q, x) { this.setState({ qid: q.id, ...x }); if (this.s.co && this.s.ct === 'p' && q.source === 'project') this.openChat(q.chat, q.ticket, 'p'); }
  chatLink(chat, ticketId) { return { l: 'Show chat', go: () => { this.openChat(chat, ticketId); this.setState({ toast: '', toastGo: null }); } }; }
  openPr(key) { this.go('pr', { pn: key, pt: 'c' }); this.loadPr(key); }

  async loadPr(key) {
    const row = this.d.prs.find(p => p.key === key), have = this.s.prd[key];
    if (!row) return;
    const mark = `${row.updated} ${row.sha} ${JSON.stringify(row.checks)} ${row.merge}`;
    if (have && have.mark === mark) return;
    const put = x => this.setState(p => ({ prd: { ...p.prd, [key]: { ...p.prd[key], mark, ...x } } }));
    put({ error: null });
    try { put({ data: await this.api('prDetail', { key }) }); } catch (e) { put({ error: e.message, mark: null }); }
  }

  // The ticket behind a comment. It is read again when the ticket or the comment changed.
  async loadIssue(c, again) {
    const mark = `${c.last} ${c.updated}`, have = this.s.iss[c.ticket];
    if (have?.mark === mark && !again) return;
    const put = x => this.setState(p => ({ iss: { ...p.iss, [c.ticket]: { ...p.iss[c.ticket], mark, ...x } } }));
    put({ error: null });
    try { put({ data: await this.api('commentIssue', { id: c.id }), about: null }); } catch (e) { put({ error: e.message }); }
  }

  async refresh() {
    this.setState({ refreshing: true, iss: Object.fromEntries(Object.entries(this.s.iss).map(([k, x]) => [k, { ...x, mark: null }])) });
    if (this.s.pn) this.setState({ prd: {} });
    await this.run('refresh');
    this.setState({ refreshing: false });
    if (this.s.scr === 'pr') this.loadPr(this.s.pn);
  }

  nextQuestion(id) {
    const list = this.d.questions, at = list.findIndex(q => q.id === id), next = [...list.slice(at + 1), ...list.slice(0, at)][0];
    if (next) this.pickQuestion(next, { fly: null }); else this.say('This is the only question left.');
  }

  async answer(q, a, stay) {
    if (this.s.sending) return;
    this.setState({ sending: q.id, fly: null });
    const list = this.d.questions, at = list.findIndex(x => x.id === q.id), next = [...list.slice(at + 1), ...list.slice(0, Math.max(at, 0))][0];
    try {
      const r = await this.api('answer', { id: q.id, option: a.option, text: a.text, answers: a.answers, files: a.files });
      this.att.clear(`q:${q.id}`);
      this.setState({ sending: null });
      const p = r.needs && this.d.prs.find(x => x.key === r.key);
      if (r.draft) return this.startDialog(r.draft);
      if (r.needs === 'project') return this.openChat(r.chat, q.ticket, 'p');
      if (r.needs === 'claude') return this.openInClaude(r.link);
      if (r.needs === 'merge') return this.confirmMerge(p);
      if (r.needs === 'reviewer') return this.reviewerDialog(p);
      const label = a.label || 'Sent';
      this.setState({ free: { ...this.s.free, [q.id]: '' }, ...(this.s.scr === 'needs' && !stay ? { qid: next?.id || null, ...(this.s.co && this.s.chatT && next?.chat ? { chatT: next.chat, chatFor: next.ticket } : {}), fly: { t: label.length > 34 ? `${label.slice(0, 32)}...` : label, k: this.lastFly = this.lastFly === 'fly1' ? 'fly2' : 'fly1' } } : {}) });
      if (r.chat) this.say(`Claude is working on ${q.ticket}.`, this.chatLink(r.chat, q.ticket));
    } catch (e) { this.setState({ sending: null }); this.say(e.message); }
  }

  // A message to a chat of the project: the person pastes it into the exact thread. The app never types there.
  async reply(chat, text) { await this.api('ui.copy', { text }); this.openChat(chat, this.chat(chat)?.ticket, 'p'); setTimeout(() => this.say('The text is copied. Paste it in the thread and press Return.')); }

  sayTo(chat, text, after, spot) {
    const words = text.trim(), files = this.att.ready(spot);
    if (!files || this.posting) return undefined;
    if (!words && !files.length) return this.say('Write a message first.');
    const c = this.chat(chat);
    if (c?.project && this.d.place === 'project') {
      if (files.length) return this.say('Only text can go this way. Paste the picture on Claude\'s page, under Thread.');
      return this.reply(chat, words).then(() => after?.(), e => this.say(e.message));
    }
    const send = async () => { this.posting = true; let r; try { r = await this.api('say', { chat, text: words, files }); } finally { this.posting = false; } this.att.clear(spot); after?.(); if (r.chat !== chat) { this.openChat(r.chat, c?.ticket); this.say('This goes on in a new chat in the app. The project chat stays as it is.'); } };
    if (c?.state === 'working' && !c.running && c.project) return this.confirm({ title: 'This project chat is working right now', text: 'Your message starts a second chat in the same folder. Both could change the same files. It is safer to wait until the project chat stops.', ok: 'Start it anyway', run: send });
    if (c?.state === 'working' && !c.running) return this.confirm({ title: 'This chat is running in Claude right now', text: 'It changed a moment ago outside this app. If you write here too, the two copies can get mixed up. It is safer to wait until it stops.', ok: 'Send anyway', run: send });
    return send().catch(e => this.say(e.message));
  }

  async tell() {
    const { s } = this, words = s.cmd.trim(), files = this.att.ready('co');
    if (!files || this.posting) return undefined;
    if (!words && !files.length) return this.say('Write a message first.');
    if (s.tgt) { const t = this.d.tickets.find(x => x.id === s.tgt); return this.sayTo(t.chat, words, () => { this.setState({ cmd: '' }); this.say(`Sent to the ${t.id} chat.`, this.chatLink(t.chat, t.id)); }, 'co'); }
    this.posting = true;
    try { const { id } = await this.api('coordinator', { text: words, files }); this.att.clear('co'); this.setState({ cmd: '', co: true, chatT: null, chatFor: null, coInfo: { ...this.s.coInfo, id, model: this.s.coInfo.model || 'sonnet', effort: this.s.coInfo.effort || 'medium' } }); } catch (e) { this.say(e.message); } finally { this.posting = false; }
    return undefined;
  }

  async draft(id) {
    if (this.s.drafting) return;
    this.setState({ drafting: id });
    const text = await this.run('draftReply', { id });
    this.setState(p => ({ drafting: null, drafts: text ? { ...p.drafts, [id]: text } : p.drafts }));
  }

  async linearMenu(t) {
    if (!t.uuid) return this.say(this.d.status.linear.state === 'off' ? 'Connect Linear first, under Connections.' : `${t.id} was not found in Linear.`);
    if (this.s.menu) return this.setState({ menu: false });
    this.setState({ menu: true });
    if (!this.s.stats[t.id]) { const list = await this.run('statuses', { ticket: t.id }); if (list) this.setState(p => ({ stats: { ...p.stats, [t.id]: list } })); else this.setState({ menu: false }); }
    return undefined;
  }

  async connectLinear() {
    if (!this.s.key.trim()) return this.say('Paste the key first.');
    this.setState({ keyBusy: true });
    const who = await this.run('linearKey', { key: this.s.key });
    this.setState({ keyBusy: false });
    if (who) { this.setState({ key: '' }); this.say(`Linear is connected as ${who}.`); }
    return undefined;
  }

  // ---- Dialogs. Nothing is posted, merged or moved without one of these. ----
  confirm(g) { this.setState({ dialog: g, menu: false }); }

  async submit() {
    const g = this.s.dialog;
    if (!g || g.busy) return;
    if (g.check) { const why = g.check(this.s.dialog); if (why) return this.setState({ dialog: { ...g, error: why } }); }
    this.setState({ dialog: { ...g, busy: true, error: '' } });
    try {
      const r = await g.run(g);
      this.setState({ dialog: null, mo: null, ...g.after });
      const done = typeof g.done === 'function' ? g.done(r) : g.done;
      if (done) this.say(...[].concat(done));
    } catch (e) { this.setState({ dialog: { ...this.s.dialog, busy: false, error: e.message } }); }
    return undefined;
  }

  // What a new thread in the project would be told, exactly.
  threadText(g) { const id = g.ticket.trim().toUpperCase(), t = this.d.tickets.find(x => x.id === id); return threadText({ words: g.words, ticket: id, title: t?.title, url: t?.url, repo: this.d.folders.find(f => f.repo === g.repo)?.full || g.repo, folder: g.folder }); }
  toProject(g) { return g.start && (g.move || (g.place || this.d.place) === 'project'); }
  // Without a token the person pastes the text into Claude's page. The app never types there.
  async startThread(g) {
    if (this.att.list('start').length) throw new Error('Only text can go to the project. Take the files off, or choose This Mac.');
    const text = this.threadText(g), ticket = g.ticket.trim().toUpperCase() || null;
    if (this.d.threadKey) return { thread: (await this.api('startThread', { text, ticket, title: this.d.tickets.find(t => t.id === ticket)?.title, chat: g.move })).url, ...await this.handedOver(g, true) };
    await this.api('ui.copy', { text }); await this.handedOver(g, false); this.go('claude'); return { copied: true };
  }
  // The question this work came from is answered now.
  async handedOver(g, sure) { if (g.q) await this.run('handedOver', { id: g.q, said: g.said, sure }); }
  async moveDialog(chat) {
    const x = await this.run('threadDraft', { chat }); if (!x) return;
    this.startDialog({ ticket: x.ticket || '', text: x.words, move: chat, repo: x.repo, busy: x.busy });
  }

  startDialog({ ticket: id = '', text = '', chat, move, repo, busy, pr, q, said }) {
    this.att.clear('start');
    const t = this.d.tickets.find(x => x.id === id), names = [...new Set(this.d.folders.map(f => f.repo))];
    this.confirm({
      start: true, chat, move, pr, q, said, busyChat: busy, folder: '', ticket: id, words: text || (id ? 'Read the ticket and its comments, then work on it. Ask me before you open a PR.' : ''), repo: repo || t?.repos[0] || (names.length === 1 ? names[0] : names.includes(this.s.repo) ? this.s.repo : null),
      title: chat ? `Send this to the ${id} chat?` : 'Start a ticket', text: chat ? `${id} already has a chat on this Mac. Claude continues there.` : null, ok: chat ? 'Send' : 'Start', busyL: chat ? 'Sending' : 'Making the work folder',
      check: g => (this.toProject(g) && !g.ticket.trim() && g.words.trim() ? null : !/^[a-z]{2,5}-\d+$/i.test(g.ticket.trim()) ? 'Write the ticket like ABC-123.' : !g.chat && !g.repo && !this.toProject(g) ? 'Pick the repository.' : !g.words.trim() && !this.att.list('start').length ? 'Say what Claude should do.' : null),
      run: async g => { if (this.toProject(g)) return this.startThread(g); const files = this.att.ready('start'); if (!files) throw new Error('One moment, a file is still being read.'); const r = await (chat ? this.api('say', { chat, text: g.words.trim(), files }) : pr && g.ticket.trim().toUpperCase() === id ? this.api('prChat', { key: pr, text: g.words.trim(), files }) : this.api('startTicket', { ticket: g.ticket.trim().toUpperCase(), repo: g.repo, text: g.words.trim(), model: g.model || this.d.settings.model, effort: g.effort || this.d.settings.effort, mode: g.mode || this.d.settings.mode, files })); await this.handedOver(g, true); this.att.clear('start'); return r; },
      done: r => r.thread ? ['The thread started in the cloud. What it does is only shown in Claude.', { l: 'Open it', go: () => this.openInClaude(r.thread) }] : r.copied ? ['The text is copied. Paste it here and press Return.'] : [r.message || (pr ? `Claude is working on ${id}.` : `Sent to the ${id} chat.`), this.chatLink(r.chat, r.ticket || id)],
    });
  }

  confirmMerge(p) {
    this.confirm({ title: `Merge ${p.key} into ${p.base}?`, text: `**${p.title}**\n\n${p.approved.join(' and ')} approved it, and ${p.checks.ok} checks passed. This changes ${p.base} for everyone. The app reads the PR once more right before it merges.`, ok: 'Merge now', busyL: 'Merging', run: () => this.api('merge', { key: p.key, sha: p.sha }), done: `${p.key} is merged.` });
  }

  confirmReview(p, event, note) {
    if (event !== 'APPROVE' && !note.trim()) return this.say('Write your comment first.');
    const [title, ok, done] = { APPROVE: [`Approve ${p.key}?`, 'Approve', `You approved ${p.key}.`], COMMENT: [`Post this comment on ${p.key}?`, 'Post comment', `Your comment is on ${p.key}.`], REQUEST_CHANGES: [`Ask for changes on ${p.key}?`, 'Ask for changes', `You asked for changes on ${p.key}.`] }[event];
    return this.confirm({ title, text: `It is posted on GitHub as you, on ${p.by === 'You' ? 'your' : `${p.by}'s`} pull request.`, quote: note.trim() ? markdown(note) : null, ok, run: () => this.api('review', { key: p.key, event, body: note.trim(), sha: p.sha }), done, after: { notes: { ...this.s.notes, [p.key]: '' }, prd: { ...this.s.prd, [p.key]: undefined } } });
  }

  reviewerDialog(p) {
    this.confirm({ people: true, key: p.key, q: '', picked: [], list: null, title: `Who should review ${p.key}?`, text: 'GitHub tells them right away.', ok: 'Request review', run: g => this.api('askReview', { key: p.key, logins: g.picked }), done: `The review of ${p.key} is requested.` });
    this.api('reviewers', { key: p.key }).then(list => this.setState(s => ({ dialog: s.dialog?.key === p.key ? { ...s.dialog, list } : s.dialog })), e => this.setState(s => ({ dialog: s.dialog?.key === p.key ? { ...s.dialog, error: e.message } : s.dialog })));
  }

  // New work on a pull request opens the start window, unless its ticket already has a chat on this Mac.
  async prWork(action, p, done) { const r = await this.run(action, { key: p.key }); if (r?.draft) this.startDialog(r.draft); else if (r) this.say(done, this.chatLink(r.chat, p.ticket || `PR-${p.number}`)); }
  readPr(key) { return this.prWork('readPr', this.d.prs.find(x => x.key === key), `Claude is reading ${key}. Nothing is posted.`); }
  fixPr(p) { return this.prWork('fixPr', p, 'Claude is fixing the conflict. It asks you before it pushes.'); }

  render() {
    const { s } = this;
    if (!s.d) return h('div', { class: 'lt', style: 'height:100vh;display:grid;place-items:center;background:var(--w1);color:var(--mute)' }, s.fatal || `Starting ${config.name}`);
    const [Screen, view] = SCREENS[s.scr];
    const vals = view(this), g = dialog(this);
    const screen = vals ? h(Screen, { key: s.scr, ...vals }) : h('div', { key: 'gone', style: 'padding:40px 20px;color:var(--mute)' }, 'This ticket is not on the board any more.');
    return h(Shell, { ...shell(this), screen, dialog: g ? h(Dialog, g) : null });
  }
}

// A mistake in one screen must not leave an empty window.
class Safe extends Component {
  componentDidCatch(e) { console.error(e); this.setState({ e }); }
  render({ children }, { e }) {
    return e ? h('div', { role: 'alert', style: 'height:100vh;display:grid;place-content:center;justify-items:center;gap:12px;padding:20px;box-sizing:border-box;text-align:center' }, h('b', null, 'This screen could not be drawn.'), h('span', null, e.message), h('button', { onClick: () => location.reload() }, 'Open the app again')) : children;
  }
}

render(h(Safe, null, h(App)), document.getElementById('app'));
