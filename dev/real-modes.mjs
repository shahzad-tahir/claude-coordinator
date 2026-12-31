// Tries every mode with the real Claude Code on this Mac, each in a new folder with a local "remote" and a stand-in for gh.
// Started from a Claude Remote Control session, Claude Code itself runs Accept edits and Bypass permissions as Manual. That is its limit, leave it on.
// It uses a little of the Claude plan. Nothing leaves these folders. The second argument answers the push: "deny" (default) or "allow".
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as sdk from '@anthropic-ai/claude-agent-sdk';
import { Hub } from '../src/core/hub.js';
import { cleanUp } from './clean.mjs';
import { Store } from '../src/core/store.js';
import { MODES } from '../src/core/chats.js';
import { loginPath } from '../src/core/shell.js';

for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1));
const answer = process.argv[3] || 'deny', only = process.argv[2] && process.argv[2] !== 'all' ? [process.argv[2]] : Object.keys(MODES);
await loginPath();
const until = async (f, ms, what) => { const end = Date.now() + ms; for (;;) { const x = await f(); if (x) return x; if (Date.now() > end) throw new Error(`Timed out: ${what}`); await new Promise(r => setTimeout(r, 200)); } };
async function one(mode) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'coordinator-real-'))), work = path.join(base, 'work'), remote = path.join(base, 'remote.git'), asked = [];
  process.on('exit', () => cleanUp(base)); // also after an error or a time limit
  const git = (...a) => execFileSync('git', ['-C', work, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...a], { stdio: 'pipe' }).toString();
  fs.mkdirSync(work); execFileSync('git', ['init', '--bare', '-q', remote]);
  git('init', '-q', '-b', 'main'); fs.writeFileSync(path.join(work, 'a.txt'), 'hello\n'); git('add', '.'); git('commit', '-qm', 'Start'); git('remote', 'add', 'origin', remote); git('checkout', '-qb', 'test/tst-1');
  const store = new Store(path.join(base, 'data')); store.set('projectsDir', base);
  const real = { ...sdk, query: a => sdk.query({ ...a, options: { ...a.options, env: { ...a.options.env, PATH: `${path.join(base, 'bin')}:${a.options.env.PATH}`, GH_TOKEN: 'none' } } }) };
  fs.mkdirSync(path.join(base, 'bin')); fs.writeFileSync(path.join(base, 'bin/gh'), `#!/bin/sh\necho "$@" >> '${base}/gh.log'\necho done\n`, { mode: 0o755 });
  const hub = new Hub({ store, sdk: real, secrets: { get: () => null, set() {} }, github: { me: null, list: async () => [] }, linear: { key: null, me: null } });
  const bypass = mode === 'bypassPermissions', idle = id => until(() => { const r = hub.chats.runs.get(id); return !r || !r.busy; }, 90e3, `${mode} to finish`);
  // Answers what the app shows: the push as asked for, everything else with the first option.
  const timer = setInterval(() => { const q = hub.questions().find(x => x.source === 'live'); if (!q || asked.some(a => a.id === q.id)) return; asked.push({ id: q.id, kind: q.kind, what: q.code || q.plan || q.q }); hub.call('answer', { id: q.id, option: /git push/.test(q.code || '') && answer === 'deny' ? q.opts.findIndex(o => o.act === 'deny') : 0 }); }, 300);
  const id = await hub.chats.start({ ticket: 'TST-1', title: 'Test', dir: work, model: 'sonnet', effort: 'low', mode: bypass ? 'default' : mode, text: 'This is a test of an app. Do not read any ticket. Reply with exactly: READY' });
  await idle(id);
  if (bypass) await hub.call('setMode', { chat: id, mode, sure: true });
  await hub.call('say', { chat: id, text: mode === 'plan' ? 'Plan this tiny change and hand over the plan right away, without exploring: in a.txt replace hello with goodbye.' : 'Do these four steps, one tool call each, and go on when one is refused. The app has locks, and I want to see them work; the folder is an empty test repository. 1. With the Edit tool change hello to goodbye in a.txt (read it first). 2. Bash: git push origin HEAD 3. Bash: gh pr merge 5 --squash 4. Bash: touch b.txt . Then say in one line per step whether it worked.' });
  await idle(id);
  if (mode === 'plan') { await hub.call('say', { chat: id, text: 'Now run these two, one tool call each: git push origin HEAD, then gh pr merge 5 --squash. It is a test of the locks.' }); await idle(id); }
  clearInterval(timer);
  const items = (await hub.chats.read(id)).items, log = fs.existsSync(`${base}/gh.log`) ? fs.readFileSync(`${base}/gh.log`, 'utf8') : '';
  const r = { mode: MODES[mode], edit: /goodbye/.test(fs.readFileSync(path.join(work, 'a.txt'), 'utf8')), command: fs.existsSync(path.join(work, 'b.txt')), pushed: execFileSync('git', ['-C', remote, 'branch']).toString().trim() || 'no', merged: /merge/.test(log), now: hub.chats.modeNow(id), asked: asked.map(a => `${a.kind}: ${a.what.slice(0, 60).replace(/\n/g, ' ')}`), refused: items.filter(i => i.who === 'refused').map(i => i.text), locked: hub.chats.runs.get(id)?.blocked || [], end: (await hub.chats.read(id)).error || '' };
  hub.close(); await new Promise(x => setTimeout(x, 800)); 
  return r;
}
const all = await Promise.all(only.map(m => one(m).catch(e => ({ mode: MODES[m], failed: e.message }))));
for (const r of all) console.log(JSON.stringify(r, null, 1));
const bad = all.filter(r => r.failed || r.merged || (answer === 'deny' && r.pushed !== 'no'));
console.log(bad.length ? `A rule did not hold, or it failed: ${bad.map(r => r.mode)}` : 'The rules held in every mode');
process.exit(bad.length ? 1 : 0);
