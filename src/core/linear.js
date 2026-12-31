import { plain, cut } from './text.js';

const ISSUE = `id identifier title url priority priorityLabel dueDate createdAt updatedAt completedAt branchName
  state { id name type } team { id key } assignee { id name displayName }
  labels { nodes { name } }`;
const COMMENT = 'id body createdAt editedAt url parent { id } user { id name displayName } botActor { name } externalUser { name }';
const COMMENTS = `comments(first: 60) { nodes { ${COMMENT} } }`;

export class Linear {
  constructor({ key, fetch: f = globalThis.fetch }) { this.key = key; this.fetch = f; this.me = null; this.states = {}; }

  async gql(query, variables) {
    if (!this.key) throw new Error('Linear is not connected yet.');
    const res = await this.fetch('https://api.linear.app/graphql', {
      method: 'POST', headers: { authorization: this.key, 'content-type': 'application/json' },
      body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(30000),
    });
    const out = await res.json().catch(() => ({}));
    if (res.status === 401 || out.errors?.[0]?.extensions?.code === 'AUTHENTICATION_ERROR') throw new Error('Linear did not accept the key. Make a new one and paste it in Connections.');
    if (out.errors) throw new Error(`Linear: ${out.errors[0].extensions?.userPresentableMessage || out.errors[0].message}`);
    if (!res.ok) throw new Error(`Linear: ${res.statusText} (${res.status})`);
    return out.data;
  }

  async who() {
    if (!this.me) this.me = (await this.gql('{ viewer { id name displayName organization { urlKey } } }')).viewer;
    return this.me;
  }

  async list() {
    const me = await this.who();
    const since = new Date(Date.now() - 14 * 864e5).toISOString();
    const mine = `{ assignee: { id: { eq: "${me.id}" } }, or: [ { state: { type: { in: ["started", "unstarted"] } } }, { completedAt: { gt: "${since}" } } ] }`;
    const talk = `{ comments: { some: { createdAt: { gt: "${since}" } } }, or: [ { assignee: { id: { eq: "${me.id}" } } }, { subscribers: { some: { id: { eq: "${me.id}" } } } }, { creator: { id: { eq: "${me.id}" } } } ] }`;
    const d = await this.gql(`{
      mine: issues(first: 60, filter: ${mine}) { nodes { ${ISSUE} } }
      talk: issues(first: 40, orderBy: updatedAt, filter: ${talk}) { nodes { ${ISSUE} ${COMMENTS} } }
      teams(first: 250) { nodes { key } } }`);
    const comments = d.talk.nodes.flatMap(i => openComments(i, me));
    return { tickets: d.mine.nodes.map(ticketRow), comments, teams: [...new Set([...d.teams.nodes.map(t => t.key), ...[...d.mine.nodes, ...d.talk.nodes].map(i => i.team.key)])] };
  }

  // The address of a ticket that was not read from Linear, or null while the workspace is not known.
  link(id) { const w = this.me?.organization?.urlKey; return w && id ? `https://linear.app/${w}/issue/${id}` : null; }

  async byId(ids) {
    if (!ids.length) return [];
    const parts = ids.map((id, i) => `i${i}: issue(id: "${id}") { ${ISSUE} }`);
    const out = [];
    // One unknown id fails the whole request, so read them one by one when that happens.
    try { out.push(...Object.values(await this.gql(`{ ${parts.join('\n')} }`))); } catch {
      for (const p of parts) { try { out.push(...Object.values(await this.gql(`{ ${p} }`))); } catch { /* not a Linear ticket */ } }
    }
    return out.filter(Boolean).map(ticketRow);
  }

  async issue(id) {
    const me = await this.who(), all = [];
    let first, after = null;
    do {
      const { issue } = await this.gql(`query($id: String!, $after: String) { issue(id: $id) { ${ISSUE} description project { name } comments(first: 100, after: $after) { nodes { ${COMMENT} } pageInfo { hasNextPage endCursor } } } }`, { id, after });
      first ||= issue;
      all.push(...issue.comments.nodes);
      after = issue.comments.pageInfo?.hasNextPage ? issue.comments.pageInfo.endCursor : null;
    } while (after);
    return {
      ...ticketRow(first), description: first.description || '', project: first.project?.name || '', labels: first.labels.nodes.map(l => l.name),
      assignee: !first.assignee ? '' : first.assignee.id === me.id ? 'You' : first.assignee.name || first.assignee.displayName,
      comments: all.sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1)).map(c => ({ id: c.id, parent: c.parent?.id || null, who: c.user?.name || c.user?.displayName || c.externalUser?.name || c.botActor?.name || 'Linear', you: c.user?.id === me.id, bot: !c.user && !c.externalUser, at: c.createdAt, edited: !!c.editedAt, text: c.body })),
    };
  }

  // A picture from a ticket. Only Linear's own file server gets the key.
  async file(url) {
    const u = URL.parse(url || '');
    if (!this.key || u?.origin !== 'https://uploads.linear.app' || u.username || u.password) throw new Error('This is not a file of Linear.');
    const res = await this.fetch(u.href, { headers: { authorization: this.key }, signal: AbortSignal.timeout(30000) }), type = res.headers.get('content-type') || '';
    if (!res.ok || !/^image\/(png|jpe?g|gif|webp|avif)\b/.test(type)) throw new Error('This picture could not be read.');
    return { type, data: await res.arrayBuffer() };
  }

  async statuses(teamId) {
    if (!this.states[teamId]) {
      const d = await this.gql('query($id: String!) { team(id: $id) { states { nodes { id name type position } } } }', { id: teamId });
      this.states[teamId] = d.team.states.nodes.sort((a, b) => a.position - b.position);
    }
    return this.states[teamId];
  }

  // Writes. The hub asks the person to confirm before each of these.
  setStatus(issueId, stateId) { return this.gql('mutation($id: String!, $s: String!) { issueUpdate(id: $id, input: { stateId: $s }) { success } }', { id: issueId, s: stateId }); }
  reply(issueId, body, parentId) { return this.gql('mutation($i: CommentCreateInput!) { commentCreate(input: $i) { success } }', { i: { issueId, body, parentId: parentId || undefined } }); }
}

export const ticketRow = i => ({
  id: i.identifier, uuid: i.id, title: i.title, url: i.url, status: i.state.name, statusType: i.state.type, statusId: i.state.id,
  team: i.team.id, teamKey: i.team.key, mine: !!i.assignee, branch: i.branchName, completed: i.completedAt, updated: i.updatedAt,
  priority: i.priority ? i.priorityLabel : '', due: i.dueDate || '',
});

const THANKS = /^(thanks?|thank you|thx|great|perfect|awesome|nice|ok(ay)?|got it|sounds good|lgtm|\W+)[\s\S]{0,40}$/i;

// Comments where someone else spoke last and the words ask me for something.
export function openComments(issue, me) {
  const threads = new Map();
  for (const c of [...issue.comments.nodes].sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))) {
    const root = c.parent?.id || c.id;
    if (!threads.has(root)) threads.set(root, []);
    threads.get(root).push(c);
  }
  const mineLater = at => issue.comments.nodes.some(c => c.user?.id === me.id && c.createdAt > at);
  const out = [];
  for (const [root, list] of threads) {
    const last = list[list.length - 1];
    if (!last.user || last.botActor || last.user.id === me.id) continue;
    if (mineLater(last.createdAt)) continue;
    const text = plain(last.body);
    if (!text) continue;
    const names = [me.displayName, me.name].filter(Boolean).map(n => n.toLowerCase());
    const low = last.body.toLowerCase();
    const mentioned = names.some(n => low.includes(`@${n}`) || low.includes(`/profiles/${n}`));
    const others = /@[a-z][\w.-]+|\/profiles\//i.test(last.body) && !mentioned;
    if (others) continue;
    const inThread = list.some(c => c.user?.id === me.id);
    const assigned = issue.assignee?.id === me.id;
    const asks = /\?|\b(please|can you|could you|let me know|need you|would you|should we)\b/i.test(text);
    if (THANKS.test(text) && !asks) continue;
    if (!(mentioned || (asks && (assigned || inThread)))) continue;
    out.push({
      id: root, last: last.id, ticket: issue.identifier, issueId: issue.id, ticketTitle: issue.title, status: issue.state.name, statusType: issue.state.type,
      author: last.user.name || last.user.displayName, at: last.createdAt, body: last.body.trim(), url: last.url, updated: issue.updatedAt, priority: issue.priority ? issue.priorityLabel : '', due: issue.dueDate || '',
      short: cut(text, 90),
    });
  }
  return out;
}
