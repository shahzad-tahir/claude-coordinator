import { h } from 'preact';
import { Picture, pictureFrom } from './pictures.js';

// Shows the HTML that GitHub made from a comment. It is read into a document that runs nothing, and only the parts named here are built again as elements.
const KEEP = new Set('details summary p br hr code pre kbd samp b strong i em s del ins sub sup ul ol li blockquote table thead tbody tfoot tr th td div span dl dt dd'.split(' '));
const DROP = new Set('script style iframe form object embed svg math button select textarea template noscript title tool-tip head meta link'.split(' '));
const SIZE = /^\d{1,4}%?$/;

const read = text => new DOMParser().parseFromString(text, 'text/html').body;
const known = new Map();

// A link that may be opened, or null. Links inside the page and links that run something are left out.
export function safeLink(href, base = 'https://github.com') {
  if (!href || /^\s*#/.test(href)) return null;
  try { const u = new URL(href, base); return ['https:', 'http:', 'mailto:'].includes(u.protocol) ? u.href : null; } catch { return null; }
}

function build(node, home, inLink) {
  if (node.nodeType === 3) return node.data;
  if (node.nodeType !== 1) return null;
  const tag = node.nodeName.toLowerCase(), get = k => node.getAttribute(k), size = k => (SIZE.test(get(k) || '') ? get(k) : null);
  if (DROP.has(tag)) return null;
  const kids = (link = inLink) => [...node.childNodes].map(c => build(c, home, link));
  if (tag === 'a') {
    const to = safeLink(get('href'));
    if (!to || inLink) return h('span', null, kids());
    // GitHub's own address of a private picture works for five minutes only, so this link leads to the pull request.
    return h('a', { href: /^https:\/\/private-user-images\./.test(to) ? home || to : to, target: '_blank', rel: 'noopener' }, kids(true));
  }
  if (tag === 'img' || tag === 'video') {
    const url = safeLink(get('src')), alt = get('alt') || '';
    if (tag === 'img' && url && pictureFrom(url)) return h(Picture, { url, alt, small: true, inLink, open: /^https:\/\/private-user-images\./.test(url) ? home : url, width: size('width'), height: size('height') });
    const words = alt || (tag === 'video' ? 'Open the video on GitHub' : 'Picture');
    return url && !inLink ? h('a', { href: tag === 'video' && home ? home : url, target: '_blank', rel: 'noopener' }, words) : words;
  }
  if (tag === 'input') return get('type') === 'checkbox' ? h('input', { type: 'checkbox', checked: get('checked') != null, disabled: true }) : null;
  if (/^h[1-6]$/.test(tag)) return h(tag < 'h3' ? 'h3' : 'h4', null, kids());
  if (!KEEP.has(tag)) return kids();
  const is = get('class') || '', p = {};
  if (/^(p|div|th|td)$/.test(tag) && /^(left|right|center)$/.test(get('align') || '')) p.style = `text-align:${get('align')}`;
  if (tag === 'details' && get('open') != null) p.open = true;
  if (tag === 'ol' && /^\d+$/.test(get('start') || '')) p.start = Number(get('start'));
  if (tag === 'th' || tag === 'td') for (const k of ['colspan', 'rowspan']) if (/^\d{1,2}$/.test(get(k) || '')) p[k] = get(k);
  if (tag === 'li' && /task-list-item/.test(is)) p.class = 'task';
  return h(tag === 'div' && /markdown-alert(\s|$)/.test(is) ? 'blockquote' : tag, p, tag === 'br' || tag === 'hr' ? null : kids());
}

export function html(text, home, parse = read) {
  const key = `${home || ''}\n${text}`;
  if (parse === read && known.has(key)) return known.get(key);
  const out = [...parse(String(text || '')).childNodes].map(n => build(n, home, false));
  if (parse === read) { if (known.size > 400) known.clear(); known.set(key, out); }
  return out;
}
