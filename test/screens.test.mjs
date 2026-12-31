import test from 'node:test';
import assert from 'node:assert/strict';
import { chatGroups, within, long, modelName, TIMES } from '../src/renderer/view/chats.js';
import { pasted, dropped } from '../src/renderer/attach.js';
import { actions, active, groupActions, daysTo, stage } from '../src/renderer/view/dashboard.js';

const M = 6e4, H = 36e5, now = new Date(2026, 11, 31, 14, 0).getTime(), t = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime();
const chat = (id, spans, x = {}) => ({ id, ticket: 'ABC-1', title: id, state: 'idle', spans, at: spans.at(-1)[1], started: spans[0][0], own: false, project: false, ...x });
const names = r => r.groups.map(g => `${g.name}: ${g.rows.map(c => c.id).join(' ')}`);
const LIST = [
  chat('late', [[t(30, 23, 40), t(31, 0, 20)]], { ticket: 'ABC-20' }), chat('two', [[t(28, 9), t(28, 10)], [t(30, 9), t(30, 11)]], { project: true, ticket: 'ABC-3' }),
  chat('run', [[t(31, 13), t(31, 14)]], { state: 'working', own: true }), chat('old', [[t(20, 9), t(20, 9, 30)]], { ticket: null, title: 'A question about Node' }),
];

test('groups chats by day, also one that ran over midnight', () => {
  assert.deepEqual(names(chatGroups(LIST, { now })), ['Active now: run', 'Today: late', 'Yesterday: two', 'Older: old']);
  assert.deepEqual(names(chatGroups(LIST, { now, time: 'yday' })), ['Yesterday: late two']);
  assert.equal(within(LIST[0], TIMES.yday[1](now)).ms, 20 * M - 1);
  assert.equal(within(LIST[0], TIMES.today[1](now)).ms, 20 * M);
  assert.deepEqual(names(chatGroups(LIST, { now, time: 'week' })), ['Active now: run', 'Today: late', 'Yesterday: two']);
  assert.equal(within(LIST[1], [t(29, 0), t(30, 0)]), null);
  assert.ok(within(LIST[1], [t(28, 0), t(29, 0)]));
});
test('groups, sorts, filters and searches chats', () => {
  assert.deepEqual(names(chatGroups(LIST, { now, by: 'ticket', sort: 'ticket', up: true })), ['ABC-1: run', 'ABC-3: two', 'ABC-20: late', 'No ticket: old']);
  assert.deepEqual(names(chatGroups(LIST, { now, by: 'source' })), ['Project: two', 'App: run', 'Outside the app: late old']);
  assert.deepEqual(names(chatGroups(LIST, { now, by: 'status', asks: new Set(['two']) })), ['Needs you: two', 'Working: run', 'Idle: late old']);
  const flat = o => chatGroups(LIST, { now, by: 'none', ...o }).groups.flatMap(g => g.rows.map(c => c.id));
  assert.deepEqual(flat({ sort: 'ticket' }), ['late', 'two', 'run', 'old']);
  assert.deepEqual(flat({ sort: 'ticket', up: true }), ['run', 'two', 'late', 'old']);
  assert.deepEqual(flat({ sort: 'start', up: true }), ['old', 'two', 'late', 'run']);
  assert.deepEqual([flat({ only: 'now' }), flat({ only: 'project' }), flat({ words: 'abc-20' }), flat({ words: 'no ticket' })], [['run'], ['two'], ['late'], ['old']]);
  assert.deepEqual(chatGroups(LIST, { now }).counts, { all: 4, now: 1, you: 0, project: 1, app: 1 });
  assert.deepEqual([long(20e3), long(45 * M), long(2 * H), long(H + 5 * M)], ['under a minute', '45 min', '2 h', '1 h 5 min']);
  assert.deepEqual(['claude-opus-5-6', 'claude-haiku-5-5-20260901', 'opus', null].map(modelName), ['Opus 5.6', 'Haiku 5.5', 'Opus', '']);
});
test('the dashboard holds the same things as Needs you, in groups, the longest wait first', () => {
  const q = (id, at, x = {}) => ({ id, at, ticket: 'ABC-1', source: 'own', kind: 'Question', opts: [], ...x });
  const d = { tickets: [{ id: 'ABC-1', priority: 'High', due: '2027-01-02' }], questions: [q('a', 5), q('gh:merge:x', 3, { source: 'github' }), q('gh:checks:y', 9, { source: 'github' }), q('gh:conflict:z', 2, { source: 'github' }), q('fail:c', 1, { kind: 'Problem' }), q('live', 8, { source: 'live' })],
    comments: [{ id: 'c', ticket: 'ABC-9', at: new Date(7).toISOString() }], reviews: [{ key: 'web#1', created: new Date(4).toISOString() }] };
  const all = actions(d);
  assert.equal(all.length, d.questions.length + d.comments.length + d.reviews.length);
  assert.deepEqual(groupActions(all).map(g => `${g.k}: ${g.rows.map(a => a.id).join(' ')}`), ['hold: live', 'bad: fail:c gh:conflict:z gh:checks:y', 'decide: gh:merge:x a', 'reply: c:c', 'review: r:web#1']);
  assert.deepEqual(['q', 'r', 'c', 'merge', 'bad'].map(k => groupActions(all, k).reduce((n, g) => n + g.rows.length, 0)), [6, 1, 1, 1, 3]);
  assert.deepEqual([all[0].priority, all[0].due, all.at(-1).due], ['High', '2027-01-02', undefined]);
  assert.deepEqual([daysTo('2026-12-31', now), daysTo('2027-01-02', now), daysTo('2026-12-30', now)], [0, 2, -1]);
  assert.deepEqual(active({ chats: [{ id: 'a', state: 'working' }, { id: 'b', state: 'idle' }], allChats: [{ id: 'a', state: 'working' }, { id: 'b', state: 'idle' }, { id: 'c', state: 'working' }] }).map(c => c.id), ['a', 'c']);
  assert.deepEqual([stage({ line: [['done'], ['now']] }), stage({ line: [['done'], ['done']] })], [1, 7]);
});
test('pasted text stays text, and folders are named', () => {
  const f = name => ({ name }), clip = (files, text = '') => ({ files, getData: () => text });
  assert.deepEqual([pasted(clip([f('image.png')])), pasted(clip([f('a.csv'), f('b.csv')], 'a.csv\rb.csv')), pasted(clip([f('image.png')], 'A cell of a table')), pasted(clip([], 'words')), pasted(null)].map(x => x.length), [1, 2, 0, 0, 0]);
  const item = (name, isDirectory) => ({ kind: 'file', webkitGetAsEntry: () => ({ name, isDirectory }) });
  assert.deepEqual(dropped({ items: [item('src', true), item('a.txt', false)], files: [f('src'), f('a.txt')] }), { files: [f('a.txt')], folders: ['src'] });
});
