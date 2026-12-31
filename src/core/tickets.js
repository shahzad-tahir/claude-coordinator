import { cut, dropTicket } from './text.js';
import { mergeBlock } from './merge.js';

const HOUR = 36e5;
const s = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const names = list => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);

// Joins Linear tickets, pull requests and chats into one row per ticket.
export function buildTickets({ linear, prs, chats, folders, questions, evidence, linearOn, reviewBot, link = () => null }) {
  const ids = new Set();
  const issue = new Map(linear.map(i => [i.id, i]));
  for (const i of linear) if (i.mine && ['started', 'unstarted'].includes(i.statusType)) ids.add(i.id);
  for (const p of prs) if (p.ticket && ['mine', 'merged'].includes(p.rel)) {
    const done = issue.get(p.ticket) && ['completed', 'canceled'].includes(issue.get(p.ticket).statusType);
    if (p.rel === 'mine' || !done) ids.add(p.ticket);
  }
  for (const c of chats) if (c.ticket && (c.own ? c.state !== 'idle' || Date.now() - c.at < 7 * 24 * HOUR : Date.now() - c.at < 7 * 24 * HOUR)) {
    const i = issue.get(c.ticket);
    if (!(i && ['completed', 'canceled'].includes(i.statusType)) || c.state === 'working') ids.add(c.ticket);
  }
  return [...ids].map(id => {
    const i = issue.get(id);
    const own = prs.filter(p => p.ticket === id && ['mine', 'merged'].includes(p.rel));
    const talk = chats.filter(c => c.ticket === id).sort((a, b) => b.at - a.at);
    const qs = questions.filter(q => q.ticket === id);
    const dirs = folders.filter(f => f.ticket === id);
    const row = {
      id, title: i?.title || dropTicket(own[0]?.rawTitle || '') || talk[0]?.title || id,
      url: i?.url || link(id), uuid: i?.uuid, team: i?.team,
      status: i?.status || (linearOn ? 'Not found in Linear' : 'Linear not connected'), statusType: i?.statusType || '', statusId: i?.statusId, priority: i?.priority || '', due: i?.due || '',
      prs: own.map(p => p.key), repos: [...new Set([...own.map(p => p.repo), ...dirs.map(d => d.repo)])],
      chats: talk.map(c => c.id), chat: talk[0]?.id || null, dir: dirs[0]?.path || talk[0]?.dir || null,
      where: !talk[0] ? 'No chat yet' : talk[0].project ? 'Claude project' : 'This Mac',
      questions: qs.map(q => q.id), evidence: evidence[id] || null,
      updated: Math.max(...own.map(p => Date.parse(p.updated)), talk[0]?.at || 0, i ? Date.parse(i.updated) : 0),
    };
    row.line = stations(row, own, talk, dirs, reviewBot);
    row.mismatch = i ? mismatch(i, own, talk, dirs) : null;
    row.done = workDone(row, own, talk);
    Object.assign(row, nextStep(row, own, talk, qs));
    return row;
  }).sort((a, b) => b.updated - a.updated);
}

// The seven stations, from started to verified. Each is [state, one sentence].
export function stations(t, prs, chats, dirs, reviewBot) {
  const open = prs.filter(p => p.state === 'OPEN');
  const working = chats.some(c => c.state === 'working');
  const all = prs.length ? prs : [];
  const line = [];

  line.push(chats.length || prs.length || dirs.length
    ? ['done', prs.length ? 'The work has a branch and a pull request.' : dirs.length ? 'The ticket has its own work folder.' : 'A chat picked it up.']
    : ['wait', 'Nobody has started on it.']);

  line.push(prs.length ? ['done', opened(prs, open)]
    : working ? ['now', 'Claude is still working. The PR comes after that.'] : ['wait', 'No pull request yet.']);

  const sum = k => open.reduce((n, p) => n + p.checks[k], 0);
  line.push(!prs.length ? ['wait', 'Runs when the PR opens.']
    : !open.length ? ['done', before(prs)]
    : sum('bad') ? ['bad', `${s(sum('bad'), 'check')} failed.`]
    : sum('run') ? ['now', `${sum('ok')} passed, ${sum('run')} still running.`]
    : sum('ok') ? ['done', `${s(sum('ok'), 'check')} passed.`] : ['wait', 'No checks have run on this PR.']);

  const seen = open.filter(p => p.bot);
  const finds = seen.filter(p => !p.bot.passed);
  line.push(!prs.length ? ['wait', 'Comes after the checks.']
    : !reviewBot && !seen.length ? ['done', 'Skipped. No review bot is set up.']
    : !open.length ? ['done', prs.some(p => p.bot) ? `The bot reviewed ${prs.every(p => p.bot) ? 'it' : `${prs.filter(p => p.bot).length} of ${prs.length} PRs`} before the merge.` : 'Merged without a bot review.']
    : open.some(p => p.botAsked) ? ['now', 'The review bot has been asked and has not answered yet.']
    : seen.length ? ['done', finds.length ? `The bot wants a person to look. ${scores(seen)}` : `The bot signed off. ${scores(seen)}`]
    : ['wait', 'The review bot has not looked at it.']);

  const ok = open.filter(p => p.approved.length);
  const asked = [...new Set(open.flatMap(p => p.waiting))];
  const changes = [...new Set(open.flatMap(p => p.changes))];
  const alone = asked.length ? open.filter(p => (p.bot || !reviewBot) && !p.botAsked && !p.draft && !p.waiting.length && !p.approved.length) : [];
  line.push(!prs.length ? ['wait', reviewBot ? 'Comes after the bot.' : 'Comes after the checks.']
    : !open.length ? ['done', approvers(all)]
    : changes.length ? ['you', `${names(changes)} asked for changes.`]
    : ok.length === open.length ? ['done', approvers(ok)]
    : alone.length ? ['you', `Nobody has been asked to review ${names(alone.map(p => p.key))} yet.`]
    : asked.length ? ['oth', `Waiting for ${names(asked)}.`]
    : (seen.length || !reviewBot) && !sum('bad') && !sum('run') ? ['you', 'Nobody has been asked to review yet.']
    : ['wait', 'Nobody has been asked to review yet.']);

  const clash = open.filter(p => p.merge === 'conflict');
  const ready = open.length && open.every(p => !mergeBlock(p));
  line.push(!prs.length ? ['wait', 'Needs a person and your OK.']
    : !open.length ? ['done', prs.length > 2 ? `All ${prs.length} PRs are merged.` : `${names(prs.map(p => p.key))} ${prs.length === 1 ? 'is' : 'are'} merged.`]
    : clash.length ? ['bad', `${names(clash.map(p => p.key))} ${clash.length === 1 ? 'conflicts' : 'conflict'} with ${clash[0].base}.`]
    : ready ? ['you', 'Approved and green. It merges when you confirm.']
    : ['wait', 'Needs a person\'s approval and your OK.']);

  const merged = prs.length && !open.length;
  line.push(t.statusType === 'completed' ? ['done', 'Linear says it is done.']
    : merged ? [/verify/i.test(t.status) ? 'oth' : 'you', /verify/i.test(t.status) ? 'Merged. Waiting for someone to confirm it on the live site.' : 'Merged. Nobody has confirmed it on the live site yet.']
    : ['wait', 'Starts after the merge.']);
  return line;
}

const opened = (prs, open) => (!open.length ? `${s(prs.length, 'PR')} opened and merged.` : `${open.length > 3 ? s(open.length, 'PR') : names(open.map(p => p.key))} ${open.length === 1 ? 'is' : 'are'} open${open.length < prs.length ? `, ${prs.length - open.length} merged` : ''}.`);
const before = prs => {
  const n = k => prs.reduce((x, p) => x + p.checks[k], 0);
  return n('bad') ? `Merged with ${s(n('bad'), 'failed check')}.` : n('ok') ? `${s(n('ok'), 'check')} passed before the merge.` : 'These PRs had no checks.';
};
const scores = prs => (prs.some(p => p.bot.score) ? `Score: ${prs.filter(p => p.bot.score).map(p => p.bot.score).join(', ')} of 100.` : '');
const approvers = prs => { const n = [...new Set(prs.flatMap(p => p.approved))]; return n.length ? `${names(n)} approved it.` : 'Merged without a person\'s approval on GitHub.'; };

export function mismatch(issue, prs, chats, dirs) {
  const open = prs.filter(p => p.state === 'OPEN');
  if (['completed', 'canceled'].includes(issue.statusType) && open.length) return { short: 'Linear is ahead', why: `Linear says ${issue.status}, but ${names(open.map(p => p.key))} is still open.` };
  if (['unstarted', 'backlog', 'triage'].includes(issue.statusType) && (prs.length || dirs.length)) return { short: 'Linear is behind', why: `${prs.length ? 'A pull request is up' : 'Work has started'}, but Linear still says ${issue.status}.` };
  if (prs.length && !open.length && issue.statusType === 'started' && !/verify|deploy|qa|release|merged/i.test(issue.status)) return { short: 'Linear is behind', why: `Everything is merged, but Linear still says ${issue.status}.` };
  return null;
}

function workDone(t, prs, chats) {
  const out = [];
  for (const c of chats) if (c.title) out.push([c.state === 'working' ? 'now' : 'ok', `${c.state === 'working' ? 'Working' : 'Chat'}: ${cut(c.title, 110)}`]);
  for (const p of prs) {
    out.push(['ok', `${p.key} ${p.state === 'MERGED' ? 'merged' : 'is open'}: ${p.title}`]);
    if (p.state !== 'OPEN') continue;
    if (p.checks.bad) out.push(['bad', `${p.key}: ${s(p.checks.bad, 'check')} failed.`]);
    else if (p.checks.run) out.push(['now', `${p.key}: ${p.checks.ok} checks passed, ${p.checks.run} running.`]);
    else if (p.checks.ok) out.push(['ok', `${p.key}: all ${s(p.checks.ok, 'check')} passed.`]);
    if (p.bot) out.push(['ok', `The bot reviewed ${p.key}${p.bot.score ? ` and gave it ${p.bot.score} of 100` : ''}.`]);
    if (p.approved.length) out.push(['ok', `${names(p.approved)} approved ${p.key}.`]);
    if (p.merge === 'conflict') out.push(['bad', `GitHub reports a conflict between ${p.key} and ${p.base}.`]);
  }
  if (!out.length) out.push(['wait', 'Nothing has been done on this ticket yet.']);
  return out;
}

function nextStep(t, prs, chats, qs) {
  // "Needs you" holds exactly the tickets with an open question, so its number matches the list.
  if (qs.length) return { group: 'you', next: qs[0].short };
  if (chats.some(c => c.state === 'working')) return { group: 'work', next: 'Claude is working on it.' };
  const at = t.line.findIndex(x => x[0] !== 'done');
  if (at < 0) return { group: 'hold', next: 'Everything is done.' };
  const [k, why] = t.line[at];
  const late = t.line.find(x => x[0] === 'bad' || x[0] === 'you');
  if (late && k === 'wait') return { group: 'hold', next: late[1] };
  if (k === 'you' || k === 'bad') return { group: 'hold', next: why };
  if (k === 'now') return { group: 'work', next: why };
  if (k === 'oth') return { group: 'oth', next: why };
  return { group: 'hold', next: at === 0 ? 'Not started. Start it when you are ready.' : why };
}

// Things GitHub shows that no chat asked about. Ids hold the commit, so an answer lasts until the PR changes.
export function githubQuestions(prs, chats, reviewBot) {
  const out = [];
  for (const p of prs) {
    if (p.rel !== 'mine' || p.state !== 'OPEN' || p.draft) continue;
    const busy = p.ticket && chats.some(c => c.ticket === p.ticket && c.state === 'working');
    if (busy) continue;
    const base = { ticket: p.ticket || p.key, pr: p.key, source: 'github', kind: 'Found on GitHub', at: Date.parse(p.updated) };
    const sha = (p.sha || '').slice(0, 10);
    if (p.merge === 'conflict') {
      out.push({ ...base, id: `gh:conflict:${p.key}:${sha}`, icon: 'bad', short: `Resolve the conflict on ${p.key}?`, q: `${p.key} conflicts with ${p.base}. Shall Claude fix it?`,
        ctx: `The app saw this on GitHub. "${p.title}" cannot merge until the conflict is fixed.`,
        opts: [
          { l: 'Fix it', c: `Claude merges ${p.base} into the branch and runs the related tests. It asks you before it pushes.`, rec: true, act: 'chat', arg: `${p.key} conflicts with ${p.base}. Merge ${p.base} into the branch ${p.branch}, resolve the conflicts, and run the related tests. Show me what you changed and ask me before you push.` },
          { l: 'Only show me the conflict', c: 'Claude lists the files and changes nothing.', act: 'chat', arg: `${p.key} conflicts with ${p.base}. List the conflicting files and explain each conflict in plain words. Do not change anything.` },
          { l: 'Remind me tomorrow', c: 'It comes back in this list in the morning.', act: 'snooze' },
        ], hint: 'Or say how to resolve it' });
    } else if (p.checks.bad) {
      out.push({ ...base, id: `gh:checks:${p.key}:${sha}`, icon: 'bad', short: `Look at ${s(p.checks.bad, 'failed check')} on ${p.key}?`, q: `${s(p.checks.bad, 'check')} failed on ${p.key}. What should happen?`,
        ctx: `"${p.title}" has ${p.checks.ok} passed and ${p.checks.bad} failed checks.`,
        opts: [
          { l: 'Find out why', c: 'Claude reads the logs, explains the cause and proposes a fix. It asks before it pushes.', rec: true, act: 'chat', arg: `Checks failed on ${p.key}. Read the logs of the failed checks, find the cause, and propose a fix. Never skip or disable a test. Ask me before you push.` },
          { l: 'Run them again', c: 'GitHub runs only the failed checks again.', act: 'rerun' },
          { l: 'Remind me tomorrow', c: 'It comes back in this list in the morning.', act: 'snooze' },
        ], hint: 'Or say what to do' });
    } else if (p.changes.length) {
      out.push({ ...base, id: `gh:changes:${p.key}:${sha}`, icon: 'pen', short: `${names(p.changes)} asked for changes on ${p.key}`, q: `${names(p.changes)} asked for changes on ${p.key}. Shall Claude work through them?`,
        ctx: p.title,
        opts: [
          { l: 'Work through them', c: 'Claude reads the review, makes the changes and runs the tests. It asks before it pushes or replies.', rec: true, act: 'chat', arg: `${names(p.changes)} asked for changes on ${p.key}. Read the review, make the changes and run the related tests. Ask me before you push or reply on GitHub.` },
          { l: 'I will do it', c: 'It leaves this list until the PR changes.', act: 'dismiss' },
        ], hint: 'Or say what to do' });
    } else if (!mergeBlock(p)) {
      out.push({ ...base, id: `gh:merge:${p.key}:${sha}`, icon: 'pr', short: `Merge ${p.key}?`, q: `${p.key} is ready. Shall I merge it?`,
        ctx: `"${p.title}"`,
        facts: [['ok', `${names(p.approved)} approved it.`], p.checks.ok ? ['ok', `${s(p.checks.ok, 'check')} passed and nothing conflicts.`] : ['you', 'Nothing conflicts, but this PR has no checks.'], ['you', `It merges into ${p.base}.`]],
        opts: [
          { l: 'Merge it', c: 'You confirm once more before it happens.', act: 'merge' },
          { l: 'Not yet', c: 'It leaves this list until the PR changes.', rec: true, act: 'dismiss' },
        ], hint: 'Or say what should happen first' });
    } else if ((p.bot || !reviewBot) && !p.botAsked && !p.checks.run && p.checks.ok && !p.waiting.length && !p.approved.length) {
      out.push({ ...base, id: `gh:reviewer:${p.key}:${sha}`, icon: 'oth', short: `Who should review ${p.key}?`, q: `Who should review ${p.key}?`,
        ctx: `"${p.title}" passed its checks${p.bot ? ' and the bot has looked at it' : ''}. No person has been asked yet.`,
        facts: [['ok', `${s(p.checks.ok, 'check')} passed.`], ...(!p.bot ? [] : [[p.bot.passed ? 'ok' : 'you', p.bot.passed ? `The bot signed off${p.bot.score ? ` with ${p.bot.score} of 100` : ''}.` : `The bot wants a person to look${p.bot.score ? `. It gave ${p.bot.score} of 100` : ''}.`]])],
        opts: [
          { l: 'Pick a reviewer', c: 'Shows the people who can review in this repository.', rec: true, act: 'reviewer' },
          { l: 'Remind me tomorrow', c: 'It comes back in this list in the morning.', act: 'snooze' },
        ], hint: 'Or say what should happen first' });
    }
  }
  return out;
}

// What happened on each of the last days, newest day last.
export function buildEvents({ prs, chats, log, comments }) {
  const out = [];
  const add = (at, tone, icon, title, text) => { const n = typeof at === 'string' ? Date.parse(at) : at; if (n) out.push({ at: n, tone, icon, title, text }); };
  for (const p of prs) {
    const tail = [p.ticket, p.title].filter(Boolean).join('. ');
    if (p.rel === 'mine' || p.rel === 'merged') {
      add(p.created, 'act', 'pr', `${p.key} opened`, tail);
      if (p.merged) add(p.merged, 'vio', 'pr', `${p.key} merged`, tail);
      if (p.bot) add(p.bot.at, 'ink', 'ok', `The bot reviewed ${p.key}`, `${p.bot.passed ? 'Signed off' : 'Wants a person to look'}${p.bot.score ? `, ${p.bot.score} of 100` : ''}. ${p.title}`);
      for (const x of p.people) if (x.at) add(x.at, x.state === 'APPROVED' ? 'ok' : 'act', x.state === 'APPROVED' ? 'ok' : 'msg', `${x.name} ${{ APPROVED: 'approved', CHANGES_REQUESTED: 'asked for changes on', COMMENTED: 'commented on', DISMISSED: 'had a review dismissed on' }[x.state] || 'reviewed'} ${p.key}`, tail);
    } else for (const x of p.people) if (x.name === 'You' && x.at) add(x.at, 'ok', 'ok', `You ${x.state === 'APPROVED' ? 'approved' : 'reviewed'} ${p.key}`, `${p.title}, by ${p.by}`);
  }
  for (const c of chats) if (c.started) add(c.started, 'ink', 'msg', `Chat started${c.ticket ? ` for ${c.ticket}` : ''}`, cut(c.title, 120));
  for (const c of comments) add(c.at, 'you', 'msg', `${c.author} wrote on ${c.ticket}`, c.short);
  for (const l of log) add(l.at, l.kind === 'bad' ? 'bad' : 'ok', { chat: 'msg', github: 'pr', linear: 'pen' }[l.kind] || 'ok', l.title, l.text);
  return out.sort((a, b) => a.at - b.at);
}
