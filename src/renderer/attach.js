import { h } from 'preact';

export const MAX = 20, LIMIT = 50 * 1024 * 1024;
const names = t => t.split(/[\r\n]+/).map(x => x.trim()).filter(Boolean);

// Files on the clipboard, or none when the person copied text. Finder adds the names of files as text, and Office adds a picture of the text.
export function pasted(data) {
  const files = [...(data?.files || [])], text = data?.getData?.('text/plain') || '';
  return files.length && (!text.trim() || names(text).every(n => files.some(f => n === f.name || n.endsWith(`/${f.name}`)))) ? files : [];
}

// A folder looks like a file until it is read.
export function dropped(data) {
  const items = [...(data?.items || [])].filter(i => i.kind === 'file');
  const folders = items.map(i => i.webkitGetAsEntry?.()).filter(e => e?.isDirectory).map(e => e.name);
  return { files: [...(data?.files || [])].filter(f => !folders.includes(f.name)), folders };
}

const shot = n => /^image\.(png|jpe?g|tiff?)$/i.test(n);

// What waits to be sent, by the place it is for: a chat, the coordinator bar, the start dialog or a question.
export class Waiting {
  constructor(app) {
    this.app = app;
    document.addEventListener('paste', e => { const files = pasted(e.clipboardData); if (files.length) { e.preventDefault(); this.put(this.spot(e.target), files); } });
    const over = e => { if (![...(e.dataTransfer?.types || [])].includes('Files')) return; e.preventDefault(); const at = e.target.closest?.('[data-att]'); e.dataTransfer.dropEffect = at ? 'copy' : 'none'; this.mark(at); };
    document.addEventListener('dragover', over);
    document.addEventListener('dragleave', e => { if (!e.relatedTarget) this.mark(null); });
    document.addEventListener('drop', e => {
      if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
      e.preventDefault(); this.mark(null);
      const { files, folders } = dropped(e.dataTransfer);
      if (folders.length) this.app.say(`${folders[0]} is a folder. Add the files in it instead.`);
      this.put(this.spot(e.target), files);
    });
  }

  mark(at) { if (this.lit === at) return; this.lit?.classList.remove('dropping'); at?.classList.add('dropping'); this.lit = at; }

  // The place under the pointer or the cursor. With nothing selected, a paste goes to the open chat.
  spot(target) {
    const el = target?.closest?.('[data-att], [data-noatt]') || (target === document.body || !target?.matches?.('input, textarea') ? document.querySelector('[role=dialog][data-att], [role=dialog] [data-att]') || document.querySelector('aside[data-att]') : null);
    return el ? { key: el.dataset.att, why: el.dataset.noatt } : {};
  }

  list(key) { return this.app.s.att[key] || []; }
  set(key, fn) { this.app.setState(p => ({ att: { ...p.att, [key]: fn(p.att[key] || []) } })); }

  async put({ key, why }, files) {
    if (!files.length) return;
    if (!key) { this.app.say(why || 'Click into a chat first, then add the file.'); return; }
    const room = MAX - this.list(key).length;
    if (files.length > room) this.app.say(`One message takes at most ${MAX} files.`);
    await Promise.all(files.slice(0, Math.max(0, room)).map(async f => {
      const tmp = `w${Waiting.n = (Waiting.n || 0) + 1}`, name = shot(f.name) ? 'Screenshot' : f.name;
      if (f.size > LIMIT) { this.app.say(`${name} is larger than 50 MB. The app takes files up to 50 MB.`); return; }
      this.set(key, l => [...l, { id: tmp, name, wait: true }]);
      try {
        const data = new Uint8Array(await f.arrayBuffer().catch(() => { throw new Error(`${name} could not be read. Folders cannot be added.`); }));
        const x = await this.app.api('attach', { name, data });
        if (!this.list(key).some(y => y.id === tmp)) { this.app.api('detach', { id: x.id }).catch(() => {}); return; }
        this.set(key, l => l.map(y => (y.id === tmp ? x : y)));
      } catch (e) { this.set(key, l => l.filter(y => y.id !== tmp)); this.app.say(e.message); }
    }));
  }

  pick(key) {
    const i = Object.assign(document.createElement('input'), { type: 'file', multiple: true });
    i.onchange = () => this.put({ key }, [...i.files]);
    i.click();
  }

  remove(key, id) { this.set(key, l => l.filter(x => x.id !== id)); if (!/^w/.test(id)) this.app.api('detach', { id }).catch(() => {}); }
  clear(key) { this.app.setState(p => { const att = { ...p.att }; delete att[key]; return { att }; }); }

  // The files to send. Says so when one is still being read.
  ready(key) {
    const l = this.list(key);
    if (l.some(x => x.wait)) { this.app.say('One moment, a file is still being read.'); return null; }
    return l.map(x => x.id);
  }
}

const src = x => `attached?id=${x.id}`;
export function waiting(app, key) {
  const list = key ? app.att?.list(key) || [] : [], shots = list.filter(x => x.kind === 'picture').map(x => ({ src: src(x), title: x.name }));
  return {
    key: key || null, pick: () => app.att.pick(key), any: list.length > 0,
    rows: list.map(x => ({ key: x.id, n: x.name, s: x.wait ? 'Reading' : x.size, img: x.kind === 'picture' ? src(x) : null, doc: x.kind !== 'picture', off: () => app.att.remove(key, x.id), offL: `Remove ${x.name}`, open: () => app.setState({ lb: { shots, i: shots.findIndex(y => y.src === src(x)) } }), openL: `Show ${x.name} large` })),
  };
}

// What a message in a chat carried. Pictures load when they come on screen.
export function sent(app, chat, m) {
  if (!m.att) return null;
  const shots = m.att.filter(x => x.kind === 'picture').map((x, n) => ({ src: `chat-picture?chat=${encodeURIComponent(chat)}&message=${encodeURIComponent(m.id)}&i=${x.i}`, title: `Picture ${n + 1}` }));
  let n = 0;
  return m.att.map((x, k) => {
    if (x.kind !== 'picture') return h('span', { key: k, class: 'fchip' }, x.name);
    const i = n++;
    return h('button', { key: k, type: 'button', class: 'pic', 'aria-label': `Show ${shots[i].title} large`, onClick: () => app.setState({ lb: { shots, i } }) }, h('img', { src: shots[i].src, alt: shots[i].title, loading: 'lazy' }));
  });
}

// Enter sends, Shift and Enter makes a new line.
export const enter = fn => e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); fn(e); } };
