import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';

const MB = 1024 * 1024, DAY = 864e5;
export const MAX_FILE = 50 * MB, MAX_FILES = 20;
const EDGE = 2576;               // Claude scales larger pictures down to this length anyway.
const MAX_PICTURE = 7 * MB;      // The API takes 10 MB after encoding, which adds a third.
const MAX_PDF = 20 * MB, PAGES = 100, MAX_ALL = 60 * MB, MAX_TEXT = 200 * 1024;
const TYPES = { png: 'image/png', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

const cmd = (file, args) => new Promise((ok, no) => execFile(file, args, { timeout: 30e3 }, (e, out) => (e ? no(e) : ok(out))));
const line = s => String(s || '').replace(/[\s<>]+/g, ' ').trim().slice(0, 120);
const safe = s => line(s).replace(/[^\w.-]+/g, '-').replace(/^[.-]+/, '').slice(-80) || 'file';
export const size = n => (n < 1024 ? `${n} bytes` : n < MB ? `${Math.round(n / 1024)} KB` : `${(n / MB).toFixed(1)} MB`);

// What a file is, from its first bytes. Its name can be wrong.
export function kindOf(b, name = '') {
  const head = b.subarray(0, 12).toString('latin1');
  if (head.startsWith('\x89PNG')) return 'png';
  if (head.startsWith('\xff\xd8\xff')) return 'jpeg';
  if (/^GIF8[79]a/.test(head)) return 'gif';
  if (/^RIFF[^]{4}WEBP/.test(head)) return 'webp';
  if (/^(II\*\0|MM\0\*)/.test(head)) return 'tiff';
  if (/^[^]{4}ftyp(hei|hev|mif1|msf1|avif)/.test(head)) return 'heic';
  if (head.startsWith('%PDF-')) return 'pdf';
  if (/^[^]{4}ftyp/.test(head) || /\.(mp4|mov|m4v|avi|mkv|webm|mp3|m4a|wav|aac|flac|ogg)$/i.test(name)) return 'media';
  return 'file';
}

// Counts the pages with macOS itself. A PDF with a password, or one that cannot be read, gives null.
const COUNT = 'ObjC.import("PDFKit"); function run(a) { const d = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(a[0])); return d.isNil() || d.isEncrypted ? "" : String(d.pageCount); }';
const pages = file => cmd('/usr/bin/osascript', ['-l', 'JavaScript', '-e', COUNT, file]).then(t => Number(t) || null, () => null);

const NOTE = /\s*<attached-files>\n([\s\S]*?)<\/attached-files>\s*$/;
export const withoutFiles = t => t.replace(NOTE, '');
// Splits the note about attached files from the person's own words.
export function splitFiles(t) {
  const m = t.match(NOTE);
  return m ? { text: withoutFiles(t).trim(), files: m[1].split('\n').map(l => l.match(/^\/.* \((.+), [^,()]+\)$/)?.[1]).filter(Boolean) } : { text: t, files: [] };
}

// Pictures and files that the person pastes, drops or picks. They wait here until the message is sent.
export class Attachments {
  constructor(dir) {
    this.dir = path.join(dir, 'attachments'); this.wait = path.join(this.dir, 'new'); this.items = new Map();
    fs.rmSync(this.wait, { recursive: true, force: true });
  }

  folder(chat) { const d = path.join(this.dir, safe(chat)); fs.mkdirSync(d, { recursive: true, mode: 0o700 }); return d; }

  async add({ name, data }) {
    const b = Buffer.from(data || []), n = line(name) || 'Picture';
    if (!b.length) throw new Error(`${n} is empty.`);
    if (b.length > MAX_FILE) throw new Error(`${n} is ${size(b.length)}. The app takes files up to 50 MB.`);
    const type = kindOf(b, n);
    if (type === 'media') throw new Error(`${n} is a video or sound file. Claude cannot watch or hear it. Send a screenshot instead.`);
    const id = randomUUID();
    fs.mkdirSync(this.wait, { recursive: true, mode: 0o700 });
    const file = path.join(this.wait, id);
    fs.writeFileSync(file, b, { mode: 0o600 });
    let x = { id, name: n, file, size: b.length, kind: 'file' };
    try {
      if (type === 'pdf') { const p = b.length <= MAX_PDF ? await pages(file) : null; if (p && p <= PAGES) x = { ...x, kind: 'pdf', pages: p }; }
      else if (type !== 'file') x = { ...x, kind: 'picture', ...await this.picture(file, type, n) };
      else x.plain = b.length <= MAX_TEXT && !b.includes(0);
    } catch (e) { fs.rmSync(file, { force: true }); throw e; }
    this.items.set(id, x);
    return this.show(x);
  }

  show(x) { return { id: x.id, name: x.name, kind: x.kind, size: size(x.size) }; }

  // Makes a picture that the API takes: a type it knows, and not too large.
  async picture(file, type, name) {
    const bad = new Error(`${name} could not be read as a picture.`);
    const [w, h] = (await cmd('/usr/bin/sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', file]).catch(() => { throw bad; })).match(/pixel(?:Width|Height): (\d+)/g)?.map(x => Number(x.split(' ')[1])) || [];
    if (!w || !h) throw bad;
    const small = Math.max(w, h) <= EDGE;
    if (TYPES[type] && small && fs.statSync(file).size <= MAX_PICTURE) return { media: TYPES[type] };
    const to = `${file}.out`, make = (format, ...more) => cmd('/usr/bin/sips', ['-s', 'format', format, ...more, ...(small ? [] : ['-Z', String(EDGE)]), file, '--out', to]).catch(() => { throw bad; });
    let as = type === 'jpeg' || type === 'heic' ? 'jpeg' : 'png';
    await make(as);
    if (fs.statSync(to).size > MAX_PICTURE) { as = 'jpeg'; await make('jpeg', '-s', 'formatOptions', '80'); }
    if (fs.statSync(to).size > MAX_PICTURE) { fs.rmSync(to, { force: true }); throw new Error(`${name} is too large for Claude, even after making it smaller.`); }
    fs.renameSync(to, file);
    return { media: TYPES[as], size: fs.statSync(file).size };
  }

  get(id) { const x = this.items.get(id); if (!x) throw new Error('An attachment is gone. Remove it and add it again.'); return x; }

  // Makes the parts of a message. `paths` puts everything in files, for answers that can only be text. `inline` is for a chat that cannot open files.
  prepare(ids = [], chat, { paths, inline } = {}) {
    const list = ids.map(id => this.get(id)), blocks = [], notes = [];
    if (list.length > MAX_FILES) throw new Error(`Send at most ${MAX_FILES} files in one message.`);
    let all = 0;
    for (const x of list) {
      const block = !paths && (x.kind === 'picture' || x.kind === 'pdf');
      if (block && (all += x.size) > MAX_ALL) throw new Error('These files are too large for one message. Send them in two messages.');
      if (block) {
        const source = { type: 'base64', media_type: x.media || 'application/pdf', data: fs.readFileSync(x.file).toString('base64') };
        blocks.push(x.kind === 'pdf' ? { type: 'document', source, title: x.name } : { type: 'image', source });
      } else if (inline) {
        if (!x.plain) throw new Error(`The coordinator cannot open ${x.name}. It takes pictures, PDFs up to ${PAGES} pages and small text files. Send this one to the ticket's chat.`);
        blocks.push({ type: 'document', source: { type: 'text', media_type: 'text/plain', data: fs.readFileSync(x.file, 'utf8') }, title: x.name });
      } else {
        const ext = x.media ? `.${x.media.slice(6)}` : '', own = safe(x.name), to = path.join(this.folder(chat), `${x.id.slice(0, 8)}-${ext && !own.endsWith(ext) ? own.replace(/\.\w+$/, '') + ext : own}`);
        fs.copyFileSync(x.file, to);
        notes.push(`${to} (${x.name.replace(/[()]/g, '')}, ${size(x.size)})`);
      }
    }
    return { blocks, note: notes.length ? `<attached-files>\n${notes.join('\n')}\n</attached-files>` : '' };
  }

  remove(ids) { for (const id of [].concat(ids || [])) { const x = this.items.get(id); if (x) { fs.rmSync(x.file, { force: true }); this.items.delete(id); } } }

  // Removes copies of chats that the app no longer lists.
  clean(keep, now = Date.now()) {
    for (const d of fs.existsSync(this.dir) ? fs.readdirSync(this.dir) : []) {
      const full = path.join(this.dir, d);
      if (d !== 'new' && !keep.has(d) && now - fs.statSync(full).mtimeMs > 30 * DAY) fs.rmSync(full, { recursive: true, force: true });
    }
  }
}

// The pictures and documents inside a message, without their data.
export const partsOf = content => (Array.isArray(content) ? content : []).flatMap((b, i) => (b.type === 'image' && b.source?.type === 'base64' && Object.values(TYPES).includes(b.source.media_type) ? [{ i, kind: 'picture' }] : b.type === 'document' ? [{ i, kind: 'file', name: line(b.title) || 'Document' }] : []));
export function pictureIn(content, i) {
  const s = Array.isArray(content) ? content[i]?.source : null;
  return s?.type === 'base64' && Object.values(TYPES).includes(s.media_type) ? { type: s.media_type, data: Buffer.from(s.data, 'base64') } : null;
}
