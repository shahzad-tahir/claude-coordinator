import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { inClaudeApp, isProjectLink, linkTo, placeOf, threadOf } from '../src/core/claude-link.js';
import { ClaudeView } from '../src/main/claude-view.js';
import { alertsIn } from '../src/main/alerts.js';

const P = 'chan_01AbCdEfGhIjKlMnOpQrStUv', T = 'cmsg_01AbCdEfGhIjKlMnOpQrStUvWxYz', OTHER = 'cmsg_01ZzZzZzZzZzZzZzZzZzZzZzZzZz', LINK = linkTo(P, T);
const wake = (p, t) => ({ type: 'user', message: { content: `<wake reason="mention">\n  <project id="${p}"><thread ts="${t}"><message from="human">Go</message></thread></project>\n</wake>` } });
const own = url => ({ type: 'attachment', attachment: { type: 'prompt_snapshot', text: `[project thread](${url})` } });

test('finds the thread of a project chat, and never a thread that the chat only mentions', () => {
  const said = { type: 'user', message: { content: [{ type: 'tool_result', content: `see ${linkTo(P, OTHER)} <wake><project id="${P}"><thread ts="${OTHER}">` }] } };
  const typed = { type: 'user', message: { content: `Look at ${linkTo(P, OTHER)}` } };
  assert.equal(threadOf([said, typed, wake(P, T)]), LINK);
  assert.equal(threadOf([said, typed, own(LINK)]), LINK);
  assert.equal(threadOf([wake(P, 'cmsg_A'), own(LINK)]), LINK);
  assert.equal(threadOf([wake(P, 'cmsg_A')]), linkTo(P));
  assert.equal(threadOf([said, typed]), null);
});
test('only opens project pages of claude.ai', () => {
  assert.ok(isProjectLink(LINK) && isProjectLink(linkTo(P)));
  for (const bad of ['', null, 'x', LINK.replace('https', 'http'), LINK.replace('claude.ai', 'claude.ai.evil.com'), LINK.replace('claude.ai', 'me@claude.ai'), `${LINK}&q=hi`, `${LINK}#x`, 'https://claude.ai/new?q=hi', 'https://claude.ai/code/project/../../settings', 'file:///etc/passwd']) assert.ok(!isProjectLink(bad), String(bad));
  assert.equal(inClaudeApp(LINK), `claude://claude.ai/code/project/${P}?thread=${T}`);
  assert.deepEqual(['https://claude.ai/login', 'https://accounts.google.com/o', 'https://accounts.google.com.pk/o', 'https://accounts.google.evil.com/', 'https://github.com/x', 'http://claude.ai/', 'javascript:alert(1)'].map(placeOf), ['claude', 'signin', 'signin', 'outside', 'outside', 'no', 'no']);
});

function page() {
  const loads = [], outside = [], told = [], perms = {};
  class View {
    constructor(o) { this.o = o; this.webContents = Object.assign(new EventEmitter(), { loadURL: async u => { loads.push(u); }, setWindowOpenHandler: f => { this.open = f; }, getURL: () => this.now, close() {} }); View.last = this; }
    setBounds(b) { this.bounds = b; } setVisible(v) { this.visible = v; }
  }
  const ses = { setPermissionRequestHandler: f => { perms.ask = f; }, setPermissionCheckHandler: f => { perms.check = f; }, clearStorageData: async () => { perms.cleared = true; } };
  const win = { isDestroyed: () => false, webContents: { getZoomFactor: () => 2 }, contentView: { addChildView() {}, removeChildView() { perms.removed = true; } } };
  const c = new ClaudeView({ win, View, session: { fromPartition: n => { perms.name = n; return ses; } }, outside: u => outside.push(u), tell: x => told.push(x.state) });
  const go = (view, url) => { let stopped = false; view.webContents.emit('will-navigate', { url, isMainFrame: true, preventDefault: () => { stopped = true; } }); return stopped; };
  return { c, loads, outside, told, perms, View, go };
}
const rect = { x: 10, y: 20, width: 300, height: 400 };

test('the page of a thread is locked down and keeps what was typed', () => {
  const { c, loads, outside, perms, View, go } = page();
  assert.throws(() => c.show({ url: 'https://claude.ai/settings', rect }), /not the address/);
  c.show({ url: LINK, rect });
  const v = View.last, w = v.o.webPreferences;
  assert.deepEqual([w.sandbox, w.contextIsolation, w.nodeIntegration, w.preload, perms.name], [true, true, false, undefined, 'persist:claude']);
  assert.deepEqual(v.bounds, { x: 20, y: 40, width: 600, height: 800 });
  perms.ask(null, 'media', x => assert.equal(x, false));
  assert.deepEqual([perms.check(null, 'geolocation'), perms.check(null, 'clipboard-read'), perms.check(null, 'clipboard-sanitized-write')], [false, false, true]);
  c.hide(); assert.equal(v.visible, false);
  c.show({ url: LINK, rect }); assert.equal(v.visible, true);
  assert.deepEqual(loads, [LINK], 'the same thread is not loaded twice');
  assert.deepEqual([go(v, 'https://claude.ai/login'), go(v, 'https://accounts.google.com/o'), go(v, 'https://github.com/x'), go(v, 'file:///etc/passwd')], [false, false, true, true]);
  assert.deepEqual(outside, ['https://github.com/x']);
  assert.equal(v.open({ url: 'https://accounts.google.com/o' }).action, 'allow');
  assert.equal(v.open({ url: 'about:blank' }).action, 'deny');
});
test('after signing in it goes on to the thread, once', async () => {
  const { c, loads, told, perms, View } = page();
  c.show({ url: LINK, rect });
  const at = url => View.last.webContents.emit('did-navigate-in-page', {}, url, true);
  at('https://claude.ai/login'); assert.equal(told.at(-1), 'signin');
  at('https://claude.ai/new'); assert.deepEqual(loads, [LINK, LINK]);
  at('https://claude.ai/new'); assert.equal(told.at(-1), 'ready'); assert.equal(loads.length, 2);
  View.last.webContents.emit('did-fail-load', {}, -106, 'ERR_INTERNET_DISCONNECTED', LINK, true);
  assert.deepEqual([told.at(-1), View.last.visible], ['error', false]);
  await c.forget(); assert.ok(perms.cleared && perms.removed && !c.view);
});
test('a notification never offers to open a thread as an answer', () => {
  const q = { id: 'project:x', source: 'project', ticket: 'ABC-1', q: 'Go?', short: 'Go?', ctx: '', opts: [{ l: 'Answer here', act: 'project' }, { l: 'Open in the Claude app', act: 'claude' }, { l: 'Remind me tomorrow', act: 'snooze' }] };
  assert.deepEqual(alertsIn({ questions: [q], reviews: [], comments: [], tickets: [] })[0].answers.map(a => a.label), ['Remind me tomorrow']);
});
