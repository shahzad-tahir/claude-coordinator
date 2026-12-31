import { questionIn, verificationIn, cut } from './text.js';
import { partsOf, splitFiles } from './attachments.js';

const SKIP = /^<(command-|local-command|system-reminder|task-notification|bash-|user-memory|ide_|session-context|artifact-content)/;
const unescape = t => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#34;/g, m => (m === '&#39;' ? "'" : '"')).replace(/&amp;/g, '&');
const inner = (t, re) => [...t.matchAll(re)].map(m => unescape(m[1]).trim()).filter(Boolean).join('\n\n');

const textOf = content => (typeof content === 'string' ? content : (content || []).filter(b => b.type === 'text').map(b => b.text).join('\n\n')).trim();

export const uncomment = t => t.replace(/^(\s*<!--[\s\S]*?-->)+/, '').trim();

// A person's words only. Notes that programs add to a message are dropped.
export function humanText(content) {
  let t = textOf(content);
  t = t.replace(/<(system-reminder|system-note)>[\s\S]*?<\/\1>/g, '').trim();
  if (SKIP.test(t) || /^\[Request interrupted/.test(t) || /^Caveat: The messages below/.test(t)) return '';
  return t;
}

const PROJECT = /<(wake|relay|coordinator-relay|cross-session-message|project_claude_message|thread-relay)\b/;
// Lines that the server puts around messages between chats. They are not anybody's words.
const FRAME = /^\s*(The messages? (below|above) (is|are|was|were) |The note below was written by |A message from this project.s coordinator|The server wrote the rest of this relay|The following was sent by another Claude Code session|It is from the (Remote Control|REMOTE CONTROL) session)[^\n]*$/gim;
const clean = t => unescape(t.replace(FRAME, '')).replace(/<!--[\s\S]*?-->/g, '').replace(/\n{3,}/g, '\n\n').trim();
const tags = t => t.replace(/<\/?[a-z][\w-]*(\s[^<>]*)?\/?>/g, '\n');

// Who said what in one message, as [{ text, from }]. In a project's chats the words of people and of other chats come inside tags.
export function said(content) {
  const raw = textOf(content);
  const out = [];
  if (PROJECT.test(raw.slice(0, 1500)) && /^\s*(<|A message from this project)/.test(raw)) {
    if (/<wake\b/.test(raw)) { const text = inner(raw, /<message\b[^>]*\bfrom="human"[^>]*>([\s\S]*?)<\/message>/g); return text ? [{ text: clean(text) }] : []; }
    if (/<relay\b/.test(raw)) {
      for (const m of raw.matchAll(/<cited\b([^>]*)>([\s\S]*?)<\/cited>|<note>([\s\S]*?)<\/note>/g)) {
        const text = clean(tags(m[2] ?? m[3]));
        if (text) out.push(/author="user"/.test(m[1] || '') ? { text } : { text, from: 'Project' });
      }
      return out;
    }
    const text = clean(tags(raw.replace(/<\/?(system-reminder|system-note)>/g, '')));
    return text ? [{ text, from: 'Project' }] : [];
  }
  const t = humanText(content).replace(/^(\s*<!--[\s\S]*?-->)+\s*/, '');
  return t ? [{ text: t }] : [];
}
// The tools a project's chat uses to talk.
const talk = (name, i = {}) => (/(^|__)(post_message|send_message|message_coordinator|message_thread|SendMessage|CrossSessionMessage)$/.test(name) ? i.text || (typeof i.message === 'string' ? i.message : '')
  : /__request_decision$/.test(name) ? [i.question, ...(i.options || []).map(o => `- ${o.label}: ${o.consequence || ''}`)].join('\n') : '');

export function toolLine(name, input = {}) {
  const file = p => String(p || '').split('/').slice(-2).join('/');
  switch (name) {
    case 'Bash': return input.description || `Ran ${cut(input.command, 70)}`;
    case 'Read': return `Read ${file(input.file_path)}`;
    case 'Edit': case 'MultiEdit': return `Changed ${file(input.file_path)}`;
    case 'Write': return `Wrote ${file(input.file_path)}`;
    case 'Grep': case 'Glob': return `Searched for ${cut(input.pattern, 50)}`;
    case 'WebFetch': return `Read ${cut(input.url, 60)}`;
    case 'WebSearch': return `Searched the web for ${cut(input.query, 50)}`;
    case 'Agent': case 'Task': return `Started a helper: ${cut(input.description, 60)}`;
    default: {
      const [, server, tool] = name.match(/^mcp__(.+?)__(.+)$/) || [];
      return tool ? `${tool.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ')} (${server.replace(/_/g, ' ')})` : name;
    }
  }
}

const HIDE = new Set(['TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet', 'ToolSearch', 'AskUserQuestion']);

// Turns raw session messages into what the chat view shows: messages, grouped steps, the task list,
// an open question, and any verification the chat wrote down.
export function readMessages(messages, { project = false } = {}) {
  const items = [];
  const tasks = new Map();
  const results = new Set();
  let todo = null, ask = null, asked = null,  open = null, verification = null, lastRole = null, lastText = '', nextTask = 1;
  const steps = () => (open ||= (items.push({ who: 'steps', steps: [] }), items[items.length - 1]));

  for (const m of messages) {
    if (m.type === 'user') for (const b of Array.isArray(m.message?.content) ? m.message.content : []) if (b.type === 'tool_result') results.add(b.tool_use_id);
  }
  for (const m of messages) {
    if (m.parent_tool_use_id) continue;
    const content = m.message?.content;
    if (m.type === 'refused') { items.push({ who: 'refused', text: m.text, id: m.uuid }); open = null; } else if (m.type === 'user') {
      if (m.isMeta || m.is_meta || m.isSynthetic || m.isCompactSummary) continue;
      const parts = partsOf(content), words = said(content);
      if (parts.length && !words.length) words.push({ text: '' });
      for (const [n, { text: full, from }] of words.entries()) {
        const { text: t, files } = splitFiles(full), att = [...(n ? [] : parts), ...files.map(name => ({ kind: 'file', name }))];
        items.push({ who: 'you', text: t, id: m.uuid, ...(from ? { from } : {}), ...(att.length ? { att } : {}) });
        open = null; ask = null; lastRole = 'you'; lastText = t;
        if (!from) asked = null;
      }
    } else if (m.type === 'assistant') {
      for (const b of Array.isArray(content) ? content : [{ type: 'text', text: content }]) {
        if (b.type === 'text' && uncomment(b.text || '')) {
          items.push({ who: 'claude', text: uncomment(b.text), id: m.uuid });
          open = null; lastRole = 'claude'; lastText = uncomment(b.text);
          verification = verificationIn(b.text) || verification;
        } else if (project && b.type === 'tool_use' && talk(b.name, b.input)) {
          items.push({ who: 'claude', text: talk(b.name, b.input).trim(), id: m.uuid });
          open = null; lastRole = 'claude'; lastText = talk(b.name, b.input).trim();
          // What the chat asked the person last, also when it went on with other work after that.
          asked = /request_decision$/.test(b.name) ? { q: b.input.question, ctx: '' } : questionIn(lastText) || asked;
          verification = verificationIn(lastText) || verification;
        } else if (b.type === 'tool_use') {
          lastRole = 'tool';
          if (b.name === 'AskUserQuestion') { if (!results.has(b.id)) ask = b.input; } else if (b.name === 'TodoWrite') todo = b.input.todos.map(t => ({ t: t.content, k: t.status }));
          else if (b.name === 'TaskCreate') tasks.set(String(nextTask++), { t: b.input.subject, k: 'pending' });
          else if (b.name === 'TaskUpdate' && tasks.has(String(b.input.taskId))) {
            const task = tasks.get(String(b.input.taskId));
            if (b.input.subject) task.t = b.input.subject;
            if (b.input.status) task.k = b.input.status;
          }
          if (!HIDE.has(b.name)) steps().steps.push({ t: toolLine(b.name, b.input), id: b.id, done: results.has(b.id) });
        }
      }
    }
  }
  const plan = todo || [...tasks.values()].filter(t => t.k !== 'deleted');
  return { items, plan, ask, asked, verification, lastRole, lastText, question: lastRole === 'claude' ? questionIn(lastText) : null };
}
