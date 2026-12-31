// Compiles the design template to plain Preact calls.
//   {{ a.b }}                    a value; in an attribute it keeps its type (functions, booleans)
//   <sc-if value="{{ x }}">      shows its content when x is set
//   <sc-for list="{{ xs }}" as="x">  repeats its content
import { parseDocument } from 'htmlparser2';

const HOLE = /\{\{\s*([\w.]+)\s*\}\}/g;

function look(path, vars) {
  if (path === 'true' || path === 'false') return path;
  const [head, ...rest] = path.split('.');
  return [vars.has(head) ? head : `$.${head}`, ...rest].join('?.');
}
function value(text, vars) {
  const whole = text.match(/^\{\{\s*([\w.]+)\s*\}\}$/);
  if (whole) return look(whole[1], vars);
  if (!HOLE.test(text)) return JSON.stringify(text);
  HOLE.lastIndex = 0;
  let out = '', at = 0;
  for (const m of text.matchAll(HOLE)) { out += esc(text.slice(at, m.index)) + `\${${look(m[1], vars)} ?? ''}`; at = m.index + m[0].length; }
  return `\`${out}${esc(text.slice(at))}\``;
}
const esc = t => t.replace(/[`\\$]/g, '\\$&');

function kids(nodes, vars) { return nodes.map(n => node(n, vars)).filter(Boolean); }

function node(n, vars) {
  if (n.type === 'text') {
    if (!n.data.trim() && n.data.includes('\n')) return null;
    const text = n.data.replace(/\s*\n\s*/g, ' ');
    const out = []; let at = 0;
    for (const m of text.matchAll(HOLE)) { if (m.index > at) out.push(JSON.stringify(text.slice(at, m.index))); out.push(look(m[1], vars)); at = m.index + m[0].length; }
    if (at < text.length) out.push(JSON.stringify(text.slice(at)));
    return out.join(', ');
  }
  if (n.type !== 'tag' && n.type !== 'style') return null;
  const a = n.attribs;
  if (n.name === 'sc-if') return `${value(a.value, vars)} ? $h($F, null, ${kids(n.children, vars).join(', ')}) : null`;
  if (n.name === 'sc-for') {
    const inner = new Set(vars).add(a.as);
    return `(${value(a.list, vars)} || []).map((${a.as}, $i) => $h($F, { key: ${a.as}?.key ?? $i }, ${kids(n.children, inner).join(', ')}))`;
  }
  const typing = n.name === 'input' || n.name === 'textarea';
  const props = Object.entries(a).filter(([k]) => !k.startsWith('hint-')).map(([k, v]) => `${JSON.stringify(k === 'onChange' && typing ? 'onInput' : k)}: ${v === '' ? 'true' : value(v, vars)}`);
  return `$h(${JSON.stringify(n.name)}, ${props.length ? `{ ${props.join(', ')} }` : 'null'}${n.children.length ? `, ${kids(n.children, vars).join(', ')}` : ''})`;
}

export function compile(html) {
  const doc = parseDocument(html, { lowerCaseTags: false, lowerCaseAttributeNames: false, recognizeSelfClosing: true });
  return `import { h as $h, Fragment as $F } from 'preact';\nexport default $ => $h($F, null, ${kids(doc.children, new Set()).join(',\n')});\n`;
}
