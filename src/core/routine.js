import { clean, LIMIT } from './thread-text.js';

const SESSION = /^https:\/\/claude\.ai\/code\/session_\w{6,120}$/;
export const TASK = /^trig_\w{6,120}$/;
export const isRunLink = url => SESSION.test(url || '');

// Starts a run of one cloud scheduled task, through the official API of Claude Code.
// Every accepted request starts a new run and there is no way to take one back, so a request is never repeated by itself.
export class Routine {
  constructor({ fetch: f = globalThis.fetch, wait = 45000 } = {}) { this.fetch = f; this.wait = wait; }

  async fire({ task, key, text }) {
    if (!key) throw new Error('Add the token of the scheduled task in Connections first.');
    if (!TASK.test(task || '')) throw new Error('The id of the scheduled task looks wrong. It starts with trig_.');
    const body = clean(text).trim();
    if (!body) throw new Error('Say what Claude should do.');
    if (body.length > LIMIT) throw new Error(`The text is too long. Claude takes ${LIMIT.toLocaleString('en-US')} characters.`);
    const unclear = why => Object.assign(new Error(`${why} It is not clear if the thread started. Look in Claude before you send it again.`), { unclear: true });
    let res;
    try {
      res = await this.fetch(`https://api.anthropic.com/v1/claude_code/routines/${task}/fire`, {
        method: 'POST', redirect: 'error', headers: { authorization: `Bearer ${key}`, 'anthropic-version': '2026-10-21', 'content-type': 'application/json' },
        body: JSON.stringify({ text: body }), signal: AbortSignal.timeout(this.wait),
      });
    } catch (e) { throw unclear(e.name === 'TimeoutError' ? 'Claude did not answer in time.' : 'The connection to Claude broke.'); }
    const out = await res.json().catch(() => null), said = String(out?.error?.message || '').slice(0, 200);
    if (res.ok) {
      if (!isRunLink(out?.claude_code_session_url)) throw unclear('Claude answered in a way the app does not know.');
      return { id: String(out.claude_code_session_id || ''), url: out.claude_code_session_url };
    }
    if (res.status === 401) throw new Error('Claude did not accept the token. Make a new one for this task and paste it in Connections.');
    if (res.status === 403) throw new Error('Your account may not start scheduled tasks this way. An owner of the organization can have turned them off.');
    if (res.status === 404) throw new Error('Claude does not know this scheduled task. Check its id in Connections.');
    if (res.status === 429) {
      const after = res.headers.get('retry-after'), s = Number(after), at = after ? (Number.isFinite(s) ? Date.now() + s * 1000 : Date.parse(after)) : NaN;
      throw new Error(`Too many threads were started in the last hour, so this one did not start. ${Number.isFinite(at) ? `Try again after ${new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.` : 'Try again later.'}`);
    }
    if (res.status >= 500) throw unclear(`Claude has a problem right now (${res.status}).`);
    throw new Error(`Claude did not start it: ${said || res.status}`);
  }
}
