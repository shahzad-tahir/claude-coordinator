import { run } from './shell.js';
import { mergeBlock } from './merge.js';
import { dropTicket, ticketIn } from './text.js';

const WHO = '__typename login ... on User { name }';
const ROW = `
  id number title url isDraft state createdAt updatedAt mergedAt closedAt additions deletions changedFiles
  headRefName headRefOid baseRefName mergeable reviewDecision
  author { ${WHO} }
  repository { name nameWithOwner }
  labels(first: 12) { nodes { name } }
  reviewRequests(first: 12) { nodes { requestedReviewer { __typename ... on User { login name } ... on Team { teamName: name } ... on Bot { login } } } }
  reviews(last: 40) { nodes { state submittedAt body author { ${WHO} } } }
  commits(last: 1) { totalCount nodes { commit { committedDate statusCheckRollup { state contexts(first: 1) {
    checkRunCountsByState { state count } statusContextCountsByState { state count } } } } } }`;

const DETAIL = `query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { pullRequest(number: $number) {
  ${ROW} body bodyHTML
  texts: reviews(last: 40) { nodes { bodyHTML } }
  comments(last: 40) { nodes { createdAt body bodyHTML author { ${WHO} } } }
  allCommits: commits(last: 30) { nodes { commit { oid messageHeadline committedDate } } }
  checks: commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { nodes { __typename
    ... on CheckRun { name status conclusion detailsUrl startedAt checkSuite { workflowRun { databaseId workflow { name } } } }
    ... on StatusContext { context state targetUrl } } } } } } }
} } }`;

const GROUP = {
  SUCCESS: 'ok', NEUTRAL: 'skip', SKIPPED: 'skip', STALE: 'skip',
  FAILURE: 'bad', ERROR: 'bad', TIMED_OUT: 'bad', CANCELLED: 'bad', STARTUP_FAILURE: 'bad', ACTION_REQUIRED: 'bad',
  IN_PROGRESS: 'run', QUEUED: 'run', PENDING: 'run', WAITING: 'run', REQUESTED: 'run', EXPECTED: 'run',
};

export class GitHub {
  constructor({ org, bot, fetch: f = globalThis.fetch, token }) {
    this.org = org; this.bot = bot; this.fetch = f; this.token = token || null; this.me = null;
  }

  isBot(login) { return !!this.bot && (login || '').replace('[bot]', '').toLowerCase() === this.bot.replace('[bot]', '').toLowerCase(); }

  async auth() {
    if (!this.token) {
      try { this.token = (await run('gh', ['auth', 'token'])).trim(); } catch (e) {
        throw new Error(e.code === 'ENOENT' ? 'The GitHub command line tool (gh) is not installed.' : 'GitHub is not signed in on this Mac. Run "gh auth login" in Terminal.');
      }
    }
    return this.token;
  }

  async http(method, path, body, accept) {
    const res = await this.fetch(path.startsWith('http') ? path : `https://api.github.com/${path}`, {
      method,
      headers: { authorization: `Bearer ${await this.auth()}`, accept: accept || 'application/vnd.github+json', 'user-agent': 'claude-coordinator', 'x-github-api-version': '2022-11-28' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(45000),
    });
    const text = await res.text();
    if (res.status === 401) this.token = null;
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* a diff or an empty answer */ }
    if (!res.ok) throw new Error(`GitHub: ${json?.message || res.statusText} (${res.status})`);
    return json ?? text;
  }

  async gql(query, variables) {
    const out = await this.http('POST', 'graphql', { query, variables });
    if (out.errors && !out.data) throw new Error(`GitHub: ${out.errors[0].message}`);
    return out.data;
  }

  async who() {
    if (!this.me) {
      const d = await this.gql('{ viewer { login name } }');
      this.me = { login: d.viewer.login, name: d.viewer.name || d.viewer.login };
    }
    return this.me;
  }

  async search(q, max = 60) {
    const out = [];
    let after = null;
    do {
      const d = await this.gql(`query($q: String!, $after: String) { search(type: ISSUE, query: $q, first: 20, after: $after) { pageInfo { hasNextPage endCursor } nodes { ... on PullRequest { ${ROW} } } } }`, { q, after });
      out.push(...d.search.nodes.filter(n => n && n.number));
      after = d.search.pageInfo.hasNextPage ? d.search.pageInfo.endCursor : null;
    } while (after && out.length < max);
    return out;
  }

  // Everything the board needs: open PRs of mine, PRs that ask for me, PRs I reviewed, and what merged lately.
  async list() {
    const me = await this.who();
    const base = `is:pr archived:false org:${this.org}`;
    const since = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
    const [mine, asks, reviewed, merged] = await Promise.all([
      this.search(`${base} is:open author:${me.login} sort:updated-desc`),
      this.search(`${base} is:open review-requested:${me.login} sort:updated-desc`),
      this.search(`${base} is:open reviewed-by:${me.login} -author:${me.login} sort:updated-desc`),
      this.search(`${base} is:merged author:${me.login} merged:>=${since} sort:updated-desc`),
    ]);
    const seen = new Map();
    for (const [rel, rows] of [['mine', mine], ['ask', asks], ['rev', reviewed], ['merged', merged]]) {
      for (const n of rows) {
        const pr = this.row(n, rel);
        if (!seen.has(pr.key)) seen.set(pr.key, pr);
      }
    }
    return [...seen.values()];
  }

  name(a) { return !a ? 'Someone' : a.login === this.me?.login ? 'You' : a.name || a.login; }

  row(n, rel) {
    const roll = n.commits?.nodes?.[0]?.commit?.statusCheckRollup;
    const count = { ok: 0, run: 0, bad: 0, skip: 0 };
    for (const c of [...(roll?.contexts?.checkRunCountsByState || []), ...(roll?.contexts?.statusContextCountsByState || [])]) count[GROUP[c.state] || 'skip'] += c.count;

    const asked = (n.reviewRequests?.nodes || []).map(x => x.requestedReviewer).filter(Boolean);
    const people = new Map();
    let bot = null;
    for (const r of n.reviews?.nodes || []) {
      const login = r.author?.login || '';
      if (this.isBot(login)) {
        if (r.state === 'DISMISSED') continue;
        bot = { score: Number((r.body.match(/confidence\s+(\d+)/i) || [])[1]) || null, passed: r.state === 'APPROVED' || /sign-off/i.test(r.body), at: r.submittedAt };
      } else if (login !== n.author?.login && r.author?.__typename !== 'Bot') { // another bot is no person either
        const before = people.get(login);
        if (!(r.state === 'COMMENTED' && before && before.state !== 'DISMISSED')) people.set(login, { login, name: this.name(r.author), state: r.state, at: r.submittedAt });
      }
    }
    for (const a of asked) {
      if (this.isBot(a.login)) continue;
      const login = a.login || a.teamName;
      people.set(login, { login, name: a.teamName || this.name(a), state: 'ASKED' });
    }
    return {
      key: `${n.repository.name}#${n.number}`, id: n.id, repo: n.repository.name, full: n.repository.nameWithOwner, number: n.number,
      url: n.url, title: dropTicket(n.title), rawTitle: n.title, ticket: ticketIn([n.title, n.headRefName]),
      by: this.name(n.author), byLogin: n.author?.login, rel, draft: n.isDraft, state: n.state,
      branch: n.headRefName, sha: n.headRefOid, base: n.baseRefName, created: n.createdAt, updated: n.updatedAt, merged: n.mergedAt,
      add: n.additions, del: n.deletions, files: n.changedFiles, commits: n.commits?.totalCount || 0,
      labels: (n.labels?.nodes || []).map(l => l.name),
      merge: n.mergeable === 'CONFLICTING' ? 'conflict' : n.mergeable === 'MERGEABLE' ? 'ok' : 'unknown',
      decision: n.reviewDecision, checks: count, hasChecks: count.ok + count.run + count.bad > 0,
      bot, botAsked: asked.some(a => this.isBot(a.login)), people: [...people.values()],
      approved: [...people.values()].filter(p => p.state === 'APPROVED').map(p => p.name),
      waiting: [...people.values()].filter(p => p.state === 'ASKED').map(p => p.name),
      changes: [...people.values()].filter(p => p.state === 'CHANGES_REQUESTED').map(p => p.name),
    };
  }

  async detail(full, number, rel) {
    await this.who();
    const [owner, name] = full.split('/');
    const [d, files] = await Promise.all([
      this.gql(DETAIL, { owner, name, number }),
      this.http('GET', `repos/${full}/pulls/${number}/files?per_page=100`),
    ]);
    const n = d.repository.pullRequest;
    const row = this.row(n, rel);
    const talk = [];
    for (const [i, r] of n.reviews.nodes.entries()) {
      const isBot = this.isBot(r.author?.login);
      if (isBot && r.state === 'DISMISSED') continue;
      const score = (r.body.match(/confidence\s+(\d+)/i) || [])[1];
      const text = isBot ? `${r.state === 'APPROVED' || /sign-off/i.test(r.body) ? 'Signed off' : 'Wants a human review'}${score ? `, ${score} of 100` : ''}.`
        : r.body || { APPROVED: 'Approved these changes.', CHANGES_REQUESTED: 'Asked for changes.', DISMISSED: 'This review was dismissed.' }[r.state] || 'Left comments on the code.';
      talk.push({ who: this.name(r.author), at: r.submittedAt, kind: isBot ? 'bot' : { APPROVED: 'ok', CHANGES_REQUESTED: 'bad' }[r.state] || 'msg', text, html: r.body ? n.texts?.nodes[i]?.bodyHTML || '' : '' });
    }
    for (const c of n.comments.nodes) talk.push({ who: this.name(c.author), at: c.createdAt, kind: /bot/i.test(c.author?.login || '') ? 'bot' : 'msg', text: c.body.replace(/<!--[\s\S]*?-->/g, '').trim(), html: c.bodyHTML || '' });
    talk.sort((a, b) => (a.at < b.at ? -1 : 1));

    const latest = new Map();
    for (const c of n.checks.nodes[0]?.commit?.statusCheckRollup?.contexts?.nodes || []) {
      const run = c.__typename === 'CheckRun';
      const flow = run ? c.checkSuite?.workflowRun : null;
      const label = run ? [flow?.workflow?.name, c.name].filter(Boolean).join(' / ') : c.context;
      const state = GROUP[run ? (c.status === 'COMPLETED' ? c.conclusion : c.status) : c.state] || 'skip';
      latest.set(label, { name: label, state, url: run ? c.detailsUrl : c.targetUrl, run: flow?.databaseId || null });
    }
    const order = { bad: 0, run: 1, ok: 2, skip: 3 };
    return {
      ...row, body: (n.body || '').replace(/<!--[\s\S]*?-->/g, '').trim(), html: n.bodyHTML || '', talk,
      commitList: n.allCommits.nodes.map(c => ({ sha: c.commit.oid.slice(0, 7), title: c.commit.messageHeadline, at: c.commit.committedDate })).reverse(),
      checkList: [...latest.values()].sort((a, b) => order[a.state] - order[b.state] || a.name.localeCompare(b.name)),
      fileList: files.map(f => ({ name: f.filename, add: f.additions, del: f.deletions, isNew: f.status === 'added', patch: f.patch || '' })),
    };
  }

  // A picture of a comment. Its address is already signed, so the token is not sent along.
  async file(url) {
    let u; try { u = new URL(url); } catch { u = null; }
    if (!u || u.protocol !== 'https:' || u.username || u.port || !(/(^|\.)githubusercontent\.com$/.test(u.hostname) || (u.hostname === 'github.com' && u.pathname.startsWith('/user-attachments/assets/')))) throw new Error('This is not a picture of GitHub.');
    const res = await this.fetch(u.href, { signal: AbortSignal.timeout(30000) }), type = res.headers.get('content-type') || '';
    if (!res.ok || !/^image\/(png|jpe?g|gif|webp|avif|svg\+xml)\b/.test(type)) throw new Error('The picture could not be read.');
    return { type, data: await res.arrayBuffer() };
  }

  async reviewers(full) {
    const [owner, name] = full.split('/');
    const d = await this.gql('query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { assignableUsers(first: 100) { nodes { login name } } } }', { owner, name });
    return d.repository.assignableUsers.nodes.filter(u => u.login !== this.me.login).map(u => ({ login: u.login, name: u.name || u.login }));
  }

  // Writes. The hub asks the person to confirm before each of these.
  askReview(full, number, logins) { return this.http('POST', `repos/${full}/pulls/${number}/requested_reviewers`, { reviewers: logins }); }
  async leaveReview(full, number) { return this.http('DELETE', `repos/${full}/pulls/${number}/requested_reviewers`, { reviewers: [(await this.who()).login] }); }
  review(full, number, event, body, sha) { return this.http('POST', `repos/${full}/pulls/${number}/reviews`, { event, body: body || undefined, commit_id: sha }); }
  comment(full, number, body) { return this.http('POST', `repos/${full}/issues/${number}/comments`, { body }); }
  async rerun(full, runs) {
    for (const id of new Set(runs)) await this.http('POST', `repos/${full}/actions/runs/${id}/rerun-failed-jobs`);
  }

  // Reads the PR again and refuses unless a person approved it, the checks passed and nothing conflicts.
  async merge(full, number, sha) {
    const pr = await this.detail(full, number, 'mine');
    const why = mergeBlock(pr);
    if (why) throw new Error(why);
    if (sha && pr.sha !== sha) throw new Error('New commits arrived since you looked. Read the PR again first.');
    const repo = await this.http('GET', `repos/${full}`);
    const how = repo.allow_squash_merge ? 'squash' : repo.allow_merge_commit ? 'merge' : 'rebase';
    return this.http('PUT', `repos/${full}/pulls/${number}/merge`, { merge_method: how, sha: pr.sha });
  }
}
