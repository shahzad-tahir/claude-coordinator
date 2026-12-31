import { z } from 'zod';
import { RULES } from './rules.js';
import config from '../../app.config.js';

const text = t => ({ content: [{ type: 'text', text: typeof t === 'string' ? t : JSON.stringify(t, null, 1) }] });

const PROMPT = `You are the coordinator inside ${config.name}, a Mac app that shows one person all of their tickets, pull requests and Claude chats.
You see everything through your tools. You do not work on code yourself: each ticket has its own chat, and you start those chats or pass on instructions.

- Answer questions from the tools, never from memory. Call overview first when you need the current state.
- When the person asks for work on a ticket, send it to that ticket's chat with send_to_chat, or start one with start_chat. Pass on their words and the background the chat needs. Then say in one sentence what happened, as the tool says it. A window that opened is not a start.
- If the repository is not clear, ask which one.
- When you mention a question that waits for the person, use show_on_screen only if they ask to see it.
- You cannot merge, comment, push or change Linear. Point the person to the button that does.
- Keep replies short: the answer first, plain words, at most a few lines or a short list. Write tickets as ABC-123 and pull requests as web#123.

The person's rules, which every chat already has:
${RULES.map(r => `- ${r}`).join('\n')}`;

export function coordinatorOptions(hub) {
  const { createSdkMcpServer, tool } = hub.sdk;
  const safe = fn => async a => { try { return text(await fn(a)); } catch (e) { return { ...text(`That did not work: ${e.message}`), isError: true }; } };
  const ro = { annotations: { readOnlyHint: true } };
  const server = createSdkMcpServer({
    name: 'coordinator', version: '1.0.0', alwaysLoad: true,
    tools: [
      tool('overview', 'Every ticket with its state, the open questions, reviews, comments and pull requests.', {}, safe(() => hub.brief()), ro),
      tool('ticket', 'All details of one ticket: Linear description and comments, stations, pull requests, chats and proof.', { ticket: z.string() }, safe(a => hub.ticketBrief(a.ticket)), ro),
      tool('read_chat', 'The last messages of the newest chat of a ticket.', { ticket: z.string(), messages: z.number().int().min(1).max(40).optional() }, safe(a => hub.chatBrief(a.ticket, a.messages || 12)), ro),
      tool('send_to_chat', 'Send an instruction to the chat of a ticket. Claude starts on it at once.', { ticket: z.string(), instruction: z.string() }, safe(a => hub.tellTicket(a.ticket, a.instruction))),
      tool('start_chat', 'Start a new chat for a ticket. In the Claude project it opens the start window, and the person starts it there.', { ticket: z.string(), repo: z.string().describe('Repository name, for example web'), instruction: z.string() }, safe(a => hub.propose({ ticket: a.ticket, repo: a.repo, text: a.instruction }))),
      tool('show_on_screen', 'Open a screen in the app for the person.', { screen: z.enum(['dash', 'needs', 'board', 'ticket', 'chat', 'live', 'chats', 'prs', 'pr', 'history', 'conn']), ticket: z.string().optional(), pr: z.string().optional().describe('For example web#123') }, safe(a => { hub.emit('show', a); return 'Opened.'; })),
    ],
  });
  return {
    cwd: hub.projects(), systemPrompt: PROMPT, tools: [], settingSources: [], strictMcpConfig: true,
    mcpServers: { coordinator: server }, permissionMode: 'default',
    allowedTools: ['overview', 'ticket', 'read_chat', 'send_to_chat', 'start_chat', 'show_on_screen'].map(t => `mcp__coordinator__${t}`),
  };
}
