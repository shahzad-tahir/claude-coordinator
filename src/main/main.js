import { app, BrowserWindow, clipboard, Menu, Notification, Tray, WebContentsView, dialog, ipcMain, nativeImage, net, powerSaveBlocker, protocol, safeStorage, screen, session, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as sdk from '@anthropic-ai/claude-agent-sdk';
import { Hub } from '../core/hub.js';
import { Store } from '../core/store.js';
import { Secrets } from './secrets.js';
import { Alerts, KINDS } from './alerts.js';
import { ClaudeView } from './claude-view.js';
import { inClaudeApp, isProjectLink } from '../core/claude-link.js';
import { isRunLink } from '../core/routine.js';
import config from '../../app.config.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ORIGIN = 'coordinator://app';
let win, menu, tray, hub, store, last, claude, blocker = null, leaving = false, pendingShow = null, alertsBroken = false;
const alive = new Set(); // notifications still on screen; macOS drops their buttons when they are garbage collected

app.setName(config.name);
// The folder keeps its name when the app gets another one, so settings and proof stay.
app.setPath('userData', process.env.COORDINATOR_DATA ? path.resolve(process.env.COORDINATOR_DATA) : path.join(app.getPath('appData'), 'Claude Coordinator'));
protocol.registerSchemesAsPrivileged([{ scheme: 'coordinator', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => open());
  app.whenReady().then(start);
}

function start() {
  const dir = app.getPath('userData');
  store = new Store(dir);
  hub = new Hub({ store, sdk, secrets: new Secrets(dir, safeStorage) });

  protocol.handle('coordinator', async req => {
    const url = new URL(req.url);
    const rel = decodeURIComponent(url.pathname).slice(1) || 'index.html';
    try {
      if (rel === 'linear-file') { const f = await hub.linear.file(url.searchParams.get('u')); return new Response(f.data, { headers: { 'content-type': f.type, 'cache-control': 'max-age=3600' } }); }
      if (rel === 'github-file') { const f = await hub.github.file(url.searchParams.get('u')); return new Response(f.data, { headers: { 'content-type': f.type, 'cache-control': 'max-age=3600' } }); }
      if (rel === 'attached' || rel === 'chat-picture') { const f = await hub.picture(rel, k => url.searchParams.get(k)); return f ? new Response(f.data, { headers: { 'content-type': f.type, 'cache-control': 'max-age=3600' } }) : new Response('', { status: 404 }); }
      const base = path.join(root, 'dist');
      const file = rel.startsWith('files/') ? hub.evidence.resolve(rel.slice(6)) : path.resolve(base, rel);
      if (!rel.startsWith('files/') && !file.startsWith(base + path.sep)) return new Response('', { status: 404 });
      return await net.fetch(pathToFileURL(file).toString());
    } catch { return new Response('', { status: 404 }); }
  });

  ipcMain.handle('call', async (e, method, args = {}) => {
    if (!e.senderFrame?.url.startsWith(`${ORIGIN}/`)) return { ok: false, error: 'Not allowed.' };
    try { return { ok: true, value: UI[method] ? await UI[method](args) : await hub.call(method, args) }; } catch (err) { return { ok: false, error: err.message }; }
  });

  const alerts = new Alerts(store, notify);
  hub.on('data', d => { last = d; send('data', d); badge(d); alerts.take(d); awake(d); });
  hub.on('chat', x => win?.webContents.send('event', 'chat', x));
  hub.on('show', x => win?.webContents.send('event', 'show', x));

  buildMenu();
  makeTray();
  makeWindow();
  hub.start();
}

const UI = {
  'ui.ready': () => { if (pendingShow) { const x = pendingShow; pendingShow = null; setTimeout(() => win.webContents.send('event', 'show', x), 50); } return hub.snapshot(); },
  'ui.show': x => { menu?.hide(); open(x); },
  'ui.web': ({ url, rect }) => { if (rect) claude.show({ url, rect }); else claude.hide(); },
  'ui.webAgain': () => claude.again(),
  'ui.webForget': () => claude.forget(),
  'ui.openClaude': ({ url }) => openClaude(url),
  'ui.copy': ({ text }) => clipboard.writeText(String(text)),
  'ui.menuSize': ({ height }) => { if (menu && height > 0) { const max = screen.getPrimaryDisplay().workArea.height - 40; menu.setSize(400, Math.round(Math.min(height, max))); } },
};

// Opens a project thread in the Claude app. Without the app it opens in the browser.
async function openClaude(url) {
  if (!isProjectLink(url) && !isRunLink(url)) throw new Error('This is not the address of a Claude project.');
  const at = store.get('claudeApp').replace(/^~/, app.getPath('home'));
  if (!fs.existsSync(at)) { await shell.openExternal(url); return { where: 'browser' }; }
  await new Promise((ok, no) => execFile('/usr/bin/open', ['-a', at, inClaudeApp(url)], e => (e ? no(new Error('The Claude app could not be opened.')) : ok())));
  return { where: 'app' };
}

function send(name, data) { for (const w of [win, menu]) if (w && !w.isDestroyed()) w.webContents.send('event', name, data); }

const outside = url => { if (/^https:\/\//.test(url)) shell.openExternal(url); };
const web = () => ({ preload: path.join(root, 'src/main/preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true });

// Pages stay inside the app. Links open in the browser.
function guard(w) {
  w.webContents.setWindowOpenHandler(({ url }) => { outside(url); return { action: 'deny' }; });
  w.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(`${ORIGIN}/`)) { e.preventDefault(); outside(url); } });
}

function makeWindow() {
  const b = store.get('window') || { width: 1360, height: 880 };
  const seen = b.x != null && screen.getAllDisplays().some(d => b.x < d.bounds.x + d.bounds.width - 80 && b.x + b.width > d.bounds.x + 80 && b.y >= d.bounds.y - 10 && b.y < d.bounds.y + d.bounds.height - 80);
  win = new BrowserWindow({ width: b.width, height: b.height, ...(seen ? { x: b.x, y: b.y } : {}), minWidth: 760, minHeight: 560, title: config.name, titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 24, y: 24 }, backgroundColor: store.get('dark') ? '#16211F' : '#DCE8E6', show: false, webPreferences: web() });
  guard(win);
  claude = new ClaudeView({ win, View: WebContentsView, session, outside, tell: x => { if (!win.isDestroyed()) win.webContents.send('event', 'web', x); } });
  win.once('ready-to-show', () => win.show());
  win.loadURL(`${ORIGIN}/index.html`);
  let timer;
  const keep = () => { clearTimeout(timer); timer = setTimeout(() => { if (win && !win.isDestroyed() && !win.isFullScreen()) store.set('window', win.getBounds()); }, 500); };
  win.on('resize', keep); win.on('move', keep);
  // Closing the window keeps the app in the menu bar, so chats go on.
  win.on('close', e => { if (!leaving) { e.preventDefault(); win.hide(); } });
}

function open(x) {
  if (!win || win.isDestroyed()) { pendingShow = x || null; makeWindow(); return; }
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
  if (x) win.webContents.send('event', 'show', x);
}
app.on('activate', () => { if (hub) open(); });

function makeTray() {
  const icon = nativeImage.createFromPath(path.join(root, 'build/trayTemplate.png'));
  icon.setTemplateImage(true);
  tray = new Tray(icon);
  tray.setToolTip(config.name);
  tray.on('click', toggleMenu);
  tray.on('right-click', () => tray.popUpContextMenu(Menu.buildFromTemplate([{ label: `Open ${config.name}`, click: () => open() }, { type: 'separator' }, { label: 'Quit', click: () => app.quit() }])));
}

function toggleMenu() {
  if (!menu) {
    menu = new BrowserWindow({ width: 400, height: 420, show: false, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, webPreferences: web() });
    menu.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    guard(menu);
    menu.on('blur', () => { menu.hide(); menu.hiddenAt = Date.now(); });
    menu.loadURL(`${ORIGIN}/menu.html`);
    menu.webContents.once('did-finish-load', () => setTimeout(place, 150));
    return;
  }
  if (menu.isVisible() || Date.now() - (menu.hiddenAt || 0) < 250) { menu.hide(); return; }
  place();
}
function place() {
  const t = tray.getBounds(), area = screen.getDisplayNearestPoint({ x: t.x, y: t.y }).workArea, [w] = menu.getSize();
  menu.setPosition(Math.round(Math.min(Math.max(t.x + t.width / 2 - w / 2, area.x + 8), area.x + area.width - w - 8)), Math.round(t.y + t.height + 5));
  menu.show(); menu.focus();
}

// The same number as Needs you and the Dashboard.
function badge(d) {
  const n = d.questions.length + d.reviews.length + d.comments.length;
  tray.setTitle(n ? ` ${n}` : '', { fontType: 'monospacedDigit' });
  app.setBadgeCount(n);
}

// The Mac may dim the screen, but it does not pause the app while a chat works.
function awake(d) {
  const busy = d.chats.some(c => c.running && c.state === 'working');
  if (busy && blocker == null) blocker = powerSaveBlocker.start('prevent-app-suspension');
  if (!busy && blocker != null) { powerSaveBlocker.stop(blocker); blocker = null; }
}

function notify(a) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title: a.title, body: a.body.slice(0, 220), actions: (a.answers || []).map(o => ({ type: 'button', text: o.label })), silent: a.kind !== 'questions' && a.kind !== 'problems' });
  const drop = () => alive.delete(n);
  n.on('click', () => { drop(); open(a.show); });
  n.on('action', (e, i) => {
    drop();
    const o = a.answers[e.actionIndex ?? i];
    if (o) hub.call('answer', { id: a.id, option: o.option }).catch(err => { open(a.show); dialog.showErrorBox('Your answer was not sent', err.message); });
  });
  n.on('close', drop);
  n.on('failed', (_e, error) => { drop(); app.dock?.bounce('informational'); if (!alertsBroken) { alertsBroken = true; console.error(`Notifications do not work: ${error}`); } });
  alive.add(n);
  n.show();
}

function buildMenu() {
  const go = (label, scr, n) => ({ label, accelerator: `Cmd+${n}`, click: () => open({ screen: scr }) });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu', submenu: [
      { role: 'about' }, { type: 'separator' },
      { label: 'Connections', accelerator: 'Cmd+,', click: () => open({ screen: 'conn' }) },
      { label: 'Notify Me About', submenu: KINDS.map(([k, label]) => ({ label, type: 'checkbox', checked: !(store.get('quiet') || {})[k], click: i => store.set('quiet', { ...store.get('quiet'), [k]: !i.checked }) })) },
      { label: 'Open at Login', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin, click: i => app.setLoginItemSettings({ openAtLogin: i.checked }) },
      { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' },
    ] },
    { role: 'editMenu' },
    { label: 'View', submenu: [go('Dashboard', 'dash', 1), go('Needs You', 'needs', 2), go('Board', 'board', 3), go('Live', 'live', 4), go('Chats', 'chats', 5), go('Pull Requests', 'prs', 6), go('History', 'history', 7), go('Claude Project', 'claude', 8), { type: 'separator' }, { label: 'Refresh', accelerator: 'Cmd+R', click: () => hub.call('refresh').catch(() => {}) }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }, { role: 'toggleDevTools' }] },
    { role: 'windowMenu' },
  ]));
}

app.on('before-quit', e => {
  const busy = last?.chats.filter(c => c.running && c.state !== 'idle') || [];
  if (!leaving && busy.length) {
    const pick = dialog.showMessageBoxSync({ type: 'warning', message: busy.length === 1 ? `The ${busy[0].ticket} chat is still working` : `${busy.length} chats are still working`, detail: 'They stop when you quit. You can continue them later from the ticket.', buttons: ['Keep the app open', 'Quit'], defaultId: 0, cancelId: 0 });
    if (pick === 0) { e.preventDefault(); return; }
  }
  leaving = true;
  hub?.close();
});
app.on('window-all-closed', () => { /* the app stays in the menu bar */ });
