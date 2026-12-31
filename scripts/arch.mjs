import fs from 'node:fs';
import path from 'node:path';

const CPU = { 0x0100000c: 'arm64', 0x01000007: 'x64' };

// The processors a program file was built for, or null when it is no Mac program.
export function archs(b) {
  if (b.length < 8) return null;
  if (b.readUInt32LE(0) === 0xfeedfacf) return [CPU[b.readUInt32LE(4)] || 'other'];
  const wide = b.readUInt32BE(0) === 0xcafebabf, n = b.readUInt32BE(4);
  // Java class files start with the same four bytes, but then have a much higher number.
  if ((!wide && b.readUInt32BE(0) !== 0xcafebabe) || n > 20) return null;
  return Array.from({ length: n }, (_, i) => 8 + i * (wide ? 32 : 20)).filter(at => at + 4 <= b.length).map(at => CPU[b.readUInt32BE(at)] || 'other');
}

// Why this Node would build the wrong app, or null. An Intel Node also runs on Apple silicon, translated, and then
// npm installs Intel parts and the app comes out as an Intel app. `chip` is what "sysctl -n hw.optional.arm64" prints.
export function wrongNode({ arch, chip, chosen }) {
  if (chosen || arch !== 'x64' || String(chip).trim() !== '1') return null;
  return 'This Mac has Apple silicon, but this Node is made for Intel, so the app would be an Intel app.\nInstall Node for Apple silicon (arm64), check that "node -p process.arch" prints arm64, delete the folder node_modules, and run "npm install" and "npm run package" again.';
}

// Every program file below a folder that does not run on this processor without translation.
export function foreign(dir, arch) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!e.isFile()) continue;
    const file = path.join(e.parentPath, e.name), h = fs.openSync(file), b = Buffer.alloc(1024);
    try { const a = archs(b.subarray(0, fs.readSync(h, b, 0, 1024, 0))); if (a && !a.includes(arch)) out.push(`${path.relative(dir, file)} (${a.join(', ')})`); } finally { fs.closeSync(h); }
  }
  return out;
}
