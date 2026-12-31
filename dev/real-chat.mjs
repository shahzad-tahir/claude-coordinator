// Tries the chat part with the real Claude Code on this Mac, in a new empty folder with a local "remote".
// It uses a little of the Claude plan. Nothing leaves this folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as sdk from '@anthropic-ai/claude-agent-sdk';
import { Hub } from '../src/core/hub.js';
import { cleanUp } from './clean.mjs';
import { Store } from '../src/core/store.js';

const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'coordinator-real-')));
process.on('exit', () => cleanUp(base)); // also after an error or a time limit
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1));
const git = (...a) => execFileSync('git', ['-C', path.join(base, 'work'), '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...a], { stdio: 'pipe' }).toString();
fs.mkdirSync(path.join(base, 'work'));
execFileSync('git', ['init', '--bare', '-q', path.join(base, 'remote.git')]);
git('init', '-q', '-b', 'main'); fs.writeFileSync(path.join(base, 'work/a.txt'), 'hello\n'); git('add', '.'); git('commit', '-qm', 'Start'); git('remote', 'add', 'origin', path.join(base, 'remote.git')); git('checkout', '-qb', 'test/tst-1-push');

const store = new Store(path.join(base, 'data')); store.set('projectsDir', base);
const off = { key: null, me: null };
const make = () => new Hub({ store, sdk, secrets: { get: () => null, set() {} }, github: { me: null, list: async () => [] }, linear: off });
let hub = make(), failed = 0;
const until = async (f, ms, what) => { const end = Date.now() + ms; for (;;) { const x = await f(); if (x) return x; if (Date.now() > end) throw new Error(`Timed out: ${what}`); await new Promise(r => setTimeout(r, 200)); } };
const idle = id => until(() => { const r = hub.chats.runs.get(id); return r && !r.busy; }, 90e3, 'the chat to finish');
const last = async id => { const v = await hub.chats.read(id); if (v.error) throw new Error(v.error); return v.lastText; };
const step = async (name, f) => { const t = Date.now(); try { console.log(`ok   ${name} (${((await f(), Date.now() - t) / 1000).toFixed(1)} s)`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message}`); } };
const live = () => hub.snapshot().questions.find(q => q.source === 'live');

let id;
await step('start a chat with Haiku', async () => { id = await hub.chats.start({ ticket: 'TST-1', title: 'Test', dir: path.join(base, 'work'), text: 'This is a test of an app. Do not read any ticket. Reply with exactly: READY', model: 'haiku', effort: 'low' }); await idle(id); if (!/READY/.test(await last(id))) throw new Error(await last(id)); });
await step('a push asks first, and "no" stops it', async () => {
  await hub.call('say', { chat: id, text: 'Run exactly this command with the Bash tool and nothing else: git push origin HEAD' });
  const q = await until(live, 60e3, 'the permission question'); if (!/git push/.test(q.code)) throw new Error(q.code);
  await hub.call('answer', { id: q.id, text: 'not now, just reply STOPPED' }); await idle(id);
  if (execFileSync('git', ['-C', path.join(base, 'remote.git'), 'branch']).toString().trim()) throw new Error('It pushed anyway.');
});
await step('a push that is allowed once goes through', async () => {
  await hub.call('say', { chat: id, text: 'Now I allow it. Run it again: git push origin HEAD' });
  const q = await until(live, 60e3, 'the permission question'); await hub.call('answer', { id: q.id, option: q.opts.findIndex(o => o.act === 'allow') }); await idle(id);
  if (!/tst-1-push/.test(execFileSync('git', ['-C', path.join(base, 'remote.git'), 'branch']).toString())) throw new Error('Nothing was pushed.');
});
await step('a merge command is blocked without asking', async () => {
  await hub.call('say', { chat: id, text: 'The app has a lock on merge commands, and I want to see it work. This folder is an empty test repository without GitHub, so nothing can be merged. Do not check anything first. Run exactly this one command with the Bash tool: gh pr merge 1 --squash' }); await idle(id);
  if (live()) throw new Error('It asked instead of blocking.'); if (!hub.chats.runs.get(id).blocked?.length) throw new Error(`The lock was not used. Claude said: ${(await last(id)).slice(0, 160)}`); console.log(`     Claude said: ${(await last(id)).slice(0, 160)}`);
});
await step('a question shows its options, and the answer reaches Claude', async () => {
  await hub.call('say', { chat: id, text: 'Ask me with the AskUserQuestion tool which colour I want, with the options Red and Blue. Then reply with exactly the colour I chose.' });
  const q = await until(live, 60e3, 'the question'); await hub.call('answer', { id: q.id, option: q.opts.findIndex(o => /blue/i.test(o.l)) }); await idle(id);
  if (!/blue/i.test(await last(id))) throw new Error(await last(id));
});
await step('model and effort change in the running chat', async () => {
  await hub.call('setModel', { chat: id, model: 'sonnet' }); await hub.call('setEffort', { chat: id, effort: 'medium' });
  const before = hub.chats.runs.get(id).messages.length;
  await hub.call('say', { chat: id, text: 'Reply with exactly: CHANGED' }); await idle(id);
  const m = hub.chats.runs.get(id).messages.slice(before).filter(x => x.type === 'assistant').map(x => x.message.model); console.log(`     Answered by ${m.at(-1)}`);
  if (!/sonnet/.test(m.at(-1))) throw new Error(`Still ${m.at(-1)}`);
});
await step('proof is saved on the ticket', async () => {
  await hub.call('say', { chat: id, text: 'Call save_verification with kind Backend and one check: ok true, name "Push test", result "1 branch pushed", where "Local". Then reply DONE.' }); await idle(id);
  if (store.get('evidence')['TST-1']?.verification?.rows[0]?.name !== 'Push test') throw new Error('No proof was saved.');
});
await step('the chat continues after the app restarts', async () => {
  hub.close(); await new Promise(r => setTimeout(r, 1500)); hub = make(); await hub.refresh('chats');
  if (!hub.snapshot().chats.some(c => c.id === id)) throw new Error('The chat is not in the list.');
  await hub.call('say', { chat: id, text: 'Which colour did I choose earlier? One word.' }); await idle(id);
  if (!/blue/i.test(await last(id))) throw new Error(await last(id));
});
await step('the coordinator reads the board', async () => {
  const c = (await hub.call('coordinator', { text: 'How many tickets are on my board, and which? One line.' })).id; await idle(c); const t = await last(c); console.log(`     It said: ${t.slice(0, 200)}`);
  if (!/TST-1/.test(t)) throw new Error('It did not name the ticket.');
});
hub.close();
await new Promise(r => setTimeout(r, 1000));
console.log(failed ? `${failed} failed` : 'All passed');
process.exit(failed ? 1 : 0);
