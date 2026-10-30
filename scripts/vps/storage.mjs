import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

// One database shared by web requests, cron and the single heavy-job queue.
// SQLite serializes writers; JSON read/modify/write stores must stay in one app process.
export function openStorage(directory, { now = () => Date.now(), maxMediaBytes = 512 * 1024 * 1024 } = {}) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  fs.chmodSync(directory, 0o700);
  const mediaDir = path.join(directory, 'objects');
  fs.mkdirSync(mediaDir, { recursive: true, mode: 0o700 });
  const dbPath = path.join(directory, 'postmulti.sqlite');
  const db = new DatabaseSync(dbPath);
  fs.chmodSync(dbPath, 0o600);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires INTEGER);
    CREATE TABLE IF NOT EXISTS media (key TEXT PRIMARY KEY, file TEXT NOT NULL, size INTEGER NOT NULL, hash TEXT NOT NULL, type TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, kind TEXT NOT NULL, payload TEXT NOT NULL, state TEXT NOT NULL, created INTEGER NOT NULL);`);
  const removeExpired = () => db.prepare('DELETE FROM kv WHERE expires IS NOT NULL AND expires <= ?').run(now());
  const write = db.prepare('INSERT INTO kv VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, expires=excluded.expires');
  const kv = {
    async get(key) {
      const row = db.prepare('SELECT value,expires FROM kv WHERE key=?').get(String(key));
      return row && (row.expires === null || row.expires > now()) ? row.value : null;
    },
    async put(key, value, options = {}) {
      const ttl = options.expirationTtl;
      if (ttl !== undefined && (!Number.isFinite(ttl) || ttl <= 0)) throw new Error('TTL inválido');
      write.run(String(key), String(value), ttl === undefined ? null : now() + ttl * 1000);
    },
    async delete(key) { db.prepare('DELETE FROM kv WHERE key=?').run(String(key)); },
    async list({ prefix = '', limit = 1000, cursor = '' } = {}) {
      removeExpired();
      const after = cursor ? Buffer.from(cursor, 'base64url').toString('utf8') : '';
      const size = Math.max(1, Math.min(1000, Number(limit) || 1000));
      const rows = db.prepare('SELECT key, expires FROM kv WHERE substr(key,1,length(?))=? AND key>? ORDER BY key LIMIT ?').all(prefix, prefix, after, size + 1);
      const more = rows.length > size;
      const page = rows.slice(0, size);
      return { keys: page.map(r => ({ name: r.key, ...(r.expires === null ? {} : { expiration: Math.floor(r.expires / 1000) }) })),
        list_complete: !more, cursor: more ? Buffer.from(page.at(-1).key).toString('base64url') : '' };
    },
    async restore(entries, expirations = {}) {
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const [key, value] of Object.entries(entries)) {
          const expiration = expirations[key];
          if (expiration && expiration * 1000 <= now()) continue;
          write.run(key, value, expiration ? expiration * 1000 : null);
        }
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    },
  };
  // Import a previous JSON installation once. Malformed input stops startup.
  const legacy = path.join(directory, 'kv-store.json');
  if (fs.existsSync(legacy)) {
    const entries = JSON.parse(fs.readFileSync(legacy, 'utf8'));
    if (!entries || Array.isArray(entries) || Object.values(entries).some(v => typeof v !== 'string')) throw new Error('KV legado inválido; restaure um backup');
    if (!db.prepare('SELECT count(*) AS n FROM kv').get().n) {
      db.exec('BEGIN IMMEDIATE');
      try { for (const [k,v] of Object.entries(entries)) write.run(k,v,null); db.exec('COMMIT'); }
      catch (e) { db.exec('ROLLBACK'); throw e; }
      fs.renameSync(legacy, legacy + '.migrated');
    } else throw new Error('KV legado e SQLite coexistem; confira os dados antes de remover o arquivo legado');
  }
  const info = row => row ? { key: row.key, size: row.size, etag: row.hash,
    httpMetadata: { contentType: row.type }, writeHttpMetadata(headers) { headers.set('content-type', row.type); } } : null;
  const bucket = {
    async put(key, value, options = {}) {
      if (typeof key !== 'string' || !key || key.length > 4096) throw new Error('Chave de mídia inválida');
      const file = createHash('sha256').update(key).digest('hex');
      const temp = path.join(mediaDir, randomUUID() + '.part');
      const hash = createHash('sha256');
      let size = 0;
      const input = value?.getReader ? Readable.fromWeb(value) : Readable.from([Buffer.from(value)]);
      const meter = new Transform({ transform(chunk, encoding, done) {
        size += chunk.length;
        if (size > maxMediaBytes) return done(new Error('Arquivo excede o limite de mídia da VPS'));
        hash.update(chunk); done(null, chunk);
      } });
      try {
        await pipeline(input, meter, fs.createWriteStream(temp, { flags: 'wx', mode: 0o600 }));
        fs.renameSync(temp, path.join(mediaDir, file));
        const digest = hash.digest('hex');
        db.prepare('INSERT INTO media VALUES (?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET file=excluded.file,size=excluded.size,hash=excluded.hash,type=excluded.type')
          .run(key, file, size, digest, options.httpMetadata?.contentType || 'application/octet-stream');
        return { key, size, sha256: digest };
      } finally { fs.rmSync(temp, { force: true }); }
    },
    async head(key) { return info(db.prepare('SELECT * FROM media WHERE key=?').get(key)); },
    async get(key, options = {}) {
      const row = db.prepare('SELECT * FROM media WHERE key=?').get(key);
      if (!row) return null;
      const range = options.range;
      const start = range?.offset || 0;
      const end = range?.length ? Math.min(row.size - 1, start + range.length - 1) : row.size - 1;
      const body = row.size ? Readable.toWeb(fs.createReadStream(path.join(mediaDir, row.file), { start, end })) : new ReadableStream({ start(c) { c.close(); } });
      return { ...info(row), body };
    },
    async list({ cursor = '', limit = 1000 } = {}) {
      const after = cursor ? Buffer.from(cursor, 'base64url').toString('utf8') : '';
      const size = Math.max(1, Math.min(1000, Number(limit) || 1000));
      const rows = db.prepare('SELECT * FROM media WHERE key>? ORDER BY key LIMIT ?').all(after, size + 1);
      return { objects: rows.slice(0, size).map(info), truncated: rows.length > size,
        cursor: rows.length > size ? Buffer.from(rows[size - 1].key).toString('base64url') : undefined };
    },
    async delete(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) {
        const row = db.prepare('SELECT file FROM media WHERE key=?').get(key);
        db.prepare('DELETE FROM media WHERE key=?').run(key);
        if (row) fs.rmSync(path.join(mediaDir, row.file), { force: true });
      }
    },
  };
  return { kv, bucket, db, close() { db.close(); } };
}
