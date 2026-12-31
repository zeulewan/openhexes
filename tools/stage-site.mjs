// Add the public pages to a staged website without touching a game or APK.
// The immutable game directory, not the checkout's HEAD, selects the client.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SHAPES, hexCenter } from '../js/engine/board.js';
import { mapLink } from '../js/ui/mapLibrary.js';
import { origin, pages as publicPaths, publicPage } from './public-pages.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));
const read = file => readFileSync(join(repo, 'website', file), 'utf8');
const site = origin + '/';
if (process.argv.length !== 3) throw Error('Usage: node tools/stage-site.mjs <staged website directory>');
const dir = realpathSync(process.argv[2]);
if ((dir + sep).startsWith(repo)) throw Error('Stage the website outside the checkout.');
const staged = path => readFileSync(join(dir, path), 'utf8');
const source = staged('index.html').match(/name="openhexes-source" content="([a-f0-9]{40})"/)?.[1];
if (!source) throw Error('No staged game revision found.');
const release = '/releases/' + source + '/';
const client = staged(release + 'index.html');
if (!client.includes('name="openhexes-source" content="' + source + '"') ||
    !client.includes('src="js/main.js"') || !existsSync(join(dir, release, 'js/main.js'))) {
  throw Error('Invalid game entry point.');
}

function put(file, data) {
  const target = join(dir, file);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, data);
}

// Keep the release fonts, style order, themes and provenance. Do not set a
// document-wide <base> since board SVGs reference local fragments by ID.
const head = client.match(/<head>([\s\S]+?)<\/head>/)[1].trim()
  .replace(/<title>.*?<\/title>\s*/, '')
  .replace(/<meta name="description"[^>]*>\s*/, '')
  .replace('href="assets/', 'href="/assets/')
  .replaceAll('href="css/', 'href="' + release + 'css/');
const digest = file => createHash('sha256').update(read(file)).digest('hex').slice(0, 12);
const home = read('home.html').replace('{{GAME_HEAD}}', head).replaceAll('{{RELEASE}}', release)
  .replaceAll('{{CSS_HASH}}', digest('home.css')).replaceAll('{{JS_HASH}}', digest('home.js'));

// Each diagram and its editable link use the same axial coordinates.
function boardLink(shape) {
  const { name, gen } = SHAPES[shape];
  const tiles = gen().map(([q, r]) => ({ q, r }));
  const href = mapLink({ name, tiles }, release);
  const cells = tiles.map(({ q, r }) => {
    const { x, y } = hexCenter(q, r);
    return 'M' + x.toFixed(2) + ' ' + (y - .9).toFixed(2) + 'l.78 .45v.9l-.78 .45-.78-.45v-.9Z';
  }).join('');
  const svg = '<svg aria-hidden="true" viewBox="-6.5 -5.7 13 11.4"><path d="' + cells + '"/></svg>';
  return '<a class="board" href="' + href + '">' + svg + '<strong>' + name + '</strong><span>' +
    tiles.length + ' tiles</span></a>';
}

const boards = ['classic', 'ring', 'kingdoms'].map(boardLink).join('\n');
put('guide/index.html', publicPage('/guide/', read('guide/index.html').replace('{{BOARD_LINKS}}', boards), release));
for (const file of ['guide/guide.css', 'home.css', 'home.js', 'robots.txt']) put(file, read(file));
put('404.html', publicPage('/404.html', read('404.html'), release));
// Apple's original badge is served locally, unchanged from developer.apple.com/assets/elements/badges/.
for (const badge of ['download-on-the-app-store', 'download-testflight', 'download-android-apk']) {
  const file = 'assets/' + badge + '.svg';
  put(file, read(file));
}
put('assets/classic-tabletop.jpg', readFileSync(join(repo, 'docs/images/classic-tabletop.jpg')));
// The competitive board uses document-relative port icons before entering a room.
for (const name of ['wood', 'brick', 'sheep', 'wheat', 'ore']) {
  const icon = 'assets/icons/' + name + '_32.png';
  put(icon, readFileSync(join(dir, release, icon)));
}

const pages = {
  'privacy/': 'How OpenHexes handles guest play, account data, room codes and optional anonymous statistics.',
  'support/': 'Get help joining or reconnecting to an OpenHexes room, managing your account or contacting the developer.',
};
for (const [path, description] of Object.entries(pages)) {
  // Preserve the privacy text of the selected game, including new app policies.
  const page = staged(path + 'index.html')
    .replace(/(?:In a browser or on Android|On the web or Android), open Personal settings\./,
      'On the website, select your username at the top of the home page. On Android, open Personal settings.')
    .replace('<small>Updated December 19, 2026</small>', '<small>Updated December 30, 2026</small>')
    .replace('<h2>Optional anonymous game statistics</h2>', `<h2>Browser games</h2>
  <p>The current homepage uses automatic server totals for online games. It sends no extra activity reports and stores no play history for analytics. Local games and bot demonstrations opened from this menu don’t contribute to server totals.</p>
  <h2>Optional reports in apps and older game links</h2>`)
    .replace('Starting in version 1.1.0, you can help us understand how often people play and which modes and maps they use.', 'Some versions of the app and older game links offer separate device reports.')
    .replace('Personal settings on the web and Android.', 'Personal settings on Android or in older browser versions that offer this setting.');
  const metadata = '<link rel="canonical" href="' + site + path + '">\n  <meta name="description" content="' + description + '">';
  const html = page.replace(/\s*<link rel="canonical"[^>]*>|\s*<meta name="description"[^>]*>/g, '')
    .replace('</title>', '</title>\n  ' + metadata);
  put(path + 'index.html', publicPage('/' + path, html, release));
}

const locations = publicPaths.map(path => '  <url><loc>' + origin + path + '</loc></url>');
put('sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  locations.join('\n') + '\n</urlset>\n');
const previous = existsSync(join(dir, '_headers')) ? staged('_headers') : '';
const headers = read('headers.txt');
if (!previous.includes(headers)) put('_headers', previous.trimEnd() + '\n\n' + headers);
put('index.html', publicPage('/', home, release));
console.log('Staged public pages for ' + source);
