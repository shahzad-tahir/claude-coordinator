// Shows the screens in a browser with made-up data, so the design can be checked without the Mac app.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Hub } from '../src/core/hub.js';
import { Store } from '../src/core/store.js';
import { GitHub } from '../src/core/github.js';
import { Linear } from '../src/core/linear.js';
import * as fake from '../test/fake.mjs';

fake.more();
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coordinator-dev-'));
const store = new Store(dir);
if (!process.env.EMPTY) for (const [k, v] of Object.entries({ org: 'acme', reviewBot: 'review-bot', branchPrefix: 'dev/', claudeProject: 'https://claude.ai/code/project/chan_01AbCdEfGhIjKlMnOpQrStUv', threadTask: 'trig_01AbCdEfGhIjKlMn' })) store.set(k, v);
const keys = { linear: process.env.NO_LINEAR ? null : 'key', thread: process.env.THREADS ? 'made-up' : null }, calls = [];
const pics = process.env.SHOTS ? process.env.SHOTS.split(',') : [];
const hub = new Hub({ store, routine: { fire: async () => ({ id: 'x', url: 'https://claude.ai/code/session_01AbCdEfGhIjKlMn' }) }, files: fake.files, activity: fake.activity, sdk: fake.sdk({ slow: Number(process.env.SLOW || 500) }), secrets: { get: k => keys[k], set: (k, v) => { keys[k] = v; } }, github: new GitHub({ org: store.get('org'), bot: store.get('reviewBot'), token: 'x', fetch: process.env.NO_GITHUB ? async () => { throw new Error('GitHub: could not connect'); } : fake.github(calls) }), linear: new Linear({ key: keys.linear, fetch: fake.linear(calls) }) });
if (pics[1]) hub.evidence.saveVerification('ABC-101', { kind: 'Frontend', note: 'These are of a test page, not the running site.', checks: [{ ok: true, name: 'Photo row tests', result: '8 passed, 0 failed', where: 'Local' }, { ok: false, name: 'Dark mode', result: 'The label is hard to read' }], not_checked: ['The PDF print page was not opened.'], screenshots: [{ path: pics[0], title: 'Photo rows before', role: 'before' }, { path: pics[1], title: 'Photo rows after', role: 'after' }] });
if (pics[1]) hub.evidence.saveArtifact('ABC-101', path.join(root, 'package.json'), 'Row counts');
const folder = (name, repo, branch, ticket, main) => ({ path: `/x/${name}`, repo, full: `acme/${repo}`, branch, ticket, main });
const folders = [folder('web', 'web', 'production', null, true), folder('web-abc101', 'web', 'dev/abc-101-camera-label', 'ABC-101'), folder('web-abc108', 'web', 'dev/abc-108-thumbnail-timeout', 'ABC-108'), folder('reports', 'reports', 'main', null, true), folder('exports', 'exports', 'main', null, true)];
const refresh = hub.refresh.bind(hub);
hub.refresh = async what => { if (what === 'folders') { hub.raw.folders = store.get('org') ? folders : []; hub.publish(); } else await refresh(what); };
hub.startTicket = async function start({ ticket, text, model, effort }) { return { chat: await this.chats.start({ ticket, title: ticket, dir: '/x/web-abc101', text, model, effort }), ticket, message: `Started a chat for ${ticket} in ~/Projects/web-${ticket.toLowerCase().replace('-', '')}.` }; };
hub.start();

const bridge = `const L=[];const S=new EventSource('events');S.onmessage=e=>{const [n,x]=JSON.parse(e.data);L.forEach(f=>f(n,x))};window.coordinator={on:f=>L.push(f),call:async(m,a)=>{const r=await(await fetch('call',{method:'POST',body:JSON.stringify([m,a],(k,x)=>x instanceof Uint8Array?{b64:x.toBase64()}:x)})).json();if(!r.ok)throw new Error(r.error);return r.value}};`;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.map': 'application/json' };
const streams = new Set();
for (const name of ['data', 'chat', 'show']) hub.on(name, x => streams.forEach(s => s.write(`data: ${JSON.stringify([name, x])}\n\n`)));
http.createServer(async (req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]).slice(1) || 'index.html';
  if (url === 'events') { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(':\n\n'); streams.add(res); req.on('close', () => streams.delete(res)); return; }
  if (url === 'calls') { res.end(JSON.stringify(calls)); return; }
  if (url === 'linear-file' || url === 'github-file') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); res.end('<svg xmlns="http://www.w3.org/2000/svg" width="560" height="200"><rect width="560" height="200" fill="#dfe9e4"/><g fill="#9db8ab"><rect x="20" y="20" width="520" height="30" rx="6"/><rect x="20" y="62" width="520" height="30" rx="6"/><rect x="20" y="104" width="520" height="30" rx="6"/><rect x="20" y="146" width="520" height="30" rx="6"/></g></svg>'); return; }
  if (url === 'attached' || url === 'chat-picture') { const q = new URL(req.url, 'http://x').searchParams, f = await hub.picture(url, k => q.get(k)).catch(() => null); res.writeHead(f ? 200 : 404, { 'content-type': f?.type || 'text/plain' }); res.end(f?.data); return; }
  if (url === 'bridge.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(bridge); return; }
  if (url === 'call') {
    let body = ''; for await (const c of req) body += c;
    const [m, a] = JSON.parse(body, (k, x) => (x?.b64 ? Buffer.from(x.b64, 'base64') : x));
    let out;
    try { out = { ok: true, value: m === 'ui.ready' ? hub.snapshot() : m.startsWith('ui.') ? null : await hub.call(m, a) }; } catch (e) { out = { ok: false, error: e.message }; }
    res.end(JSON.stringify(out)); return;
  }
  try {
    const file = url.startsWith('files/') ? hub.evidence.resolve(url.slice(6)) : path.join(root, 'dist', path.normalize(url));
    let data = fs.readFileSync(file);
    if (file.endsWith('.html')) data = data.toString().replace('<script type="module"', '<script src="bridge.js"></script><script type="module"');
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }); res.end(data);
  } catch { res.writeHead(404); res.end(); }
}).listen(Number(process.env.PORT || 4177), '127.0.0.1', () => console.log(`Open http://127.0.0.1:${process.env.PORT || 4177}`));
