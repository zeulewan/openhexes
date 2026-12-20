// Development only. Use the release Worker and real workerd storage on loopback.
// Only the game socket passes through this adapter, never browser cookies or
// arbitrary requests to the Miniflare port.
import { readFile } from 'node:fs/promises';
import { request } from 'node:http';
import { Miniflare } from 'miniflare';
import { bundleRooms } from '../tools/build-rooms.mjs';

export async function localRooms(directory) {
  const [script, schema] = await Promise.all([
    bundleRooms(), readFile(new URL('./rooms.sql', import.meta.url), 'utf8'),
  ]);
  const mf = new Miniflare({
    host: '127.0.0.1', port: 0, cf: false,
    workers: [{ config: {
      name: 'local-rooms', compatibilityDate: '2026-12-01',
      manifest: { mainModule: 'rooms.mjs', modules: { 'rooms.mjs': { type: 'esm', contents: script } } },
      env: {
        LOCAL: { type: 'json', value: true },
        ROOMS: { type: 'durable-object', worker: 'local-rooms', exportName: 'Room' },
        COUNTS: { type: 'd1', id: 'room-counts' },
      },
      exports: { Room: { type: 'durable-object', storage: 'sqlite' } },
    } }],
    resourcePersistencePath: directory,
  });
  try {
    const [url, db] = await Promise.all([mf.ready, mf.getD1Database('COUNTS')]);
    // D1 exec() treats every line as a statement. Keep multiline definitions intact.
    const ddl = schema.replace(/--[^\n]*/g, '').split(';').map(sql => sql.trim()).filter(Boolean);
    await db.batch(ddl.map(sql => db.prepare(sql)));
    return { db, mf, upgrade: upgradeHandler(url.port), dispose: () => mf.dispose() };
  } catch (error) {
    await mf.dispose();
    throw error;
  }
}

function upgradeHandler(port) {
  return (req, socket, head) => {
    const deny = status => socket.end('HTTP/1.1 ' + status + ' Rejected\r\nConnection: close\r\n\r\n');
    const { host, origin, upgrade } = req.headers;
    const local = '127.0.0.1:' + socket.localPort;
    if (host !== local && host !== 'localhost:' + socket.localPort) return deny(403);
    if (origin && origin !== 'http://' + host) return deny(403);
    if (!/^\/api\/rooms\/v1\/[A-HJ-NP-Z2-9]{6}$/.test(req.url)) return deny(404);
    const key = req.headers['sec-websocket-key'];
    if (req.method !== 'GET' || upgrade?.toLowerCase() !== 'websocket' || !key ||
      req.headers['sec-websocket-version'] !== '13') return deny(400);

    const proxy = request({
      hostname: '127.0.0.1', port, path: req.url, agent: false,
      headers: { Connection: 'Upgrade', Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': key, ...(origin && { Origin: origin }) },
    });
    socket.on('error', () => proxy.destroy());
    proxy.on('error', () => socket.destroy());
    proxy.on('response', res => { res.resume(); deny(res.statusCode); });
    proxy.on('upgrade', (res, upstream, initial) => {
      if (socket.destroyed) return upstream.destroy();
      upstream.on('error', () => socket.destroy());
      upstream.on('close', () => socket.destroy());
      socket.on('close', () => upstream.destroy());
      socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n' +
        'Sec-WebSocket-Accept: ' + res.headers['sec-websocket-accept'] + '\r\n\r\n');
      if (initial.length) socket.write(initial);
      if (head.length) upstream.write(head);
      socket.pipe(upstream).pipe(socket);
    });
    proxy.end();
  };
}
