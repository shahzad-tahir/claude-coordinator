import { said } from '../src/core/transcript.js';
import { ticketsIn, plain, cut } from '../src/core/text.js';
// Made-up GitHub, Linear and Claude for tests and for looking at the screens without the real services.
const ago = m => new Date(Date.now() - m * 6e4).toISOString();
const ME = { login: 'dev-one', name: 'Dev One' };
const who = (login, name) => ({ login, name });
const ROBIN = who('robin-p', 'Robin Park'), KIM = who('kim-l', 'Kim Lund'), MAX = who('max-d', 'Max Dale'), BOT = { __typename: 'Bot', login: 'review-bot' };

function node(o) {
  const counts = Object.entries(o.checks || {}).map(([state, count]) => ({ state, count }));
  return {
    id: `PR_${o.n}`, number: o.n, title: o.title, url: `https://github.com/acme/${o.repo}/pull/${o.n}`, isDraft: !!o.draft, state: o.merged ? 'MERGED' : 'OPEN',
    createdAt: ago(o.made), updatedAt: ago(o.upd), mergedAt: o.merged ? ago(o.merged) : null, additions: o.add, deletions: o.del, changedFiles: o.files,
    headRefName: o.branch, headRefOid: `${o.n}abcdef0123456789`, baseRefName: o.base || 'main', mergeable: o.merge || 'MERGEABLE', reviewDecision: null,
    author: o.by || ME, repository: { name: o.repo, nameWithOwner: `acme/${o.repo}` }, labels: { nodes: (o.labels || []).map(name => ({ name })) },
    reviewRequests: { nodes: (o.ask || []).map(a => ({ requestedReviewer: { __typename: 'User', ...a } })) },
    reviews: { nodes: (o.reviews || []).map(([author, state, body, m]) => ({ author, state, body, submittedAt: ago(m) })) },
    commits: { totalCount: o.commits || 3, nodes: [{ commit: { committedDate: ago(o.upd), statusCheckRollup: counts.length ? { state: 'X', contexts: { checkRunCountsByState: counts, statusContextCountsByState: [] } } : null } }] },
  };
}
const pass = 'Review sign-off. Confidence 97', look = 'Needs a human review. Confidence 71';

export const PRS = {
  mine: [
    node({ n: 101, repo: 'web', title: 'ABC-101: Show camera label on photo rows', branch: 'dev/abc-101-camera-label', base: 'production', made: 2000, upd: 30, add: 214, del: 18, files: 7, checks: { SUCCESS: 24, SKIPPED: 3 }, reviews: [[BOT, 'APPROVED', pass, 300], [ROBIN, 'APPROVED', 'Reads well, **nice test**.', 40]], labels: ['run-all'] }),
    node({ n: 102, repo: 'web', title: 'ABC-102: Alert on failed uploads', branch: 'dev/abc-102-upload-alerts', base: 'production', made: 1500, upd: 90, add: 380, del: 22, files: 9, checks: { SUCCESS: 18, SKIPPED: 2 }, ask: [KIM], reviews: [[BOT, 'APPROVED', pass, 200]] }),
    node({ n: 103, repo: 'web', title: 'ABC-103: Season grouping for album lists', branch: 'dev/abc-103-season-grouping', base: 'production', made: 9000, upd: 1500, add: 912, del: 301, files: 31, checks: { SUCCESS: 20 }, merge: 'CONFLICTING', reviews: [[BOT, 'COMMENTED', look, 1600]] }),
    node({ n: 54, repo: 'reports', title: 'ABC-104: Mark late backup rows', branch: 'dev/abc-104-late-rows', made: 700, upd: 60, add: 88, del: 12, files: 4, checks: { SUCCESS: 6, FAILURE: 1 } }),
    node({ n: 77, repo: 'exports', title: 'ABC-105: Weekly export retries', branch: 'dev/abc-105-export-retries', made: 400, upd: 20, add: 61, del: 9, files: 3, checks: { SUCCESS: 5, IN_PROGRESS: 2 } }),
    node({ n: 78, repo: 'exports', title: 'ABC-109: Faster album sync', branch: 'dev/abc-109-album-sync', made: 600, upd: 200, add: 40, del: 9, files: 2, checks: { SUCCESS: 7 }, reviews: [[BOT, 'APPROVED', pass, 210]] }),
  ],
  ask: [
    node({ n: 210, repo: 'web', by: MAX, title: 'DOC-31: New help pages', branch: 'max/doc-31-help-pages', base: 'production', made: 3000, upd: 400, add: 120, del: 44, files: 8, checks: { SUCCESS: 20 }, ask: [ME], reviews: [[BOT, 'APPROVED', pass, 900]] }),
    node({ n: 12, repo: 'infra', by: KIM, title: 'Bump worker memory', branch: 'kim/worker-memory', made: 130000, upd: 120000, add: 2, del: 2, files: 1, ask: [ME] }),
  ],
  rev: [node({ n: 188, repo: 'web', by: ROBIN, title: 'OPS-12: Clean up old flags', branch: 'robin/ops-12-flags', base: 'production', made: 7000, upd: 600, add: 12, del: 340, files: 14, checks: { SUCCESS: 22 }, reviews: [[ME, 'APPROVED', '', 800]] })],
  merged: [node({ n: 95, repo: 'workflows', title: 'ABC-106: Retry the weather feed', branch: 'dev/abc-106-feed-retry', made: 6000, upd: 1700, merged: 1700, add: 40, del: 3, files: 2, checks: { SUCCESS: 4 }, reviews: [[KIM, 'APPROVED', '', 1800]] })],
};
const PATCH = "@@ -12,6 +12,9 @@ class PhotoRow\n     label()\n     {\n-        return this.camera;\n+        if (this.isPhone()) {\n+            return 'Phone';\n+        }\n+        return 'from ' + this.camera;\n     }\n }";

export function github(calls = []) {
  const json = (x, status = 200) => ({ ok: status < 400, status, statusText: '', text: async () => JSON.stringify(x) });
  return async (url, o) => {
    const path = url.replace('https://api.github.com/', '');
    if (path === 'graphql') {
      const { query, variables } = JSON.parse(o.body);
      if (query.includes('{ viewer')) return json({ data: { viewer: ME } });
      if (query.includes('assignableUsers')) return json({ data: { repository: { assignableUsers: { nodes: [ME, ROBIN, KIM, MAX] } } } });
      if (query.includes('search(')) {
        const q = variables.q, nodes = q.includes('is:merged') ? PRS.merged : q.includes('review-requested') ? PRS.ask : q.includes('reviewed-by') ? PRS.rev : PRS.mine;
        return json({ data: { search: { pageInfo: { hasNextPage: false }, nodes } } });
      }
      const n = Object.values(PRS).flat().find(x => x.number === variables.number);
      const state = Object.fromEntries((n.commits.nodes[0].commit.statusCheckRollup?.contexts.checkRunCountsByState || []).map(c => [c.state, c.count]));
      const checks = Object.entries(state).flatMap(([s, c]) => Array.from({ length: c }, (_, i) => ({ __typename: 'CheckRun', name: `${s.toLowerCase()} job ${i + 1}`, status: s === 'IN_PROGRESS' ? s : 'COMPLETED', conclusion: s, detailsUrl: 'https://github.com/x', checkSuite: { workflowRun: { databaseId: 900 + i, workflow: { name: 'Checks' } } } })));
      return json({ data: { repository: { pullRequest: { ...n, body: `### Summary\n\nChanges the **label** on each row, see [the ticket](https://linear.app/x).\n\n- [x] Tests added\n- [ ] Docs\n\n| Case | Label |\n| --- | --- |\n| Phone | Phone |\n\n\`\`\`js\nprint('hi');\n\`\`\``, bodyHTML: HTML.body, texts: { nodes: (n.reviews?.nodes || []).map(r => ({ bodyHTML: r.body && `<p dir="auto">${r.body}</p>` })) }, comments: { nodes: [{ createdAt: ago(350), body: '<details>', bodyHTML: HTML.linear, author: { login: 'linear-code' } }, { createdAt: ago(35), body: 'Can you also check the *empty* state?\n\n<img src=x onerror=alert(1)>', author: ROBIN }] }, allCommits: { nodes: [1, 2, 3].map(i => ({ commit: { oid: `${i}234567890`, messageHeadline: `Step ${i} of the change`, committedDate: ago(400 - i * 60) } })) }, checks: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: checks } } } }] } } } } });
    }
    if (/\/files/.test(path)) return json([{ filename: 'app/models/PhotoRow.js', additions: 5, deletions: 1, status: 'modified', patch: PATCH }, { filename: 'test/PhotoRowTest.js', additions: 40, deletions: 0, status: 'added', patch: `@@ -0,0 +1,220 @@\n${Array.from({ length: 220 }, (_, i) => `+    // line ${i + 1}`).join('\n')}` }, { filename: 'public/marker.png', additions: 0, deletions: 0, status: 'added' }]);
    calls.push({ method: o.method, path, body: o.body ? JSON.parse(o.body) : null });
    if (o.method === 'GET') return json({ allow_squash_merge: true });
    return json({ ok: true });
  };
}

const issue = (id, title, state, type, m, o = {}) => ({ id: `uuid-${id}`, identifier: id, title, url: `https://linear.app/acme/issue/${id}`, createdAt: ago(9000), updatedAt: ago(m), completedAt: null, branchName: '', state: { id: `s-${state}`, name: state, type }, team: { id: 't1', key: id.split('-')[0] }, assignee: { id: 'u1', name: 'Dev One', displayName: 'dev' }, labels: { nodes: [] }, comments: { nodes: [] }, ...o });
const say = (id, user, body, m, parent) => ({ id, body, createdAt: ago(m), url: `https://linear.app/x#${id}`, parent: parent ? { id: parent } : null, user, botActor: null });
const EVA = { id: 'u2', name: 'Eva Stone', displayName: 'eva' };
const DEV = { id: 'u1', name: 'Dev One', displayName: 'dev' }, ZOE = { id: 'u3', name: 'Zoe Hart', displayName: 'zoe' };
const ABOUT = `## Problem

The album list shows **2,140 albums** in one long list. People who keep several seasons scroll a lot, and the export has the same problem.

## What we want

- Group the albums by season, with the number of albums in each group
- Keep the search, also inside a group
- Remember which groups are open

![The list today](https://uploads.linear.app/org/file/list.png)

## Seasons

| Season | Albums |
| --- | --- |
| Spring | 812 |
| Summer | 640 |
| Winter | 388 |

## Done when

1. The list, the export and the API use the same groups
2. An album without a season is in "Other"
3. The page opens in less than two seconds

See [the project notes](https://example.com/notes) for the exact names.`;
const soon = n => { const x = new Date(); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
export const ISSUES = [
  issue('ABC-101', 'Show camera label on photo rows', 'In Review', 'started', 30), issue('ABC-102', 'Alert on failed uploads', 'In Progress', 'started', 90),
  issue('ABC-103', 'Season grouping for album lists', 'In Progress', 'started', 1500, { description: ABOUT, priority: 2, priorityLabel: 'High', dueDate: '2027-01-15', project: { name: 'Album tools' }, labels: { nodes: [{ name: 'Backend' }, { name: 'Albums' }] }, comments: { nodes: [
    say('c1', EVA, '@dev could you confirm this also covers **Winter**?', 200), say('h2', DEV, 'By the season field. The month is only used when the season is empty.', 7100, 'h1'), say('h1', EVA, 'Do we group by month or by the season field?', 7200),
    { ...say('h4', null, 'Pull request [web#103](https://github.com/x) was linked to this ticket.\n\nState: open. Checks: 20 passed.', 5000), botActor: { name: 'GitHub' } },
    say('h3', ZOE, 'The export uses other names for two seasons:\n\n- `mar-may` is **Spring**\n- `dec-feb` is **Winter**', 6000), say('h5', EVA, 'Thanks, that helps.', 7000, 'h1'), say('h6', DEV, 'I map both names now, so the list and the export agree.', 5900, 'h3')] } }),
  issue('ABC-104', 'Mark late backup rows', 'Todo', 'unstarted', 60, { priority: 1, priorityLabel: 'Urgent', dueDate: soon(-1) }), issue('ABC-105', 'Weekly export retries', 'In Progress', 'started', 20),
  issue('ABC-106', 'Retry the weather feed', 'In Progress', 'started', 1700), issue('ABC-107', 'Investigate slow album search', 'Todo', 'unstarted', 3000),
  issue('ABC-108', 'Thumbnail job times out', 'In Progress', 'started', 4, { comments: { nodes: [say('c2', EVA, 'Is there a date for this? The team asks every day.', 300), say('c3', DEV, 'Looking now.', 250, 'c2'), say('c4', EVA, 'Great, let me know when it is live please', 100, 'c2')] } }),
  issue('ABC-109', 'Faster album sync', 'In Review', 'started', 200, { dueDate: soon(2) }),
];
export function linear(calls = []) {
  return async (_url, o) => {
    const { query, variables } = JSON.parse(o.body);
    let data;
    if (o.headers.authorization === 'bad') return { ok: false, status: 401, statusText: 'Unauthorized', json: async () => ({ errors: [{ message: 'no' }] }) };
    if (query.includes('mutation')) { calls.push(variables); data = { ok: true }; } else if (query.includes('mine:')) data = { teams: { nodes: ['ABC', 'OPS', 'DOC'].map(key => ({ key })) }, mine: { nodes: ISSUES }, talk: { nodes: ISSUES.filter(i => i.comments.nodes.length) } };
    else if (query.includes('states')) data = { team: { states: { nodes: [['Todo', 'unstarted'], ['In Progress', 'started'], ['In Review', 'started'], ['Released', 'started'], ['Done', 'completed']].map(([name, type], position) => ({ id: `s-${name}`, name, type, position })) } } };
    else if (query.includes('viewer')) data = { viewer: { id: 'u1', name: 'Dev One', displayName: 'dev', organization: { urlKey: "acme" } } };
    else if (query.includes('issue(id: $id)')) data = { issue: { description: 'What to do.', ...ISSUES.find(i => i.identifier === variables.id) } };
    else { if (/DOC|ZZZ/.test(query)) return { ok: true, status: 200, json: async () => ({ errors: [{ message: 'Entity not found' }] }) }; data = {}; }
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
}

const u = (text, extra = {}) => ({ type: 'user', uuid: `u${Math.random()}`, message: { role: 'user', content: text }, parent_tool_use_id: null, ...extra });
const a = (...content) => ({ type: 'assistant', uuid: `a${Math.random()}`, message: { role: 'assistant', content: content.map(c => (typeof c === 'string' ? { type: 'text', text: c } : c)) }, parent_tool_use_id: null });
const use = (id, name, input) => ({ type: 'tool_use', id, name, input });
const got = id => ({ type: 'user', uuid: `r${id}`, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] }, parent_tool_use_id: null });

export const SESSIONS = {
  's-101': { cwd: '/x/web-abc101', gitBranch: 'dev/abc-101-camera-label', summary: 'ABC-101: camera label', min: 300, messages: [u('Add a label to each photo row that shows which camera took it.'), a('I will read the photo list first.', use('t1', 'Read', { file_path: '/x/app/models/PhotoRow.js' })), got('t1'), a(use('t2', 'Edit', { file_path: '/x/app/models/PhotoRow.js' })), got('t2'), a(use('t3', 'Bash', { command: 'npm test', description: 'Ran the photo row tests' })), got('t3'), a('Done. Photos from a phone now say **Phone**.\n\n1. Changed `PhotoRow.js`\n2. Added a test\n\n## 🧪 Verification\n- Photo row tests: 8 passed, 0 failed\n- Existing photo tests: 41 passed\n- Could not check the PDF print page\n\n👉 **Action required:** Should the spreadsheet export show the same label?')] },
  's-108': { cwd: '/x/web-abc108', gitBranch: 'dev/abc-108-thumbnail-timeout', summary: 'ABC-108: thumbnail job timeout', min: 0.5, messages: [u('Find out why the thumbnail job times out.'), a(use('p1', 'TaskCreate', { subject: 'Read the ticket and the logs' }), use('p2', 'TaskCreate', { subject: 'Find the slow query' }), use('p3', 'TaskCreate', { subject: 'Write a fix with a test' }), use('p4', 'TaskCreate', { subject: 'Show the result' })), a(use('p5', 'TaskUpdate', { taskId: '1', status: 'completed' }), use('p6', 'TaskUpdate', { taskId: '2', status: 'in_progress' })), a(use('t4', 'Grep', { pattern: 'thumbnail_job' }))] },
  's-104': { cwd: '/x/reports-abc104', gitBranch: 'dev/abc-104-late-rows', summary: 'Late rows', min: 90, messages: [u('ABC-104: mark late rows'), a('Which cut-off should I use?', use('q1', 'AskUserQuestion', { questions: [{ question: 'Which cut-off marks a row as late?', header: 'Cut-off', multiSelect: false, options: [{ label: '24 hours (Recommended)', description: 'Same as the dashboard.' }, { label: '48 hours', description: 'Fewer rows, but slower to notice.' }] }] }))] },
};
const wake = (text, who = 'human') => u(`<wake reason="mention">\n  <project id="chan_x"><thread ts="1"><message trigger="true" from="${who}" author="Dev One">${text}</message></thread></project>\n</wake>`);
export const THREAD = 'https://claude.ai/code/project/chan_01AbCdEfGhIjKlMnOpQrStUv?thread=cmsg_01AbCdEfGhIjKlMnOpQrStUvWxYz';
export const PROJECT = {
  'p-105': { cwd: '/x/Projects', gitBranch: 'dev/abc-999-other', customTitle: 'ABC-105: weekly export', min: 45, messages: [wake('The export fails on Mondays. Can you look &amp; fix it?'), a(use('w1', 'Read', { file_path: '/x/export.js' })), got('w1'), a(use('w2', 'mcp__hearthbot__post_message', { text: 'The export retries now. Shall I open the PR?' })), got('w2'), u('<coordinator-relay>\n<relay from="coordinator"><note>Please also check the Tuesday run.</note></relay>\n</coordinator-relay>'), a('Checked. Tuesday is fine.')] },
};
export const files = async () => [...Object.entries(SESSIONS).map(([sessionId, s]) => ({ sessionId, project: false, entry: s.entry || 'cli', cwd: s.cwd, lastModified: Date.now() - s.min * 6e4 })), ...Object.entries(PROJECT).map(([sessionId, s]) => ({ sessionId, project: true, link: THREAD, file: `/x/${sessionId}.jsonl`, cwd: s.cwd, gitBranch: s.gitBranch, customTitle: s.customTitle, summary: s.summary, firstPrompt: s.messages[0].message.content.replace(/<[^>]*>/g, '').trim(), lastModified: Date.now() - s.min * 6e4, createdAt: Date.now() - s.min * 6e4 - 36e5 }))];
const wait = ms => new Promise(r => setTimeout(r, ms));

// GitHub's own HTML of the made-up texts.
const HTML = {
  body: '<h3 dir="auto">Summary</h3>\n<p dir="auto">Changes the <strong>label</strong> on each row, see <a href="https://linear.app/x" rel="nofollow">the ticket</a>.</p>\n<ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" class="task-list-item-checkbox" disabled="" checked=""> Tests added</li><li class="task-list-item"><input type="checkbox" class="task-list-item-checkbox" disabled=""> Docs</li></ul>\n<table role="table"><thead><tr><th>Case</th><th align="right">Photos</th></tr></thead><tbody><tr><td>Phone</td><td align="right">12</td></tr></tbody></table>\n<div class="highlight highlight-source-js"><pre><span class="pl-k">print</span> <span class="pl-s">\'hi\'</span>;</pre></div>\n<p dir="auto"><a target="_blank" rel="noopener noreferrer" href="https://private-user-images.githubusercontent.com/1/2.png?jwt=x"><img src="https://private-user-images.githubusercontent.com/1/2.png?jwt=x" alt="After" width="420"></a></p><script>alert(1)</script>',
  linear: '<details><summary><a href="https://linear.app/acme/issue/ABC-101" rel="nofollow">ABC-101 Show the camera label</a></summary>\n<p dir="auto"></p><p dir="auto">Albums show one label for all photos.</p><details><summary>Where to look</summary><table role="table"><tbody><tr><td>Screen</td><td><code class="notranslate">&lt;details&gt;</code></td></tr></tbody></table></details><p></p></details>',
};

// More chats for the screens: several on one ticket, one that only mentions it, and runs nobody talks in.
export function more() {
  Object.assign(SESSIONS, {
    'm-1': { cwd: '/x/web-abc101', gitBranch: 'dev/abc-101-camera-label', summary: 'ABC-101: why two albums show no label', min: 1600, messages: [u('Two albums show no label. Why?'), a('Both albums still use the old photo type. The [help page of the team](https://example.com/help) has the list.')] },
    'm-2': { cwd: '/x/web', gitBranch: 'production', summary: 'Plan for the week', min: 200, messages: [u('What is open this week?'), a('ABC-101 and ABC-108 are open.')] },
    'm-3': { cwd: '/x/web', gitBranch: 'production', summary: 'Summarize this text', entry: 'sdk-cli', min: 30, messages: [u('Summarize this text.'), a('Done.')] },
    'm-4': { cwd: '/x/web', gitBranch: 'production', summary: 'Nightly check', entry: 'sdk-py', min: 400, messages: [u('Run the nightly check.'), a('All good.')] },
  });
  PROJECT['p-101'] = { cwd: '/x/Projects', gitBranch: 'HEAD', summary: 'Check the label after the deploy', min: 12, messages: [wake('what about abc-101, how do I check that the camera label works?'), a('The label shows on **all 12 test photos**. Nothing else changed.')] };
}

// When the made-up chats were active, in minutes before now: [from, to].
const TIMES_ = { 's-101': [[1800, 1700], [360, 300]], 's-108': [[70, 0]], 's-104': [[130, 90]], 'p-105': [[3100, 3060], [1560, 1500], [105, 45]], none: [[4400, 4380]] };
const SPANS = Object.fromEntries(Object.entries(TIMES_).map(([k, l]) => [k, l.map(x => x.map(m => Date.now() - m * 6e4))]));
const wordsOf = m => said(m.message.content).map(x => x.text).join(' ') || (m.type === 'assistant' ? m.message.content.filter(b => b.type === 'text').map(b => b.text).join(' ') : '');
export const activity = {
  update: async () => false,
  get: id => {
    const talk = ((SESSIONS[id] || PROJECT[id])?.messages || []).map(m => ({ you: m.type === 'user', text: plain(wordsOf(m)) })).filter(m => m.text);
    if (!SPANS[id] && !talk.length) return null;
    return { spans: SPANS[id] || [], model: id === 'none' ? 'claude-haiku-5-5-20260901' : 'claude-opus-5-6', first: [...new Set(talk.filter(m => m.you).slice(0, 3).flatMap(m => ticketsIn(m.text)))], prs: [], named: Object.fromEntries(talk.flatMap(m => ticketsIn(m.text).map(k => [k, [0, 1]]))), say: talk.at(-1) ? { you: talk.at(-1).you, text: cut(talk.at(-1).text, 160) } : null };
  },
  search: async words => Object.fromEntries([...Object.entries(SESSIONS), ...Object.entries(PROJECT)].flatMap(([id, s]) => { const m = s.messages.map(x => plain(wordsOf(x))).find(x => x.toLowerCase().includes(words.trim().toLowerCase())); return m ? [[id, cut(m, 150)]] : []; })),
};

// A stand-in for the Agent SDK. A message decides what the fake Claude does: "deploy", "ask", "two questions", "fail" or anything else.
export function sdk({ slow = 0, log = [], refuse = null } = {}) {
  const made = new Map();
  const load = id => SESSIONS[id]?.messages || PROJECT[id]?.messages || made.get(id) || [];
  return {
    log, made,
    listSessions: async () => [...Object.entries(SESSIONS).map(([sessionId, s]) => ({ sessionId, cwd: s.cwd, gitBranch: s.gitBranch, summary: s.summary, lastModified: Date.now() - s.min * 6e4, createdAt: Date.now() - s.min * 6e4 - 36e5 })), { sessionId: 'none', summary: 'A question about Node', lastModified: Date.now() - 4380 * 6e4, cwd: '/x' }],
    getSessionMessages: async id => load(id),
    createSdkMcpServer: o => o, tool: (name, about, shape, run) => ({ name, about, shape, run }),
    query({ prompt, options }) {
      log.push({ options });
      let closed = false;
      const id = options.resume || options.sessionId, keep = made.get(id) || [];
      made.set(id, keep);
      const gen = (async function* go() {
        const one = typeof prompt === 'string';
        for await (const m of one ? [u(prompt)] : prompt) {
          const text = m.message.content, out = x => { keep.push(x); return x; };
          log.push({ id, said: text });
          if (Array.isArray(text)) keep.push({ type: 'user', uuid: `u${keep.length}`, message: m.message, parent_tool_use_id: null });
          await wait(slow);
          if (closed) return;
          if (one) { yield { type: 'result', subtype: 'success', result: 'Yes, it covers Winter as well. I will add a test for it.' }; continue; }
          const tools = Object.fromEntries(Object.values(options.mcpServers || {}).flatMap(s => s.tools || []).map(t => [t.name, t]));
          const permit = async (tool, input) => { const n = `x${Math.random()}`; const h = await options.hooks.PreToolUse[0].hooks[0]({ tool_name: tool, tool_input: input }, n); const d = h.hookSpecificOutput?.permissionDecision; if (d === 'deny') return { behavior: 'deny', message: h.hookSpecificOutput.permissionDecisionReason }; if (d === 'allow') return { behavior: 'allow' }; return options.canUseTool(tool, input, { toolUseID: n, suggestions: [{ type: 'addRules' }] }); };
          let end = 'Done. I changed the file and the tests pass.';
          if (tools.overview) { const r = await tools.overview.run({}); const o = JSON.parse(r.content[0].text); if (/show/i.test(text)) await tools.show_on_screen.run({ screen: 'board' }); end = `You have ${o.tickets.length} tickets. **${o.questions.length}** wait for you, first **${o.questions[0]?.ticket || 'none'}**.`; } else if (/fail/i.test(text)) { yield { type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['rate_limit'] }; continue; } else if (/deploy|push/i.test(text)) {
            yield out(a('The fix is ready. I want to push it.'));
            const r = await permit('Bash', { command: 'git push -u origin dev/abc-107-album-search', description: 'Push the branch to GitHub' });
            end = r.behavior === 'allow' ? 'Pushed the branch.' : `Not pushed. ${r.message}`;
          } else if (/plan it/i.test(text)) {
            const r = await permit('ExitPlanMode', { plan: '## Plan\n1. Add the index\n2. Test it' });
            end = r.behavior === 'allow' ? `Going ahead in ${r.updatedPermissions[0].mode}.` : r.message;
            if (r.behavior === 'allow') yield { type: 'system', subtype: 'status', permissionMode: r.updatedPermissions[0].mode, uuid: `s${keep.length}` };
          } else if (/refuse it/i.test(text)) {
            yield out(a('I try it.', use(`r${keep.length}`, 'Bash', { command: 'touch b.txt' }))); yield { type: 'system', subtype: 'permission_denied', tool_name: 'Bash', tool_use_id: `r${keep.length - 1}`, decision_reason_type: 'classifier', decision_reason: 'Writes outside the task', message: 'no', uuid: `d${keep.length}` };
          } else if (/merge it/i.test(text)) { const r = await permit('Bash', { command: 'gh pr merge 101 --squash' }); end = r.message || 'merged'; } else if (/two questions/i.test(text)) {
            const r = await permit('AskUserQuestion', { questions: [{ question: 'Which albums?', header: 'Albums', multiSelect: true, options: [{ label: 'Summer', description: 'All summer albums' }, { label: 'Winter', description: 'All winter albums' }] }, { question: 'Which day?', header: 'Day', multiSelect: false, options: [{ label: 'Monday', description: '' }, { label: 'Friday', description: '' }] }] });
            end = `You chose ${JSON.stringify(r.updatedInput?.answers)}.`;
          } else if (/ask/i.test(text)) {
            const r = await permit('AskUserQuestion', { questions: [{ question: 'Which index should I add?', header: 'Index', multiSelect: false, options: [{ label: 'Album and date', description: 'Covers the slow query.' }, { label: 'Date only', description: 'Smaller, but slower.' }] }] });
            end = `I use ${Object.values(r.updatedInput?.answers || {}).join('')}.`;
          } else { yield out(a('I will read the code first.', use(`g${keep.length}`, 'Grep', { pattern: 'album_search' }))); await wait(slow); yield out(got(`g${keep.length - 1}`)); }
          await wait(slow);
          if (closed) return;
          yield out(a(end));
          yield { type: 'result', subtype: 'success', result: end };
        }
      })();
      return Object.assign(gen, { interrupt: async () => { log.push('interrupt'); }, setModel: async m => { log.push({ model: m }); }, applyFlagSettings: async f => { log.push(f); }, setPermissionMode: async mode => { log.push({ mode }); if (refuse === mode) throw new Error('Auto mode is not available for this model'); return { mode }; }, close: () => { closed = true; } });
    },
  };
}
