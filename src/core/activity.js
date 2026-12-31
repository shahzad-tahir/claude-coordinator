import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { said } from './transcript.js';
import { cut, ownWords, plain, ticketsIn } from './text.js';

const ROOT = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
const PART = 1 << 20, BREAK = 10 * 6e4; // A break of more than ten minutes ends a stretch of work.
const VERSION = 3, FIRST = 3; // the first messages of a person say what a chat is about
export const SUMMARY = /^This session is being continued from a previous conversation/;

// Adds one time to a list of stretches [from, to]. Times come almost in order, so the search starts at the end.
export function add(spans, at) {
  let i = spans.length - 1;
  while (i >= 0 && spans[i][0] > at) i--;
  const a = spans[i], b = spans[i + 1];
  if (a && at <= a[1]) return;
  if (a && at - a[1] <= BREAK) { a[1] = at; if (b && b[0] - at <= BREAK) { a[1] = b[1]; spans.splice(i + 1, 1); } } else if (b && b[0] - at <= BREAK) b[0] = at; else spans.splice(i + 1, 0, [at, at]);
}

// What the messages of each chat on this Mac say: when it was active, which tickets it names, its last line and its words.
// Files only grow, so each one is read once and then only its new part.
export class Activity {
  constructor(dir, root = ROOT) { this.file = dir && path.join(dir, 'chat-times.json'); this.words = dir && path.join(dir, 'chat-words'); this.root = root; this.known = null; }

  get(id) { return this.known?.[id] || null; }

  async files() {
    const out = new Map();
    for (const d of await fs.readdir(this.root).catch(() => [])) for (const n of await fs.readdir(path.join(this.root, d)).catch(() => [])) if (n.endsWith('.jsonl')) out.set(n.slice(0, -6), path.join(this.root, d, n));
    return out;
  }

  // Reads what is new in the files of these chats. Says whether anything changed.
  async update(ids) {
    if (this.busy) return false;
    this.busy = true;
    try {
      if (!this.known) { const x = JSON.parse(await fs.readFile(this.file, 'utf8').catch(() => '{}')); this.known = x.v === VERSION ? x.chats : {}; }
      if (this.words) await fs.mkdir(this.words, { recursive: true, mode: 0o700 });
      const files = await this.files();
      let changed = false;
      for (const id of ids) if (files.has(id)) try { changed = await this.read(id, files.get(id)) || changed; } catch { /* gone or not readable */ }
      for (const id of Object.keys(this.known)) if (!files.has(id)) { delete this.known[id]; changed = true; if (this.words) await fs.rm(path.join(this.words, id), { force: true }); }
      if (changed && this.file) { await fs.writeFile(`${this.file}.tmp`, JSON.stringify({ v: VERSION, chats: this.known }), { mode: 0o600 }); await fs.rename(`${this.file}.tmp`, this.file); }
      return changed;
    } catch { this.known ||= {}; return false; } finally { this.busy = false; }
  }

  async read(id, file) {
    const { size } = await fs.stat(file);
    let x = this.known[id];
    if (!x || x.file !== file || size < x.pos) { x = { file, pos: 0, spans: [], n: 0, model: null, asked: 0, first: [], prs: [], named: {}, hand: false, say: null }; if (this.words) await fs.rm(path.join(this.words, id), { force: true }); }
    if (size === x.pos || size === x.size) return false;
    const h = await fs.open(file), words = [];
    try {
      let rest = [], at = x.pos;
      while (at < size) {
        const { buffer, bytesRead } = await h.read(Buffer.allocUnsafe(Math.min(PART, size - at)), 0, Math.min(PART, size - at), at);
        if (!bytesRead) break;
        at += bytesRead;
        const part = buffer.subarray(0, bytesRead), end = part.lastIndexOf(10);
        if (end < 0) { rest.push(part); continue; }
        const whole = Buffer.concat([...rest, part.subarray(0, end)]);
        rest = [part.subarray(end + 1)];
        x.pos = at - (bytesRead - end - 1);
        for (const l of whole.toString('utf8').split('\n')) this.line(x, l, words);
      }
      x.size = size;
    } finally { await h.close(); }
    if (words.length && this.words) await fs.appendFile(path.join(this.words, id), `${words.join('\n')}\n`, { mode: 0o600 });
    this.known[id] = x;
    return true;
  }

  line(x, l, words) {
    if (!/"type":"(user|assistant)"/.test(l)) return;
    let r; try { r = JSON.parse(l); } catch { return; }
    if ((r.type !== 'user' && r.type !== 'assistant') || r.isMeta || r.isSidechain) return;
    const at = Date.parse(r.timestamp);
    if (at) { x.n++; add(x.spans, at); }
    if (r.type === 'assistant' && /^claude-/.test(r.message?.model || '')) x.model = r.message.model;
    const content = r.message?.content;
    if (!content || r.isCompactSummary || (r.type === 'user' && Array.isArray(content) && content.some(b => b.type === 'tool_result'))) return;
    const said_ = r.type === 'user' ? said(content) : [{ text: typeof content === 'string' ? content : content.filter(b => b.type === 'text').map(b => b.text).join('\n\n'), from: 'Claude' }];
    for (const { text, from } of said_) {
      if (!text.trim() || SUMMARY.test(text)) continue;
      // A report of Claude that a person pasted names tickets and pull requests, but the chat is not about them.
      const you = !from, own = you ? ownWords(text) : '', mine = new Set(ticketsIn(own)), tickets = ticketsIn(text);
      if (you) {
        x.asked++;
        if (r.entrypoint && !/^sdk/.test(r.entrypoint)) x.hand = true;
        if (x.asked <= FIRST) x.first = [...new Set([...x.first, ...mine])].slice(0, 12);
        for (const m of own.matchAll(/github\.com\/[\w.-]+\/([\w.-]+)\/pull\/(\d+)/g)) { const k = `${m[1]}#${m[2]}`; if (!x.prs.includes(k) && x.prs.length < 20) x.prs.push(k); }
      }
      for (const t of tickets) if (x.named[t] || Object.keys(x.named).length < 80) (x.named[t] ||= [0, 0])[mine.has(t) ? 0 : 1]++;
      x.say = { you, text: cut(plain(text), 160) };
      words.push(plain(text).replace(/\s+/g, ' ').slice(0, 40000));
    }
  }

  // The chats whose messages hold these words, each with the piece of text around them. All words must be there, best as one phrase.
  async search(text, ids) {
    const q = String(text || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (q.length < 3 || !this.words) return {};
    const parts = q.split(' '), out = {};
    await Promise.all(ids.map(async id => {
      const raw = await fs.readFile(path.join(this.words, id), 'utf8').catch(() => ''), low = raw.toLowerCase();
      let at = low.lastIndexOf(q), n = q.length;
      if (at < 0) { if (parts.length < 2 || !parts.every(p => low.includes(p))) return; n = Math.max(...parts.map(p => p.length)); at = low.lastIndexOf(parts.find(p => p.length === n)); }
      const from = Math.max(raw.lastIndexOf('\n', at) + 1, at - 60), end = raw.indexOf('\n', at), to = Math.min(end < 0 ? raw.length : end, at + n + 90);
      out[id] = `${from > raw.lastIndexOf('\n', at) + 1 ? '...' : ''}${raw.slice(from, to).trim()}${to < (end < 0 ? raw.length : end) ? '...' : ''}`;
    }));
    return out;
  }
}
