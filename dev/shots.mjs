// Takes pictures of the running app. Start it with --remote-debugging-port=9333 first.
//   node dev/shots.mjs <folder> [screen ...]
import fs from 'node:fs';
import path from 'node:path';

const [out, ...only] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const pages = await (await fetch('http://127.0.0.1:9333/json')).json();
const page = pages.find(p => p.url.endsWith('index.html'));
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => { ws.onopen = r; });
let n = 0; const wait = new Map(), logs = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { wait.get(m.id)?.(m.result || m.error); wait.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') logs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') logs.push(m.params.entry.text); };
const cdp = (method, params = {}) => new Promise(r => { wait.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async x => (await cdp('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.value;
await cdp('Runtime.enable'); await cdp('Log.enable');
const click = text => js(`(() => { const x = [...document.querySelectorAll('button,a')].find(b => b.offsetParent && b.textContent.trim().startsWith(${JSON.stringify(text)})); x?.click(); return !!x; })()`);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const shot = async name => { await sleep(1300); const { data } = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(data, 'base64')); console.log(name, '-', await js(`document.querySelector('h1')?.textContent`)); };
const go = { needs: () => click('Needs you'), reviews: async () => { await click('Needs you'); await js(`[...document.querySelectorAll('main button')].find(b => /Reviews$/.test(b.textContent.trim()))?.click()`); }, comments: async () => js(`[...document.querySelectorAll('main button')].find(b => /Comments$/.test(b.textContent.trim()))?.click()`), board: () => click('Board'), ticket: async () => { await click('Board'); await sleep(500); await js(`document.querySelector('.brd .g button.r')?.click()`); }, chat: async () => { await go.ticket(); await sleep(800); await click('Show full chat'); await sleep(2500); }, live: () => click('Live'), prs: () => click('Pull requests'), pr: async () => { await click('Pull requests'); await sleep(600); await js(`document.querySelector('main button.pr')?.click()`); await sleep(3500); }, history: () => click('History'), dash: () => click('Dashboard'), chats: () => click('Chats'), conn: () => click('Connections'), project: async () => { await click('Board'); await sleep(500); await js(`[...document.querySelectorAll('.brd .g > div')].find(r => r.textContent.includes('Claude project'))?.querySelector('button.r')?.click()`); await sleep(800); await click('Show full chat'); await sleep(2500); }, dark: async () => { await js(`document.querySelector('[aria-label="Use dark colours"]')?.click()`); await click('Board'); } };
for (const k of only.length ? only : Object.keys(go)) { await go[k](); await shot(k); if (k === 'chat' || k === 'project') await click('Close') || await js(`document.querySelector('[aria-label="Close chat"]')?.click()`); }
console.log(logs.length ? `Errors:\n${[...new Set(logs)].join('\n')}` : 'No errors in the window');
ws.close();
