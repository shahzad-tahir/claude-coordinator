import { D, v, st, line as rule, clock, when } from './base.js';
import { picker } from './chat.js';
import { RULES } from '../../core/rules.js';

export function live(app) {
  const { d } = app;
  const running = d.chats.filter(c => c.state !== 'idle');
  return {
    noLive: !running.length,
    live: running.map(c => {
      const t = d.tickets.find(x => x.id === c.ticket), ask = c.state === 'waiting', plan = c.plan;
      const at = plan.findIndex(p => p.k === 'in_progress'), done = plan.filter(p => p.k === 'completed').length;
      const steps = plan.length ? plan.map((p, i) => [p.k === 'completed' ? 'done' : i === at ? 'now' : 'wait', p.t]).slice(Math.max(0, at - 3), Math.max(0, at - 3) + 7) : c.recent.map((p, i, l) => [i === l.length - 1 && !ask ? 'now' : 'done', p.t]);
      return { key: c.id, id: c.ticket, title: t?.title || c.title, where: c.own ? 'Started here' : c.project ? 'Claude project' : 'This Mac', st: ask ? 'Waits for you' : 'Working', sb: v(ask ? 'yous' : 'acts'), sc: v(ask ? 'you' : 'act'),
        stepLine: plan.length ? `Step ${Math.min(done + 1, plan.length)} of ${plan.length}` : steps.length ? 'The last steps' : 'Claude is getting started', pct: plan.length ? `${Math.round((done + (at < 0 ? 0 : 0.5)) / plan.length * 100)}%` : '100%', sh: ask ? '' : 'shn',
        steps: steps.map(([k, x]) => ({ ...st(k), t: x, tc: v(k === 'wait' ? 'mute' : 'ink'), w: k === 'now' ? 600 : 400 })),
        open: () => (t ? app.openTicket(t.id) : app.openChat(c.id, c.ticket)), msg: () => app.openChat(c.id, c.ticket), stop: c.running ? () => app.run('stop', { chat: c.id }, `The ${c.ticket} chat stops after the current step.`) : null };
    }),
    noTrees: d.folders.length ? null : !d.settings.org ? 'Add your GitHub organization or user under Connections first.' : `No work folders of ${d.settings.org} found in ${d.settings.projectsDir}. You can change the folder under Connections.`,
    trees: d.folders.map((f, i) => ({ key: f.path, p: f.short, t: f.ticket || f.branch || 'No branch', br: f.branch, bt: rule(i),
      ed: () => app.run('openFolder', { path: f.path, app: 'editor' }), te: () => app.run('openFolder', { path: f.path, app: 'terminal' }) })),
  };
}

const TONE = { ok: 'oks', act: 'acts', vio: 'vios', you: 'yous', bad: 'bads', ink: 'soft', mute: 'soft' };

export function history(app) {
  const { s, d, fl } = app;
  const start = n => { const x = new Date(); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - n); return x; };
  const of = n => { const a = start(n).getTime(), b = start(n - 1).getTime(); return d.events.filter(e => e.at >= a && e.at < b); };
  const list = of(s.day).reverse();
  return {
    dk: fl('d', s.day, 'sw'), noEvents: !list.length,
    days: [6, 5, 4, 3, 2, 1, 0].map(n => { const x = start(n), on = s.day === n; return { w: n ? x.toLocaleDateString('en-GB', { weekday: 'short' }) : 'Today', n: x.getDate(), on, bd: v(on ? 'pri' : 'line'), bg: v(on ? 'pri' : 'card'), c: v(on ? 'onpri' : 'ink'), go: () => app.setState({ day: n }) }; }),
    events: list.map(e => ({ h: clock(e.at), bg: v(TONE[e.tone]), c: v(e.tone), d: D[e.icon] || D.ok, t: e.title, s: e.text, o: 1 })),
  };
}

const CAPS = [
  ['Works', 'ok', 'ok', ['Show every ticket, PR, check and review', 'Show the full text of every ticket chat stored on this Mac', 'Start a ticket in a new chat, in its own work folder', 'Answer questions and allow or deny commands in those chats', 'Continue any chat on this Mac, also the ones the project ran here', 'Open the exact project thread, here or in the Claude app', 'Change model, effort and mode in every chat', 'Show the proof and the files of each ticket', 'Find Linear comments you have not answered', 'Merge, after a human approval and your OK', 'Open work folders in your editor or Terminal']],
  ['With a limit', 'you', 'you', ['Answer project threads and decision cards. Claude has no official way in for other apps, so you do it on Claude\'s own page inside the app, after you sign in once.', 'Live steps of chats that were started in Claude: you see them a few seconds later, and their open permission requests stay in Claude.', 'Start a thread in the project: with a token of your scheduled task, or by pasting the text yourself. The app cannot see what the thread does.', 'Do not write to the same chat in Claude and here at the same time.', 'Proof is saved by chats this app starts. For other chats the app reads the Verification part of the last reply.']],
  ['Not possible', 'bad', 'bad', ['Read chats that run in the cloud. Their questions do not reach Needs you, so look under Claude project.', 'Keep chats running while this Mac sleeps.']],
];

export function claude(app) {
  const { s, d } = app, url = d.settings.claudeProject;
  return { web: app.webView(url), again: url ? () => app.run('ui.webAgain') : null, inApp: url ? () => app.openInClaude(url) : null, room: s.toast ? '132px' : '14px',
    note: !url ? '' : s.web?.state === 'signin' ? 'Sign in to Claude once. The app keeps it, and never reads this page.' : 'This is Claude\'s own page. You answer there, and the app does not read it.' };
}

export function connections(app) {
  const { s, d } = app;
  const { github, linear, claude } = d.status;
  const card = (n, x, ok, more) => ({ n, s: { ok: 'Works', loading: 'Connecting', off: 'Not connected', bad: 'Problem' }[x.state], bg: v({ ok: 'oks', bad: 'bads', off: 'yous' }[x.state] || 'soft'), c: v({ ok: 'ok', bad: 'bad', off: 'you' }[x.state] || 'mute'), t: x.state === 'bad' ? x.error : ok, form: null, go: null, l: '', ...more });
  const at = x => (x.at ? ` Read at ${when(x.at)}.` : '');
  const pref = { org: 'GitHub organization or user', projectsDir: 'Projects folder', branchPrefix: 'Branch names start with', editor: 'Editor', terminal: 'Terminal', reviewBot: 'Review bot on GitHub (optional)', claudeApp: 'Claude app', claudeProject: 'Address of your Claude project (optional)', threadTask: 'Scheduled task that starts threads (optional)' };
  return {
    conns: [
      card('Claude Code on this Mac', claude, 'Reads, starts and continues chats with your own Claude plan.', claude.state === 'bad' ? { go: () => app.run('refresh'), l: 'Try again' } : {}),
      card('GitHub', github, github.state === 'off' ? 'Write the name of your GitHub organization or user below, under "Accounts, folders and apps", and press Save.' : `Signed in as ${github.who?.login || 'you'} through the gh command.${at(github)}`, github.state === 'bad' ? { go: () => app.run('refresh'), l: 'Try again' } : {}),
      card('Linear', linear, linear.state === 'off' ? 'Needs a personal API key. It is stored encrypted on this Mac and only sent to Linear.' : `Connected as ${linear.who?.name || 'you'}.${at(linear)}`, linear.state === 'off'
        ? { form: { url: 'https://linear.app/settings/account/security', link: 'Make a personal API key in Linear', name: 'Linear API key', v: s.key, set: e => app.setState({ key: e.target.value }), busy: s.keyBusy, send: e => { e.preventDefault(); app.connectLinear(); } } }
        : { go: () => app.confirm({ title: 'Disconnect Linear?', text: 'The app forgets the key. Tickets, statuses and comments from Linear leave the app until you connect it again.', ok: 'Disconnect', run: () => app.api('forgetLinear'), done: 'Linear is disconnected.' }), l: 'Disconnect' }),
      !d.settings.claudeProject ? { n: 'Claude project (optional)', s: 'Not set up', bg: v('soft'), c: v('mute'), t: 'Shows a project from claude.ai/code inside the app, and lets you start threads in it. Paste its address below, under "Accounts, folders and apps". Everything else works without it.', form: null, go: null, l: '' }
        : { n: 'Claude project', s: 'Limited', bg: v('yous'), c: v('you'), t: 'You sign in once on Claude\'s own page. The app keeps that sign-in for this page only.', form: null, go: () => app.confirm({ title: 'Sign out of Claude in this app?', text: 'Only the Claude page inside this app is signed out. The Claude app and your chats on this Mac stay as they are.', ok: 'Sign out', run: () => app.api('ui.webForget'), done: 'The Claude page is signed out.' }), l: 'Sign out here' },
      d.settings.claudeProject && { n: 'New threads in the project (optional)', s: d.threadKey ? 'Token saved' : 'Not connected', bg: v(d.threadKey ? 'oks' : 'soft'), c: v(d.threadKey ? 'ok' : 'mute'), t: d.threadKey ? 'Starts threads through your scheduled task. The token is stored encrypted on this Mac and only sent to Anthropic. It is first checked when you start a thread.' : 'Without it, the app copies the text and you paste it into the project. To start with one press, make a scheduled task in that project, write its id below, and paste its token here. Open the task, press Edit, add a trigger with +, choose API, and generate the token. Claude shows it once.',
        form: d.threadKey ? null : { url: 'https://claude.ai/code/routines', link: 'Open my scheduled tasks in Claude', name: 'Token of the scheduled task', v: s.tkey || '', set: e => app.setState({ tkey: e.target.value }), busy: false, send: async e => { e.preventDefault(); if (await app.run('threadKey', { key: s.tkey || '' })) { app.setState({ tkey: '' }); app.say('The token is saved. New work starts in the project now, and you can choose This Mac each time.'); } } },
        go: d.threadKey ? () => app.confirm({ title: 'Forget the token?', text: 'The app then copies the text for a new thread, and you paste it yourself. The token itself still works until you delete it in Claude.', ok: 'Forget it', run: () => app.api('forgetThreadKey'), done: 'The app forgot the token.' }) : null, l: 'Forget the token' },
    ].filter(Boolean),
    caps: CAPS.map(([n, c, k, l]) => ({ n, c: v(c), bg: v(`${c}s`), d: D[k], l })),
    nw: { mp: picker(app, 'new') },
    prefs: { rows: Object.entries(pref).map(([k, l]) => ({ l, v: s.prefs[k] ?? d.settings[k], set: e => app.setState({ prefs: { ...s.prefs, [k]: e.target.value } }) })), save: async e => {
      e.preventDefault();
      // What was refused stays in its field, and the reason is shown.
      const left = {}; let why = '';
      for (const [name, value] of Object.entries(s.prefs)) try { await app.api('setting', { name, value: value.trim() }); } catch (x) { left[name] = value; why = x.message; }
      app.setState({ prefs: left }); app.say(why || 'Saved.');
    } },
    rules: RULES.map((t, i) => ({ t, bt: rule(i) })),
  };
}
