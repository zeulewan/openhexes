// Development-only loopback adapter. No account data is written to the checkout.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, createReadStream, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { extname, join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import accounts from './accounts.mjs';

function rateLimit(limit) {
  const hits = new Map();
  let since = 0;
  return { limit({ key }) {
    if (Date.now() - since >= 60000) { since = Date.now(); hits.clear(); }
    const count = (hits.get(key) || 0) + 1;
    hits.set(key, count);
    return { success: count <= limit };
  } };
}

export function localAccountEnv(directory) {
  let pepper = randomBytes(32).toString('hex');
  if (directory) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const key = join(directory, 'local.key');
    try { writeFileSync(key, pepper, { flag: 'wx', mode: 0o600 }); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      pepper = readFileSync(key, 'utf8').trim();
    }
  }
  const db = new DatabaseSync(directory ? join(directory, 'accounts.sqlite') : ':memory:');
  db.exec(readFileSync(new URL('accounts.sql', import.meta.url), 'utf8'));
  return {
    DB: {
      prepare(sql) {
        const statement = db.prepare(sql);
        return { bind: (...args) => ({
          first: () => statement.get(...args), run: () => statement.run(...args),
          all: () => ({ results: statement.all(...args) }),
        }) };
      },
      batch(entries) {
        db.exec('BEGIN');
        try { entries.forEach(stmt => stmt.run()); db.exec('COMMIT'); }
        catch (error) { db.exec('ROLLBACK'); throw error; }
      },
    },
    AUTH_LIMIT: rateLimit(100), LOGIN_LIMIT: rateLimit(15), PEPPER: pepper,
  };
}

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.png': 'image/png', '.wav': 'audio/wav' };

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const directory = process.env.OPENHEXES_DATA_DIR || join(homedir(), '.openhexes', 'local');
  const env = localAccountEnv(directory);
  const { localRooms } = await import('./roomsLocal.mjs');
  const rooms = await localRooms(join(directory, 'rooms'));
  const host = '127.0.0.1:' + Number(process.env.PORT || 8000);
  const server = createServer(async (req, res) => {
    const stop = code => { res.writeHead(code); res.end(); };
    try {
      if (req.headers.host !== host) return stop(403);
      const url = new URL(req.url, 'http://' + host);
      if (url.host !== host) return stop(403);
      if (url.pathname.startsWith('/api/account/') && req.method === 'POST') {
        if (!(Number(req.headers['content-length']) <= 61000)) return stop(413);
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const headers = { ...req.headers, 'cf-connecting-ip': '127.0.0.1' };
        // The simulator cannot send Secure cookies over local HTTP. Never change
        // the deployed Worker's secure cookie or enable this outside loopback.
        headers.cookie = (headers.cookie || '').replace(/\boh-local=/g, '__Host-openhexes=');
        const result = await accounts.fetch(new Request(url, { method: 'POST', headers, body: Buffer.concat(chunks) }), env);
        const out = Object.fromEntries(result.headers);
        if (out['set-cookie']) out['set-cookie'] = out['set-cookie'].replace('__Host-openhexes=', 'oh-local=').replace('; Secure', '');
        res.writeHead(result.status, out);
        res.end(await result.text());
        return;
      }
      if (['/support', '/privacy'].includes(url.pathname)) {
        res.writeHead(308, { Location: url.pathname + '/' + url.search });
        return res.end();
      }
      const name = url.pathname.slice(1) + (url.pathname.endsWith('/') ? 'index.html' : '');
      if (!/^(index\.html|(?:assets|css|js|support|privacy)\/[-A-Za-z0-9_./]+)$/.test(name) || name.includes('..')) return stop(404);
      const file = join(root, name);
      if (!types[extname(file)] || !statSync(file, { throwIfNoEntry: false })?.isFile()) return stop(404);
      res.writeHead(200, { 'Content-Type': types[extname(file)] });
      createReadStream(file).pipe(res);
    } catch { stop(500); }
  });
  server.on('upgrade', rooms.upgrade);
  server.listen(Number(host.split(':')[1]), '127.0.0.1', () => console.log('OpenHexes at http://' + host));
  const shutdown = async () => {
    server.close();
    await rooms.dispose();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
