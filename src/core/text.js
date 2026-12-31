export const TICKET = /\b([A-Z]{2,5})[-_ ](\d{1,5})\b/i;
const NOT_TICKETS = new Set(['UTF', 'ISO', 'PHP', 'SHA', 'HTTP', 'CVE', 'RFC', 'GPT', 'MD', 'UTC', 'PR', 'NODE', 'STEP', 'TOP', 'DAY', 'PART', 'TASK', 'LINE', 'CI', 'ID']);

// Finds the first ticket id in a list of texts. `prefixes` limits it to the teams that exist in Linear.
export function ticketIn(texts, prefixes) {
  for (const text of [].concat(texts)) {
    if (!text) continue;
    for (const m of String(text).matchAll(/(?:^|[^A-Za-z0-9])([A-Za-z]{2,5})[-_ ]?(\d{1,5})(?![\dA-Za-z])/g)) {
      const team = m[1].toUpperCase();
      if (prefixes ? prefixes.has(team) : /[-_]/.test(m[0].slice(1)) && !NOT_TICKETS.has(team)) return `${team}-${m[2]}`;
    }
  }
  return null;
}

// Every ticket a text names with a dash, such as ABC-12. `prefixes` limits it to the teams that exist in Linear.
export function ticketsIn(text, prefixes) {
  const out = new Set();
  for (const m of String(text || '').matchAll(/(?:^|[^A-Za-z0-9])([A-Za-z]{2,5})[-_](\d{1,5})(?![\dA-Za-z])/g)) {
    const team = m[1].toUpperCase();
    if (prefixes ? prefixes.has(team) : !NOT_TICKETS.has(team)) out.add(`${team}-${Number(m[2])}`);
  }
  return [...out];
}

// A person's own words, without a report of Claude that they pasted below them. Such a report starts with one of its signs.
export function ownWords(text) {
  const own = String(text || '').split(/\n[ \t]*(?=(?:✅|🎉|🟡|❌|🚨|⏸|⚠|⏰|🎫|🔍|🐛|🛠|🧪|🚀|🔀|📊|💡|📎|💬|⏳|👉|🙋))/u)[0];
  return own.trim() ? own : String(text || '');
}

export function plain(md) {
  return String(md || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https:\/\/github\.com\/[\w.-]+\/([\w.-]+)\/pull\/(\d+)/g, '$1#$2')
    .replace(/<[^>\n]+>/g, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .trim();
}

export function cut(text, n) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (t.length <= n) return t;
  const part = t.slice(0, n);
  const stop = part.lastIndexOf('. ');
  return stop > n * 0.4 ? part.slice(0, stop + 1) : `${part.slice(0, part.lastIndexOf(' '))}...`;
}

// Shortens Markdown by the text a person sees, so a link, bold words or code are never cut in half.
export function cutMarkdown(md, n) {
  const t = String(md || '');
  let seen = 0, at = 0, fence = false;
  for (const m of t.matchAll(/^```.*$|!?\[[^\]\n]*\]\([^)\n]*\)|\*\*[^*\n]+\*\*|`[^`\n]+`|\S+|\s+/gm)) {
    if (m[0].startsWith('```')) { fence = !fence; at = m.index + m[0].length; continue; }
    const size = fence ? m[0].length : m[0].replace(/^!?\[([^\]]*)\]\([^)]*\)$/, '$1').replace(/^(\*\*|`)([\s\S]*)\1$/, '$2').length;
    if (seen + size > n && seen) return `${t.slice(0, at).trimEnd()}${fence ? '\n```\n' : ' '}...`;
    seen += size; at = m.index + m[0].length;
  }
  return t;
}

export const dropTicket = t => {
  const s = String(t || '').replace(/^\[?[A-Z]{2,5}[- ]\d+\]?\s*[:\-|]?\s*/i, '').trim() || String(t || '');
  return s[0] ? s[0].toUpperCase() + s.slice(1) : s;
};

export function slug(text) {
  return String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').split('-').slice(0, 7).join('-');
}

// The question a chat ended with, if its last message asks for something.
export function questionIn(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  const act = t.match(/👉\s*\**\s*Action required:?\**:?\s*([\s\S]+)$/i);
  const body = act ? act[1] : null;
  const paras = t.split(/\n\s*\n/).map(p => plain(p)).filter(Boolean);
  if (body) return { q: cut(plain(body), 260), ctx: cut(paras[0], 420) };
  const last = paras[paras.length - 1] || '';
  const ask = last.split(/(?<=[.?!])\s+/).slice(-2).filter(s => s.trim().endsWith('?'));
  if (!ask.length) return null;
  const q = ask[ask.length - 1].trim();
  const rest = plain(t).replace(q, '').trim();
  return { q: cut(q, 260), ctx: cut(rest, 420) };
}

// The rows of a Markdown table: the first cell is the name, the others keep the name of their column.
function tableRows(lines) {
  const cells = l => l.replace(/^\||\|$/g, '').split('|').map(c => plain(c)), out = [];
  let head = null;
  for (const [i, l] of lines.entries()) {
    if (!l.startsWith('|')) { head = null; continue; }
    if (/^\|[\s:|-]+$/.test(l)) continue;
    if (!head) { if (/^\|[\s:|-]+$/.test(lines[i + 1] || '')) head = cells(l); continue; }
    const [name, ...x] = cells(l);
    out.push({ ok: !x.some(c => /^(no|failed|fails|wrong)\b/i.test(c)), name, result: x.map((c, n) => (c ? `${head[n + 1] || ''}: ${c}`.replace(/^: /, '') : '')).filter(Boolean).join('; ') });
  }
  return out;
}

// Reads the "Verification" part of a reply, as the project rules ask for it.
export function verificationIn(text) {
  const m = String(text || '').match(/(?:^|\n)#{0,4}\s*\**\s*🧪\s*\**\s*Verification(?=\s*(?:$|\n|[*:(]))([^\n]*)([\s\S]*?)(?=\n#{1,4}\s|\n\**\s*(?:⚠️?|👉)|$)/iu);
  if (!m) return null;
  // Words behind the heading count, but not a remark in brackets such as "(read only)".
  const lead = plain(m[1].replace(/^[\s*:]+/, '')), body = `${/^\(.*\)$/.test(lead) ? '' : lead}${m[2]}`, lines = body.split('\n').map(l => l.trim());
  const table = tableRows(lines), rows = lines.filter(l => /^([-*]|\d+\.)\s+/.test(l)).map(l => plain(l.replace(/^([-*]|\d+\.)\s+/, '')));
  if (!rows.length && !table.length && !plain(body)) return null;
  const list = rows.length || table.length ? rows : [plain(body)];
  const no = /\b(not (?:checked|tested|verified|run)|couldn'?t (?:check|verify|test|run)|could not|unverified)\b/i;
  return {
    rows: [...table, ...list.filter(r => !no.test(r)).map(r => { const [n, ...x] = r.split(/:\s+/); return x.length && n.length < 60 ? { ok: true, name: n, result: x.join(': ') } : { ok: true, name: cut(r, 90), result: r.length > 90 ? r : '' }; })],
    not: list.filter(r => no.test(r)),
  };
}
