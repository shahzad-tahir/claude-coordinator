import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { said } from './transcript.js';
import { threadOf } from './claude-link.js';

const HEAD = 512 * 1024, TAIL = 256 * 1024;
const known = new Map(); // file -> { at, row }

async function part(file, size, from, length) {
  const h = await fs.open(file);
  try {
    const { buffer, bytesRead } = await h.read(Buffer.alloc(Math.min(length, size)), 0, Math.min(length, size), from);
    return buffer.subarray(0, bytesRead).toString('utf8');
  } finally { await h.close(); }
}
// The first and last line of a part can be cut in half, so lines that are not JSON are left out.
const lines = text => text.split('\n').flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } });

// What the start and the end of a file say about a chat. Only a project's chat gets a full row, the SDK lists the others.
async function look(file, id, stat) {
  const head = await part(file, stat.size, 0, HEAD), first = lines(head), one = k => first.find(r => r[k])?.[k];
  const row = { sessionId: id, project: head.includes('"projectsSession":true'), entry: one('entrypoint') || null, sub: first.find(r => r.type === 'user' || r.type === 'assistant')?.isSidechain === true, cwd: one('cwd'), lastModified: stat.mtimeMs };
  if (!row.project) return row;
  const tail = stat.size > HEAD ? await part(file, stat.size, Math.max(0, stat.size - TAIL), TAIL) : '';
  const rows = [...first, ...lines(tail)];
  const last = k => rows.findLast(r => r[k])?.[k];
  return {
    ...row, link: threadOf(rows), file, createdAt: Date.parse(rows.find(r => r.timestamp)?.timestamp) || stat.birthtimeMs,
    cwd: last('cwd'), gitBranch: last('gitBranch'), customTitle: last('customTitle'), summary: last('aiTitle'),
    firstPrompt: rows.filter(r => r.type === 'user' && !r.isMeta).map(r => said(r.message?.content).filter(x => !x.from).map(x => x.text).join('\n')).find(Boolean) || '',
  };
}

const ROOT = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');

// The messages of a chat from before Claude summarized it. The list that the SDK returns starts at the last summary.
export async function earlier(id, after, root = ROOT) {
  const have = new Set(after.map(m => m.uuid));
  for (const d of await fs.readdir(root).catch(() => [])) {
    const text = await fs.readFile(path.join(root, d, `${id}.jsonl`), 'utf8').catch(() => null);
    if (text == null) continue;
    const rows = lines(text), end = rows.findLastIndex(r => r.subtype === 'compact_boundary');
    return rows.slice(0, end).filter(r => (r.type === 'user' || r.type === 'assistant') && !r.isSidechain && !have.has(r.uuid) && have.add(r.uuid));
  }
  return [];
}

// Every chat file on this Mac with what the SDK's list does not say: who started it, and whether it belongs to a Claude project.
// `keep` are chats that stay known however old they are.
export async function chatFiles({ days, keep = new Set(), root = ROOT }) {
  const out = [];
  const dirs = await fs.readdir(root).catch(() => []);
  await Promise.all(dirs.map(async d => {
    for (const name of await fs.readdir(path.join(root, d)).catch(() => [])) {
      const id = name.slice(0, -6), file = path.join(root, d, name);
      if (!name.endsWith('.jsonl')) continue;
      try {
        const stat = await fs.stat(file);
        if (Date.now() - stat.mtimeMs > days * 864e5 && !keep.has(id)) continue;
        const old = known.get(file);
        // The start of a file never changes, so only a project's chat is looked at again.
        if (!old || (old.row.project && old.at !== stat.mtimeMs) || (!old.row.entry && old.at !== stat.mtimeMs)) known.set(file, { at: stat.mtimeMs, row: await look(file, id, stat) });
        out.push({ ...known.get(file).row, lastModified: stat.mtimeMs });
      } catch { /* gone or not readable */ }
    }
  }));
  return out;
}

// Runs that nobody talks in, with the reason. Decided by what the files say, never by the title.
const TMP = [os.tmpdir(), `/private${os.tmpdir()}`].map(d => `${d.replace(/\/$/, '')}/coordinator-`);
export function automatic({ used, project, entry, sub, hand, cwd }) {
  if (used) return null; // whatever the app started or wrote to is always shown
  if (sub) return 'Helper of another chat';
  if (TMP.some(t => cwd?.startsWith(t))) return 'Test of this app';
  if (project || hand || !/^sdk/.test(entry || '')) return null;
  return 'Started by a program';
}
