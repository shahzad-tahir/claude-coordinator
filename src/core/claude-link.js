// Addresses of a Claude project and of one thread in it.
const PROJECT = /^\/code\/project\/chan_\w{6,120}$/, THREAD = /^cmsg_\w{6,120}$/;
const OWN = /https:\/\/claude\.ai\/code\/project\/(chan_\w{20,120})\?thread=(cmsg_\w{20,120})/;

export const linkTo = (project, thread) => `https://claude.ai/code/project/${project}${thread ? `?thread=${thread}` : ''}`;

// Only a project page, with or without a thread. Everything else is refused, because the app opens these by itself.
export function isProjectLink(url) {
  const u = URL.parse(url || '');
  if (!u || u.origin !== 'https://claude.ai' || u.username || u.password || u.hash || !PROJECT.test(u.pathname)) return false;
  const keys = [...u.searchParams.keys()];
  return !keys.length || (keys.length === 1 && THREAD.test(u.searchParams.get('thread') || ''));
}
// The same page in the Claude app. Anthropic does not document this form for projects.
export const inClaudeApp = url => url.replace(/^https:/, 'claude:');

// The thread that a project chat works for. The rows also name other threads, so only two places count:
// the messages that Claude's server sent to this chat, and the chat's own instructions.
export function threadOf(rows) {
  let project = null;
  for (const r of rows) {
    const text = r.type === 'user' && !r.isMeta && typeof r.message?.content === 'string' && /^\s*<wake[\s>]/.test(r.message.content) ? r.message.content : null;
    if (!text) continue;
    project ||= text.match(/<project id="(chan_\w{20,120})"/)?.[1];
    const thread = text.match(/<thread ts="(cmsg_\w{20,120})"/)?.[1];
    if (project && thread) return linkTo(project, thread);
  }
  for (const r of rows) {
    const m = r.type === 'attachment' && r.attachment?.type === 'prompt_snapshot' && JSON.stringify(r.attachment).match(OWN);
    if (m) return linkTo(m[1], m[2]);
  }
  return project ? linkTo(project) : null;
}

// Where the page inside the app may go: Claude, and the sign-in pages it offers.
const SIGN_IN = /^(accounts\.google\.(com|[a-z]{2}|com?\.[a-z]{2})|accounts\.youtube\.com|appleid\.apple\.com)$/;
export function placeOf(url) {
  const u = URL.parse(url || '');
  if (!u || u.protocol !== 'https:') return 'no';
  return u.host === 'claude.ai' ? 'claude' : SIGN_IN.test(u.host) ? 'signin' : 'outside';
}
