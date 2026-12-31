// A new installation, before and after the person says where their work is.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Hub } from '../src/core/hub.js';
import { Store } from '../src/core/store.js';
import { GitHub } from '../src/core/github.js';
import { Linear } from '../src/core/linear.js';
import { loginPath } from '../src/core/shell.js';
import { stations } from '../src/core/tickets.js';
import { ticketPrompt } from '../src/core/rules.js';
import config from '../app.config.js';
import * as fake from './fake.mjs';

await loginPath();
function make({ key = null } = {}) {
  const at = fs.mkdtempSync(path.join(os.tmpdir(), 'coordinator-test-')), store = new Store(at), calls = [];
  store.set('org', ''); store.set('projectsDir', at);
  const hub = new Hub({ store, sdk: fake.sdk(), files: fake.files, activity: fake.activity, secrets: { get: () => null, set() {} }, github: new GitHub({ org: '', bot: '', token: 'x', fetch: fake.github(calls) }), linear: new Linear({ key, fetch: fake.linear(calls) }) });
  return { hub, store, snap: () => hub.snapshot() };
}

test('asks for the organization first, and reads GitHub once it is there', async () => {
  const h = make();
  for (const w of ['github', 'folders', 'linear', 'chats']) await h.hub.refresh(w);
  assert.deepEqual([h.snap().status.github.state, h.snap().status.linear.state, h.snap().prs.length], ['off', 'off', 0]);
  await h.hub.call('setting', { name: 'org', value: 'acme' });
  for (let i = 0; i < 100 && h.snap().status.github.state !== 'ok'; i++) await new Promise(r => setTimeout(r, 10));
  assert.equal(h.snap().status.github.state, 'ok'); assert.ok(h.snap().prs.length > 0);
  h.hub.close();
});
test('without a Claude project all work runs on this Mac', async () => {
  const h = make(); h.store.set('place', 'project');
  assert.equal(h.snap().place, 'mac');
  await h.hub.call('setting', { name: 'claudeProject', value: 'https://claude.ai/code/project/chan_01AbCdEfGhIjKlMn' });
  assert.equal(h.snap().place, 'project');
  h.hub.close();
});
test('without a review bot that step is skipped, and nobody counts as the bot', async () => {
  const h = make(); h.hub.github.org = 'acme'; await h.hub.refresh('github');
  assert.ok(h.snap().prs.every(p => !p.bot && !p.botAsked));
  assert.equal(h.hub.github.isBot(undefined), false); // a deleted account has no login
  const t = h.snap().tickets.find(x => x.id === 'ABC-109');
  assert.deepEqual(t.line[3], ['done', 'Skipped. No review bot is set up.']);
  assert.ok(h.snap().questions.some(q => q.id.startsWith('gh:reviewer:exports#78')));
  await assert.rejects(h.hub.call('askBot', { key: 'exports#78' }), /No review bot/);
  assert.deepEqual(stations({}, [], [], [], '')[3], ['wait', 'Comes after the checks.']);
  h.hub.close();
});
test('any bot can be the review bot, and its approval counts as signed off', () => {
  const g = new GitHub({ org: 'acme', bot: 'Some-Bot', token: 'x' });
  assert.ok(g.isBot('some-bot[bot]') && g.isBot('Some-Bot') && !g.isBot('other'));
});
test('links to Linear only when the workspace is known', async () => {
  const off = make(); assert.equal(off.hub.linear.link('ABC-1'), null); off.hub.close();
  const h = make({ key: 'k' }); await h.hub.refresh('linear');
  assert.equal(h.hub.linear.link('ABC-1'), 'https://linear.app/acme/issue/ABC-1');
  assert.deepEqual([...h.hub.prefixes()].sort(), ['ABC', 'DOC', 'OPS']);
  h.hub.close();
});
test('refuses settings that cannot work', async () => {
  const h = make(), no = (name, value) => assert.rejects(h.hub.call('setting', { name, value }));
  await no('org', 'https://github.com/acme'); await no('claudeProject', 'https://example.com'); await no('threadTask', 'x'); await no('reviewBot', 'a b');
  await h.hub.call('setting', { name: 'threadTask', value: '' });
  h.hub.close();
});
test('chats hear the name of the app, and no key is in the settings file', () => {
  assert.match(ticketPrompt({ ticket: 'ABC-1', prefix: '' }), new RegExp(`called ${config.name}\\.`));
  assert.ok(!/sk-ant|lin_api|gh[pousr]_/.test(fs.readFileSync(new URL('../app.config.js', import.meta.url), 'utf8')));
});
