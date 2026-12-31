import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Chats } from '../src/core/chats.js';
import { Activity } from '../src/core/activity.js';
import { chatFiles } from '../src/core/project-chats.js';
import { Store } from '../src/core/store.js';
import { ticketsIn, cutMarkdown } from '../src/core/text.js';
import { chatGroups, ticketChats } from '../src/renderer/view/chats.js';

const DAY = 864e5, TEAMS = new Set(['ABC']);
const wake = t => `<wake reason="mention">\n<project id="chan_x"><thread ts="1"><message trigger="true" from="human" mention="true">${t}</message></thread></project>\n</wake>`;
// Real files in the form Claude Code writes them, one of each kind.
function world() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chats-')), data = fs.mkdtempSync(path.join(os.tmpdir(), 'chats-data-')), list = [];
  const put = (id, lines, { cwd = '/x/Projects', days = 0, listed = true, project, entry = 'cli', branch = 'main', title } = {}) => {
    const dir = path.join(root, cwd.replace(/[^\w]/g, '-')), file = path.join(dir, `${id}.jsonl`), at = Date.now() - days * DAY; fs.mkdirSync(dir, { recursive: true });
    const rows = lines.map(([who, text, x], i) => ({ type: who === 'you' ? 'user' : 'assistant', uuid: `${id}${i}`, timestamp: new Date(at - (lines.length - i) * 6e4).toISOString(), cwd, gitBranch: branch, entrypoint: entry, ...(project ? { projectsSession: true } : {}), message: { role: who === 'you' ? 'user' : 'assistant', content: who === 'you' ? text : [{ type: 'text', text }] }, ...x }));
    fs.writeFileSync(file, `${rows.map(r => JSON.stringify(r)).join('\n')}\n`); fs.utimesSync(file, new Date(at), new Date(at));
    if (listed) list.push({ sessionId: id, cwd, gitBranch: branch, customTitle: title, summary: title || lines[0][1].slice(0, 80), firstPrompt: lines[0][1], lastModified: at });
    return file;
  };
  const make = () => new Chats({ store: new Store(data), evidence: {}, sdk: { listSessions: async () => list, getSessionMessages: async () => [] }, files: o => chatFiles({ ...o, root }), activity: new Activity(data, root), attachments: { clean() {} } });
  const scan = async (c, prs) => { const read = new Promise(r => { c.once('change', r); setTimeout(r, 1500); }); await c.scan(TEAMS, prs); await read; return c; };
  return { put, make, scan, data, list, root };
}

test('a project chat that Claude Code also lists keeps its ticket, its tag and a real title', async () => {
  const w = world();
  w.put('p1', [['you', wake('what about abc-124, how do I verify it?')], ['claude', 'I checked it.']], { project: true, entry: 'claude-desktop', title: 'Verify camera label after deploy' });
  w.put('p2', [['you', wake('Change the colour of the main button')], ['claude', 'Done.']], { project: true, entry: 'claude-desktop', title: 'Local session (from a project)' });
  w.put('p3', [['you', wake('work on ABC-900')]], { project: true, listed: false });
  const c = await w.scan(w.make()), rows = Object.fromEntries(c.rows().map(r => [r.id, r]));
  assert.deepEqual([rows.p1.ticket, rows.p1.project, rows.p1.title, rows.p1.say], ['ABC-124', true, 'Verify camera label after deploy', { you: false, text: 'I checked it.' }]);
  assert.deepEqual([rows.p2.ticket, rows.p2.project, rows.p2.title], [null, true, 'Change the colour of the main button']);
  assert.deepEqual([rows.p3.ticket, rows.p3.project], ['ABC-900', true]);
});
test('all chats of a ticket are kept apart from the ones that only mention it', async () => {
  const w = world(), pr = 'https://github.com/acme/web/pull/77';
  w.put('title', [['you', 'Please look']], { title: 'ABC-5: look' });
  w.put('folder', [['you', 'Go on']], { cwd: '/x/web-abc5', days: 20 });
  w.put('words', [['you', 'Hello'], ['claude', 'Hi'], ['you', 'It is about ABC-5']], { branch: 'dev/abc-9-other' });
  w.put('pull', [['you', `Read ${pr} for me`]]);
  w.put('two', [['you', 'ABC-6: compare it with ABC-5']]);
  w.put('report', [['you', 'My week: ABC-1, ABC-2, ABC-3, ABC-4, ABC-5']], { title: 'Weekly report' });
  w.put('late', [['you', 'a'], ['you', 'b'], ['you', 'c'], ['you', 'and ABC-5?']], { title: 'Something else' });
  w.put('claude', [['you', 'Hi'], ['claude', 'This is like ABC-5.']]);
  w.put('pasted', [['you', 'What format is this?'], ['you', `I prefer this one:\n\n✅ The small one goes first.\n1. Merge [web#77, ABC-5](${pr})`]], { title: 'Reply format' });
  w.put('orca', [['you', 'You are in your first run']], { cwd: '/Users/x/.orca/bots/ticket-helper', title: 'Home' });
  w.put('sum', [['you', 'This session is being continued from a previous conversation. ABC-5 was done.', { isCompactSummary: true }]], { title: 'Long chat' });
  const c = await w.scan(w.make(), new Map([['web#77', 'ABC-5']])), rows = c.rows(), ids = f => rows.filter(f).map(r => r.id).sort();
  assert.deepEqual(ids(r => r.tickets.includes('ABC-5')), ['folder', 'pull', 'title', 'two', 'words']);
  assert.deepEqual(ids(r => r.mentions.includes('ABC-5')), ['claude', 'late', 'pasted', 'report']);
  assert.equal(rows.find(r => r.id === 'orca').title, 'Ticket helper (Orca home)');
  assert.equal(rows.find(r => r.id === 'two').ticket, 'ABC-6');
  // The ticket page: newest first, the open one marked, mentions folded.
  const app = { s: { co: true, chatT: 'pull', unfold: {} }, setState() {}, d: { questions: [], threads: [{ ticket: 'ABC-5', title: 'In the cloud', url: 'https://claude.ai/code/session_123456', at: Date.now() }], allChats: rows } };
  const x = ticketChats(app, 'ABC-5');
  assert.equal(x.n, 6); assert.equal(x.rows.filter(r => r.on === 'true').length, 1); assert.equal(x.rows.at(-1).word, 'In the cloud'); assert.equal(x.rows.find(r => r.title.startsWith('Compare')).other, 'On ABC-6'); assert.equal(x.rows.at(-2).title, 'Go on');
  assert.deepEqual([x.also.n, x.also.rows], [4, null]);
  assert.equal(ticketChats({ ...app, s: { unfold: { 'also:ABC-5': true } } }, 'ABC-5').also.rows.length, 4);
});
test('hides only runs that nobody talks in, and says why', async () => {
  const w = world(), tmp = path.join(os.tmpdir(), 'coordinator-real-x', 'work');
  w.put('terminal', [['you', 'Hi']]); w.put('ide', [['you', 'Hi']], { entry: 'claude-vscode' }); w.put('desktop', [['you', 'Hi']], { entry: 'claude-desktop', cwd: '/private/tmp/some/scratchpad' }); w.put('orca', [['you', 'Hi']], { entry: 'orca' }); w.put('unknown', [['you', 'Hi']], { entry: undefined });
  w.put('script', [['you', 'Summarize']], { entry: 'sdk-cli' }); w.put('program', [['you', 'Summarize']], { entry: 'sdk-ts' });
  w.put('sub', [['you', 'Search it', { isSidechain: true, agentId: 'a1' }]]); w.put('test', [['you', 'Say ONE']], { entry: 'sdk-ts', cwd: tmp });
  w.put('mine', [['you', 'Fix it']], { entry: 'sdk-ts' }); w.put('taken', [['you', 'Start'], ['you', 'Now I write here', { entrypoint: 'cli' }]], { entry: 'sdk-cli' }); w.put('project', [['you', wake('Hi')]], { entry: 'sdk-ts', project: true });
  const s = new Store(w.data); s.merge('chats', 'mine', { own: true, ticket: 'ABC-3' });
  const c = await w.scan(w.make());
  assert.deepEqual(c.rows().map(r => r.id).sort(), ['desktop', 'ide', 'mine', 'orca', 'project', 'taken', 'terminal', 'unknown']);
  const hidden = c.rows(c.hidden); assert.deepEqual(Object.fromEntries(hidden.map(r => [r.id, r.why])), { script: 'Started by a program', program: 'Started by a program', sub: 'Helper of another chat', test: 'Test of this app' });
  assert.ok(!c.list().some(r => hidden.some(h => h.id === r.id)));
  const g = chatGroups([...c.rows(), ...hidden], { by: 'source' }).groups.map(x => x.name); assert.ok(g.includes('Test of this app') && g.includes('App'));
});
test('a chat that was used in the app stays in the list however old it is', async () => {
  const w = world();
  w.put('used', [['you', 'Old work']], { days: 200, entry: 'sdk-ts' }); w.put('old', [['you', 'Old question']], { days: 200 });
  new Store(w.data).merge('chats', 'used', { ticket: 'ABC-8' });
  const c = await w.scan(w.make()); assert.deepEqual(c.rows().map(r => [r.id, r.ticket]), [['used', 'ABC-8']]);
  assert.deepEqual(c.list().map(r => r.id), ['used']);
});
test('a person moves a chat to another ticket, and that stays', async () => {
  const w = world(); w.put('a', [['you', 'ABC-5: look']]); w.put('b', [['you', 'Hello there']]);
  const c = await w.scan(w.make());
  c.place('a', 'ABC-7'); assert.deepEqual([c.rows().find(r => r.id === 'a').tickets, c.rows().find(r => r.id === 'a').mentions], [['ABC-7'], ['ABC-5']]);
  c.place('b', 'ABC-7'); assert.deepEqual(c.list().filter(r => r.ticket === 'ABC-7').map(r => r.id).sort(), ['a', 'b']);
  const again = await w.scan(w.make()); assert.equal(again.rows().find(r => r.id === 'a').ticket, 'ABC-7');
  again.place('a', null); assert.equal(again.rows().find(r => r.id === 'a').ticket, null); assert.equal((await w.scan(w.make())).rows().find(r => r.id === 'a').ticket, null);
  assert.throws(() => c.place('nope', 'ABC-1'), /does not know/);
});
test('finds chats by the words in their messages, not by what tools printed', async () => {
  const w = world(), f = w.put('a', [['you', 'Hello'], ['claude', 'The **camera label** for the Oak Lake album is `1`.'], ['you', [{ type: 'tool_result', tool_use_id: 't', content: 'secret pineapple' }]]]);
  w.put('b', [['you', 'The colour is off, is the camera label wrong?']]); w.put('c', [['you', 'Nothing']]);
  const c = await w.scan(w.make());
  assert.deepEqual(Object.keys(await c.search('CAMERA  label')).sort(), ['a', 'b']); assert.match((await c.search('camera label')).a, /The camera label for the Oak Lake album is 1\./);
  assert.deepEqual([await c.search('pineapple'), await c.search('ab')], [{}, {}]);
  fs.appendFileSync(f, `${JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), message: { content: 'One more mango' } })}\n`); await c.activity.update(['a']); assert.deepEqual(Object.keys(await c.search('mango')), ['a']);
  assert.deepEqual(chatGroups(c.rows(), { words: 'mango', hits: await c.search('mango') }).groups.flatMap(g => g.rows.map(r => r.id)), ['a']);
  fs.rmSync(f); await c.activity.update(['b']); assert.deepEqual([await c.search('mango'), fs.existsSync(path.join(w.data, 'chat-words', 'a'))], [{}, false]);
  assert.equal(fs.statSync(path.join(w.data, 'chat-words', 'b')).mode & 0o77, 0);
});
test('reads ticket names, and shortens Markdown without cutting a link', () => {
  assert.deepEqual(ticketsIn('abc-12, ABC_13 and UTF-8, ABC 14, v1ABC-15 ABC-12'), ['ABC-12', 'ABC-13']);
  const t = 'Ask the [help page of the team](https://example.com/help) or **the whole team** now.';
  assert.equal(cutMarkdown(t, 500), t);
  assert.equal(cutMarkdown(t, 30), 'Ask the [help page of the team](https://example.com/help) ...');
  assert.equal(cutMarkdown(t, 20), 'Ask the ...'); assert.equal(cutMarkdown(t, 40), 'Ask the [help page of the team](https://example.com/help) or ...');
  assert.equal(cutMarkdown('a\n\n```js\none two three\n```\nend', 9), 'a\n\n```js\none\n```\n...');
});
