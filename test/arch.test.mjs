import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { archs, foreign, wrongNode } from '../scripts/arch.mjs';

const ARM = 0x0100000c, INTEL = 0x01000007;
const thin = cpu => { const b = Buffer.alloc(32); b.writeUInt32LE(0xfeedfacf, 0); b.writeUInt32LE(cpu, 4); return b; };
const fat = (...cpus) => { const b = Buffer.alloc(8 + cpus.length * 20); b.writeUInt32BE(0xcafebabe, 0); b.writeUInt32BE(cpus.length, 4); cpus.forEach((c, i) => b.writeUInt32BE(c, 8 + i * 20)); return b; };

test('finds parts of the app that only run translated', () => {
  assert.deepEqual([archs(thin(ARM)), archs(thin(INTEL)), archs(fat(INTEL, ARM))], [['arm64'], ['x64'], ['x64', 'arm64']]);
  assert.deepEqual([archs(Buffer.from('#!/bin/sh\necho')), archs(Buffer.from('cafebabe00000041', 'hex')), archs(Buffer.alloc(0))], [null, null, null]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coordinator-arch-')); fs.mkdirSync(path.join(dir, 'in'));
  for (const [n, b] of [['good', thin(ARM)], ['in/both', fat(INTEL, ARM)], ['in/old', thin(INTEL)], ['text', 'x']]) fs.writeFileSync(path.join(dir, n), b);
  assert.deepEqual(foreign(dir, 'arm64'), ['in/old (x64)']);
});
test('refuses an Intel Node on Apple silicon, unless the processor was chosen', () => {
  assert.match(wrongNode({ arch: 'x64', chip: '1\n' }), /arm64/);
  for (const x of [{ arch: 'arm64', chip: '1\n' }, { arch: 'x64', chip: '' }, { arch: 'x64', chip: '0\n' }, { arch: 'x64', chip: '1\n', chosen: 'x64' }]) assert.equal(wrongNode(x), null);
});
