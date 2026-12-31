import fs from 'node:fs';
import path from 'node:path';

const IMAGE = /\.(png|jpe?g|gif|webp)$/i;
const safe = s => String(s).replace(/[^\w.-]+/g, '-').replace(/^\.+/, '').slice(0, 80) || 'file';

// Keeps the proof of a ticket: checks, screenshots and files. Files are copied, so they survive when a work folder is removed.
export class Evidence {
  constructor(store) { this.store = store; this.dir = path.join(store.dir, 'evidence'); }

  copy(ticket, file) {
    const from = path.resolve(file);
    const stat = fs.statSync(from);
    if (!stat.isFile()) throw new Error(`${file} is not a file.`);
    if (stat.size > 50 * 1024 * 1024) throw new Error(`${path.basename(file)} is larger than 50 MB.`);
    const to = path.join(this.dir, safe(ticket), `${Date.now().toString(36)}-${safe(path.basename(from))}`);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    return path.relative(this.store.dir, to);
  }

  get(ticket) { return this.store.get('evidence')[ticket] || { verification: null, artifacts: [] }; }

  saveVerification(ticket, v) {
    const shots = (v.screenshots || []).map(s => {
      if (!IMAGE.test(s.path)) throw new Error(`${s.path} is not a picture. Use PNG, JPG, GIF or WebP.`);
      return { file: this.copy(ticket, s.path), title: s.title, role: s.role || null };
    });
    const old = this.get(ticket);
    const artifacts = [...shots.map(s => ({ file: s.file, title: s.title, name: path.basename(s.file).replace(/^[a-z0-9]+-/, ''), at: Date.now(), image: true })), ...(old.artifacts || [])];
    this.store.merge('evidence', ticket, {
      verification: { kind: v.kind, at: Date.now(), note: v.note || '', rows: v.checks || [], not: v.not_checked || [], shots },
      artifacts,
    });
  }

  saveArtifact(ticket, file, title) {
    const saved = this.copy(ticket, file);
    const item = { file: saved, title: title || '', name: path.basename(file), at: Date.now(), image: IMAGE.test(file) };
    this.store.merge('evidence', ticket, { artifacts: [item, ...(this.get(ticket).artifacts || []).filter(a => a.name !== item.name)] });
  }

  // Only files inside the evidence folder may be shown or opened.
  resolve(rel) {
    const full = path.resolve(this.store.dir, rel);
    if (!full.startsWith(this.dir + path.sep)) throw new Error('That file is outside the evidence folder.');
    return full;
  }
}
