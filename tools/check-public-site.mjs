// Post-deployment check. Inspect the first response so redirects can't mask a
// fallback to a different release or a duplicate www page returning 200.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { origin, pages } from './public-pages.mjs';

const [dir, base = origin] = process.argv.slice(2);
if (!dir || !(base === origin || /^https:\/\/[a-z0-9-]+\.openhexes\.pages\.dev$/.test(base))) {
  throw Error('Usage: node tools/check-public-site.mjs <staged directory> [https://<preview>.openhexes.pages.dev]');
}
const www = 'https://www.openhexes.com';
const production = base === origin;
const read = path => readFileSync(join(dir, path), 'utf8');
const versions = readdirSync(join(dir, 'releases')).filter(name => /^[a-f0-9]{40}$/.test(name));
assert.ok(versions.length);
const get = (url, method = 'GET') => fetch(url, { method, redirect: 'manual', signal: AbortSignal.timeout(30000) });

async function check(url, file, hidden) {
  const response = await get(url);
  assert.equal(response.status, 200, url);
  assert.equal(/\bnoindex\b/i.test(response.headers.get('x-robots-tag')), hidden, url);
  const html = await response.text();
  assert.ok(html === read(file), 'Unexpected contents at ' + url);
  return html;
}

for (const path of pages) {
  const html = await check(base + path, path + 'index.html', !production);
  assert.deepEqual(html.match(/<link\b[^>]*rel="canonical"[^>]*>/g),
    ['<link rel="canonical" href="' + origin + path + '">']);
  if (production) {
    for (const [method, query] of [['GET', ''], ['GET', '?topic=privacy&ref=a%2Bb'], ['HEAD', '']]) {
      const r = await get(www + path + query, method);
      assert.ok([301, 308].includes(r.status), method + ' ' + path + ' returned ' + r.status);
      assert.equal(r.headers.get('location'), origin + path + query);
      await r.body?.cancel();
    }
    await check('https://openhexes.pages.dev' + path, path + 'index.html', true);
  }
}

for (const host of production ? [origin, www] : [base]) {
  const map = read('guide/index.html').match(/href="[^"]*(\?mapa=OH1\.[^"]+)"/)?.[1];
  assert.ok(map);
  for (const query of ['?ref=friend&sala=ABCDE', '?sala=ABC234', map]) {
    await check(host + '/' + query, 'index.html', !production);
  }
  for (let i = 0; i < versions.length; i += 5) {
    await Promise.all(versions.slice(i, i + 5).map(version => {
      const path = '/releases/' + version + '/';
      return check(host + path + '?sala=ABCDE', path + 'index.html', true);
    }));
  }
}
console.log('Verified public pages, map links and', versions.length, 'archived games on', production ? 'both production hosts' : base);
