import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Hub } from '../src/core/hub.js';
import { Store } from '../src/core/store.js';
import { MODES } from '../src/core/chats.js';
import { loginPath } from '../src/core/shell.js';
import * as fake from './fake.mjs';

await loginPath();

const until = async (f, ms = 3000) => { const end = Date.now() + ms; for (;;) { const x = await f(); if (x) return x; if (Date.now() > end) throw new Error(`Timed out: ${f}`); await new Promise(r => setTimeout(r, 10)); } };
function make(o = {}, at = fs.mkdtempSync(path.join(os.tmpdir(), 'coordinator-modes-'))) {
  const sdk = fake.sdk(o), store = new Store(at);
  const hub = new Hub({ store, sdk, secrets: { get: () => null, set() {} }, github: { me: null, list: async () => [] }, linear: { key: null, me: null } });
  const start = (text, mode) => hub.chats.start({ ticket: 'ABC-107', dir: '/x/a', text, mode });
  return { hub, store, sdk, at, start, live: () => hub.questions().find(q => q.source === 'live'), idle: id => until(() => { const r = hub.chats.runs.get(id); return !r || !r.busy; }), options: () => sdk.log.filter(x => x.options).at(-1).options };
}
const hook = (o, tool, input, id = `t${Math.random()}`) => o.hooks.PreToolUse[0].hooks[0]({ tool_name: tool, tool_input: input }, id, {});
const decided = r => r.hookSpecificOutput?.permissionDecision || 'normal rules';

const WRITES = [['Bash', { command: 'git push origin HEAD' }], ['Bash', { command: 'gh pr create --title x' }], ['mcp__linear__save_comment', { body: 'x' }], ['mcp__slack__send_message', { text: 'x' }], ['Bash', { command: 'kubectl get pods' }]];
for (const mode of Object.keys(MODES)) {
  test(`the rules hold in ${MODES[mode]}`, async () => {
    const h = make(), id = await h.start('Fix it', mode === 'bypassPermissions' ? 'default' : mode);
    await h.idle(id);
    if (mode === 'bypassPermissions') { await h.hub.call('setMode', { chat: id, mode, sure: true }); await h.hub.call('say', { chat: id, text: 'go on' }); await h.idle(id); }
    const o = h.options();
    assert.equal(o.permissionMode, mode);
    assert.equal(o.allowDangerouslySkipPermissions, mode === 'bypassPermissions' ? true : undefined);
    for (const c of ['gh pr merge 5 --squash', 'git push origin main', 'git commit -m "x\n\nCo-Authored-By: Claude <x@y.z>"']) {
      assert.equal(decided(await hook(o, 'Bash', { command: c })), 'deny', c);
      assert.equal(h.live(), undefined, 'nothing to answer: it is always refused');
    }
    assert.equal(decided(await hook(o, 'Edit', { file_path: '/x/a/a.txt' })), 'normal rules');
    for (const [tool, input] of WRITES) {
      if (mode === 'dontAsk') { assert.equal(decided(await hook(o, tool, input)), 'deny', tool); continue; }
      let r = hook(o, tool, input), q = await until(h.live);
      assert.deepEqual(q.opts.map(x => x.act), ['allow', 'deny']);
      await h.hub.call('answer', { id: q.id, option: 1 }); assert.equal(decided(await r), 'deny');
      r = hook(o, tool, input); q = await until(h.live);
      await h.hub.call('answer', { id: q.id, option: 0 }); assert.equal(decided(await r), 'allow');
    }
    h.hub.close();
  });
}
test('a step that was allowed here is not asked again by a hook of the person, but a changed one is', async () => {
  const h = make(), id = await h.start('Fix it', 'auto'); await h.idle(id);
  const o = h.options(), push = { command: 'git push' }, r = hook(o, 'Bash', push, 'same'), q = await until(h.live);
  await h.hub.call('answer', { id: q.id, option: 0 }); await r;
  assert.equal((await o.canUseTool('Bash', push, { toolUseID: 'same' })).behavior, 'allow');
  for (const [command, asks] of [['rtk git push', false], ['git push --tags', true]]) {
    const id2 = `x${command}`, first = hook(o, 'Bash', push, id2), a = await until(h.live); await h.hub.call('answer', { id: a.id, option: 0 }); await first;
    const next = o.canUseTool('Bash', { command }, { toolUseID: id2 });
    if (asks) { const b = await until(h.live); assert.notEqual(b.id, a.id); assert.equal(b.code, command); await h.hub.call('answer', { id: b.id, option: 0 }); }
    assert.equal((await next).behavior, 'allow'); assert.equal(h.live(), undefined);
  }
  const again = o.canUseTool('Bash', push, { toolUseID: 'same' }), q2 = await until(h.live); // one yes counts once
  await h.hub.call('answer', { id: q2.id, option: q2.opts.length - 1 }); assert.equal((await again).behavior, 'deny');
  h.hub.close();
});
test('no answer is a no, also when the chat is stopped or the app closes', async () => {
  const h = make(), id = await h.start('Fix it', 'auto'); await h.idle(id);
  let r = hook(h.options(), 'Bash', { command: 'git push' }); await until(h.live); await h.hub.call('stop', { chat: id }); assert.equal(decided(await r), 'deny');
  r = hook(h.options(), 'Bash', { command: 'git push' }); await until(h.live); h.hub.close(); assert.equal(decided(await r), 'deny');
  assert.equal(decided(await hook(h.options(), 'Bash', { command: 'git push' })), 'deny');
});
test('a mode changes at once in a running chat, stays after a restart, and new chats get the default', async () => {
  const h = make(), id = await h.start('Fix it'); await h.idle(id);
  assert.equal(h.options().permissionMode, 'acceptEdits');
  await h.hub.call('setMode', { chat: id, mode: 'plan' });
  assert.deepEqual(h.sdk.log.at(-1), { mode: 'plan' });
  await h.hub.call('setMode', { chat: null, mode: 'default' });
  const again = make({}, h.at); assert.equal(again.hub.chats.mode(id), 'plan');
  await h.start('Another'); assert.equal(h.options().permissionMode, 'default');
  await assert.rejects(h.hub.call('setMode', { chat: id, mode: 'free' }), /Unknown mode/);
  h.hub.close(); again.hub.close();
});
test('a refused mode shows the reason, and the old one stays', async () => {
  const h = make({ refuse: 'auto' }), id = await h.start('Fix it'); await h.idle(id);
  await assert.rejects(h.hub.call('setMode', { chat: id, mode: 'auto' }), /not available for this model/);
  assert.equal(h.hub.chats.mode(id), 'acceptEdits');
  h.hub.close();
});
test('Bypass permissions needs a yes, starts a new process, and ends with the mode', async () => {
  const h = make(), id = await h.start('Fix it', 'bypassPermissions'); await h.idle(id);
  assert.equal(h.options().permissionMode, 'acceptEdits', 'never for a new chat');
  await assert.rejects(h.hub.call('setMode', { chat: null, mode: 'bypassPermissions' }), /one chat at a time/);
  await assert.rejects(h.hub.call('setMode', { chat: id, mode: 'bypassPermissions' }), /confirmation/);
  assert.equal((await h.hub.call('setMode', { chat: id, mode: 'bypassPermissions', sure: true })).later, true);
  await h.hub.call('say', { chat: id, text: 'go on' }); await h.idle(id);
  assert.deepEqual([h.options().resume, h.options().allowDangerouslySkipPermissions], [id, true]);
  await h.hub.call('setMode', { chat: id, mode: 'default' });
  assert.deepEqual(h.sdk.log.at(-1), { mode: 'default' }, 'off at once');
  await h.hub.call('say', { chat: id, text: 'go on' }); await h.idle(id);
  assert.deepEqual([h.options().permissionMode, h.options().allowDangerouslySkipPermissions], ['default', undefined]);
  h.hub.close();
});
for (const [name, option, text, mode, said] of [['edits', 0, '', 'acceptEdits', /Going ahead in acceptEdits/], ['manual', 1, '', 'default', /Going ahead in default/], ['more planning', 2, 'use one index', 'plan', /keep planning.*use one index/]]) {
  test(`a finished plan is a question: ${name}`, async () => {
    const h = make(), id = await h.start('plan it', 'plan'), q = await until(h.live);
    assert.equal(q.kind, 'Plan'); assert.match(q.plan, /Add the index/);
    await h.hub.call('answer', { id: q.id, option, text }); await h.idle(id);
    assert.equal(h.hub.chats.mode(id), mode);
    assert.match((await h.hub.chats.read(id)).lastText, said);
    h.hub.close();
  });
}
test('a refused step is shown with its reason', async () => {
  const h = make(), id = await h.start('refuse it', 'auto'); await h.idle(id);
  const x = (await h.hub.chats.read(id)).items.find(i => i.who === 'refused');
  assert.match(x.text, /touch b\.txt.*was not done.*Writes outside the task/);
  h.hub.close();
});
test('a chat that Claude Code holds to another mode says so, and keeps the choice for later', async () => {
  const h = make(), id = await h.start('Fix it'); await h.idle(id);
  h.hub.chats.runs.get(id).take({ type: 'system', subtype: 'init', permissionMode: 'default', uuid: 'i1' });
  assert.equal(h.hub.chats.modeNow(id), 'default'); assert.equal(h.hub.chats.mode(id), 'acceptEdits');
  assert.match((await h.hub.chats.read(id)).items.find(i => i.who === 'refused').text, /runs this chat in Manual instead/);
  h.hub.close();
});
