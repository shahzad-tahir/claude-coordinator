import { D, v, st, initials, line as rule, when, count } from './base.js';
import { h } from 'preact';
import { markdown } from '../markdown.js';
import { html } from '../html.js';
import { mergeBlock } from '../../core/merge.js';

const SORT = [['Newest first', (a, b) => (b.created < a.created ? -1 : 1)], ['Recently updated', (a, b) => (b.updated < a.updated ? -1 : 1)], ['Oldest first', (a, b) => (a.created < b.created ? -1 : 1)]];
const TAB = { mine: p => p.rel === 'mine', ask: p => p.rel === 'ask', rev: p => p.rel === 'rev', all: () => true };
// GitHub's own version of a text, so it looks as it does there. A review of the bot is long, so it is folded under its result.
const words = (e, url) => (!e.html ? markdown(e.text) : e.kind === 'bot' && e.text.length < 60 ? [markdown(e.text), h('details', null, h('summary', null, 'Full review'), html(e.html, url))] : html(e.html, url));
const nobody = p => p.rel === 'mine' && !p.approved.length && !p.waiting.length;
const CHIP = { all: ['Any state', () => true], cf: ['Conflicts', p => p.merge === 'conflict'], bad: ['Checks failed', p => p.checks.bad > 0], rn: ['Checks running', p => p.checks.run > 0], nob: ['Nobody asked', nobody], ap: ['Approved', p => p.approved.length > 0], dr: ['Draft', p => p.draft] };
const first = n => n.split(' ')[0];

function next(p) {
  if (p.rel === 'ask') return ['Waits for your review', 'you'];
  if (p.rel === 'rev') return p.approved.includes('You') ? ['You approved it', 'ok'] : ['Your part is done', 'ok'];
  if (p.merge === 'conflict') return [`Conflicts with ${p.base}`, 'bad'];
  if (p.checks.bad) return [`${count(p.checks.bad, 'check')} failed`, 'bad'];
  if (p.changes.length) return [`${first(p.changes[0])} asked for changes`, 'you'];
  if (p.checks.run) return ['Checks still running', 'act'];
  if (!mergeBlock(p)) return ['Ready to merge', 'you'];
  if (p.approved.length) return [`Approved by ${first(p.approved[0])}`, 'ok'];
  if (p.waiting.length) return [`Waiting for ${p.waiting.map(first).join(', ')}`, 'vio'];
  return ['Nobody asked to review', 'you'];
}

export function prs(app) {
  const { s, d, fl } = app;
  const open = d.prs.filter(p => p.state === 'OPEN');
  const words = s.pq.trim().toLowerCase();
  const hit = p => !words || `${p.key} ${p.title} ${p.ticket} ${p.by} ${p.branch}`.toLowerCase().includes(words), here = p => !s.repo || p.repo === s.repo;
  const inTab = open.filter(TAB[s.pf]), rows = inTab.filter(p => here(p) && hit(p) && CHIP[s.pc][1](p)).sort(SORT[s.po][1]);
  const gh = d.status.github;
  return {
    pfk: fl('pf', s.pf, 'sw'), pq: s.pq, setPq: e => app.setState({ pq: e.target.value }), psort: () => app.setState({ po: (s.po + 1) % 3 }), psortL: SORT[s.po][0], pclear: () => app.setState({ pc: 'all', pq: '', repo: null }),
    pnone: rows.length ? null : gh.state === 'loading' ? 'Reading GitHub.' : gh.state === 'bad' ? gh.error : 'No pull request matches these filters.',
    ptabs: [['mine', 'Created by you', 'pris', 'prt'], ['ask', 'Ask for your review', 'yous', 'you'], ['rev', 'Already reviewed', 'oks', 'ok'], ['all', 'All', 'soft', 'ink']].map(([k, l, nb, nc]) => ({ l, n: open.filter(TAB[k]).length, on: s.pf === k, bd: v(s.pf === k ? 'ink' : 'line'), nb: v(nb), nc: v(nc), go: () => app.setState({ pf: k, pc: 'all' }) })),
    pchips: Object.entries(CHIP).map(([k, [l, f]]) => { const on = s.pc === k; return { l, n: inTab.filter(p => here(p) && hit(p) && f(p)).length, on, bg: v(on ? 'ink' : 'card'), bd: v(on ? 'ink' : 'rim'), c: v(on ? 'w1' : 'ink'), nc: v(on ? 'w1' : 'mute'), go: () => app.setState({ pc: k }) }; }),
    prepos: [null, ...new Set(open.map(p => p.repo))].map(r => ({ l: r || 'All', n: inTab.filter(p => (!r || p.repo === r) && hit(p) && CHIP[s.pc][1](p)).length, on: s.repo === r, bg: v(s.repo === r ? 'pris' : 'soft'), c: v(s.repo === r ? 'prt' : 'mute'), go: () => app.setState({ repo: r }) })),
    prl: rows.map((p, i) => { const k = p.checks, all = k.ok + k.run + k.bad || 1, [nx, nc] = next(p); return { key: p.key, t: p.title, tk: p.ticket, byL: p.by === 'You' ? 'by you' : `by ${p.by}`, up: when(p.updated), bt: rule(i), open: () => app.openPr(p.key), sb: v(p.draft ? 'soft' : 'oks'), sc: v(p.draft ? 'mute' : 'ok'),
      kt: k.bad ? `${k.bad} failed` : k.run ? `${k.ok} passed, ${k.run} running` : k.ok ? `${k.ok} passed` : 'No checks', kc: v(k.bad ? 'bad' : k.run ? 'act' : k.ok ? 'ok' : 'mute'), w1: `${k.ok / all * 100}%`, w2: `${k.run / all * 100}%`, w3: `${k.bad / all * 100}%`, shn: k.run ? 'shn' : '',
      bt2: !d.settings.reviewBot ? '' : p.bot ? `Bot ${p.bot.score || (p.bot.passed ? 'OK' : '')}` : 'No bot', bc: v(p.bot ? (p.bot.passed ? 'ok' : 'you') : 'mute'), nx: `${p.draft ? 'Draft. ' : ''}${nx}`, nc: v(nc) }; }),
  };
}

const ROLE = { APPROVED: ['oks', 'ok', 'Approved'], ASKED: ['yous', 'you', 'Asked'], COMMENTED: ['acts', 'act', 'Commented'], CHANGES_REQUESTED: ['bads', 'bad', 'Wants changes'], DISMISSED: ['soft', 'mute', 'Dismissed'] };
const TONE = { bot: ['soft', 'ink'], ok: ['oks', 'ok'], bad: ['bads', 'bad'], msg: ['acts', 'act'] };

export function pr(app) {
  const { s, d, fl } = app;
  const row = d.prs.find(x => x.key === s.pn), det = s.prd[s.pn];
  if (!row) return { pr: { back: () => app.go('prs'), t: s.pn, wait: `${s.pn} is not in your list. It may be merged or closed.`, url: '#', tabs: [], ppl: [], notk: true } };
  const p = det?.data ? { ...det.data, rel: row.rel, checks: row.checks, merge: row.merge, approved: row.approved, waiting: row.waiting, changes: row.changes, people: row.people, bot: row.bot, botAsked: row.botAsked, state: row.state, draft: row.draft, sha: row.sha } : row;
  const full = !!det?.data, k = p.checks, block = mergeBlock(p), t = d.tickets.find(x => x.id === p.ticket), mine = p.rel === 'mine' || p.rel === 'merged', openPr = p.state === 'OPEN';
  const gate = (kind, n, text, go, l) => { const z = st(kind); return { n, t: text, bg: z.bg === 'transparent' ? v('soft') : z.bg, c: z.c, d: z.d, rn: z.rn, go: go || null, l: l || '' }; };
  const tab = (key, l, n) => ({ l, n: String(n ?? ''), on: s.pt === key, w: s.pt === key ? 650 : 500, bd: s.pt === key ? v('pri') : 'transparent', go: () => app.setState({ pt: key }) });
  const checks = () => app.setState({ pt: 'k' }), human = () => app.reviewerDialog(p), note = s.notes[p.key] || '';
  const bot = d.settings.reviewBot;
  return {
    prk: fl('pr', p.key, 'sw'), ptk: fl('pt', s.pt, 'sw'),
    pr: {
      t: p.title, n: p.number, by: p.by, cr: when(p.created), tk: p.ticket, notk: !p.ticket, lin: t?.url || row.linear, url: p.url, back: () => app.go('prs'), tick: t ? () => app.openTicket(t.id) : null, chat: t?.chat ? () => app.openChat(t.chat, t.id) : null,
      st: p.state === 'MERGED' ? 'Merged' : p.draft ? 'Draft' : 'Open', sb: v(p.state === 'MERGED' ? 'vios' : p.draft ? 'soft' : 'oks'), sc: v(p.state === 'MERGED' ? 'vio' : p.draft ? 'mute' : 'ok'),
      line: `${p.by === 'You' ? 'You want' : `${p.by} wants`} to merge ${count(p.commits, 'commit')} into ${p.base} from`, br: p.branch, add: `+${p.add.toLocaleString('en-US')}`, del: `-${p.del.toLocaleString('en-US')}`,
      wait: full ? null : det?.error || 'Reading the conversation, commits, checks and files from GitHub.', tabs: [tab('c', 'Conversation', det?.data?.talk.length), tab('m', 'Commits', p.commits), tab('k', 'Checks', k.ok + k.run + k.bad), tab('f', 'Files changed', p.files)],
      isC: full && s.pt === 'c', isM: full && s.pt === 'm', isK: full && s.pt === 'k', isF: full && s.pt === 'f',
      body: full ? (p.html ? html(p.html, p.url) : markdown(p.body || 'No description.')) : null, tl: full ? p.talk.map(e => { const [b, c] = TONE[e.kind]; return { w: e.who, h: when(e.at), t: words(e, p.url), i: initials(e.who), bg: v(b), c: v(c), bd: v(e.kind === 'ok' ? 'ok' : e.kind === 'bad' ? 'bad' : 'line') }; }) : [],
      gate: [
        p.changes.length ? gate('bad', 'Changes asked for', `${p.changes.join(' and ')} asked for changes.`) : p.approved.length ? gate('done', 'Approved', `${p.approved.join(' and ')} approved.${bot ? ' The bot does not count as a person.' : ''}`) : gate(p.waiting.length ? 'oth' : 'you', 'A person must review it', p.waiting.length ? `Asked: ${p.waiting.join(', ')}.` : `Nobody is asked yet.${bot ? ' The bot does not count as a person.' : ''}`, mine && openPr ? human : null, 'Request a reviewer'),
        k.bad ? gate('bad', `${count(k.bad, 'check')} failed`, `${k.ok} passed, ${k.skip} skipped.`, checks, 'See checks') : k.run ? gate('now', 'Checks are running', `${k.ok} passed, ${k.run} still running, ${k.skip} skipped.`, checks, 'See checks') : k.ok ? gate('done', 'All checks passed', `${k.ok} passed, ${k.skip} skipped.`, checks, 'See checks') : gate('wait', 'No checks on this PR', 'The repository or the last commit has none.'),
        p.merge === 'conflict' ? gate('bad', `Conflicts with ${p.base}`, 'GitHub cannot merge it until the conflict is fixed.', mine ? () => app.fixPr(p) : null, 'Let Claude fix it') : p.merge === 'ok' ? gate('done', `No conflicts with ${p.base}`, 'The branch can merge cleanly.') : gate('wait', 'Conflicts not known yet', 'GitHub is still working this out.'),
      ],
      mine: mine && openPr, asks: p.rel === 'ask' || p.rel === 'rev', why: block || 'Ready. The app asks you to confirm before it merges.', locked: block ? 'true' : 'false', mc: block ? 'b x' : 'b p', md: block ? D.lock : D.pr, merge: () => (block ? app.say(block) : app.confirmMerge(p)),
      note, setNote: e => app.setState({ notes: { ...s.notes, [p.key]: e.target.value } }), approve: () => app.confirmReview(p, 'APPROVE', note), comment: () => app.confirmReview(p, 'COMMENT', note), change: () => app.confirmReview(p, 'REQUEST_CHANGES', note), read: () => app.readPr(p.key), human,
      cm: full ? p.commitList.map((c, i) => ({ s: c.sha, t: c.title, w: when(c.at), bt: rule(i) })) : [], cmMore: full && p.commits > p.commitList.length ? `The newest ${p.commitList.length} of ${p.commits} commits.` : '',
      ckHead: k.bad ? `${k.bad} failed, ${k.ok} passed` : k.run ? `${k.ok} passed, ${k.run} running, ${k.skip} skipped` : k.ok ? `All ${k.ok} passed, ${k.skip} skipped` : 'No checks on this PR',
      ck: full && p.checkList.length ? p.checkList.map((c, i) => { const z = st({ ok: 'done', run: 'now', bad: 'bad', skip: 'wait' }[c.state]); return { n: c.name, w: { ok: 'Passed', run: 'Running', bad: 'Failed', skip: 'Skipped' }[c.state], u: c.state === 'bad' || c.state === 'run' ? c.url : null, bg: z.bg, c: z.c, d: z.d, rn: z.rn, bt: rule(i) }; }) : null, ckMore: full && p.checkList.length >= 100 ? 'Only the first 100 checks are listed. The rest are on GitHub.' : '',
      rerun: k.bad && openPr ? () => app.confirm({ title: `Run the failed checks of ${p.key} again?`, text: 'GitHub runs only the failed jobs again.', ok: 'Re-run failed checks', run: () => app.api('rerun', { key: p.key }), done: 'GitHub is running them again.' }) : null,
      bot: bot && mine && openPr ? () => app.confirm({ title: `Ask ${bot} to review ${p.key}?`, text: 'It reads the whole change and leaves its findings on the PR.', ok: 'Ask the bot', run: () => app.api('askBot', { key: p.key }), done: 'The bot has been asked.' }) : null, botL: p.bot ? 'Ask the bot again' : 'Ask the bot',
      fl: full ? p.fileList.map(f => ({ n: f.name, a: f.add, d: f.del, nw: f.isNew, open: () => document.getElementById(`file-${f.name}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }) })) : [], flMore: full && p.files > p.fileList.length ? `The first ${p.fileList.length} of ${p.files} files.` : '',
      df: full ? p.fileList.map(f => { const lines = f.patch ? f.patch.split('\n') : ['GitHub does not show this file: it is a binary file, or the change is too large.'], cap = s.diff[f.name] ? 5000 : 160; return { key: f.name, id: `file-${f.name}`, n: f.name, more: lines.length > cap ? () => app.setState({ diff: { ...s.diff, [f.name]: true } }) : null, moreL: `Show all ${lines.length} lines`, l: lines.slice(0, cap).map(x => ({ t: x.replace(/\t/g, '    ') || ' ', bg: x[0] === '+' ? v('oks') : x[0] === '-' ? v('bads') : x[0] === '@' ? v('soft') : 'transparent', c: v(x[0] === '@' ? 'mute' : 'ink') })) }; }) : [],
      lb: p.labels.length ? p.labels : null,
      ppl: [bot && [bot, p.bot ? ['soft', 'mute', p.bot.score ? `${p.bot.score} of 100` : 'Reviewed'] : ['soft', 'mute', p.botAsked ? 'Asked' : 'Not asked']], ...p.people.map(x => [x.name, ROLE[x.state] || ROLE.COMMENTED])].filter(Boolean).map(([n, [b, c, l]]) => ({ n, i: initials(n), bg: v(b), c: v(c), s: l })),
    },
  };
}
