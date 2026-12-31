import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Activity, add } from '../src/core/activity.js';

const M = 6e4, now = new Date(2026, 11, 31, 14, 0).getTime();

test('puts message times together into stretches of work', () => {
  const s = []; for (const x of [0, 5, 9, 30, 32, 21, 100]) add(s, x * M);
  assert.deepEqual(s.map(x => x.map(y => y / M)), [[0, 9], [21, 32], [100, 100]]);
  add(s, 15 * M); assert.deepEqual(s.map(x => x.map(y => y / M)), [[0, 32], [100, 100]]);
});
test('reads a chat file once and then only its new part, also when a line is only half written', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'coordinator-act-')), dir = path.join(root, 'p'), f = path.join(dir, 'a.jsonl'); fs.mkdirSync(dir);
  const line = (at, x = {}) => JSON.stringify({ type: 'user', timestamp: new Date(now + at * M).toISOString(), message: {}, ...x }), a = new Activity(root, root);
  fs.writeFileSync(f, `${line(0)}\n${line(500, { isMeta: true })}\n${line(600, { type: 'system' })}\n${line(4, { type: 'assistant', message: { model: 'claude-opus-5-6' } })}\n${line(60).slice(0, 30)}`);
  assert.equal(await a.update(['a', 'gone']), true);
  assert.deepEqual([a.get('a').spans, a.get('a').model, a.get('a').n, a.get('gone')], [[[now, now + 4 * M]], 'claude-opus-5-6', 2, null]);
  assert.equal(await a.update(['a']), false);
  fs.appendFileSync(f, `${line(60).slice(30)}\n`);
  assert.equal(await a.update(['a']), true);
  assert.deepEqual([a.get('a').spans.length, a.get('a').n], [2, 3]);
  const b = new Activity(root, root); assert.equal(await b.update(['a']), false); assert.equal(b.get('a').n, 3);
  fs.writeFileSync(f, `${line(1)}\n`); await b.update(['a']); assert.equal(b.get('a').n, 1);
});
