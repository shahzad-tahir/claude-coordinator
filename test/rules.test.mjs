import test from 'node:test';
import assert from 'node:assert/strict';
import { guard, ticketPrompt } from '../src/core/rules.js';
import { mergeBlock } from '../src/core/merge.js';

const bash = command => guard('Bash', { command })?.decision || null;
test('a chat can never merge', () => {
  for (const c of ['gh pr merge 1 --squash', 'cd x && gh  pr merge', 'gh api -X PUT repos/a/b/pulls/12/merge', 'gh api graphql -f query="mutation { mergePullRequest }"', 'git push origin main', 'git push origin HEAD:production', 'git push origin HEAD:refs/heads/master', 'git -C /x push origin main', 'git -C "/x y" -c a=b push -u origin +main', 'git push origin "main"', 'gh -R acme/web pr merge 1', 'gh pr -R acme/web merge 1', 'gh --repo=a/b pr merge 1', 'bash -c "git -C /x push origin main"', 'curl -X PUT https://api.github.com/repos/a/b/pulls/1/merge', 'gh \\\n pr merge 1']) assert.equal(bash(c), 'deny', c);
  assert.equal(guard('mcp__github__merge_pull_request', {}).decision, 'deny');
  assert.equal(guard('mcp__Linear__MergePullRequest', {}).decision, 'deny');
});
test('no Claude credit', () => {
  assert.equal(bash('git commit -m "x\n\nCo-Authored-By: Claude <a@b>"'), 'deny');
  assert.equal(bash('gh pr create --body "Generated with [Claude Code](x)"'), 'deny');
});
test('asks before anything other people see', () => {
  for (const c of ['git push -u origin dev/abc-1-side-panel', 'gh pr create', 'gh pr comment 1', 'gh api repos/a/b/issues -f title=x', 'gh api --method POST x', 'bq query "select 1"', 'kubectl get pods', 'rm -rf dist', 'git reset --hard', 'git -C /x push -u origin b', 'git -c a=b push', 'git --no-pager -C /x push', 'gh -R acme/web pr create', 'git -C /x reset --hard', 'rm -f -r /x', 'rm --force --recursive x', 'rm -Rf x', 'git -C /x checkout -- a.js', 'git checkout .', 'git stash drop', 'find . -name x -delete']) assert.equal(bash(c), 'ask', c);
  assert.equal(guard('mcp__Linear__PostComment', {}).decision, 'ask');
  assert.equal(guard('mcp__Slack__slack_send_message', {}).decision, 'ask');
});
test('leaves normal work alone', () => {
  for (const c of ['git status', 'git commit -m "Fix side panel"', 'gh pr view 1', 'gh api repos/a/b/pulls/1', 'npm test', 'grep -rn merge app', 'git -C /x status', 'git -C /x log --oneline main', 'git --no-pager diff main', 'gh -R a/b pr view 1', 'git checkout -b x', 'git checkout main', 'rm a.txt', 'grep -R push app', 'git -C /x commit -m "Push side panel"']) assert.equal(bash(c), null, c);
  assert.equal(guard('mcp__Linear__RetrieveEntities', {}), null);
  assert.equal(guard('mcp__coordinator__save_verification', {}), null);
  assert.equal(guard('Read', {}), null);
  assert.match(ticketPrompt({ ticket: 'ABC-1', prefix: 'me/' }), /Never merge without a human reviewer/);
});
test('the merge button needs a person, green checks and no conflict', () => {
  const ok = { state: 'OPEN', draft: false, approved: ['Robin'], changes: [], waiting: [], checks: { ok: 3, bad: 0, run: 0, skip: 0 }, hasChecks: true, merge: 'ok', base: 'main', bot: { passed: true } };
  assert.equal(mergeBlock(ok), null);
  for (const x of [{ approved: [] }, { changes: ['Kim'] }, { checks: { ok: 1, bad: 1, run: 0 } }, { checks: { ok: 1, bad: 0, run: 1 } }, { merge: 'conflict' }, { merge: 'unknown' }, { draft: true }, { state: 'MERGED' }]) assert.ok(mergeBlock({ ...ok, ...x }), JSON.stringify(x));
});
