// File driver: data/db.json on the local disk, written atomically. Used for local mode (Start Uniforms.bat).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../config.js';

const safe = (name) => String(name).replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+/, '_');

export function fileDriver() {
  const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
  const DB_FILE = path.join(DATA_DIR, 'db.json');
  const BACKUP_DIR = path.join(DATA_DIR, 'backups');
  const DOC_DIR = path.join(DATA_DIR, 'documents');

  const writeAtomic = (file, data) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, data);
    // OneDrive or antivirus can hold the file for a moment; retry the rename briefly
    for (let i = 0; ; i++) {
      try {
        fs.renameSync(tmp, file);
        return;
      } catch (e) {
        if (i >= 8 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
        const until = Date.now() + 60;
        while (Date.now() < until) { /* short wait */ }
      }
    }
  };

  return {
    name: 'file',
    sync: true, // writes are synchronous and immediate
    location: DATA_DIR,
    async load() {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      if (!fs.existsSync(DB_FILE)) return { json: null, etag: null };
      return { json: fs.readFileSync(DB_FILE, 'utf8'), etag: null };
    },
    writeSync(json) {
      writeAtomic(DB_FILE, json);
      return null;
    },
    async write(json) {
      writeAtomic(DB_FILE, json);
      return null;
    },
    async backup(name, json) {
      fs.mkdirSync(BACKUP_DIR, { recursive: true });
      const file = path.join(BACKUP_DIR, name);
      fs.writeFileSync(file, json);
      return file;
    },
    async hasBackup(name) {
      return fs.existsSync(path.join(BACKUP_DIR, name));
    },
    async pruneBackups(keep = 30) {
      if (!fs.existsSync(BACKUP_DIR)) return;
      const all = fs.readdirSync(BACKUP_DIR).filter((f) => /^db-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
      while (all.length > keep) fs.unlinkSync(path.join(BACKUP_DIR, all.shift()));
    },
    async saveDocument(name, buffer) {
      fs.mkdirSync(DOC_DIR, { recursive: true });
      const file = path.join(DOC_DIR, safe(name));
      fs.writeFileSync(file, buffer);
      return file;
    },
    async readDocument(name) {
      const file = path.join(DOC_DIR, safe(name));
      return fs.existsSync(file) ? fs.readFileSync(file) : null;
    },
  };
}
