import { execFile } from 'node:child_process';
import os from 'node:os';

let asked = null;

// A Mac app started from Finder gets a short PATH, so gh, git and docker are not found.
// Ask the person's own login shell for its PATH once. Everyone who asks meanwhile waits for the same answer.
export const loginPath = () => (asked ||= findPath());
// Asking the login shell can take seconds, so a start uses the answer of the last time and checks it meanwhile.
export function knownPath(last, save) {
  const found = loginPath();
  if (last) asked = Promise.resolve(last);
  found.then(p => { asked = Promise.resolve(p); if (p !== last) save(p); });
}
async function findPath() {
  const extra = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin', `${os.homedir()}/.local/bin`];
  let found = '';
  try {
    const shell = process.env.SHELL || '/bin/zsh';
    const out = await exec(shell, ['-ilc', 'printf "__P__%s__P__" "$PATH"'], { timeout: 8000, killSignal: 'SIGKILL', env: process.env });
    found = (out.match(/__P__(.*)__P__/s) || [])[1] || '';
  } catch { /* the usual folders below are enough */ }
  return [...new Set([...found.split(':'), ...(process.env.PATH || '').split(':'), ...extra].filter(Boolean))].join(':');
}

function exec(cmd, args, opts) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 32 * 1024 * 1024, ...opts }, (err, stdout, stderr) => {
      if (err) reject(Object.assign(new Error((stderr || err.message).trim().split('\n').slice(-3).join('\n')), { code: err.code, stdout, stderr }));
      else resolve(stdout);
    });
  });
}

export async function run(cmd, args, opts = {}) {
  return exec(cmd, args, { timeout: 30000, ...opts, env: { ...process.env, ...opts.env, PATH: await loginPath() } });
}
