// Small files the desktop app keeps, and the safe way to write any file.
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

// Writes beside the file, then swaps it in, so a crash or a full disk leaves the old file whole.
async function writeWhole(file, content) {
  let target = file, mode;
  try {
    target = await fs.realpath(file); // a link stays a link, and the file it points to is replaced
    mode = (await fs.stat(target)).mode & 0o777;
    await fs.access(target, fs.constants.W_OK); // swapping would get round a read-only file
  } catch (err) { if (err.code !== 'ENOENT') throw err; }
  const temp = path.join(path.dirname(target), `.${path.basename(target).slice(0, 80)}.${crypto.randomBytes(4).toString('hex')}.tmp`);
  try {
    const f = await fs.open(temp, 'wx', mode ?? 0o666);
    try { await f.writeFile(content); if (mode !== undefined) await f.chmod(mode); await f.sync(); } finally { await f.close(); }
    await fs.rename(temp, target);
  } catch (err) {
    await fs.rm(temp, { force: true }).catch(() => { /* the first error is the one to report */ });
    throw err;
  }
}

// One JSON file of settings, read once. Damaged or missing means the starting values.
class Store {
  constructor(file, start) { this.file = file; this.start = start; this.data = null; this.saving = Promise.resolve(); }
  async get() {
    if (!this.data) {
      let found = {};
      try { found = JSON.parse(await fs.readFile(this.file, 'utf8')); }
      catch (err) { if (err.code !== 'ENOENT') console.warn(`Fable couldn’t read ${path.basename(this.file)}:`, err.message); }
      this.data ||= { ...this.start, ...(found && typeof found === 'object' && !Array.isArray(found) ? found : {}) };
    }
    return this.data;
  }
  async set(patch) {
    Object.assign(await this.get(), patch);
    this.saving = this.saving.catch(() => {}).then(async () => {
      await fs.mkdir(path.dirname(this.file), { recursive: true });
      await writeWhole(this.file, JSON.stringify(this.data, null, 2));
    });
    await this.saving;
    return this.data;
  }
}

// What went wrong, in words for the writer.
function reason(err) {
  const said = {
    ENOSPC: 'the disk is full', EDQUOT: 'the disk is full', EACCES: 'you don’t have permission to write there', EPERM: 'you don’t have permission to write there',
    EROFS: 'that disk is read-only', ENOENT: 'the folder isn’t there', EIO: 'the disk reported an error', ENAMETOOLONG: 'the name is too long', EISDIR: 'it’s a folder'
  }[err?.code];
  return said || String(err?.message || err);
}

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;

module.exports = { Store, writeWhole, sha256, reason, stamp };
