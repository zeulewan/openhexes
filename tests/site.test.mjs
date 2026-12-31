import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import test from 'node:test';
import { SHAPES } from '../js/engine/board.js';
import { defaultConfig } from '../js/engine/config.js';
import { createGame, setupError } from '../js/engine/game.js';
import { LANGS } from '../js/i18n.js';
import { deviceLanguages } from '../js/i18n/device.js';
import { decodeMap } from '../js/ui/mapLibrary.js';
import { publicPage } from '../tools/public-pages.mjs';

const cwd = new URL('../', import.meta.url);
const base = 'https://openhexes.com/';

function snapshot(directory) {
  const files = readdirSync(directory, { recursive: true, withFileTypes: true });
  return Object.fromEntries(files.filter(file => file.isFile()).map(file => {
    const path = join(file.parentPath, file.name);
    return [relative(directory, path), createHash('sha256').update(readFileSync(path)).digest('hex')];
  }));
}

test('stage the public site over an existing game release', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'openhexes-site-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const read = path => readFileSync(join(dir, path), 'utf8');
  const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
  const release = '/releases/' + sha + '/';
  execFileSync(process.execPath, ['tools/stage-preview.mjs', sha, dir], { cwd });

  // Include an old invitation and an APK without requiring the Android signing key in CI.
  const old = join(dir, 'releases', 'a'.repeat(40));
  mkdirSync(old);
  writeFileSync(join(old, 'index.html'), '<title>Earlier release</title>');
  mkdirSync(join(dir, 'downloads'));
  writeFileSync(join(dir, 'downloads/OpenHexes.apk'), Buffer.from([0, 255, 128]));
  const downloadHeaders = '/downloads/OpenHexes.apk\n  Content-Disposition: attachment; filename="OpenHexes.apk"\n';
  writeFileSync(join(dir, '_headers'), downloadHeaders);
  const archives = snapshot(join(dir, 'releases'));
  const downloads = snapshot(join(dir, 'downloads'));
  const stage = () => execFileSync(process.execPath, ['tools/stage-site.mjs', dir], { cwd });
  stage();

  await t.test('the canonical homepage loads the pinned game in place and links to the guide', () => {
    const home = read('index.html');
    assert.doesNotMatch(home, /location\.replace\s*\(/);
    assert.match(home, /<link\b(?=[^>]*rel="canonical")[^>]*href="https:\/\/openhexes\.com\/"/);
    assert.ok(home.includes('src="' + release + 'js/main.js"'));
    assert.ok(home.includes('href="' + release + 'css/style.css"'));
    assert.match(home, /<a\b[^>]*href="(?:https:\/\/openhexes\.com)?\/guide\/"/);
    const schemas = [...home.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs)]
      .flatMap(([, json]) => {
        const data = JSON.parse(json);
        return data['@graph'] ?? data;
      });
    assert.ok(schemas.some(item => item['@type'] === 'WebSite' && item.url === base));
  });

  await t.test('the loading screen and game share one high priority wood image', () => {
    const html = read('index.html');
    const wood = release + 'assets/home-wood-table.webp';
    const preload = html.match(/<link rel="preload" as="image"[^>]+>/g);
    assert.equal(preload.length, 1);
    assert.ok(preload[0].includes('href="' + wood + '"'));
    assert.ok(preload[0].includes('fetchpriority="high"'));
    assert.ok(html.indexOf(preload[0]) < html.indexOf('<script type="module"'));
    assert.ok(html.includes("--wood: url('" + wood + "')"));
    assert.ok(readFileSync(join(dir, wood)).length);
  });

  await t.test('the web menu keeps server counts and skips the archived device reporter', () => {
    const html = read('index.html');
    const map = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
    assert.ok(map && map.index < html.indexOf('<script type="module"'));
    const { imports } = JSON.parse(map[1]);
    assert.equal(imports['game/'], release + 'js/');
    const menu = imports[release + 'js/ui/usageControls.js'];
    assert.match(menu, /^\/home\.js\?v=[0-9a-f]{12}$/);
    assert.ok(html.includes('src="' + menu + '"'));
    assert.ok(!html.includes('{{'));
    assert.doesNotMatch(read('home.js'), /usageConsent|lastPlayBucket|api\/usage/);
    assert.match(read('privacy/index.html'), /automatic server totals|Online game counts/);
  });

  await t.test('one canonical per page and public navigation uses the same origin', () => {
    for (const path of ['', 'privacy/', 'support/', 'guide/']) {
      const html = read(path + 'index.html');
      assert.deepEqual(html.match(/<link\b[^>]*rel="canonical"[^>]*>/g),
        ['<link rel="canonical" href="' + base + path + '">']);
      assert.doesNotMatch(html, /<meta name="robots"[^>]*noindex/i);
      assert.doesNotMatch(html, /location\.replace\s*\(/);
      assert.match(html, /<a\b[^>]*href="https:\/\/openhexes\.com\//);
      assert.doesNotMatch(html, /<a\b[^>]*href="\/(?:privacy\/|support\/|guide\/)?[?#"]/);
    }
    assert.ok(read('privacy/index.html').includes('href="' + base + 'support/?topic=privacy"'));
    assert.ok(read('support/index.html').includes('action="/api/account/support"'));
    assert.ok(read('support/index.html').includes('href="https://www.openhexes.com' + release + '"'));
    assert.ok(read('404.html').includes('href="' + base + '"'));
    assert.throws(() => publicPage('/', read('index.html') + '<link rel="canonical" href="/bad">', release));
    assert.throws(() => publicPage('/', '<title>Missing</title>', release));
  });

  await t.test('the homepage keeps its tagline and reserves resource links for Settings', () => {
    const home = read('index.html');
    const menu = home.match(/<main id="loading"[^>]*>([\s\S]*?)<\/main>/)[1];
    assert.match(menu.replaceAll(/<[^>]+>/g, ''), /Fully free and open source · Online board game for 2–8 players/);
    assert.match(menu, /id="downloads"/);
    assert.doesNotMatch(menu, /site-links/);
    const resources = home.match(/<template id="settings-links">([\s\S]*?)<\/template>/)[1];
    for (const path of ['guide/', 'privacy/', 'support/']) {
      assert.ok(resources.includes(path));
    }
    assert.equal(home.match(/<a\b/g).length, resources.match(/<a\b/g).length + 2);
  });

  await t.test('the staged homepage includes every menu language without a translation download', t => {
    const original = globalThis.Translator;
    globalThis.Translator = { create: () => assert.fail('The menu must work offline') };
    t.after(() => {
      if (original === undefined) delete globalThis.Translator;
      else globalThis.Translator = original;
    });
    const languages = [...LANGS, ...deviceLanguages()].map(language => language.id);
    const copy = JSON.parse(read('home.js').match(/const homeCopy = (\{[\s\S]*?\n\});/)[1]);
    assert.deepEqual(Object.keys(copy).sort(), languages.sort());
    assert.equal(new Set(Object.values(copy).map(entry => entry.name)).size, languages.length);
    for (const [id, entry] of Object.entries(copy)) {
      assert.deepEqual(Object.keys(entry).sort(), Object.keys(copy.en).sort(), id);
      for (const [key, value] of Object.entries(entry)) {
        assert.ok(value.trim(), id + '.' + key);
        assert.deepEqual(value.match(/\{\w+\}/g), copy.en[key].match(/\{\w+\}/g), id + '.' + key);
      }
      assert.match(entry.rule, /\{max\}.*8.*128/, id);
      assert.match(entry.store, /TestFlight/, id);
      assert.doesNotMatch(entry.store, /App Store/i, id);
      assert.ok(entry.apk.includes('APK') && entry.apk.includes('Android'), id);
      assert.notEqual(entry.show, entry.hide, id);
      if (id !== 'en') {
        for (const key of ['free', 'players', 'fallback', 'rule', 'recovery', 'developer']) {
          assert.notEqual(entry[key], copy.en[key], id + '.' + key);
        }
      }
    }
    const html = read('index.html');
    for (const key of ['free', 'players', 'guide', 'support', 'privacy', 'store', 'apk']) {
      assert.ok(html.includes(copy.en[key]), key);
    }
  });

  await t.test('the public TestFlight invite precedes the direct Android APK download', () => {
    const home = read('index.html');
    const apple = '/assets/download-testflight.svg';
    const android = '/assets/download-android-apk.svg';
    const badges = [...home.matchAll(/<a\b([^>]*)>\s*<img\b([^>]*)>/g)]
      .filter(([, , image]) => image.includes('/assets/download-'));
    assert.deepEqual(badges.map(([, , image]) => image.match(/\ssrc="([^"]+)"/)[1]), [apple, android]);
    const [[, storeLink, storeBadge], [, apkLink, apkBadge]] = badges;
    assert.ok(storeLink.includes('href="https://testflight.apple.com/join/GbHW2uUx"'));
    assert.match(storeLink, /\srel="noopener"/);
    assert.match(storeBadge, /\salt="Join the beta on TestFlight"/);
    assert.match(read(apple), /<text\b[^>]*>TestFlight<\/text>/);
    assert.doesNotMatch(home, /apps\.apple\.com|download-on-the-app-store/);
    // Keep the previously published App Store asset intact for cached pages.
    assert.equal(createHash('sha256').update(readFileSync(join(dir, '/assets/download-on-the-app-store.svg'))).digest('hex'),
      'a26fc5b38380272c92e9019a2eb8b45542a66814b3e2b203772db8904b9fb99f');
    assert.match(apkLink, /\shref="\/downloads\/OpenHexes\.apk"/);
    assert.match(apkLink, /\sdownload(?:="OpenHexes\.apk")?(?:\s|$)/);
    assert.match(apkBadge, /\salt="[^"]*Android[^"]*APK[^"]*"/i);
    assert.match(read(android), /<svg\b/);
    assert.doesNotMatch(home + read('home.js') + read(android), /play\.google\.com|google[- ]?play|play[- ]?store/i);
  });

  await t.test('guide links open three distinct playable boards in the map editor', () => {
    const guide = read('guide/index.html');
    assert.match(guide, /<link\b(?=[^>]*rel="canonical")[^>]*href="https:\/\/openhexes\.com\/guide\/"/);
    const copy = guide.match(/<main\b[^>]*>(.*?)<\/main>/s)[1].replaceAll(/<[^>]+>/g, '');
    for (const name of ['CATAN', 'Colonist.io', 'Katanittes']) assert.ok(copy.includes(name), name);
    const links = [...guide.matchAll(/<a\b[^>]*href="([^"]*\?mapa=[^"]+)"/g)];
    assert.equal(links.length, 3);
    const boards = links.map(([, href]) => {
      const url = new URL(href, base + 'guide/');
      assert.equal(url.origin + '/', base);
      assert.ok(url.pathname === '/' || url.pathname === release);
      const board = decodeMap(url.searchParams.get('mapa'));
      const cfg = defaultConfig();
      Object.assign(cfg.map, { shape: 'custom', custom: board });
      assert.equal(setupError(createGame(cfg)), null);
      return board;
    });
    for (const shape of [SHAPES.classic, SHAPES.ring, SHAPES.kingdoms]) {
      const board = boards.find(map => map.name === shape.name);
      assert.ok(board, shape.name);
      assert.deepEqual(new Set(board.tiles.map(({ q, r }) => [q, r])), new Set(shape.gen()));
    }
  });

  await t.test('only public pages are in the sitemap and archives can be crawled for noindex', () => {
    const locations = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => url);
    assert.deepEqual(locations.sort(), ['', 'guide/', 'privacy/', 'support/'].map(path => base + path));
    const robots = read('robots.txt');
    assert.match(robots, /^Sitemap:\s*https:\/\/openhexes\.com\/sitemap\.xml\s*$/im);
    assert.doesNotMatch(robots, /^Disallow:\s*\/(?:releases\S*|\*?)\s*$/im);
    assert.ok(read('404.html').trim());
    const headers = read('_headers');
    assert.ok(headers.includes(downloadHeaders));
    assert.ok(headers.includes('https://openhexes.pages.dev/*\n  X-Robots-Tag: noindex'));
    assert.match(headers, /^\/releases\/\*\n(?:[ \t]+.+\n)*[ \t]+X-Robots-Tag:\s*noindex\b/im);
  });

  await t.test('restaging is repeatable and leaves every archived entry and download intact', () => {
    assert.deepEqual(snapshot(join(dir, 'releases')), archives);
    assert.deepEqual(snapshot(join(dir, 'downloads')), downloads);
    const staged = snapshot(dir);
    stage();
    assert.deepEqual(snapshot(dir), staged);
  });
});
