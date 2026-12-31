import { h } from 'preact';
import { Picture, pictureFrom } from './pictures.js';
import { safeLink } from './html.js';

// A small Markdown reader that builds elements, never HTML text, so nothing in a message can run.
// It also knows the few HTML tags that people use inside Markdown. Any other tag stays text.
const WRAP = { b: 'b', strong: 'b', i: 'i', em: 'i', code: 'code', tt: 'code', kbd: 'kbd', sub: 'sub', sup: 'sup', s: 's', del: 's', u: 'u', ins: 'u' };
const LOOSE = /^(p|div|center|span|font|details|summary|br|hr|img)$/; // without its partner, such a tag is left out
const TAG = /<(\/?)([a-z][a-z0-9-]*)((?:\s+[\w:@-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/iy;
const BLOCK = /^\s*<(details|p|div|center)(?=[\s>])/i;
const NAMED = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: '\u00a0' };

const decode = t => t.replace(/&(?:(lt|gt|amp|quot|apos|nbsp)|#(\d{1,6}));/g, (_, n, c) => (n ? NAMED[n] : String.fromCodePoint(Math.min(Number(c), 0x10ffff))));
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i')); return m ? decode(m[1] ?? m[2] ?? m[3]) : ''; };
const tagAt = (text, at) => { TAG.lastIndex = at; return TAG.exec(text); };
const withBreaks = t => decode(t).split('\n').flatMap((x, i) => (i ? [h('br'), x] : [x])).filter(x => x !== '');

// Where the partner of an open tag starts and ends. Tags inside code do not count.
function partner(text, from, name) {
  const re = new RegExp(`(\`+)[\\s\\S]+?\\1(?!\`)|<(/?)${name}(?=[\\s>])[^>]*>`, 'gi');
  re.lastIndex = from;
  let deep = 1;
  for (let m; (m = re.exec(text));) if (!m[1] && !(deep += m[2] ? -1 : 1)) return [m.index, re.lastIndex];
  return null;
}
const link = (url, inner) => { const to = /^(https?:|mailto:)/i.test(url) && safeLink(url); return to ? h('a', { href: to, target: '_blank', rel: 'noopener' }, inner) : h('span', null, inner); };
const picture = (url, alt) => (pictureFrom(url) ? h(Picture, { url, alt }) : link(url, alt || 'Picture'));
function fold(inner, open) {
  const s = inner.match(/^\s*<summary[^>]*>([\s\S]*?)<\/summary>/i);
  return h('details', open ? { open: true } : null, h('summary', null, s ? inline(s[1].trim()) : 'Details'), markdown(s ? inner.slice(s[0].length) : inner));
}

export function inline(text) {
  const out = [];
  const re = /(`+)([\s\S]+?)\1|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|(?<![\w*])\*([^*\n]+)\*(?!\w)|(?<!\w)_([^_\n]+)_(?!\w)|!?\[([^\]]*)\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)|<?(https?:\/\/[^\s<>)\]]+[^\s<>)\].,;:!?'"])>?|<(?=\/?[a-z])/gi;
  let at = 0;
  for (let m; (m = re.exec(text));) {
    let end = re.lastIndex, made;
    if (m[2] != null) made = h('code', null, m[2]);
    else if (m[3] ?? m[4]) made = h('b', null, inline(m[3] ?? m[4]));
    else if (m[5] ?? m[6]) made = h('i', null, inline(m[5] ?? m[6]));
    else if (m[8] != null) made = m[0][0] === '!' ? picture(m[8], m[7]) : link(m[8], m[7] ? inline(m[7]) : m[8]);
    else if (m[9]) made = link(m[9], m[9].replace(/^https?:\/\/(www\.)?/, '').slice(0, 70));
    else {
      const t = tagAt(text, m.index), name = t?.[2].toLowerCase();
      if (!t || !(WRAP[name] || name === 'a' || LOOSE.test(name))) continue;
      end = m.index + t[0].length;
      const to = !t[1] && !/^(br|hr|img)$/.test(name) && partner(text, end, name);
      if (to) {
        const inner = text.slice(end, to[0]);
        end = to[1];
        made = name === 'a' ? link(attr(t[0], 'href'), inline(inner)) : name === 'details' ? fold(inner, /\sopen(\s|=|>)/i.test(t[0])) : name === 'code' || name === 'tt' ? h('code', null, decode(inner)) : WRAP[name] ? h(WRAP[name], null, inline(inner)) : /^(p|div|center)$/.test(name) ? h('div', null, inline(inner)) : h('span', null, inline(inner));
      } else if (!LOOSE.test(name)) continue;
      else made = name === 'br' ? h('br') : name === 'img' && attr(t[0], 'src') ? picture(attr(t[0], 'src'), attr(t[0], 'alt')) : null;
    }
    if (m.index > at) out.push(...withBreaks(text.slice(at, m.index)));
    if (made) out.push(made);
    at = re.lastIndex = end;
  }
  if (at < text.length) out.push(...withBreaks(text.slice(at)));
  return out;
}

const ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

function list(lines) {
  const base = lines[0].match(ITEM)[1].length;
  const items = [];
  for (const l of lines) {
    const m = l.match(ITEM);
    if (m && m[1].length <= base + 1) items.push({ text: [m[3].replace(/^\[([ xX])\]\s/, (_, x) => (x === ' ' ? '☐ ' : '☑ '))], sub: [] });
    else if (m || items[items.length - 1].sub.length) items[items.length - 1].sub.push(l);
    else items[items.length - 1].text.push(l.trim());
  }
  const num = lines[0].match(ITEM)[2].match(/^\d+/);
  return h(num ? 'ol' : 'ul', num && num[0] !== '1' ? { start: Number(num[0]) } : null, items.map(i => h('li', null, inline(i.text.join(' ')), i.sub.length ? (ITEM.test(i.sub[0]) ? list(i.sub) : inline(` ${i.sub.join(' ')}`)) : null)));
}

const cells = l => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));

export function markdown(text) {
  // Hidden comments go first, except inside code.
  let lines = String(text || '').replace(/\r/g, '').replace(/(^|\n)[ \t]*(```+|~~~+)[\s\S]*?(\n[ \t]*\2|$)|(`+)[^`][\s\S]*?\4|<!--[\s\S]*?(-->|$)/g, x => (x.startsWith('<!--') ? '' : x)).split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    const block = l.match(BLOCK);
    if (block) {
      const all = lines.slice(i).join('\n').trimStart(), t = tagAt(all, 0), name = block[1].toLowerCase();
      if (t) {
        const to = partner(all, t[0].length, name), inner = all.slice(t[0].length, to ? to[0] : undefined);
        if (name === 'details') out.push(fold(inner, /\sopen(\s|=|>)/i.test(t[0]))); else if (to) out.push(h('div', null, markdown(inner)));
        lines = (to ? all.slice(to[1]) : name === 'details' ? '' : inner).split('\n'); i = 0;
        continue;
      }
    }
    const fence = l.match(/^\s*(```+|~~~+)/);
    if (fence) {
      const code = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) code.push(lines[i]);
      i++;
      out.push(h('pre', null, h('code', null, code.join('\n'))));
    } else if (/^\+\+\+\s+\S/.test(l)) {
      // A part that Linear folds away: +++ Title, the text, +++
      const part = [];
      let deep = 1;
      for (i++; i < lines.length; i++) { if (/^\+\+\+\s+\S/.test(lines[i])) deep++; else if (/^\+\+\+\s*$/.test(lines[i]) && !--deep) break; part.push(lines[i]); }
      i++;
      out.push(h('details', null, h('summary', null, inline(l.replace(/^\+\+\+\s+/, ''))), markdown(part.join('\n'))));
    } else if (/^\+\+\+\s*$/.test(l)) i++;
    else if (/^#{1,6}\s/.test(l)) { out.push(h('h4', null, inline(l.replace(/^#+\s+/, '').replace(/\s#+$/, '')))); i++; }
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) i++;
    else if (l.includes('|') && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1] || '') && (lines[i + 1] || '').includes('-')) {
      const head = cells(l), rows = [];
      for (i += 2; i < lines.length && lines[i].includes('|') && lines[i].trim(); i++) rows.push(cells(lines[i]));
      out.push(h('table', null, h('thead', null, h('tr', null, head.map(c => h('th', null, inline(c))))), h('tbody', null, rows.map(r => h('tr', null, r.map(c => h('td', null, inline(c))))))));
    } else if (/^\s*>/.test(l)) {
      const q = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) q.push(lines[i].replace(/^\s*>\s?/, ''));
      out.push(h('blockquote', null, markdown(q.join('\n'))));
    } else if (ITEM.test(l)) {
      const part = [];
      for (; i < lines.length && (ITEM.test(lines[i]) || (lines[i].trim() && /^\s+/.test(lines[i])) || (!lines[i].trim() && ITEM.test(lines[i + 1] || ''))); i++) if (lines[i].trim()) part.push(lines[i]);
      out.push(list(part));
    } else {
      const part = [];
      for (; i < lines.length && lines[i].trim() && !(part.length && /^\s*(```|~~~|>|#{1,6}\s|\+\+\+(\s|$)|<(details|p|div|center)[\s>])/i.test(lines[i])) && !(part.length && ITEM.test(lines[i])); i++) part.push(lines[i]);
      out.push(h('p', null, inline(part.join('\n'))));
    }
  }
  return out;
}
