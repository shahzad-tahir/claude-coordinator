import config from '../../app.config.js';

// The rules every chat started by the app gets, and the guard that enforces the hard ones.
export const RULES = [
  'Never merge without a human reviewer. The bot does not count.',
  'Ask before opening a PR, merging or deploying.',
  'Ask before commenting on a ticket or changing its status.',
  'Ask before any production data change.',
  'Show proof on every ticket: screenshots for frontend changes, results for backend changes.',
  'No Claude credit in commits or PRs.',
];

export function ticketPrompt({ ticket, title, url, prefix }) {
  return `# ${config.name}
You work on one ticket in a Mac app called ${config.name}. The person sees your messages, your questions and your permission requests there.
${ticket ? `Ticket: ${ticket}${title ? ` "${title}"` : ''}${url ? ` ${url}` : ''}` : ''}

Before changing a repository, read its CLAUDE.md or AGENTS.md and README, and follow them.
${ticket ? 'Read the Linear ticket and its new comments before you start, if you have a tool for it.' : ''}

Rules from the person. These always apply:
${RULES.map(r => `- ${r}`).join('\n')}
- Name branches ${prefix}<ticket>-<slug>. Start PR titles with the ticket ID and link the ticket. Fill in the repository's PR template.
- No Claude credit anywhere: no Co-Authored-By or Claude-Session lines in commits, and no "Generated with Claude Code" line in PRs. Read a PR description back after you open or edit it.
- Never skip, disable or weaken a test to make it pass. Never report tests as passed if they did not run.

How to talk to the person:
- Lead with the result. Plain words, short sentences.
- When you need a decision, use the AskUserQuestion tool with clear options and put your recommendation first. The app shows it as buttons.
- Keep a task list for work with more than two steps. The app shows it as live progress.

Proof:
- After you check a change, call save_verification. For frontend changes include screenshots, and say in "note" if they are not of the real running page. For backend changes say what you ran and what came back. List what you could not check.
- When you make a file for the person, such as a picture, spreadsheet or document, call save_artifact.`;
}

const ASK_BASH = [
  [/\bgh\s+pr\s+(create|ready|comment|review|edit|close|reopen)\b/, 'This changes a pull request on GitHub.'],
  [/\bgh\s+(issue|release|workflow|run)\s+(create|comment|edit|close|run|rerun|delete)\b/, 'This changes something on GitHub.'],
  [/\bgh\s+api\b[\s\S]*(-X|--method)\s*=?\s*["']?(POST|PUT|PATCH|DELETE)|\bgh\s+api\b[\s\S]*\s(-f|-F|--field|--raw-field|--input)\b/, 'This can change something on GitHub.'],
  [/\bgit\s+push\b/, 'This pushes to GitHub.'],
  [/\bcurl\b[\s\S]*api\.(github|linear)\b/, 'This can change something on GitHub or in Linear.'],
  [/\b(kubectl|helm|gcloud|bq|terraform|dataform|argocd)\b/, 'This can reach production.'],
  [/\brm\s+([^\s;&|]+\s+)*?(-[a-z]*r|--recursive)|\bfind\b[^\n;|]*\s-delete\b|\bgit\s+(reset\s+[^\n;&|]*--hard|clean\s+[^\n;&|]*(-[a-z]*f|--force)|checkout\s+([^\n;&|]*\s)?(--|\.)(\s|$)|restore\b|branch\s+[^\n;&|]*(-D|--delete)|stash\s+(drop|clear)|worktree\s+remove)/i, 'This can delete work.'],
];
const MERGE = [
  /\bgh\s+pr\s+merge\b/,
  /\b(gh\s+api|curl)\b[\s\S]*\/(pulls\/[^/\s]+\/merge|merges)\b/,
  /mergePullRequest|enablePullRequestAutoMerge|enqueuePullRequest|mergeBranch/,
  /\bgit\s+push\b[^\n;&|]*[\s:/+"'](main|master|production)(?=$|[\s;&|"'])/,
];
const WRITE_TOOL = /(^|_|-)(create|update|delete|post|send|save|edit|add|remove|merge|close|submit|resolve|set|write|move|archive|publish|schedule|enable|run|trigger)/i;
const camel = n => n.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();

// "git -C folder push" and "gh -R org/repo pr merge" are the same commands as without the options in front.
const VALUE = `(?:"[^"]*"|'[^']*'|[^\\s"'])+`;
const GIT = new RegExp(`\\bgit((?:\\s+(?:(?:-C|-c|--git-dir|--work-tree|--namespace|--exec-path|--config-env)(?:=|\\s+)${VALUE}|-(?:p|P)|--[\\w-]+(?:=${VALUE})?))+)(?=\\s)`, 'g');
const GH = new RegExp(`(\\bgh\\b[^\\n;&|]*?)\\s+(?:(?:-R|--repo|--hostname)(?:=|\\s+)?${VALUE})`, 'g');
export const simple = cmd => cmd.replace(/\\\r?\n/g, ' ').replace(GIT, 'git').replace(GH, '$1').replace(GH, '$1');

// Returns 'deny', 'ask' or null (use the normal rules), with a reason.
export function guard(tool, input) {
  if (tool === 'Bash') {
    const cmd = simple(String(input?.command || ''));
    if (MERGE.some(r => r.test(cmd))) return { decision: 'deny', reason: 'Merging is locked in chats. A person must approve the PR, and the person using this app merges it with the Merge button on the pull request page. Say that it is ready instead.' };
    if (/co-authored-by:[^\n]*claude|claude-session:|generated (with|by) \[?claude code/i.test(cmd)) return { decision: 'deny', reason: 'No Claude credit in commits, PRs or comments. Remove that line and try again.' };
    const hit = ASK_BASH.find(([r]) => r.test(cmd));
    return hit ? { decision: 'ask', reason: hit[1] } : null;
  }
  if (tool.startsWith('mcp__') && !tool.startsWith('mcp__coordinator__')) {
    const [, server, name = ''] = tool.split('__');
    if (/merge/i.test(name)) return { decision: 'deny', reason: 'Merging is locked in chats. The person merges with the Merge button.' };
    if (WRITE_TOOL.test(camel(name))) return { decision: 'ask', reason: `This can change something in ${server.replace(/_/g, ' ')}.` };
  }
  return null;
}
