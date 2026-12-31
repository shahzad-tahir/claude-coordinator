import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Hub } from '../src/core/hub.js';
import { Store } from '../src/core/store.js';
import { GitHub } from '../src/core/github.js';
import { Linear } from '../src/core/linear.js';
import { Alerts, alertsIn } from '../src/main/alerts.js';
import { loginPath } from '../src/core/shell.js';
import { remoteName } from '../src/core/folders.js';
import { chatFiles, earlier } from '../src/core/project-chats.js';
import { said } from '../src/core/transcript.js';
import * as fake from './fake.mjs';

await loginPath(); // asks the login shell once, which can take longer than the waits below

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'coordinator-test-'));
const until = async (f, ms = 3000) => { const end = Date.now() + ms; for (;;) { const x = await f(); if (x) return x; if (Date.now() > end) throw new Error(`Timed out: ${f}`); await new Promise(r => setTimeout(r, 10)); } };
async function make(at = dir()) {
  const calls = [], sdk = fake.sdk(), keys = { linear: 'k' }, store = new Store(at);
  store.set('claudeProject', 'https://claude.ai/code/project/chan_01AbCdEfGhIjKlMnOpQrStUv');
  const hub = new Hub({ store, sdk, files: fake.files, activity: fake.activity, secrets: { get: k => keys[k], set: (k, v) => { keys[k] = v; } }, github: new GitHub({ org: 'acme', bot: 'review-bot', token: 'x', fetch: fake.github(calls) }), linear: new Linear({ key: 'k', fetch: fake.linear(calls) }) });
  const real = hub.refresh.bind(hub);
  hub.refresh = async w => (w === 'folders' ? undefined : real(w));
  hub.raw.folders = [{ path: '/x/web-abc101', repo: 'web', full: 'acme/web', branch: 'dev/abc-101-camera-label', ticket: 'ABC-101', main: false }, { path: '/x/web-abc107', repo: 'web', full: 'acme/web', branch: 'dev/abc-107-x', ticket: 'ABC-107', main: false }];
  for (const w of ['github', 'chats', 'linear']) await hub.refresh(w);
  return { hub, store, calls, sdk, at, snap: () => hub.snapshot() };
}
const start = async (h, text) => (await h.hub.call('startTicket', { ticket: 'abc-107', repo: 'web', text, model: 'sonnet', effort: 'high' })).chat;

test('the board shows every ticket with the right state', async () => {
  const h = await make(), d = h.snap(), t = id => d.tickets.find(x => x.id === id), k = id => t(id).line.map(x => x[0]).join(' ');
  assert.equal(d.tickets.length, 9);
  assert.equal(k('ABC-101'), 'done done done done done you wait');
  assert.equal(k('ABC-102'), 'done done done done oth wait wait');
  assert.equal(k('ABC-103'), 'done done done done you bad wait');
  assert.equal(k('ABC-107'), 'done wait wait wait wait wait wait');
  assert.equal(t('ABC-102').group, 'oth');
  assert.equal(t('ABC-108').group, 'work');
  assert.equal(t('ABC-104').mismatch.short, 'Linear is behind');
  assert.deepEqual(d.reviews.map(p => p.key), ['web#210', 'infra#12']);
  assert.ok(d.events.length > 10);
  h.hub.close();
});
test('questions come from chats on this Mac and from GitHub', async () => {
  const h = await make(), ids = h.snap().questions.map(q => `${q.source} ${q.ticket}`).sort();
  assert.deepEqual(ids, ['github ABC-101', 'github ABC-103', 'github ABC-104', 'github ABC-109', 'mac ABC-101', 'mac ABC-104', 'project ABC-105']);
  h.hub.close();
});
test('answering a chat that was started elsewhere continues it with the answer', async () => {
  const h = await make(), q = h.snap().questions.find(x => x.source === 'mac' && x.ticket === 'ABC-104');
  await h.hub.call('answer', { id: q.id, option: 1 });
  await until(() => h.sdk.log.some(x => x.said === '48 hours'));
  assert.equal(h.sdk.log.find(x => x.options).options.resume, 's-104');
  assert.ok(!h.snap().questions.some(x => x.id === q.id));
  assert.equal(h.snap().answered[0].answer, '48 hours');
  h.hub.close();
});
test('a project chat is shown but never written to: a message starts a new chat that knows it', async () => {
  const h = await make(), c = h.snap().chats.find(x => x.id === 'p-105');
  assert.deepEqual([c.ticket, c.project, c.question.q], ['ABC-105', true, 'Shall I open the PR?']);
  const q = h.snap().questions.find(x => x.source === 'project');
  assert.deepEqual(await h.hub.call('answer', { id: q.id, option: 0 }), { needs: 'project', chat: 'p-105', link: fake.THREAD });
  assert.deepEqual(await h.hub.call('answer', { id: q.id, option: 1 }), { needs: 'claude', chat: 'p-105', link: fake.THREAD });
  await assert.rejects(h.hub.call('answer', { id: q.id, text: 'yes' }), /Answer it in its thread/);
  assert.equal(h.sdk.log.length, 0);
  assert.ok(h.snap().questions.some(x => x.id === q.id), 'opening the thread does not close the question');
  await h.hub.call('answer', { id: q.id, option: 2 });
  assert.ok(!h.snap().questions.some(x => x.source === 'project'));
  const v = await h.hub.call('watchChat', { id: 'p-105' });
  assert.deepEqual(v.items.map(i => i.from || i.who), ['you', 'steps', 'claude', 'Project', 'claude']);
  assert.equal(v.items[0].text, 'The export fails on Mondays. Can you look & fix it?');
  assert.equal(v.items[2].text, 'The export retries now. Shall I open the PR?');
  assert.equal(v.items[3].text, 'Please also check the Tuesday run.');
  const { chat } = await h.hub.call('say', { chat: 'p-105', text: 'Yes, open it.' });
  assert.notEqual(chat, 'p-105');
  const got = await until(() => h.sdk.log.find(x => x.id === chat && x.said));
  assert.match(got.said, /Shall I open the PR\?[\s\S]*Yes, open it\.$/);
  assert.equal(h.sdk.log.find(x => x.options).options.resume, undefined);
  assert.equal((await h.hub.chats.read(chat)).items[0].text, 'Yes, open it.');
  h.hub.close();
});
test('finds the chats a project ran, and the messages from before a summary', async () => {
  const root = dir(), d = path.join(root, '-x'), row = o => JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', cwd: '/x', gitBranch: 'b', ...o });
  fs.mkdirSync(d);
  fs.writeFileSync(path.join(d, 'a.jsonl'), [row({ type: 'user', uuid: '1', projectsSession: true, message: { content: '<wake><message from="human">ABC-7 please</message></wake>' } }), row({ type: 'assistant', uuid: '2', message: { content: 'x' } }), row({ type: 'system', subtype: 'compact_boundary', uuid: '3' }), row({ type: 'user', uuid: '4', message: { content: 'y' } }), '{"cut'].join('\n'));
  fs.writeFileSync(path.join(d, 'b.jsonl'), row({ type: 'user', uuid: '1', message: { content: 'not a project' } }));
  const l = (await chatFiles({ root, days: 1 })).filter(x => x.project);
  assert.deepEqual(l.map(x => [x.sessionId, x.cwd, x.firstPrompt]), [['a', '/x', 'ABC-7 please']]);
  assert.deepEqual((await earlier('a', [{ uuid: '4' }], root)).map(r => r.uuid), ['1', '2']);
});
test('reads the messages between chats of a project', () => {
  const x = said(`<project_claude_message session="s" thread_id="t">
The messages below are picked by the coordinator session and not necessarily consecutive. User messages are copied verbatim by the server.
<relay from="coordinator" session="s" current-time="t">
  <cited author="user" name="Dev One">&lt;!-- reply 1 --&gt;\ndo it &amp; test it</cited>
  <note>
    <!-- reply 1 -->
    The note below was written by the coordinator session, a Claude session, not by your user.
    Work on abc-313 first.
  </note>
</relay>
The server wrote the rest of this relay.
</project_claude_message>`);
  assert.deepEqual(x, [{ text: 'do it & test it' }, { text: 'Work on abc-313 first.', from: 'Project' }]);
  assert.deepEqual(said('<system-reminder>\nA message from this project’s coordinator session\n<coordinator-relay>\n<relay from="coordinator"><note>Hello.</note></relay></coordinator-relay></system-reminder>'), [{ text: 'Hello.', from: 'Project' }]);
  assert.deepEqual(said('<cross-session-message from="s">\n<remote-control-device-report/>\nThe following was sent by another Claude Code session via x. More.\n\n  Fixed <b>it</b>.\n</cross-session-message>')[0].from, 'Project');
  assert.deepEqual(said('Use a <relay> tag in <b>html</b>'), [{ text: 'Use a <relay> tag in <b>html</b>' }]);
  assert.deepEqual(said('<system-reminder>x</system-reminder>'), []);
});
test('puts a chat on the ticket its title names, with the whole number', async () => {
  const at = async (o, p = undefined) => { const h = await make(); h.hub.chats.sdk = { ...h.sdk, listSessions: async () => [{ sessionId: 'z', lastModified: Date.now(), ...o }] }; h.hub.chats.files = async () => []; const l = await h.hub.chats.scan(p); h.hub.close(); return l[0]?.ticket; };
  assert.equal(await at({ summary: '<!-- reply 1 -->\nWork on abc-313 broken links', gitBranch: 'x/abc-311-y' }), 'ABC-313');
  assert.equal(await at({ firstPrompt: 'Fix it', cwd: '/x/web-abc700', gitBranch: 'main' }, new Set(['ABC'])), 'ABC-700');
  assert.equal(await at({ firstPrompt: '<!-- reply 1 -->\n> ABC-5 and more\n\nwork on ABC-378 now', cwd: '/x', gitBranch: 'main' }), 'ABC-378');
  assert.equal(await at({ customTitle: 'Look into ABC-214', gitBranch: 'x/abc-311-y' }), 'ABC-214');
  assert.equal(await at({ firstPrompt: 'Clean the utf-8 file', cwd: '/x', gitBranch: 'main' }), undefined);
});
test('holds back old questions until GitHub has answered', async () => {
  const h = await make(); h.hub.status.github = { state: 'loading' };
  assert.ok(!h.snap().questions.some(q => q.source === 'mac'));
  h.hub.close();
});
test('a question is dropped once a pull request came after it', async () => {
  const h = await make(), c = h.hub.raw.chats.find(x => x.ticket === 'ABC-104');
  h.hub.raw.prs.find(p => p.ticket === 'ABC-104' && p.rel === 'mine').created = new Date(c.at + 1000).toISOString();
  assert.ok(!h.snap().questions.some(q => q.source === 'mac' && q.ticket === 'ABC-104'));
  h.hub.close();
});
test('"Needs you" on the board counts exactly the tickets with an open question', async () => {
  const d = (await make()).snap();
  assert.deepEqual(d.tickets.filter(t => t.group === 'you').map(t => t.id).sort(), [...new Set(d.questions.map(q => q.ticket))].filter(id => d.tickets.some(t => t.id === id)).sort());
});
test('knows a repository also through another name for GitHub', () => {
  for (const u of ['git@github.com:acme/web.git', 'https://github.com/acme/web', 'github-work:acme/web.git', 'ssh://git@github.com/acme/web.git']) assert.deepEqual(remoteName(u).slice(1, 3), ['acme', 'web'], u);
  assert.equal(remoteName('git@gitlab.com:a/b.git'), null);
});
test('a new chat gets the chosen model, effort and rules, and its work folder', async () => {
  const h = await make(), id = await start(h, 'Fix the search'), o = h.sdk.log.find(x => x.options).options;
  assert.deepEqual([o.model, o.effort, o.cwd, o.sessionId], ['sonnet', 'high', '/x/web-abc107', id]);
  assert.match(o.systemPrompt.append, /ABC-107/);
  assert.equal(o.settings.attribution.commit, '');
  await until(() => h.snap().chats.find(c => c.id === id)?.state === 'idle');
  const v = await h.hub.call('watchChat', { id });
  assert.deepEqual(v.items.map(i => i.who), ['you', 'claude', 'steps', 'claude']);
  await h.hub.call('setModel', { chat: id, model: 'haiku' }); await h.hub.call('setEffort', { chat: id, effort: 'low' });
  assert.ok(h.sdk.log.some(x => x.model === 'haiku') && h.sdk.log.some(x => x.effortLevel === 'low'));
  await assert.rejects(h.hub.call('setModel', { chat: id, model: 'x' }), /Unknown model/);
  h.hub.close();
});
test('a push waits for permission, and "no" reaches Claude with the reason', async () => {
  const h = await make(), id = await start(h, 'push it');
  const q = await until(() => h.snap().questions.find(x => x.source === 'live'));
  assert.equal(q.code, 'git push -u origin dev/abc-107-album-search');
  assert.deepEqual(q.opts.map(o => o.act), ['allow', 'deny']);
  await h.hub.call('answer', { id: q.id, text: 'run the tests first' });
  const last = await until(async () => (await h.hub.chats.read(id)).items.find(i => /Not pushed/.test(i.text || '')));
  assert.match(last.text, /run the tests first/);
  h.hub.close();
});
test('a chat that tries to merge is stopped without a question', async () => {
  const h = await make(), id = await start(h, 'merge it');
  await until(async () => (await h.hub.chats.read(id)).items.some(i => /Merging is locked/.test(i.text || '')));
  assert.equal(h.snap().questions.filter(q => q.source === 'live').length, 0);
  h.hub.close();
});
test('answers single and grouped questions with the exact option labels', async () => {
  const h = await make(), id = await start(h, 'ask me');
  const q = await until(() => h.snap().questions.find(x => x.source === 'live'));
  await h.hub.call('answer', { id: q.id, option: 0 });
  await until(async () => (await h.hub.chats.read(id)).items.some(i => i.text === 'I use Album and date.'));
  await h.hub.call('say', { chat: id, text: 'two questions' });
  const m = await until(() => h.snap().questions.find(x => x.source === 'live' && x.multi));
  await h.hub.call('answer', { id: m.id, answers: { 'Which albums?': 'Summer, Winter', 'Which day?': 'Friday' } });
  await until(async () => (await h.hub.chats.read(id)).items.some(i => /Summer, Winter/.test(i.text || '')));
  h.hub.close();
});
test('a plan limit is explained, and the next message starts the chat again', async () => {
  const h = await make(), id = await start(h, 'please fail');
  await until(async () => /reached its limit/.test((await h.hub.chats.read(id)).error || ''));
  await h.hub.call('say', { chat: id, text: 'try again' });
  await until(async () => { const r = await h.hub.chats.read(id); return !r.error && !r.busy; });
  h.hub.close();
});
test('stopping closes open permission requests', async () => {
  const h = await make(), id = await start(h, 'push it');
  await until(() => h.snap().questions.find(x => x.source === 'live'));
  await h.hub.call('stop', { chat: id });
  assert.equal(h.snap().questions.filter(q => q.source === 'live').length, 0);
  assert.ok(h.sdk.log.includes('interrupt'));
  h.hub.close();
});
test('GitHub questions can be set aside until tomorrow and brought back', async () => {
  const h = await make(), q = h.snap().questions.find(x => x.id.startsWith('gh:conflict'));
  await h.hub.call('answer', { id: q.id, option: 2 });
  assert.ok(!h.snap().questions.some(x => x.id === q.id));
  await h.hub.call('unsnooze', { id: q.id });
  assert.ok(h.snap().questions.some(x => x.id === q.id));
  h.hub.close();
});
test('merging and picking a reviewer only ask the screen for a confirmation', async () => {
  const h = await make(), Q = h.snap().questions;
  const m = Q.find(x => x.id.startsWith('gh:merge')), r = Q.find(x => x.id.startsWith('gh:reviewer'));
  assert.deepEqual(await h.hub.call('answer', { id: m.id, option: 0 }), { needs: 'merge', key: 'web#101' });
  assert.deepEqual(await h.hub.call('answer', { id: r.id, option: 0 }), { needs: 'reviewer', key: 'exports#78' });
  assert.equal(h.calls.length, 0);
  h.hub.close();
});
test('new work goes to the project: nothing starts on this Mac, and the question stays until the text went out', async () => {
  const h = await make(), q = h.snap().questions.find(x => x.id.startsWith('gh:conflict')), shown = [];
  h.hub.on('show', x => shown.push(x));
  const { draft: fix } = await h.hub.call('fixPr', { key: 'web#103' });
  assert.deepEqual([fix.repo, fix.pr], ['web', 'web#103']); assert.match(fix.text, /resolve the conflicts[\s\S]*pull\/103\nBranch: dev\/abc-103/);
  const { draft } = await h.hub.call('answer', { id: q.id, text: 'Keep both sides' });
  assert.deepEqual([draft.q, draft.said], [q.id, 'Keep both sides']);
  assert.ok(h.snap().questions.some(x => x.id === q.id), 'a draft is not an answer');
  // The coordinator only opens a window: a start, or a message to a chat of the project.
  assert.match(await h.hub.propose({ ticket: 'abc-107', repo: 'web', text: 'Go' }), /Not started yet/);
  assert.match(await h.hub.tellTicket('ABC-105', 'Go on'), /Not sent yet/);
  assert.deepEqual(shown, [{ screen: 'start', ticket: 'ABC-107', repo: 'web', text: 'Go' }, { screen: 'reply', chat: 'p-105', ticket: 'ABC-105', text: 'Go on' }]);
  assert.equal((await h.hub.call('verify', { ticket: 'ABC-105' })).reply.chat, 'p-105');
  assert.equal(h.sdk.log.length, 0, 'no chat was started or written to');
  await h.hub.call('handedOver', { id: q.id, said: 'Keep both sides', sure: false });
  assert.ok(!h.snap().questions.some(x => x.id === q.id)); assert.ok(h.store.get('snoozed')[q.id] > Date.now(), 'a copied text brings the question back tomorrow');
  // A chat on this Mac goes on where it is.
  await h.hub.tellTicket('ABC-101', 'Go on'); await until(() => h.sdk.log.some(x => x.said === 'Go on'));
  h.hub.close();
});
test('fixing a conflict goes to a chat in the folder of that branch, when the person chose this Mac', async () => {
  const h = await make(); await h.hub.call('setting', { name: 'place', value: 'mac' });
  h.hub.raw.folders.push({ path: '/x/web-abc103', repo: 'web', full: 'acme/web', branch: 'dev/abc-103-season-grouping', ticket: 'ABC-103' });
  await h.hub.call('fixPr', { key: 'web#103' });
  assert.equal(h.sdk.log.find(x => x.options).options.cwd, '/x/web-abc103');
  await until(() => h.sdk.log.some(x => /resolve the conflicts/.test(x.said || '')));
  assert.equal(h.snap().closed.length, 0);
  h.hub.close();
});
test('proof is copied and shown on the ticket', async () => {
  const h = await make(), id = await start(h, 'fix'), pic = path.join(h.at, 'a.png');
  fs.writeFileSync(pic, 'x');
  const [save, file] = h.sdk.log.find(x => x.options).options.mcpServers.coordinator.tools;
  await save.run({ kind: 'Frontend', checks: [{ ok: true, name: 'Tests', result: '3 passed' }], screenshots: [{ path: pic, title: 'After', role: 'after' }] });
  await file.run({ path: pic, title: 'Picture' });
  assert.equal((await save.run({ kind: 'Frontend', checks: [], screenshots: [{ path: '/etc/hosts', title: 'x' }] })).isError, true);
  const e = h.snap().tickets.find(t => t.id === 'ABC-107').evidence;
  assert.equal(e.verification.shots[0].role, 'after');
  assert.ok(fs.existsSync(h.hub.evidence.resolve(e.verification.shots[0].file)));
  assert.throws(() => h.hub.evidence.resolve('../state.json'), /outside/);
  assert.throws(() => h.hub.evidence.resolve('state.json'), /outside/);
  assert.ok(id);
  h.hub.close();
});
test('the coordinator reads the board and keeps its own chat', async () => {
  const h = await make(), { id } = await h.hub.call('coordinator', { text: 'what needs me?' });
  await until(async () => (await h.hub.chats.read(id)).items.some(i => /You have 9 tickets/.test(i.text || '')));
  assert.ok(!h.snap().chats.some(c => c.id === id));
  assert.equal((await h.hub.call('coordinator', { text: 'and now?' })).id, id);
  h.hub.close();
});
test('gives the ticket behind a comment that waits, and keeps the widths', async () => {
  const h = await make(), c = h.snap().comments.find(x => x.ticket === 'ABC-103'), x = await h.hub.call('commentIssue', { id: c.id });
  assert.equal(x.comments.length, 7);
  assert.deepEqual([x.id, x.priority, x.project, x.due], ['ABC-103', 'High', 'Album tools', '2027-01-15']);
  await assert.rejects(h.hub.call('commentIssue', { id: 'nope' }), /not in the list/);
  await h.hub.call('setting', { name: 'panelW', value: 520 });
  assert.equal(h.snap().settings.panelW, 520);
  await h.hub.call('setting', { name: 'panelW', value: null });
  assert.equal(h.snap().settings.panelW, null);
  await assert.rejects(h.hub.call('setting', { name: 'sideW', value: 'wide' }), /not a width/);
  h.hub.close();
});
test('lists every chat, and asks what to do when one stopped with an error', async () => {
  const h = await make(), d = h.snap(), all = d.allChats;
  assert.equal(all.find(c => c.id === 'none').ticket, null);
  assert.ok(!d.chats.some(c => c.id === 'none'));
  assert.ok(d.chats.every(c => all.some(x => x.id === c.id)));
  assert.equal(all.find(c => c.id === 's-101').spans.length, 2);
  await assert.rejects(h.hub.call('say', { chat: 'none', text: 'Hi' }), /no ticket/);
  await h.hub.call('setting', { name: 'chatList', value: { by: 'ticket', up: true, bad: {}, x: 'y' } });
  assert.deepEqual(h.snap().settings.chatList, { by: 'ticket', up: true });
  const id = await start(h, 'fail');
  const q = await until(() => h.snap().questions.find(x => x.kind === 'Problem'));
  assert.deepEqual([q.chat, q.ticket, q.opts.map(o => o.l)], [id, 'ABC-107', ['Try again', 'Leave it']]);
  await h.hub.call('answer', { id: q.id, option: 1 });
  assert.ok(!h.snap().questions.some(x => x.kind === 'Problem'));
  h.hub.close();
});
test('Linear writes: status, reply and skip', async () => {
  const h = await make(), c = h.snap().comments[0];
  await h.hub.call('setStatus', { ticket: 'ABC-104', stateId: 's9', name: 'In Review' });
  await h.hub.call('replyComment', { id: c.id, body: 'Yes.' });
  await h.hub.call('skipComment', { id: h.snap().comments[0].id });
  assert.equal(h.snap().comments.length, 0);
  assert.deepEqual(h.calls, [{ id: 'uuid-ABC-104', s: 's9' }, { i: { issueId: c.issueId, body: 'Yes.', parentId: c.id } }]);
  h.hub.close();
});
test('refuses unknown actions, folders and settings', async () => {
  const h = await make();
  await assert.rejects(h.hub.call('constructor'), /Unknown action/);
  await assert.rejects(h.hub.call('openFolder', { path: '/etc' }), /not one of your work folders/);
  await assert.rejects(h.hub.call('setting', { name: 'chats', value: 'x' }), /Unknown setting/);
  h.hub.close();
});
test('settings survive a restart, and a broken file is kept aside', () => {
  const at = dir(), a = new Store(at);
  a.set('dark', true); a.merge('chats', 'x', { ticket: 'ABC-1' });
  assert.equal(new Store(at).get('chats').x.ticket, 'ABC-1');
  fs.writeFileSync(path.join(at, 'state.json'), '{oops');
  assert.equal(new Store(at).get('dark'), false);
  assert.ok(fs.readdirSync(at).some(f => f.includes('broken')));
});
test('announces each thing once, and nothing on the first look', async () => {
  const h = await make(), said = [], alerts = new Alerts(h.store, a => said.push(a));
  alerts.take(h.snap());
  assert.equal(said.length, 0);
  await start(h, 'push it');
  await until(() => h.snap().questions.find(x => x.source === 'live'));
  alerts.take(h.snap()); alerts.take(h.snap());
  assert.equal(said.length, 1);
  assert.deepEqual(said[0].answers.map(a => a.label), ['Allow once', 'Deny']);
  assert.ok(alertsIn(h.snap()).filter(a => /merge/.test(a.id)).every(a => !a.answers.some(x => x.act === 'merge')));
  h.store.set('quiet', { people: true });
  const d = h.snap(); d.reviews = [...d.reviews, { key: 'web#9', by: 'Max', title: 'x' }];
  alerts.take(d);
  assert.equal(said.length, 1);
  h.hub.close();
});
