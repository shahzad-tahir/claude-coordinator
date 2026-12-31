import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { run } from './shell.js';
import { ticketIn, slug } from './text.js';

export const home = p => (p?.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);
export const tilde = p => (p?.startsWith(os.homedir()) ? `~${p.slice(os.homedir().length)}` : p);
const git = (dir, ...args) => run('git', ['-C', dir, ...args]);

// "github.com:org/repo.git", also when ~/.ssh/config gives GitHub another name, such as github-work.
export const remoteName = url => url.match(/github[\w.-]*[:/]([^/]+)\/(.+?)(\.git)?$/i);

// Finds every work folder of the organization's repositories below the projects folder.
export async function scanFolders(projectsDir, org, prefixes) {
  if (!org) return [];
  const root = home(projectsDir);
  const names = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  const seen = new Map();
  await Promise.all(names.filter(d => d.isDirectory() && !d.name.startsWith('.')).map(async d => {
    const dir = path.join(root, d.name);
    if (!(await fs.stat(path.join(dir, '.git')).catch(() => null))) return;
    try {
      const remote = (await git(dir, 'remote', 'get-url', 'origin')).trim();
      const m = remoteName(remote);
      if (!m || m[1].toLowerCase() !== org.toLowerCase()) return;
      for (const block of (await git(dir, 'worktree', 'list', '--porcelain')).split('\n\n')) {
        const p = (block.match(/^worktree (.+)$/m) || [])[1];
        if (!p || seen.has(p) || /^prunable/m.test(block)) continue;
        const branch = (block.match(/^branch refs\/heads\/(.+)$/m) || [])[1] || '';
        seen.set(p, { path: p, repo: m[2], full: `${m[1]}/${m[2]}`, branch, ticket: ticketIn([branch, path.basename(p)], prefixes), main: !!(await fs.stat(path.join(p, '.git')).catch(() => null))?.isDirectory() });
      }
    } catch { /* not a usable repository */ }
  }));
  return [...seen.values()].sort((a, b) => a.path.localeCompare(b.path));
}

async function defaultBranch(dir) {
  const ref = await git(dir, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD').catch(async () => {
    await git(dir, 'remote', 'set-head', 'origin', '--auto');
    return git(dir, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD');
  });
  return ref.trim().replace(/^origin\//, '');
}

// Gives a ticket its own work folder. Uses the existing one when there is one, and never touches other folders.
export async function folderFor({ folders, ticket, title, repo, prefix }) {
  const mine = folders.find(f => f.repo.toLowerCase() === repo.toLowerCase() && f.ticket === ticket);
  if (mine) return { path: mine.path, made: false };
  const main = folders.find(f => f.repo.toLowerCase() === repo.toLowerCase() && f.main) || folders.find(f => f.repo.toLowerCase() === repo.toLowerCase());
  if (!main) throw new Error(`I found no folder for ${repo} in your projects folder. Clone it there first.`);
  const base = await defaultBranch(main.path);
  await run('git', ['-C', main.path, 'fetch', 'origin', base], { timeout: 180000 });
  const short = ticket.toLowerCase().replace('-', '');
  const dir = path.join(path.dirname(main.path), `${path.basename(main.path).replace(/-[a-z]{2,5}\d+$/, '')}-${short}`);
  if (await fs.stat(dir).catch(() => null)) throw new Error(`${tilde(dir)} already exists but is not a work folder of ${repo}.`);
  const branch = `${prefix}${ticket.toLowerCase()}-${slug(title || 'work')}`;
  const exists = await git(main.path, 'rev-parse', '--verify', `refs/heads/${branch}`).then(() => true, () => false);
  await run('git', ['-C', main.path, 'worktree', 'add', '--no-track', ...(exists ? [dir, branch] : ['-b', branch, dir, `origin/${base}`])], { timeout: 300000 });
  return { path: dir, branch, made: true };
}
