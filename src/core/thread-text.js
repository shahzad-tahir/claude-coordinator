// What a new thread in the Claude project is told. The screen shows exactly this text before it is sent.
export const LIMIT = 65536;

const KEYS = [/\bsk-[\w-]{16,}/g, /\blin_(?:api|oauth)_\w{10,}/g, /\bgh[pousr]_\w{16,}/g, /\bgithub_pat_\w{16,}/g, /\bxox[a-z]-[\w-]{10,}/g, /\bAKIA[0-9A-Z]{16}\b/g, /\bAIza[\w-]{30,}/g, /\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{5,}/g, /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g];
// Keys that slipped into the text are taken out, and the home folder is not named. A key in an unknown form is not found.
export const clean = text => KEYS.reduce((t, k) => t.replace(k, '[key removed]'), String(text || '')).replace(/\/Users\/[^/\s'"`]+/g, '~');

export function threadText({ words, ticket, title, url, repo, folder }) {
  const facts = [
    ticket && !/^PR-/i.test(ticket) && `Ticket: ${ticket}${title ? ` "${title}"` : ''}${url ? ` ${url}` : ''}`,
    repo && `Repository: ${repo}`,
    folder && `Run this thread on my computer, in the folder ${folder}.`,
  ].filter(Boolean);
  return clean([String(words || '').trim(), facts.join('\n')].filter(Boolean).join('\n\n'));
}
