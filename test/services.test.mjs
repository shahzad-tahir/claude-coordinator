import test from 'node:test';
import assert from 'node:assert/strict';
import { GitHub } from '../src/core/github.js';
import { Linear, openComments } from '../src/core/linear.js';
import { threads } from '../src/renderer/view/comments.js';
import { sizes, SIDE, PANEL } from '../src/renderer/sizes.js';
import * as fake from './fake.mjs';

const github = calls => new GitHub({ org: 'acme', bot: 'review-bot', token: 'x', fetch: fake.github(calls) });

test('sorts pull requests into mine, asked, reviewed and merged', async () => {
  const list = await github().list(), by = k => list.find(p => p.key === k);
  assert.equal(list.length, 10);
  assert.deepEqual([by('web#101').rel, by('web#210').rel, by('web#188').rel, by('workflows#95').rel], ['mine', 'ask', 'rev', 'merged']);
  assert.deepEqual(by('web#101').approved, ['Robin Park']);
  assert.deepEqual(by('web#101').bot.score, 97);
  assert.deepEqual(by('web#102').waiting, ['Kim Lund']);
  assert.equal(by('web#103').merge, 'conflict');
  assert.equal(by('web#103').bot.passed, false);
  assert.deepEqual(by('reports#54').checks, { ok: 6, run: 0, bad: 1, skip: 0 });
  assert.equal(by('web#210').waiting[0], 'You');
});
test('merging checks GitHub again first', async () => {
  const calls = [], gh = github(calls);
  await assert.rejects(gh.merge('acme/web', 102), /person|review/i);
  await assert.rejects(gh.merge('acme/web', 103), /./);
  await assert.rejects(gh.merge('acme/web', 101, 'other'), /New commits/);
  assert.equal(calls.filter(c => c.method === 'PUT').length, 0);
  await gh.merge('acme/web', 101, '101abcdef0123456789');
  assert.deepEqual(calls.filter(c => c.method === 'PUT').map(c => c.body), [{ merge_method: 'squash', sha: '101abcdef0123456789' }]);
});
test('says what is wrong with GitHub', async () => {
  const gh = new GitHub({ org: 'x', bot: 'b', token: 'x', fetch: async () => ({ ok: false, status: 401, statusText: '', text: async () => '{"message":"Bad credentials"}' }) });
  await assert.rejects(gh.list(), /Bad credentials/);
  assert.equal(gh.token, null);
});
test('finds only the Linear comments that wait for me', async () => {
  const d = await new Linear({ key: 'k', fetch: fake.linear() }).list();
  assert.deepEqual(d.comments.map(c => c.ticket), ['ABC-103', 'ABC-108']);
  const me = { id: 'me', name: 'Dev One', displayName: 'dev' }, eva = { id: 'eva', name: 'Eva' };
  const issue = (...c) => ({ id: 'i', identifier: 'ABC-1', title: 't', state: { name: 'x', type: 'started' }, assignee: { id: 'me' }, comments: { nodes: c.map(([user, body, at, parent], i) => ({ id: `c${i}`, user, body, createdAt: `2026-01-0${at}`, parent: parent ? { id: parent } : null, url: '' })) } });
  assert.equal(openComments(issue([eva, 'Is it done?', 1], [me, 'Yes', 2]), me).length, 0);
  assert.equal(openComments(issue([eva, 'Thanks!', 1]), me).length, 0);
  assert.equal(openComments(issue([eva, '@max can you look?', 1]), me).length, 0);
  assert.equal(openComments(issue([eva, 'Can you look?', 1]), me).length, 1);
  assert.equal(openComments(issue([null, 'Is this automatic?', 1]), me).length, 0);
});
test('a wrong Linear key gives a clear message, and unknown tickets do not break the rest', async () => {
  await assert.rejects(new Linear({ key: 'bad', fetch: fake.linear() }).who(), /did not accept the key/);
  assert.deepEqual(await new Linear({ key: 'k', fetch: fake.linear() }).byId(['ZZZ-1']), []);
});

test('reads a ticket with all its comments, page by page', async () => {
  const all = Array.from({ length: 230 }, (_, i) => ({ id: `c${i}`, body: `Text ${i}`, createdAt: new Date(1e12 + i * 6e4).toISOString(), editedAt: i === 3 ? 'x' : null, parent: i === 7 ? { id: 'c2' } : null, user: i % 2 ? { id: 'me', name: 'Me' } : i === 4 ? null : { id: 'eva', name: 'Eva Stone' }, botActor: i === 4 ? { name: 'GitHub' } : null })).reverse();
  const asked = [], l = new Linear({ key: 'k', fetch: async (_u, o) => {
    const { query, variables } = JSON.parse(o.body), at = Number(variables?.after || 0);
    if (query.includes('viewer')) return { ok: true, json: async () => ({ data: { viewer: { id: 'me', name: 'Me' } } }) };
    asked.push(variables.after);
    return { ok: true, json: async () => ({ data: { issue: { id: 'i', identifier: 'ABC-1', title: 't', url: 'u', state: { id: 's', name: 'Todo', type: 'unstarted' }, team: { id: 't', key: 'ABC' }, assignee: { id: 'me', name: 'Me' }, labels: { nodes: [{ name: 'API' }] }, priority: 0, priorityLabel: 'No priority', dueDate: null, project: null, description: 'About', comments: { nodes: all.slice(at, at + 100), pageInfo: { hasNextPage: at + 100 < all.length, endCursor: String(at + 100) } } } } }) };
  } });
  const x = await l.issue('ABC-1');
  assert.deepEqual(asked, [null, '100', '200']);
  assert.deepEqual(x.comments.map(c => c.id), all.map(c => c.id).reverse());
  assert.deepEqual([x.assignee, x.priority, x.labels, x.project, x.due], ['You', '', ['API'], '', '']);
  assert.deepEqual([x.comments[1].you, x.comments[3].edited, x.comments[4].bot, x.comments[4].who, x.comments[7].parent], [true, true, true, 'GitHub', 'c2']);
});
test('puts replies under their comment, oldest first', () => {
  const c = (id, at, parent) => ({ id, at, parent });
  assert.deepEqual(threads([c('d', 5, 'a'), c('b', 2), c('a', 1), c('c', 3, 'a'), c('lost', 4, 'gone')]).map(t => t.map(x => x.id)), [['a', 'c', 'd'], ['b'], ['lost']]);
});
test('gives the Linear key only to the file server of Linear, and only for pictures', async () => {
  const seen = [], reply = type => ({ ok: true, headers: { get: () => type }, arrayBuffer: async () => new ArrayBuffer(2) });
  let type = 'image/png';
  const l = new Linear({ key: 'k', fetch: async (u, o) => { seen.push([u, o.headers.authorization]); return reply(type); } });
  assert.equal((await l.file('https://uploads.linear.app/a/b.png')).type, 'image/png');
  for (const bad of ['https://example.com/a.png', 'http://uploads.linear.app/a.png', 'https://uploads.linear.app.example.com/a', 'https://uploads.linear.app@example.com/a', 'nothing', null]) await assert.rejects(l.file(bad), /not a file of Linear/);
  assert.deepEqual(seen, [['https://uploads.linear.app/a/b.png', 'k']]);
  type = 'text/html'; await assert.rejects(l.file('https://uploads.linear.app/a'), /could not be read/);
});
test('keeps the middle usable whatever widths were saved', () => {
  assert.deepEqual(sizes({ win: 1440, open: true }), { side: SIDE.std, panel: PANEL.std.chat, panelMax: 628, sideMax: SIDE.max });
  assert.equal(sizes({ win: 1440, open: true, panel: 5000 }).panel, 628);
  assert.equal(sizes({ win: 1440, open: true, panel: 20 }).panel, PANEL.min);
  assert.equal(sizes({ win: 1440, open: false, side: 900 }).side, SIDE.max);
  for (const win of [1100, 1280, 1440, 1920]) for (const side of [null, 170, 340]) for (const panel of [null, 300, 1500]) { const w = sizes({ side, panel, win, open: true }); assert.ok(win - w.side - w.panel - 40 >= 560, `${win} ${side} ${panel}`); }
});
