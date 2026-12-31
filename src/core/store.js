import fs from 'node:fs';
import path from 'node:path';
import config from '../../app.config.js';

const DEFAULTS = {
  dark: false,
  sideW: null,     // width of the side menu and of the right panel; null is the standard width
  panelW: null,
  chatList: {},    // how the Chats screen groups, filters and sorts
  // Where GitHub and Claude are, the folders and the apps come from app.config.js.
  org: '', projectsDir: '~/Projects', branchPrefix: '', editor: 'Visual Studio Code', terminal: 'Terminal', reviewBot: '', claudeProject: '', threadTask: '',
  ...config.defaults,
  place: null,     // where new work starts: 'project' or 'mac'; null is the project, or this Mac without one
  threads: [],     // threads this app started in the project: { url, ticket, title, at }
  claudeApp: '/Applications/Claude.app', // by its path, because a second copy of the app takes the same links
  model: 'opus',
  effort: 'medium',
  mode: 'acceptEdits', // how new chats ask for permission
  chats: {},       // sessionId -> { ticket, dir, own, model, effort, mode, title }
  coordinator: null,
  prs: [],         // the last answer of GitHub, to have something on screen at the next start
  path: '',        // the PATH of the login shell
  answered: [],    // { id, ticket, short, answer, at }
  closed: [],      // questions the app closed by itself
  snoozed: {},     // question id -> time it may come back, or 'forever'
  commentsDone: {},// comment thread -> id of the newest comment that needed no reply
  evidence: {},    // ticket -> { verification, artifacts }
  log: [],         // what the app did, for History
};

// Small JSON store. Written to a temporary file first, so a crash cannot leave half a file.
export class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'state.json');
    fs.mkdirSync(dir, { recursive: true });
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) {
      if (e.code !== 'ENOENT') fs.copyFileSync(this.file, `${this.file}.broken-${Date.now()}`);
    }
    this.data = { ...structuredClone(DEFAULTS), ...saved };
  }
  get(k) { return this.data[k]; }
  set(k, v) { this.data[k] = v; this.save(); }
  merge(k, id, v) { this.data[k] = { ...this.data[k], [id]: { ...this.data[k][id], ...v } }; this.save(); }
  push(k, v, max = 400) { this.data[k] = [...this.data[k], v].slice(-max); this.save(); }
  log(kind, title, text, ticket) { this.push('log', { at: Date.now(), kind, title, text, ticket }); }
  save() {
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }
}
