import { isProjectLink, placeOf } from '../core/claude-link.js';

const isLogin = url => /^\/(login|logout|magic-link|sso-callback)/.test(URL.parse(url)?.pathname || '');

// Claude's own page of a project thread, inside the window. The person signs in and answers there.
// The app only looks at the address. It never reads the page or its cookies, and never types or clicks in it.
export class ClaudeView {
  constructor({ win, View, session, outside, tell }) { Object.assign(this, { win, View, session, outside, tell }); }

  make() {
    const ses = this.session.fromPartition('persist:claude');
    const fine = p => p === 'clipboard-sanitized-write'; // the page's copy buttons
    ses.setPermissionRequestHandler((_c, p, done) => done(fine(p)));
    ses.setPermissionCheckHandler((_c, p) => fine(p));
    const view = new this.View({ webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: true } });
    view.setBorderRadius?.(10);
    const c = view.webContents;
    this.guard(c);
    c.setWindowOpenHandler(({ url }) => {
      const place = placeOf(url);
      if (place === 'signin') return { action: 'allow', overrideBrowserWindowOptions: { width: 500, height: 680, parent: this.win, title: 'Sign in', webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } } };
      if (place === 'claude') c.loadURL(url).catch(() => {}); else if (place === 'outside') this.outside(url);
      return { action: 'deny' };
    });
    c.on('did-create-window', w => { this.guard(w.webContents); w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); });
    c.on('did-start-loading', () => this.say('loading'));
    c.on('did-stop-loading', () => { if (this.state !== 'error') this.at(c.getURL()); });
    c.on('did-navigate-in-page', (_e, url, main) => { if (main) this.at(url); });
    c.on('did-fail-load', (_e, code, text, _url, main) => { if (main && code !== -3) { this.say('error', `Claude did not load (${text || code}).`); this.place(); } });
    c.on('render-process-gone', () => { this.say('error', 'The page stopped working.'); this.place(); });
    this.win.contentView.addChildView(view);
    this.view = view;
  }

  guard(c) {
    const check = e => { if (e.isMainFrame === false) return; const place = placeOf(e.url); if (place === 'claude' || place === 'signin') return; e.preventDefault(); if (place === 'outside') this.outside(e.url); };
    c.on('will-navigate', check);
    c.on('will-redirect', check);
  }

  // After signing in, Claude can land on its start page. Go on to the thread that was asked for, once.
  at(url) {
    const login = isLogin(url) || placeOf(url) !== 'claude';
    if (login) this.signing = true;
    else if (this.signing) { this.signing = false; if (!url.startsWith(this.url.split('?')[0])) { this.load(); return; } }
    this.say(login ? 'signin' : 'ready');
  }

  say(state, error = '') { this.state = state; this.tell({ state, error }); }
  load() { this.say('loading'); this.view.webContents.loadURL(this.url).catch(() => {}); }

  // Shows the thread at this place of the window. The same thread is not loaded again, so what was typed there stays.
  show({ url, rect }) {
    if (!isProjectLink(url)) throw new Error('This is not the address of a Claude project.');
    if (!this.view) this.make();
    const other = url !== this.url;
    this.url = url; this.rect = rect;
    if (other) this.load(); else this.tell({ state: this.state, error: '' });
    this.place();
  }
  place() {
    if (!this.view) return;
    const on = !!this.rect && this.state !== 'error', z = this.win.webContents.getZoomFactor();
    if (on) this.view.setBounds({ x: Math.round(this.rect.x * z), y: Math.round(this.rect.y * z), width: Math.round(this.rect.width * z), height: Math.round(this.rect.height * z) });
    this.view.setVisible(on);
  }
  hide() { this.rect = null; this.place(); }
  again() { if (this.view) { this.load(); this.place(); } }

  // Signs out of Claude in this app only.
  async forget() {
    this.close();
    await this.session.fromPartition('persist:claude').clearStorageData();
  }
  close() {
    if (!this.view) return;
    if (!this.win.isDestroyed()) this.win.contentView.removeChildView(this.view);
    this.view.webContents.close();
    this.view = null; this.url = null; this.rect = null; this.state = null; this.signing = false;
  }
}
