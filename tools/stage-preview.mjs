import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PRESET_COAST_SHAPES } from '../js/ui/coastArt.js';

const [sourceArg, destinationArg] = process.argv.slice(2);
if (!/^[0-9a-f]{7,40}$/.test(sourceArg ?? '') || !destinationArg) {
  throw new Error('Usage: node tools/stage-preview.mjs <source commit SHA> <deployment directory>');
}

const git = (args, options) => execFileSync('git', args, { maxBuffer: 32 * 1024 * 1024, ...options });
const root = git(['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const source = git(['rev-parse', '--verify', sourceArg + '^{commit}'], { encoding: 'utf8' }).trim();
const destination = resolve(destinationArg);
if (destination === root || destination.startsWith(root + '/')) {
  throw new Error('The deployment directory must be outside the private checkout.');
}

const resourceTypes = ['wood', 'brick', 'sheep', 'wheat', 'ore'];
const terrainTypes = [...resourceTypes, 'desert'];
const allowed = [
  'index.html',
  'assets/home-wood-table.webp',
  'assets/themes/audio',
  'assets/themes/tabletop/development',
  ...terrainTypes.flatMap(resource => ['natural', 'soft'].map(edge => `assets/themes/tabletop/${resource}-edge-${edge}.webp`)),
  'assets/openhexes-mark.svg',
  ...git(['ls-tree', '-r', '--name-only', source, '--', 'js', 'css'], { encoding: 'utf8' })
    .trim().split('\n').filter(file => /^(?:css\/.+\.css|js\/.+\.js)$/.test(file)),
  ...['competitive', 'atlas', 'hybrid', 'gouache', 'moonlit'].flatMap(theme =>
    [...terrainTypes, 'sea'].map(asset => `assets/themes/${theme}/${asset}.webp`)),
  ...['atlas', 'gouache'].map(theme => `assets/themes/${theme}/surface.webp`),
  ...[...terrainTypes, 'sea-panorama', 'classic-coast', 'road-grain'].map(asset => `assets/themes/tabletop/${asset}.webp`),
  ...['tabletop', 'atlas', 'hybrid', 'gouache', 'moonlit'].flatMap(theme =>
    ['port-boat', 'port-landing'].map(asset => `assets/themes/${theme}/${asset}.webp`)),
  ...PRESET_COAST_SHAPES.filter(shape => shape !== 'classic').map(shape => `assets/themes/tabletop/coasts/${shape}.webp`),
  ...PRESET_COAST_SHAPES.map(shape => `assets/themes/atlas/coasts/${shape}.webp`),
  'assets/themes/atlas/chart-sea.webp',
  ...['city', 'settlement'].flatMap(kind =>
    ['red', 'blue', 'orange', 'white', 'green', 'purple', 'teal', 'brown'].map(shade =>
      `assets/themes/tabletop/buildings/${kind}-${shade}.webp`)),
  ...[2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 'unknown'].map(number => `assets/themes/tabletop/numbers/${number}.webp`),
  ...resourceTypes.map(asset => `assets/themes/tabletop/cards/${asset}.webp`),
  ...resourceTypes.map(asset => `assets/themes/tabletop/icons/${asset}.webp`),
  'assets/themes/tabletop/victory-point.png',
  ...[...resourceTypes, 'dev'].map(asset => `assets/themes/resources/${asset}.webp`),
  ...['hand', 'road', 'knight', 'settlement', 'city'].map(asset => `assets/themes/tabletop/icons/${asset}.webp`),
  ...resourceTypes.map(asset => `assets/icons/${asset}_32.png`),
];

const releases = join(destination, 'releases');
const release = join(releases, source);
if (existsSync(release)) throw new Error('That release already exists. Published directories are immutable.');
mkdirSync(releases, { recursive: true });
const staging = mkdtempSync(join(releases, '.stage-'));

try {
  const archive = git(['archive', source, '--', ...allowed]);
  execFileSync('tar', ['-xf', '-', '-C', staging], { input: archive });

  const html = readFileSync(join(staging, 'index.html'), 'utf8');
  if (!html.includes('<meta charset="utf-8">')) {
    throw new Error('Could not add release metadata to the game page.');
  }
  const tag = `<meta name="openhexes-source" content="${source}">`;
  writeFileSync(join(staging, 'index.html'), html
    .replace('<meta charset="utf-8">', '<meta charset="utf-8">\n  ' + tag));

  // The deployment only contains clients. Never publish a provider API key.
  for (const file of allowed.filter(name => name.endsWith('.js'))) {
    const script = readFileSync(join(staging, file), 'utf8');
    if (/rtc\.live\.cloudflare\.com|TURN_KEY_API_TOKEN|METERED_KEY\s*=\s*['"][^'"]/.test(script)) {
      throw new Error('Review server credentials before publishing ' + file);
    }
  }

  const license = git(['show', source + ':LICENSE']);
  const ionicons = git(['show', source + ':assets/themes/competitive/controls/LICENSE']);
  mkdirSync(join(destination, 'licenses'), { recursive: true });
  writeFileSync(join(destination, 'LICENSE'), license);
  writeFileSync(join(destination, 'licenses/Ionicons.txt'), ionicons);
  // Keep App Store listing links stable across immutable game versions.
  for (const path of ['privacy/index.html', 'support/index.html', 'support/pages.css',
    'support/contact.js', 'assets/openhexes-mark.svg', 'assets/home-wood-table.webp']) {
    mkdirSync(join(destination, path.split('/')[0]), { recursive: true });
    writeFileSync(join(destination, path), git(['show', source + ':' + path]));
  }
  writeFileSync(join(destination, '.nojekyll'), '');
  renameSync(staging, release);

  // Keep invites in their release directory while the root takes new visitors to the latest release.
  const entry = `./releases/${source}/`;
  writeFileSync(join(destination, 'index.html'), `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  ${tag}
  <title>openhexes</title>
  <script>
    const release = new URL('${entry}', location.href);
    release.search = location.search;
    release.hash = location.hash;
    location.replace(release);
  </script>
</head>
<body><a href="${entry}">Open openhexes</a></body>
</html>
`);
  console.log(`Staged source ${source} in ${release}`);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
