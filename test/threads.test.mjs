import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { once } from 'node:events';
import { Routine, isRunLink } from '../src/core/routine.js';
import { threadText, clean } from '../src/core/thread-text.js';
import { Hub } from '../src/core/hub.js';
import { Store } from '../src/core/store.js';
import { GitHub } from '../src/core/github.js';
import { Linear } from '../src/core/linear.js';
import { loginPath } from '../src/core/shell.js';
import * as fake from './fake.mjs';

await loginPath();
const TASK = 'trig_01AbCdEfGhIjKlMnOpQrStUv', RUN = 'https://claude.ai/code/session_01AbCdEfGhIjKlMn', KEY = `sk-ant-oat01-${'a'.repeat(30)}`;
// A real server on this Mac, so the request goes through the same code as in the app.
async function server(t, answer) {
  const got = [], s = http.createServer(async (req, res) => { let body = ''; for await (const c of req) body += c; got.push({ method: req.method, url: req.url, headers: req.headers, body }); answer(res, got.length); }).listen(0, '127.0.0.1');
  await once(s, 'listening'); t.after(() => { s.closeAllConnections(); s.close(); });
  const at = `http://127.0.0.1:${s.address().port}`;
  return { got, fetch: (url, o) => fetch(url.replace('https://api.anthropic.com', at), o) };
}
const json = (res, status, x, h = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...h }); res.end(JSON.stringify(x)); };
const fire = (s, x = {}) => new Routine({ fetch: s.fetch, wait: 400 }).fire({ task: TASK, key: KEY, text: 'Look at the export.', ...x });

test('starts one run, with the token only in the header', async t => {
  const s = await server(t, res => json(res, 200, { type: 'routine_fire', claude_code_session_id: 'session_01AbCdEfGhIjKlMn', claude_code_session_url: RUN }));
  assert.deepEqual(await fire(s), { id: 'session_01AbCdEfGhIjKlMn', url: RUN });
  const [r] = s.got;
  assert.deepEqual([s.got.length, r.method, r.url, r.headers.authorization, r.headers['anthropic-version'], JSON.parse(r.body)], [1, 'POST', `/v1/claude_code/routines/${TASK}/fire`, `Bearer ${KEY}`, '2026-10-21', { text: 'Look at the export.' }]);
  await assert.rejects(fire(s, { key: null }), /Add the token/);
  await assert.rejects(fire(s, { task: 'trig_../../x' }), /looks wrong/);
  await assert.rejects(fire(s, { text: '  ' }), /Say what/);
  await assert.rejects(fire(s, { text: 'a'.repeat(65537) }), /too long/);
  assert.equal(s.got.length, 1);
});
test('says what is wrong with the token or the limit, and that nothing started', async t => {
  for (const [status, words, head] of [[401, /did not accept the token/], [403, /may not start/], [404, /does not know this/], [400, /did not start it: too odd/], [429, /did not start\. Try again after \d/, { 'retry-after': '1200' }], [429, /Try again later/]]) {
    const s = await server(t, res => json(res, status, { error: { message: 'too odd' } }, head));
    const e = await fire(s).catch(x => x); assert.match(e.message, words); assert.ok(!e.unclear); assert.equal(s.got.length, 1);
    assert.ok(!e.message.includes(KEY));
  }
});
test('never sends twice when it is not clear if the run started', async t => {
  for (const [answer, words] of [[() => {}, /in time/], [res => res.destroy(), /connection to Claude broke/], [res => json(res, 503, {}), /problem right now \(503\)/], [res => json(res, 200, { claude_code_session_url: 'https://evil.example/code/session_123456' }), /does not know/], [res => { res.writeHead(302, { location: 'https://evil.example/' }); res.end(); }, /broke/]]) {
    const s = await server(t, answer), e = await fire(s).catch(x => x);
    assert.match(e.message, words); assert.match(e.message, /not clear if the thread started/); assert.equal(e.unclear, true);
    await new Promise(r => setTimeout(r, 60)); assert.equal(s.got.length, 1);
  }
  assert.deepEqual([RUN, `${RUN}?x=1`, 'http://claude.ai/code/session_123456', 'https://claude.ai.evil.example/code/session_123456'].map(isRunLink), [true, false, false, false]);
});
test('the text names the ticket, repository and folder, and holds no key and no user name', () => {
  assert.equal(threadText({ words: ' Fix it. ', ticket: 'ABC-107', title: 'Late rows', url: 'https://linear.app/x', repo: 'acme/web', folder: '~/Projects/web' }), 'Fix it.\n\nTicket: ABC-107 "Late rows" https://linear.app/x\nRepository: acme/web\nRun this thread on my computer, in the folder ~/Projects/web.');
  assert.equal(threadText({ words: 'Read it.', ticket: 'PR-12' }), 'Read it.');
  const made = [`sk-ant-api03-${'b'.repeat(24)}`, `lin_api_${'c'.repeat(20)}`, `ghp_${'d'.repeat(36)}`, `xoxb-${'1'.repeat(20)}`, '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----'];
  for (const k of made) assert.equal(clean(`a ${k} b`), 'a [key removed] b');
  assert.equal(clean('see /Users/some.one/Projects/x'), 'see ~/Projects/x');
});

async function make(answer) {
  const at = fs.mkdtempSync(path.join(os.tmpdir(), 'coordinator-test-')), keys = {}, calls = [], sent = [], store = new Store(at);
  store.set('claudeProject', 'https://claude.ai/code/project/chan_01AbCdEfGhIjKlMnOpQrStUv'); store.set('threadTask', TASK);
  const hub = new Hub({ store, sdk: fake.sdk(), files: fake.files, activity: fake.activity, secrets: { get: k => keys[k], set: (k, v) => { keys[k] = v; } }, github: new GitHub({ org: 'acme', bot: 'b', token: 'x', fetch: fake.github(calls) }), linear: new Linear({ key: 'k', fetch: fake.linear(calls) }), routine: { fire: async x => { sent.push(x); return answer(x); } } });
  hub.raw.folders = [{ path: '/x/web-abc101', repo: 'web', full: 'acme/web', branch: 'dev/abc-101-camera-label', ticket: 'ABC-101', main: false }];
  for (const w of ['github', 'chats', 'linear']) await hub.refresh(w);
  return { hub, store, sent, keys, at };
}
test('the token never reaches the screens, the saved settings or the log', async () => {
  const h = await make(() => ({ id: 'x', url: RUN }));
  assert.deepEqual([h.hub.snapshot().threadKey, h.hub.snapshot().place], [false, 'project']);
  await assert.rejects(h.hub.call('threadKey', { key: 'sk-ant-api03-nope' }), /not a token of a scheduled task/);
  await h.hub.call('threadKey', { key: ` ${KEY} ` });
  assert.deepEqual([h.hub.snapshot().threadKey, h.hub.snapshot().place, h.keys.thread], [true, 'project', KEY]);
  assert.deepEqual(await h.hub.call('startThread', { text: 'Go.', ticket: 'ABC-101', title: 'Camera label' }), { url: RUN });
  assert.deepEqual([h.sent[0].task, h.sent[0].key], [TASK, KEY]);
  assert.ok(!JSON.stringify(h.hub.snapshot()).includes('sk-ant'));
  assert.ok(!fs.readFileSync(path.join(h.at, 'state.json'), 'utf8').includes('sk-ant'));
  const [x] = h.hub.snapshot().threads; assert.deepEqual([x.url, x.ticket, x.title], [RUN, 'ABC-101', 'Camera label']);
  await h.hub.call('forgetThreadKey'); assert.equal(h.hub.snapshot().threadKey, false);
  await assert.rejects(h.hub.call('setting', { name: 'threadTask', value: 'https://x' }), /trig_/);
  h.hub.close();
});
test('moving a chat offers its state as text, and marks it only when the thread started', async () => {
  let fail = true;
  const h = await make(() => { if (fail) throw Object.assign(new Error('No answer.'), { unclear: true }); return { id: 'x', url: RUN }; });
  const x = await h.hub.call('threadDraft', { chat: 's-101' });
  assert.deepEqual([x.ticket, x.repo, x.busy], ['ABC-101', 'web', false]);
  assert.match(x.words, /What I asked first:\nAdd a label to each photo row/); assert.match(x.words, /Where it stands[^\n]*\nDone\.[^\n]*\n\n1\. Changed/); assert.match(x.words, /Branch: dev\/abc-101-camera-label\. Only what was pushed/);
  await assert.rejects(h.hub.call('startThread', { text: x.words, ticket: 'ABC-101', chat: 's-101' }), /No answer/);
  assert.equal(h.hub.snapshot().chats.find(c => c.id === 's-101').moved, null); assert.equal(h.hub.snapshot().threads[0].url, null);
  fail = false; await h.hub.call('startThread', { text: x.words, ticket: 'ABC-101', chat: 's-101' });
  assert.equal(h.hub.snapshot().chats.find(c => c.id === 's-101').moved.url, RUN);
  await assert.rejects(h.hub.call('threadDraft', { chat: 'nope' }), /does not know/);
  h.hub.close();
});
