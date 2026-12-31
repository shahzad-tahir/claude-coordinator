import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDocument } from 'htmlparser2';
import { html, safeLink } from '../src/renderer/html.js';
import { markdown } from '../src/renderer/markdown.js';
import { GitHub } from '../src/core/github.js';

// The app reads with the browser's DOMParser. Here a small stand-in gives the same kind of nodes.
const node = n => (n.type === 'text' ? { nodeType: 3, data: n.data } : n.type === 'comment' ? { nodeType: 8 } : { nodeType: 1, nodeName: n.name.toUpperCase(), childNodes: n.children.map(node), getAttribute: k => n.attribs[k] ?? null });
const read = t => ({ childNodes: parseDocument(t).children.map(node) });
const shape = x => (Array.isArray(x) ? x.map(shape).join('') : x?.type ? `<${typeof x.type === 'string' ? x.type : 'Picture'}${Object.entries(x.props).filter(([k, y]) => !['children', 'target', 'rel', 'alt', 'small', 'inLink'].includes(k) && y != null).map(([k, y]) => ` ${k}=${y}`).join('')}>${shape(x.props.children)}</>` : x == null || x === false ? '' : String(x));
const H = (t, home) => shape(html(t, home, read)), M = t => shape(markdown(t));
const LINEAR = '<details>\n<summary><a href="https://linear.app/x/ABC-700">ABC-700 Name</a></summary>\n<p>\n\nWhy it **matters**.\n\n<details><summary>More</summary>\n\n| A | B |\n| - | - |\n| 1 | <br>2 |\n\n</details>\n\n</p>\n</details>';

test('builds the HTML of GitHub again from the allowed parts', () => {
  assert.equal(H('<details open><summary><a href="https://linear.app/x">ABC-700</a></summary><p>Text</p><details><summary>In</summary><table><tr><td colspan="2" onclick="x()">1</td></tr></table></details></details>'),
    '<details open=true><summary><a href=https://linear.app/x>ABC-700</></><p>Text</><details><summary>In</><table><tr><td colspan=2>1</></></></></>');
  assert.equal(H('<h1>A</h1><h4>B</h4><ul><li class="task-list-item"><input type="checkbox" checked> Do</li></ul><input type="text">'), '<h3>A</><h4>B</><ul><li class=task><input type=checkbox checked=true disabled=true></> Do</></>');
  assert.equal(H('<pre><span class="pl-k">if</span> (a &lt; b)</pre><g-emoji>x</g-emoji>'), '<pre><span>if</> (a < b)</>x');
});
test('leaves out everything in HTML that could run or load', () => {
  assert.equal(H('a<script>alert(1)</script><style>p{}</style><iframe src="https://x.y"></iframe><form><p>f</p></form><svg><a>s</a></svg><!-- c -->b'), 'ab');
  assert.equal(H('<img src=x onerror=alert(1) alt="pic"><p style="position:fixed" onmouseover="x()">t</p>'), '<a href=https://github.com/x>pic</><p>t</>');
  for (const bad of ['javascript:alert(1)', ' java\nscript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'vbscript:x', '#top', '']) assert.equal(safeLink(bad), null, bad);
  assert.equal(H('<a href="javascript:alert(1)">x</a><a href="/acme/web">y</a>'), '<span>x</><a href=https://github.com/acme/web>y</>');
});
test('loads pictures only through the app, and links a private one to its pull request', () => {
  const u = 'https://private-user-images.githubusercontent.com/1.png?jwt=k';
  assert.equal(H(`<a href="${u}"><img src="${u}" width="300" height="9e9"></a>`, 'https://github.com/pr'), `<a href=https://github.com/pr><Picture url=${u} open=https://github.com/pr width=300></></>`);
  assert.equal(H('<img src="https://evil.example/a.png">'), '<a href=https://evil.example/a.png>Picture</>');
});
test('shows the common tags inside Markdown', () => {
  assert.equal(M(LINEAR), '<details><summary><a href=https://linear.app/x/ABC-700>ABC-700 Name</></><div><p>Why it <b>matters</>.</><details><summary>More</><table><thead><tr><th>A</><th>B</></></><tbody><tr><td>1</><td><br></>2</></></></></></></>');
  assert.equal(M('a<br>b <kbd>Cmd</kbd> <sub>s</sub> <b>x *y*</b> &lt;T&gt; <span>z</span>'), '<p>a<br></>b <kbd>Cmd</> <sub>s</> <b>x <i>y</></> <T> <span>z</></>');
  assert.equal(M('<img src="https://uploads.linear.app/a.png" alt="p"> <img src="https://x.y/b.png">'), '<p><Picture url=https://uploads.linear.app/a.png></> <a href=https://x.y/b.png>Picture</></>');
  assert.equal(M('one<!-- hidden\n\nnote -->two'), '<p>onetwo</>');
});
test('keeps tags as text inside code, and tags that are no HTML', () => {
  assert.equal(M('`<details>` and `<!-- x -->`'), '<p><code><details></> and <code><!-- x --></></>');
  assert.equal(M('```\n<details>\n<!-- x -->\n```'), '<pre><code><details>\n<!-- x --></></>');
  assert.equal(M('<details><summary>S</summary>\n\n`</details>` stays\n\n</details>\nafter'), '<details><summary>S</><p><code></details></> stays</></><p>after</>');
  assert.equal(M('Array<string>, List<i> and <your-name>, 1 < 2'), '<p>Array<string>, List<i> and <your-name>, 1 < 2</>');
  assert.equal(M('<script>alert(1)</script> <a href="javascript:x">l</a> [m](javascript:x)'), '<p><script>alert(1)</script> <span>l</> <span>m</></>');
  assert.equal(M('<b onclick="x()">b</b>'), '<p><b>b</></>');
});
test('reads odd and unfinished tags to the end', () => {
  for (const odd of ['<details>', '</details>', '<details', '<p>', '<p><p>', '<a href="', '<!--', '<', '</', '<b><i></b></i>', '<details><details></details>', '<br', '<summary>x', '<p>\n\na\n\n<p>\n\nb', '`<p>', '&#99999999;']) assert.ok(Array.isArray(markdown(odd)), odd);
  const t = Date.now(); markdown('<b>'.repeat(3000)); markdown('<details>\n'.repeat(300)); assert.ok(Date.now() - t < 1500);
});
test('fetches a picture of GitHub without the token, and nothing else', async () => {
  let got, type = 'image/png'; const g = new GitHub({ org: 'x', bot: 'b', token: 'secret', fetch: async (u, o) => { got = o; return { ok: true, headers: { get: () => type }, arrayBuffer: async () => new ArrayBuffer(1) }; } });
  assert.equal((await g.file('https://camo.githubusercontent.com/a')).type, 'image/png');
  assert.ok(!JSON.stringify(got).includes('secret'));
  for (const bad of ['https://example.com/a', 'http://camo.githubusercontent.com/a', 'https://githubusercontent.com.example.com/a', 'https://camo.githubusercontent.com@example.com/a', 'https://github.com/x', 'no', null]) await assert.rejects(g.file(bad), /not a picture of GitHub/);
  type = 'text/html'; await assert.rejects(g.file('https://camo.githubusercontent.com/a'), /could not be read/);
});
