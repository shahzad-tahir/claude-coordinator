import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deflateSync, crc32 } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { Attachments, kindOf, partsOf, splitFiles, MAX_FILE } from '../src/core/attachments.js';
import { readMessages } from '../src/core/transcript.js';
import { Hub } from '../src/core/hub.js';
import { Store } from '../src/core/store.js';
import { GitHub } from '../src/core/github.js';
import { Linear } from '../src/core/linear.js';
import { loginPath } from '../src/core/shell.js';
import * as fake from './fake.mjs';

await loginPath(); // asks the login shell once, which can take longer than the waits below

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'coordinator-att-'));
function png(w, h) {
  const part = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc32(b)); return Buffer.concat([l, b, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 0], 8);
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), part('IHDR', head), part('IDAT', deflateSync(Buffer.alloc((w + 1) * h, 120))), part('IEND', Buffer.alloc(0))]);
}
function pdf(n) {
  const page = i => `${i + 3} 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\n`;
  return Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count ${n}/Kids[${Array.from({ length: n }, (_, i) => `${i + 3} 0 R`).join(' ')}]>>endobj\n${Array.from({ length: n }, (_, i) => page(i)).join('')}trailer<</Root 1 0 R>>\n%%EOF`);
}
const waitFor = async f => { for (let i = 0; i < 300; i++) { const x = await f(); if (x) return x; await new Promise(r => setTimeout(r, 10)); } throw new Error(`Timed out: ${f}`); };
async function app() {
  const sdk = fake.sdk(), store = new Store(dir());
  const hub = new Hub({ store, sdk, files: fake.files, activity: fake.activity, secrets: { get: () => 'k', set() {} }, github: new GitHub({ org: 'acme', bot: 'review-bot', token: 'x', fetch: fake.github([]) }), linear: new Linear({ key: 'k', fetch: fake.linear([]) }) });
  hub.raw.folders = [{ path: '/x/web-abc107', repo: 'web', full: 'acme/web', branch: 'dev/abc-107-x', ticket: 'ABC-107', main: false }];
  const real = hub.refresh.bind(hub); hub.refresh = async w => (w === 'folders' ? undefined : real(w));
  for (const w of ['github', 'chats', 'linear']) await hub.refresh(w);
  return { hub, sdk, store };
}

test('knows a file by its first bytes and refuses what Claude cannot take', async () => {
  assert.deepEqual([png(2, 2), Buffer.from([0xff, 0xd8, 0xff, 0]), Buffer.from('GIF89a'), Buffer.from('RIFF1234WEBP'), Buffer.from('II*\0'), Buffer.from('\0\0\0\x18ftypheic'), pdf(1), Buffer.from('a,b')].map(b => kindOf(b)), ['png', 'jpeg', 'gif', 'webp', 'tiff', 'heic', 'pdf', 'file']);
  const a = new Attachments(dir());
  await assert.rejects(a.add({ name: 'empty.txt', data: Buffer.alloc(0) }), /is empty/);
  await assert.rejects(a.add({ name: 'big.zip', data: Buffer.alloc(MAX_FILE + 1) }), /up to 50 MB/);
  await assert.rejects(a.add({ name: 'clip.mov', data: Buffer.from('x') }), /video or sound/);
  await assert.rejects(a.add({ name: 'x.png', data: Buffer.from('\x89PNG broken', 'latin1') }), /could not be read as a picture/);
  assert.equal(fs.readdirSync(a.wait).length, 0);
});
test('makes large and unusual pictures fit for Claude', async () => {
  const d = dir(), a = new Attachments(d), tiff = path.join(d, 't.tiff'), src = path.join(d, 's.png');
  fs.writeFileSync(src, png(40, 30)); execFileSync('/usr/bin/sips', ['-s', 'format', 'tiff', src, '--out', tiff], { stdio: 'ignore' });
  const list = [await a.add({ name: 'Screenshot', data: png(40, 30) }), await a.add({ name: 'wide.png', data: png(6000, 1500) }), await a.add({ name: 'scan.tiff', data: fs.readFileSync(tiff) })];
  assert.deepEqual(list.map(x => x.kind), ['picture', 'picture', 'picture']);
  const { blocks } = a.prepare(list.map(x => x.id), 'c1'), b = blocks.map(x => Buffer.from(x.source.data, 'base64'));
  assert.deepEqual(blocks.map(x => x.source.media_type), ['image/png', 'image/png', 'image/png']);
  assert.ok(b[0].equals(png(40, 30)));
  assert.deepEqual([b[1].readUInt32BE(16), b[1].readUInt32BE(20)], [2576, 644]);
});
test('sends short PDFs whole and everything else as a file of that chat', async () => {
  const d = dir(), a = new Attachments(d), add = (name, data) => a.add({ name, data }), few = await add('few.pdf', pdf(3)), many = await add('many.pdf', pdf(101)), csv = await add('rows (1).csv', Buffer.from('a,b\n1,2'));
  assert.deepEqual([few.kind, many.kind, csv.kind], ['pdf', 'file', 'file']);
  const { blocks, note } = a.prepare([few.id, many.id, csv.id], 'c1');
  assert.deepEqual(blocks.map(b => [b.type, b.source.media_type, b.title]), [['document', 'application/pdf', 'few.pdf']]);
  assert.deepEqual(splitFiles(`Look at this.\n\n${note}`), { text: 'Look at this.', files: ['many.pdf', 'rows 1.csv'] });
  const at = note.split('\n')[2].match(/^(\/.*) \(/)[1];
  assert.equal(path.dirname(at), path.join(d, 'attachments', 'c1'));
  assert.equal(fs.readFileSync(at, 'utf8'), 'a,b\n1,2');
  assert.throws(() => a.prepare([many.id], 'co', { inline: true }), /cannot open many.pdf/);
  assert.equal(a.prepare([csv.id], 'co', { inline: true }).blocks[0].source.data, 'a,b\n1,2');
  assert.throws(() => a.prepare(Array(21).fill(csv.id), 'c1'), /at most 20/);
  a.clean(new Set(), Date.now() + 29 * 864e5); assert.ok(fs.existsSync(at));
  a.clean(new Set(['c1']), Date.now() + 31 * 864e5); assert.ok(fs.existsSync(at));
  a.clean(new Set(), Date.now() + 31 * 864e5); assert.ok(!fs.existsSync(at));
});
test('a chat gets the pictures, and shows them again after a restart', async () => {
  const { hub, sdk } = await app(), add = (name, data) => hub.call('attach', { name, data });
  const one = await add('Screenshot', png(30, 20)), file = await add('notes.txt', Buffer.from('hello'));
  const { chat } = await hub.call('startTicket', { ticket: 'ABC-107', repo: 'web', text: '', files: [one.id, file.id] });
  const said = await waitFor(() => sdk.log.find(x => x.id === chat && x.said)?.said);
  assert.deepEqual(said.map(b => b.type), ['image', 'text']);
  assert.match(said[1].text, /^<attached-files>\n\/.*notes\.txt \(notes\.txt, 5 bytes\)\n<\/attached-files>$/);
  assert.deepEqual(sdk.log.find(x => x.options?.sessionId === chat).options.additionalDirectories, [path.join(hub.store.dir, 'attachments', chat)]);
  const look = async () => { const m = (await hub.chats.read(chat)).items[0]; return [m, await hub.picture('chat-picture', k => ({ chat, message: m.id, i: 0 })[k])]; };
  let [m, p] = await look();
  assert.deepEqual([m.text, m.att], ['', [{ i: 0, kind: 'picture' }, { kind: 'file', name: 'notes.txt' }]]);
  assert.ok(p.data.equals(png(30, 20)));
  await assert.rejects(async () => hub.chats.attachments.get(one.id), /is gone/);
  await waitFor(() => !hub.chats.runs.get(chat).busy); hub.chats.runs.get(chat).close(); await waitFor(() => !hub.chats.runs.has(chat));
  [m, p] = await look();
  assert.equal(m.att.length, 2); assert.ok(p.data.equals(png(30, 20))); assert.equal(p.type, 'image/png');
  hub.close();
});
test('an answer to a running chat carries the path of the picture', async () => {
  const { hub, sdk } = await app(), { chat } = await hub.call('startTicket', { ticket: 'ABC-107', repo: 'web', text: 'ask me' });
  const q = await waitFor(() => hub.snapshot().questions.find(x => x.chat === chat && x.source === 'live')), x = await hub.call('attach', { name: 'Screenshot', data: png(30, 20) });
  await hub.call('answer', { id: q.id, text: 'This one', files: [x.id] });
  const end = await waitFor(async () => (await hub.chats.read(chat)).lastText?.startsWith('I use') && (await hub.chats.read(chat)).lastText);
  const at = end.match(/\n(\/.*\.png) \(Screenshot, /)[1];
  assert.ok(fs.readFileSync(at).equals(png(30, 20))); assert.equal(hub.store.get('answered').at(-1).answer, 'This one'); assert.ok(sdk.log.length);
  hub.close();
});
test('finds pictures in chat files, also in those of a project', () => {
  const img = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AA==' } }, u = content => ({ type: 'user', uuid: 'u', message: { content } });
  assert.deepEqual(readMessages([u([img])]).items, [{ who: 'you', text: '', id: 'u', att: [{ i: 0, kind: 'picture' }] }]);
  const wake = readMessages([u([{ type: 'text', text: '<wake reason="mention"><message from="human">Look</message></wake>' }, img])], { project: true }).items;
  assert.deepEqual(wake, [{ who: 'you', text: 'Look', id: 'u', att: [{ i: 1, kind: 'picture' }] }]);
  assert.deepEqual(partsOf([{ type: 'image', source: { type: 'base64', media_type: 'text/html', data: '' } }, { type: 'image', source: { type: 'url', url: 'https://x' } }, { type: 'tool_result', content: [img] }]), []);
});
