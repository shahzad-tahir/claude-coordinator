// Builds the app in out/, with the name from app.config.js. Signs it for this Mac only.
import { packager } from '@electron/packager';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { foreign, wrongNode } from './arch.mjs';
import config from '../app.config.js';

// macOS uses the name for the file, so it can't hold these characters.
if (process.platform !== 'darwin') { console.error('A Mac app can only be packaged on a Mac.'); process.exit(1); }
if (!config.name?.trim() || config.name.startsWith('.') || /[/:\\"'\n]/.test(config.name)) { console.error('Choose another name in app.config.js. It cannot be empty, start with a dot, or hold / : \\ or quotes.'); process.exit(1); }

let chip = '';
try { chip = execFileSync('/usr/sbin/sysctl', ['-n', 'hw.optional.arm64'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { /* an Intel Mac doesn't know this name */ }
const why = wrongNode({ arch: process.arch, chip, chosen: process.env.COORDINATOR_ARCH });
if (why) { console.error(why); process.exit(1); }

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const arch = process.env.COORDINATOR_ARCH || process.arch;
const [dir] = await packager({
  dir: root, out: path.join(root, 'out'), overwrite: true, platform: 'darwin', arch,
  name: config.name, appBundleId: config.bundleId, appCategoryType: 'public.app-category.developer-tools',
  icon: path.join(root, 'build/icon.icns'), asar: false, prune: true,
  ignore: [/^\/(out|test|dev|scripts|\.git|\.gitignore|README\.md|SETUP\.md|CLAUDE\.md|docs)($|\/)/, /^\/src\/renderer($|\/)/, /\.map$/],
  extendInfo: { LSMinimumSystemVersion: '13.0', NSHumanReadableCopyright: '' },
});
const app = path.join(dir, `${config.name}.app`);
const wrong = foreign(app, arch);
if (wrong.length) { console.error(`These parts are not built for ${arch}:\n${wrong.join('\n')}`); process.exit(1); }
// "-" signs without a certificate, which is enough for the Mac that built it.
execFileSync('codesign', ['--force', '--deep', '--sign', process.env.COORDINATOR_SIGN || '-', app], { stdio: 'inherit' });
execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
console.log(app);
