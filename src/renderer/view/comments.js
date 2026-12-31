import { v, linearColor, count, when } from './base.js';
import { markdown } from '../markdown.js';
import { plain } from '../../core/text.js';
import { prTag } from './board.js';

// Threads oldest first, each with its replies oldest first. A reply whose first comment is gone starts its own thread.
export function threads(comments) {
  const by = [...comments].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)), ids = new Set(by.map(c => c.id)), out = new Map();
  for (const c of by) { const root = c.parent && ids.has(c.parent) ? c.parent : c.id; if (!out.has(root)) out.set(root, []); out.get(root).push(c); }
  return [...out.values()].map(l => l.sort((a, b) => !!a.parent - !!b.parent || (a.at < b.at ? -1 : 1)));
}
const LONG = 700;

// The comment that waits for an answer, with its ticket and everything that was said before.
export function comment(app, C) {
  const { s, d } = app, have = s.iss[C.ticket], x = have?.data, open = k => !!s.unfold[k], fold = k => () => app.setState({ unfold: { ...s.unfold, [k]: !s.unfold[k] } });
  const [b, c] = linearColor(x?.status || C.status, x?.statusType || C.statusType), draft = s.drafts[C.id] || '', ticket = d.tickets.find(t => t.id === C.ticket), first = C.author.split(' ')[0];
  const bubble = (m, reply) => {
    const wait = m.id === C.last, k = `c:${m.id}`, small = m.bot && !wait && !open(k);
    return { key: m.id, who: m.you ? 'You' : m.who, when: `${when(m.at)}${m.edited ? ', edited' : ''}`, ml: reply ? '22px' : '0', bg: v(wait ? 'yous' : m.you ? 'pris' : 'card'), bd: v(wait ? 'gold' : 'line'), tag: wait ? 'Waits for your answer' : m.bot ? 'Bot' : '', tb: v(wait ? 'yous' : 'soft'), tc: v(wait ? 'you' : 'mute'),
      seek: wait && x ? `${C.id} ${C.last}` : undefined, line: small ? plain(m.text).replace(/\s+/g, ' ').slice(0, 160) : '', body: small ? null : m.md ||= markdown(m.text), tog: m.bot && !wait ? fold(k) : null, togL: small ? 'Show' : 'Hide' };
  };
  const list = x ? threads(x.comments) : [], known = x?.comments.some(m => m.id === C.last);
  // The comment itself is on screen at once, also while the rest is read or when Linear does not answer.
  const own = { id: C.last, who: C.author, at: C.at, text: C.body };
  const tags = x ? [x.priority && ['Priority', x.priority], ['Assignee', x.assignee || 'Nobody'], x.project && ['Project', x.project], x.due && ['Due', new Date(`${x.due}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })], x.labels.length && ['Labels', x.labels.join(', ')]].filter(Boolean) : [];
  const about = x?.description.trim() || '', long = about.length > LONG || about.split('\n').length > 14, all = open(`d:${C.ticket}`);
  return {
    key: C.id, url: x?.url || C.url, t: C.ticket, tt: C.ticketTitle, status: x?.status || C.status, lbg: v(b), lc: v(c), h: `${first} is waiting for your answer`,
    tags: tags.map(([l, t]) => ({ l, t })), prs: d.prs.filter(p => p.ticket === C.ticket).map(p => prTag(app, p.key)).filter(Boolean),
    about: about ? (have.about ||= markdown(about)) : null, noAbout: x && !about ? 'This ticket has no description.' : '', cut: long && !all ? '190px' : 'none', fadeC: long && !all ? 'cutoff' : '', all: all ? 'true' : 'false', more: long ? fold(`d:${C.ticket}`) : null, moreL: all ? 'Show less' : 'Show all',
    talkL: x ? count(x.comments.length, 'comment') : 'Comments', loading: !x && !have?.error ? 'Reading the ticket and its earlier comments.' : '', error: have?.error ? `The ${x ? 'newest' : 'earlier'} comments could not be read. ${have.error}` : '', retry: () => app.loadIssue(C, true),
    list: [...list.flatMap(l => l.map((m, i) => bubble(m, i > 0))), ...(known ? [] : [bubble(own, false)])],
    draft, ph: 'Write your reply, or let Claude draft one', setDraft: e => app.setState({ cid: C.id, drafts: { ...s.drafts, [C.id]: e.target.value } }),
    post: () => (draft.trim() ? app.confirm({ title: `Post this reply on ${C.ticket}?`, text: `It is posted in Linear as you, under ${C.author}'s comment.`, quote: markdown(draft), ok: 'Post reply', run: () => app.api('replyComment', { id: C.id, body: draft }), done: `Your reply is on ${C.ticket}.`, after: { drafts: { ...s.drafts, [C.id]: '' } } }) : app.say('Write a reply first.')),
    ask: () => app.draft(C.id), askL: s.drafting === C.id ? 'Claude is writing' : 'Let Claude draft it', drafting: s.drafting === C.id,
    work: () => app.startDialog({ ticket: C.ticket, text: `${C.author} wrote this on ${C.ticket}:\n\n${C.body}\n\nWork on this. Ask me before you reply in Linear.`, chat: ticket?.chat }), skip: () => app.run('skipComment', { id: C.id }, `It comes back if ${first} writes again.`),
  };
}
