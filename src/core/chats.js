import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { z } from 'zod';
import { loginPath } from './shell.js';
import { guard, ticketPrompt } from './rules.js';
import { readMessages, toolLine, uncomment } from './transcript.js';
import { chatFiles, automatic, earlier } from './project-chats.js';
import { Activity, SUMMARY } from './activity.js';
import { Attachments, pictureIn, withoutFiles } from './attachments.js';
import { ticketIn, cut, plain, dropTicket } from './text.js';

const DAY = 864e5;
const IDLE_CLOSE = 20 * 60e3;
const MODELS = ['opus', 'fable', 'sonnet', 'haiku'];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
export const MODES = { default: 'Manual', acceptEdits: 'Accept edits', plan: 'Plan', auto: 'Auto', dontAsk: "Don't ask", bypassPermissions: 'Bypass permissions' };
// A hook that runs out of time does not stop the step, so the app says no long before that.
const HOOK_LIMIT = 7 * 86400, ANSWER_LIMIT = 6 * DAY;

// A queue the SDK reads from, so messages can be sent while a chat runs.
class Inbox {
  constructor() { this.list = []; this.wake = null; this.closed = false; }
  push(content) {
    this.list.push({ type: 'user', message: { role: 'user', content }, parent_tool_use_id: null, origin: { kind: 'human' } });
    this.wake?.();
  }
  close() { this.closed = true; this.wake?.(); }
  async *[Symbol.asyncIterator]() {
    for (;;) {
      while (this.list.length) yield this.list.shift();
      if (this.closed) return;
      await new Promise(r => { this.wake = r; });
      this.wake = null;
    }
  }
}

export class Chats extends EventEmitter {
  constructor({ store, evidence, sdk, files = chatFiles, activity = new Activity(store.dir), attachments = new Attachments(store.dir) }) {
    super();
    this.store = store; this.evidence = evidence; this.sdk = sdk; this.files = files; this.activity = activity; this.attachments = attachments;
    this.runs = new Map();   // sessionId -> a chat this app is running now
    this.cache = new Map();  // sessionId -> { at, view } for chats read from disk
    this.known = [];         // what is known of every chat file: from the SDK, the file and the app
    this.all = [];           // every chat of the last month, and older ones that were used in the app
    this.hidden = [];        // runs nobody talks in, each with the reason
    this.found = [];         // the chats that belong to a ticket
    this.guarded = new Map();
  }

  meta(id) { return this.store.get('chats')[id] || {}; }
  mode(id) { return this.meta(id).mode || 'acceptEdits'; }
  // What a running chat really does can be less than what was chosen.
  modeNow(id) { const r = this.runs.get(id); return r && !r.ended && !r.renew && r.mode ? r.mode : this.mode(id); }

  // Every recent chat stored on this Mac. `tickets` says which ticket a pull request belongs to.
  async scan(prefixes, tickets = new Map()) {
    const saved = this.store.get('chats'), used = new Set(Object.keys(saved).filter(id => saved[id].own || saved[id].ticket || saved[id].placed));
    const [listed, files] = await Promise.all([this.sdk.listSessions({}), this.files({ days: 30, keep: used })]);
    const byId = new Map(files.map(f => [f.sessionId, f])), have = new Set(listed.map(s => s.sessionId));
    // The SDK lists some chats of a project too, but it takes the frame around a message for the message.
    const sessions = [...listed.map(s => { const f = byId.get(s.sessionId) || {}; return { ...s, ...f, cwd: f.project ? f.cwd || s.cwd : s.cwd || f.cwd, gitBranch: f.gitBranch || s.gitBranch, customTitle: f.customTitle || s.customTitle, summary: f.project ? f.summary : s.summary, createdAt: s.createdAt || f.createdAt }; }), ...files.filter(f => f.project && !have.has(f.sessionId))];
    this.known = sessions.filter(s => s.sessionId !== this.store.get('coordinator') && !s.archived && (used.has(s.sessionId) || Date.now() - s.lastModified <= 30 * DAY));
    this.used = used; this.prefixes = prefixes; this.prs = tickets;
    this.sort();
    this.attachments.clean(new Set([...this.known.map(s => s.sessionId), ...this.runs.keys(), this.store.get('coordinator')]));
    this.activity.update(this.known.map(s => s.sessionId)).then(changed => { if (changed) { this.sort(); this.emit('change'); } });
    await this.readNewest();
    return this.list();
  }

  // Puts each chat on its ticket, and automatic runs aside. Done again when more of the messages was read.
  sort() {
    const rows = this.known.map(s => {
      const meta = this.meta(s.sessionId), x = this.activity.get(s.sessionId), why = automatic({ ...s, used: this.used.has(s.sessionId), hand: x?.hand });
      return { why, id: s.sessionId, ...ticketsOf(s, meta, x, this.prefixes, this.prs), placed: !!meta.placed, title: meta.title ? asked(meta.title) : titleOf(s), say: x?.say || null,
        dir: meta.dir || s.cwd || null, branch: s.gitBranch || null, file: s.file, own: !!meta.own, project: !!s.project, link: s.link || null, at: s.lastModified, started: s.createdAt || s.lastModified };
    });
    this.all = rows.filter(c => !c.why); this.hidden = rows.filter(c => c.why);
    this.found = this.all.filter(c => c.ticket);
  }

  // A person says which ticket a chat belongs to. This wins over everything the app finds out by itself.
  place(id, ticket) {
    if (!this.known.some(s => s.sessionId === id) && !this.runs.has(id)) throw new Error('The app does not know this chat.');
    this.store.merge('chats', id, { ticket, placed: true });
    const run = this.runs.get(id); if (run) run.ticket = ticket;
    this.used?.add(id); this.sort(); this.emit('change', id);
  }

  search(words) { return this.activity.search(words, [...this.all, ...this.hidden].map(c => c.id)); }

  async readNewest() {
    // Read the newest chat of each ticket, and only when its file changed.
    const newest = new Map();
    for (const c of [...this.found].sort((a, b) => b.at - a.at)) if (!newest.has(c.ticket)) newest.set(c.ticket, c);
    for (const c of newest.values()) {
      if (this.runs.has(c.id) || Date.now() - c.at > 7 * DAY || this.cache.get(c.id)?.at === c.at) continue;
      try { this.cache.set(c.id, { at: c.at, view: readMessages(await this.sdk.getSessionMessages(c.id), c) }); } catch (e) { this.cache.set(c.id, { at: c.at, view: null, error: e.message }); }
    }
  }

  // The view of a chat on disk. After a long chat was summarized, the older messages are only in its file.
  async stored(id) { return readMessages(await this.messages(id), this.row(id)); }
  row(id) { return this.all.find(x => x.id === id) || this.hidden.find(x => x.id === id); }

  async messages(id) {
    const messages = await this.sdk.getSessionMessages(id);
    return messages.some(m => m.isCompactSummary) ? [...await earlier(id, messages), ...messages] : messages;
  }

  // One picture of a message. Views only say that it is there, so a long chat stays light. The file is kept for a minute, for the other pictures in it.
  async picture(id, message, i) {
    const find = list => pictureIn(list.find(m => m.uuid === message)?.message?.content, i);
    const live = this.runs.get(id), x = live && find(live.messages);
    if (x) return x;
    if (this.lately?.id !== id || Date.now() - this.lately.at > 60e3) this.lately = { id, at: Date.now(), list: this.messages(id) };
    clearTimeout(this.lately.timer);
    this.lately.timer = setTimeout(() => { this.lately = null; }, 60e3); this.lately.timer.unref?.();
    return find(await this.lately.list);
  }

  state(c) {
    const run = this.runs.get(c.id);
    return run ? (run.pending.length ? 'waiting' : run.busy ? 'working' : 'idle') : Date.now() - c.at < 90e3 ? 'working' : 'idle';
  }

  // One short row for every chat, also those without a ticket, with the times it was active.
  rows(list = this.all) {
    const rows = new Map(list.map(c => [c.id, c]));
    if (list === this.all) for (const r of this.runs.values()) if (!r.coordinator) rows.set(r.id, { tickets: [r.ticket], mentions: [], own: true, title: this.meta(r.id).title || r.ticket, started: r.at, ...rows.get(r.id), id: r.id, ticket: r.ticket, dir: r.dir, at: r.at });
    return [...rows.values()].map(c => {
      const t = this.activity.get(c.id), spans = t?.spans.length ? t.spans : null, state = this.state(c), last = spans?.at(-1)[1];
      return { id: c.id, ticket: c.ticket, tickets: c.tickets, mentions: c.mentions, placed: !!c.placed, why: c.why || null, say: c.say || null, title: c.title, dir: c.dir, own: !!c.own, project: !!c.project, link: c.link || null, state, running: this.runs.has(c.id), file: c.at, model: this.meta(c.id).model || t?.model || null, mode: this.modeNow(c.id), spans, at: state === 'idle' ? last || c.at : Math.max(last || 0, c.at), started: spans?.[0][0] || c.started };
    });
  }

  list() {
    const rows = new Map(this.found.map(c => [c.id, c]));
    for (const r of this.runs.values()) {
      if (r.coordinator) continue;
      const m = this.meta(r.id);
      rows.set(r.id, { ...rows.get(r.id), id: r.id, ticket: r.ticket, title: m.title || r.ticket, dir: r.dir, own: !!m.own, at: r.at, started: rows.get(r.id)?.started || r.at });
    }
    return [...rows.values()].map(c => {
      const run = this.runs.get(c.id);
      const view = run ? run.view() : this.cache.get(c.id)?.view;
      const m = this.meta(c.id);
      const state = this.state(c);
      return {
        ...c, state, running: !!run, error: run && !run.busy ? run.error : null, model: m.model || null, effort: m.effort || null, mode: this.modeNow(c.id), moved: m.moved || null,
        plan: view?.plan || [], recent: (view?.items || []).filter(i => i.who === 'steps').flatMap(i => i.steps).slice(-4),
        question: c.project ? view?.asked || null : !run && state === 'idle' ? view?.question || null : run && !run.busy && !run.pending.length ? view?.question || null : null,
        ask: !run && !c.project ? view?.ask || null : null, last: view?.lastText ? cut(view.lastText, 400) : '', lastId: view?.items?.length || 0, verification: view?.verification || null,
      };
    });
  }

  pending() {
    return [...this.runs.values()].filter(r => !r.coordinator).flatMap(r => r.pending.map(p => ({ ...p.show, id: p.id, chat: r.id, ticket: r.ticket })));
  }

  async read(id) {
    const run = this.runs.get(id);
    if (run) return { ...run.view(), busy: run.busy, pending: run.pending.map(p => ({ ...p.show, id: p.id })), error: run.error };
    const view = await this.stored(id);
    return { ...view, busy: false, pending: [], error: null };
  }

  async start({ ticket, title, url, dir, text, model, effort, mode, name, before, files }) {
    const id = randomUUID(), parts = this.attachments.prepare(files, id);
    this.store.merge('chats', id, { ticket, dir, own: true, model: model || this.store.get('model'), effort: effort || this.store.get('effort'), mode: mode && mode !== 'bypassPermissions' ? mode : this.store.get('mode'), title: name || cut(text.split('\n')[0], 100) || 'Attached files', at: Date.now() });
    this.store.log('chat', `You started a chat for ${ticket}`, cut(text, 140) || 'Attached files', ticket);
    this.open(id, { ticket, title, url, dir }).say(text, before, parts);
    this.attachments.remove(files);
    return id;
  }

  // A project owns its chats, so the app never writes into them. It goes on in a new chat that knows what was said.
  async copy(c, text, files) {
    const said = (await this.stored(c.id)).items.filter(i => i.who !== 'steps').slice(-14).map(i => `${i.who === 'you' ? i.from || 'Person' : 'Claude'}: ${cut(i.text, 1800)}`).join('\n\n');
    return this.start({ ticket: c.ticket, title: c.title, dir: c.dir, name: c.title, text, files, model: this.meta(c.id).model, effort: this.meta(c.id).effort, mode: this.meta(c.id).mode, before: `This continues a chat from a Claude project. Its last messages are below, as background. ${c.file ? `Everything it did is in ${c.file}. Look there if you need more. ` : ''}Check the state of the folder and of GitHub before you rely on it.\n\n<earlier-chat>\n${said}\n</earlier-chat>` });
  }

  // Sends to a running chat, or picks up a stored one where it stopped. Returns the chat that got the message.
  async send(id, text, about = {}, files) {
    const from = this.row(id);
    if (from?.project) return this.copy(from, text, files);
    const parts = this.attachments.prepare(files, id);
    let run = this.runs.get(id);
    if (run?.renew && !run.busy) { run.close(); await run.finished; }
    if (run?.ended) { this.runs.delete(id); run = null; }
    if (!run) {
      const c = this.row(id) || {};
      if (!this.meta(id).ticket && !c.ticket) throw new Error('This chat has no ticket, so the app only reads it.');
      const m = this.meta(id);
      const history = await this.sdk.getSessionMessages(id);
      this.store.merge('chats', id, { ticket: m.ticket || c.ticket, dir: m.dir || c.dir, title: m.title || c.title });
      run = this.runs.get(id) || this.open(id, { ticket: m.ticket || c.ticket, dir: m.dir || c.dir, resume: history.length > 0, history, ...about });
    }
    run.say(text, null, parts);
    this.attachments.remove(files);
    return id;
  }

  open(id, { ticket, title, url, dir, resume, history = [], coordinator, options }) {
    const run = new Run(this, { id, ticket, dir, history, coordinator });
    this.runs.set(id, run);
    const m = this.meta(id);
    const base = options || {
      cwd: dir,
      systemPrompt: { type: 'preset', preset: 'claude_code', append: ticketPrompt({ ticket, title, url, prefix: this.store.get('branchPrefix') }) },
      permissionMode: this.mode(id), ...(this.mode(id) === 'bypassPermissions' ? { allowDangerouslySkipPermissions: true } : {}),
      additionalDirectories: [this.attachments.folder(id)],
      mcpServers: { coordinator: this.proofServer(ticket) },
      allowedTools: ['mcp__coordinator__save_verification', 'mcp__coordinator__save_artifact'],
      settings: { attribution: { commit: '', pr: '', sessionUrl: false } },
    };
    run.finished = run.begin({
      ...base,
      ...(resume ? { resume: id } : { sessionId: id }),
      model: m.model || (resume ? undefined : this.store.get('model')),
      effort: m.effort || (resume ? undefined : this.store.get('effort')),
    });
    this.emit('change', id);
    return run;
  }

  proofServer(ticket) {
    const { createSdkMcpServer, tool } = this.sdk;
    const ok = text => ({ content: [{ type: 'text', text }] });
    const tryIt = fn => async a => { try { fn(a); this.emit('change'); return ok('Saved. The person sees it in the app.'); } catch (e) { return { ...ok(`Not saved: ${e.message}`), isError: true }; } };
    return createSdkMcpServer({
      name: 'coordinator', version: '1.0.0', alwaysLoad: true,
      tools: [
        tool('save_verification', 'Show the person the proof that a change works. Replaces the earlier proof of this ticket.', {
          kind: z.enum(['Frontend', 'Backend']),
          checks: z.array(z.object({ ok: z.boolean(), name: z.string().describe('What was checked, in a few plain words'), result: z.string().describe('What came back'), where: z.string().optional().describe('Local, GitHub, or Production, read only') })),
          not_checked: z.array(z.string()).optional().describe('What could not be checked, and why'),
          screenshots: z.array(z.object({ path: z.string().describe('Full path'), title: z.string(), role: z.enum(['before', 'after']).optional() })).optional(),
          note: z.string().optional().describe('For example that the screenshots are of a test page, not the running site'),
        }, tryIt(a => this.evidence.saveVerification(ticket, a))),
        tool('save_artifact', 'Add a file you made to this ticket, so the person can open it in the app.', { path: z.string().describe('Full path'), title: z.string().describe('What it is, in a few words') },
          tryIt(a => this.evidence.saveArtifact(ticket, a.path, a.title))),
      ],
    });
  }

  answer(pendingId, reply) {
    for (const r of this.runs.values()) {
      const p = r.pending.find(x => x.id === pendingId);
      if (p) { p.settle(reply); return true; }
    }
    return false;
  }

  async stop(id) { await this.runs.get(id)?.stop(); }

  async setModel(id, model) {
    if (!MODELS.includes(model)) throw new Error('Unknown model.');
    if (!id) return this.store.set('model', model);
    this.store.merge('chats', id, { model });
    await this.runs.get(id)?.q?.setModel(model);
    this.emit('change', id);
  }

  async setEffort(id, effort) {
    if (!EFFORTS.includes(effort)) throw new Error('Unknown effort.');
    if (!id) return this.store.set('effort', effort);
    this.store.merge('chats', id, { effort });
    await this.runs.get(id)?.q?.applyFlagSettings({ effortLevel: effort });
    this.emit('change', id);
  }

  // A change works at once in a running chat. Bypass permissions needs a new process, so it starts with the next message.
  async setMode(id, mode, sure) {
    if (!MODES[mode]) throw new Error('Unknown mode.');
    const bypass = mode === 'bypassPermissions';
    if (!id) { if (bypass) throw new Error('Bypass permissions can only be turned on in one chat at a time.'); this.store.set('mode', mode); return { mode }; }
    if (bypass && !sure && !this.meta(id).bypassOk) throw new Error('Bypass permissions needs your confirmation first.');
    const run = this.runs.get(id);
    if (run && !run.ended) {
      const free = !!run.options.allowDangerouslySkipPermissions;
      if (!bypass || free) await run.setMode(mode);
      run.renew = bypass !== free;
    }
    const now = run && !run.ended && !run.renew ? run.mode : mode;
    this.store.merge('chats', id, { mode: now, ...(bypass ? { bypassOk: true } : {}) });
    this.emit('change', id);
    if (now !== mode) throw new Error(`Claude Code did not take ${MODES[mode]}. This chat stays in ${MODES[now]}.`);
    return { mode: now, later: bypass && !!run?.renew };
  }

  closeAll() { for (const r of this.runs.values()) r.close(); }
}

class Run {
  constructor(chats, { id, ticket, dir, history, coordinator }) {
    Object.assign(this, { chats, id, ticket, dir, coordinator: !!coordinator, messages: [...history], pending: [], busy: false, error: null, at: Date.now(), inbox: new Inbox(), allowed: new Map() });
  }

  view() {
    if (this.seen !== this.messages.length) { this.seen = this.messages.length; this.cached = readMessages(this.messages); }
    return this.cached;
  }

  async begin(options) {
    this.options = options; this.mode = options.permissionMode;
    const env = { ...process.env, PATH: await loginPath() };
    for (const k of Object.keys(env)) if (k === 'CLAUDECODE' || k === 'CLAUDE_CODE_ENTRYPOINT' || /^CLAUDE_CODE_.*SESSION/.test(k) || k.startsWith('ELECTRON_')) delete env[k];
    try {
      this.q = this.chats.sdk.query({
        prompt: this.inbox,
        options: {
          ...this.options, env,
          canUseTool: (tool, input, o) => this.ask(tool, input, o),
          hooks: { PreToolUse: [{ timeout: HOOK_LIMIT, hooks: [(e, toolUseId, o) => this.check(e, toolUseId, o)] }] },
          stderr: line => { this.stderr = `${this.stderr || ''}${line}`.slice(-2000); },
        },
      });
      for await (const m of this.q) this.take(m);
    } catch (e) {
      if (!this.closed) this.error = explain(e, this.stderr);
    }
    clearTimeout(this.timer);
    this.pending.splice(0).forEach(p => p.settle({ cancelled: true }));
    this.busy = false;
    this.ended = true;
    if (this.error) { this.chats.emit('change', this.id); return; }
    if (this.chats.runs.get(this.id) === this) this.chats.runs.delete(this.id);
    this.chats.cache.set(this.id, { at: this.at, view: this.view() });
    this.chats.emit('change', this.id);
  }

  take(m) {
    this.at = Date.now();
    if (m.type === 'assistant' || (m.type === 'user' && !m.isReplay)) {
      this.messages.push(m);
      if (m.type === 'assistant' && m.error) this.error = explain(new Error(m.error));
    } else if (m.type === 'result') {
      this.busy = false;
      if (m.is_error || m.subtype !== 'success') this.error = explain(new Error((m.errors || [m.result]).filter(Boolean).join('\n') || m.subtype));
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.close(), IDLE_CLOSE);
      this.timer.unref?.();
      this.chats.emit('done', this);
    } else if (m.type === 'system' && m.subtype === 'permission_denied') {
      const step = this.messages.flatMap(x => (Array.isArray(x.message?.content) ? x.message.content : [])).find(b => b.id === m.tool_use_id);
      const why = m.decision_reason_type === 'mode' ? `${MODES[this.mode] || 'This'} mode refuses what would need your permission.` : m.decision_reason || cut(m.message || '', 240);
      this.messages.push({ type: 'refused', uuid: m.uuid, text: `${stepName(m.tool_name, step?.input)} was not done. ${why}` });
    } else if (m.type === 'system' && MODES[m.permissionMode] && !this.coordinator) {
      if (m.permissionMode === this.mode) return;
      if (m.subtype === 'init' && this.asked === m.permissionMode) return;
      const less = m.subtype === 'init';
      if (less) this.messages.push({ type: 'refused', uuid: m.uuid, text: `${MODES[this.mode]} mode. Claude Code runs this chat in ${MODES[m.permissionMode]} instead. ${process.env.CLAUDE_CODE_BRIDGE_CHILD_HELD_TO_AUTO ? 'Claude opened this app from a Remote Control session, and Claude Code limits the modes of such chats. Quit the app and open it yourself to use this mode.' : "The model or your organization's settings may not allow it."}` });
      this.mode = m.permissionMode;
      if (!less && !this.renew) this.chats.store.merge('chats', this.id, { mode: this.mode });
    } else return;
    this.chats.emit('change', this.id);
  }

  say(text, before, { blocks = [], note = '' } = {}) {
    if (this.ended) throw new Error(this.error || 'This chat has ended. Try again.');
    this.error = null; this.busy = true; this.at = Date.now();
    clearTimeout(this.timer);
    // The SDK does not send the person's own words back, so show them right away.
    const make = t => (blocks.length ? [...blocks, ...(t ? [{ type: 'text', text: t }] : [])] : t), words = [text, note].filter(Boolean).join('\n\n');
    this.messages.push({ type: 'user', uuid: randomUUID(), message: { role: 'user', content: make(words) }, parent_tool_use_id: null });
    this.inbox.push(make(before ? `${before}\n\n${words}` : words));
    this.chats.emit('change', this.id);
  }

  // Runs before every step, in every mode. Some modes skip questions, so what the rules want asked waits right here for the person.
  async check(e, toolUseId, o) {
    const say = (permissionDecision, permissionDecisionReason) => ({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason } });
    try {
      const tool = e.tool_name, input = e.tool_input, g = this.coordinator ? null : guard(tool, input);
      if (!g) return {};
      if (g.decision === 'deny') { this.blocked = [...(this.blocked || []), g.reason]; return say('deny', g.reason); }
      if (this.mode === 'dontAsk') return say('deny', `${g.reason} This chat is in Don't ask mode, so it was refused without asking.`);
      const r = await this.wait(`ask:${toolUseId || randomUUID()}`, { type: 'permission', tool, title: toolLine(tool, input), why: g.reason, ...codeOf(tool, input) }, o?.signal);
      if (r.allow && toolUseId) this.allowed.set(toolUseId, stepOf(input));
      return r.allow ? say('allow', 'The person allowed it.') : say('deny', refusal(r));
    } catch (x) { return say('deny', `The app could not check this step: ${x.message}`); }
  }

  // Puts something in front of the person and waits. No answer means no.
  wait(id, show, signal) {
    return new Promise(resolve => {
      let timer;
      const settle = r => {
        clearTimeout(timer);
        const i = this.pending.findIndex(p => p.id === id);
        if (i >= 0) this.pending.splice(i, 1);
        this.at = Date.now();
        resolve(r);
        this.chats.emit('change', this.id);
      };
      timer = setTimeout(() => settle({ cancelled: true }), ANSWER_LIMIT); timer.unref?.();
      if (this.closed || signal?.aborted) { settle({ cancelled: true }); return; }
      this.pending.push({ id, show: { ...show, at: Date.now() }, settle });
      signal?.addEventListener('abort', () => settle({ cancelled: true }), { once: true });
      this.chats.emit('ask', this);
      this.chats.emit('change', this.id);
    });
  }

  async setMode(mode) {
    if (this.q) this.mode = this.asked = (await this.q.setPermissionMode(mode))?.mode || mode;
    else { this.options.permissionMode = mode; this.mode = mode; }
  }

  // What Claude Code itself wants to ask: a question, a finished plan, or a step that this mode does not allow by itself.
  async ask(tool, input, o) {
    // A hook of the person's own, for example one for pushes, can ask again for the very step they just allowed here.
    // If another hook changed the step in between, the person sees it again as it is now.
    const before = this.allowed.get(o.toolUseID); this.allowed.delete(o.toolUseID);
    if (before && before === stepOf(input)) return { behavior: 'allow', updatedInput: input };
    const question = tool === 'AskUserQuestion', plan = tool === 'ExitPlanMode';
    const show = question ? { type: 'question', questions: input.questions } : plan ? { type: 'plan', plan: input.plan || '' } : {
      type: 'permission', tool, title: o.title || o.displayName || toolLine(tool, input), why: o.decisionReason || o.description || '', ...codeOf(tool, input), always: !o.suppressAlwaysAllowRule && !!o.suggestions?.length,
    };
    const r = await this.wait(`ask:${before || !o.toolUseID ? randomUUID() : o.toolUseID}`, show, o.signal);
    if (question && !r.cancelled) return { behavior: 'allow', updatedInput: { ...input, answers: r.answers } };
    if (plan && r.allow) return { behavior: 'allow', updatedInput: input, updatedPermissions: [{ type: 'setMode', mode: r.mode === 'default' ? 'default' : 'acceptEdits', destination: 'session' }] };
    if (plan && !r.cancelled) return { behavior: 'deny', message: `The person wants you to keep planning.${r.text ? ` They said: ${r.text}` : ' Ask what to change.'}` };
    if (r.allow) return { behavior: 'allow', updatedInput: input, ...(r.always && show.always ? { updatedPermissions: o.suggestions.map(s => ({ ...s, destination: 'session' })) } : {}) };
    return { behavior: 'deny', message: refusal(r) };
  }

  async stop() {
    this.pending.splice(0).forEach(p => p.settle({ cancelled: true }));
    await this.q?.interrupt();
    this.busy = false;
    this.chats.emit('change', this.id);
  }

  close() { this.closed = true; this.inbox.close(); this.q?.close?.(); }
}

const codeOf = (tool, input) => (tool === 'Bash' ? { code: input.command, about: input.description || '' } : { code: JSON.stringify(input, null, 2).slice(0, 4000), about: '' });
// rtk only shortens what a command prints, and a hook can put it in front of one.
const stepOf = input => JSON.stringify(typeof input?.command === 'string' ? input.command.replace(/(^|[;&|(]\s*)rtk (?:proxy )?/g, '$1') : input);
const stepName = (tool, i = {}) => (tool === 'Bash' && i.command ? `The command \`${cut(i.command, 120)}\`` : i.file_path ? `The step ${tool} on ${path.basename(i.file_path)}` : `The step ${tool}`);
const refusal = r => (r.cancelled ? 'The chat was stopped, or nobody answered.' : r.text ? `The person said no: ${r.text}` : 'The person said no. Ask what to do instead.');

// A reply can start with a quote of the message it answers. The person's own words make the better title.
const unquote = s => { const t = withoutFiles(s), own = uncomment(t).replace(/^(\s*>[^\n]*(\n|$))+/, '').trim(); return own || uncomment(t); };

// The ticket a chat is about, the other tickets it clearly works on, and the ones it only mentions.
export function ticketsOf(s, meta, x, prefixes, prs = new Map()) {
  const fits = t => !prefixes || prefixes.has(t.split('-')[0]), first = (x?.first || []).filter(fits), named = Object.entries(x?.named || {}).filter(([t]) => fits(t));
  const prompt = SUMMARY.test(s.firstPrompt || '') ? '' : s.firstPrompt;
  const folder = ticketIn([(s.cwd || '').split('/').pop()], prefixes), title = ticketIn([s.customTitle], prefixes), pull = (x?.prs || []).map(k => prs.get(k)).filter(Boolean);
  // Only a ticket near the start of a text says what the chat is about. The last word stays whole.
  const head = t => ticketIn([unquote(String(t || '')).match(/^[\s\S]{0,14}\S*/)[0]], prefixes);
  // What the person talks about most. One mention in passing is not enough.
  const total = named.reduce((n, [, [you]]) => n + you, 0), most = named.filter(([, [you]]) => you >= 2 && you >= total * 0.6).sort((a, b) => b[1][0] - a[1][0])[0]?.[0];
  // The main folder's branch changes all the time, so it comes last.
  const found = title || head(s.summary) || folder || head(prompt) || (first.length === 1 && first[0]) || (pull.length === 1 && pull[0]) || most || ticketIn([s.gitBranch, s.cwd, s.summary, prompt], prefixes) || null;
  const ticket = meta.placed ? meta.ticket || null : meta.ticket || found;
  // A first message with a long list of tickets, such as a morning report, is about none of them.
  const tickets = [...new Set([ticket, ...(meta.placed ? [] : [title, folder, ...(first.length <= 3 ? first : []), ...pull])].filter(Boolean))];
  return { ticket, tickets, mentions: [...new Set([...named.map(([t]) => t), found, folder, title].filter(t => t && !tickets.includes(t)))] };
}

// The coordinator starts a task with who asked for it. The title only needs the words.
const asked = t => t.replace(/^The person asked:\s*"?/i, '').replace(/"\.?$/, '').replace(/^./, x => x.toUpperCase());
// Claude names every chat of a project the same, which says nothing.
const EMPTY = /^Local session( \(from a project\))?$/i;
// Orca calls the first chat of every helper "Home". The name of its folder says more.
const orcaHome = s => (/^home$/i.test(s.customTitle || '') && /\/\.?orca\//.test(s.cwd || '') ? `${path.basename(s.cwd).replace(/[-_]+/g, ' ').replace(/^./, x => x.toUpperCase())} (Orca home)` : null);
const titleOf = s => { if (orcaHome(s)) return orcaHome(s); const [name] = [s.customTitle, s.summary].filter(x => x && !EMPTY.test(x)); return dropTicket(cut(name ? unquote(name) : plain(unquote(s.firstPrompt || '')), 120)); };

export function explain(e, stderr = '') {
  const t = `${e.message || e} ${stderr}`;
  if (/authentication_failed|not logged in|\/login|invalid api key|401/i.test(t)) return 'Claude Code is not signed in on this Mac. Open Terminal, run "claude", and sign in.';
  if (/billing_error|rate_limit|usage limit|limit reached/i.test(t)) return 'Your Claude plan has reached its limit for now. Try again later, or pick a smaller model.';
  if (/ENOENT|native binary not found|executable not found/i.test(t)) return `Claude Code could not start here. ${cut(e.message, 200)}`;
  return `This chat stopped with an error: ${cut(e.message || String(e), 260)}`;
}
