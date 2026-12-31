import fs from 'node:fs';
import path from 'node:path';

// Keys are encrypted with a key that macOS keeps in the Keychain.
export class Secrets {
  constructor(dir, safeStorage) {
    this.file = path.join(dir, 'secrets.json'); this.safe = safeStorage;
    try { this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { this.data = {}; }
  }
  get(name) {
    if (!this.data[name]) return null;
    try { return this.safe.decryptString(Buffer.from(this.data[name], 'base64')); } catch { return null; }
  }
  set(name, value) {
    if (value && !this.safe.isEncryptionAvailable()) throw new Error('macOS did not allow the app to encrypt the key, so it was not saved.');
    if (value) this.data[name] = this.safe.encryptString(value).toString('base64'); else delete this.data[name];
    fs.writeFileSync(this.file, JSON.stringify(this.data), { mode: 0o600 });
  }
}
