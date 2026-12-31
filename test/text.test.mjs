import test from 'node:test';
import assert from 'node:assert/strict';
import { ticketIn, cut, dropTicket, slug, questionIn, verificationIn, ownWords } from '../src/core/text.js';
import { markdown } from '../src/renderer/markdown.js';

test('finds the ticket in titles, branches and folders', () => {
  assert.equal(ticketIn(['ABC-123: Fix it']), 'ABC-123');
  assert.equal(ticketIn([null, 'dev/abc-9-fix']), 'ABC-9');
  assert.equal(ticketIn(['UTF-8 and PHP-8'], undefined), null);
  assert.equal(ticketIn(['/x/web-abc773'], new Set(['ABC'])), 'ABC-773');
  assert.equal(ticketIn(['utf-8 abc-1'], new Set(['ABC'])), 'ABC-1');
});
test('shortens text and drops the ticket', () => {
  assert.equal(dropTicket('ABC-12: show label'), 'Show label');
  assert.equal(dropTicket('ABC-12'), 'ABC-12');
  assert.ok(cut('word '.repeat(50), 40).length <= 43);
  assert.equal(slug('Fix: the "help" pages & more, for all of the albums'), 'fix-the-help-pages-more-for-all');
});
test('reads the question at the end of a reply', () => {
  assert.equal(questionIn('Done.\n\n👉 **Action required:** Shall I open the PR?').q, 'Shall I open the PR?');
  assert.equal(questionIn('All good. Do you want me to push?').q, 'Do you want me to push?');
  assert.equal(questionIn('Why did it fail? Because of the index. I fixed it.'), null);
  assert.equal(questionIn(''), null);
});
test('reads the verification part', () => {
  const v = verificationIn('Done\n\n## 🧪 Verification\n- Unit tests: 8 passed\n- Could not check the PDF\n\n👉 Next');
  assert.deepEqual(v.rows, [{ ok: true, name: 'Unit tests', result: '8 passed' }]);
  assert.deepEqual(v.not, ['Could not check the PDF']);
  assert.equal(verificationIn('nothing here'), null);
  assert.equal(verificationIn('🧪 Verification is still to do.'), null);
});
test('reads a verification with a remark behind its heading, a table and a list', () => {
  const v = verificationIn('Done.\n\n**🧪 Verification** (read only)\n\n| Check | Expected | Result |\n|---|---|---|\n| Failed tasks | 0 | **0** |\n| Album 4 | 2 | No |\n\n1. **Later runs:** the same\n2. I have not checked the menu\n\n⚠️ Watch out\n- x');
  assert.deepEqual(v.rows, [{ ok: true, name: 'Failed tasks', result: 'Expected: 0; Result: 0' }, { ok: false, name: 'Album 4', result: 'Expected: 2; Result: No' }, { ok: true, name: 'Later runs', result: 'the same' }]);
  assert.equal(verificationIn('**🧪 Verification:** all 8 tests passed').rows[0].name, 'all 8 tests passed');
});
test('keeps the own words of a person apart from a report they pasted', () => {
  assert.equal(ownWords('I like this one\n\n  ✅ The small one goes first, ABC-1').trim(), 'I like this one');
  assert.equal(ownWords('✅ The small one goes first'), '✅ The small one goes first');
});

test('reads the fold-out parts of a Linear ticket, also a part without an end', () => {
  const shape = x => (Array.isArray(x) ? x.map(shape).flat() : x?.type ? [`${x.type}(${shape(x.props.children).join('|')})`] : x == null ? [] : [x]);
  assert.deepEqual(shape(markdown('Before\n+++ How to check\n\nRun **it**.\n\n+++ More\nInside\n+++\n+++\nAfter')), ['p(Before)', 'details(summary(How to check)|p(Run |b(it)|.)|details(summary(More)|p(Inside)))', 'p(After)']);
  assert.deepEqual(shape(markdown('+++ Open\nText')), ['details(summary(Open)|p(Text))']);
  assert.deepEqual(shape(markdown('a\n+++\nb')), ['p(a)', 'p(b)']);
  for (const odd of ['+++', ' +++ x', '#', '>', '```', '~~~', '|', '-', '+++ a\n+++ b', '   # x', '\t> y']) assert.ok(Array.isArray(markdown(odd)), odd);
});
