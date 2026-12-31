// Removes the chats that a test with real Claude left on this Mac. Only chats of the test's own temporary folder are touched.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function cleanUp(base) {
  if (!path.basename(base).startsWith('coordinator-') || !base.includes(`${os.tmpdir().replace(/\/$/, '')}/`)) throw new Error(`Not a test folder: ${base}`);
  const root = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects'), name = base.replace(/[^A-Za-z0-9]/g, '-');
  for (const d of fs.existsSync(root) ? fs.readdirSync(root) : []) if (d === name || d.startsWith(`${name}-`)) fs.rmSync(path.join(root, d), { recursive: true, force: true });
  fs.rmSync(base, { recursive: true, force: true });
}
