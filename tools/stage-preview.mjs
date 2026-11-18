import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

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
  ...git(['ls-tree', '-r', '--name-only', source, '--', 'js', 'css'], { encoding: 'utf8' })
    .trim().split('\n').filter(file => /^(?:css\/.+\.css|js\/.+\.js)$/.test(file)),
  ...['competitive', 'atlas', 'hybrid', 'gouache', 'moonlit'].flatMap(theme =>
    [...terrainTypes, 'sea'].map(asset => `assets/themes/${theme}/${asset}.webp`)),
  ...['tabletop', 'atlas', 'gouache'].map(theme => `assets/themes/${theme}/surface.webp`),
  'assets/themes/tabletop/sea.webp',
  'assets/themes/tabletop/port-plaque.webp',
  'assets/themes/tabletop/road-piece.webp',
  ...terrainTypes.map(asset => `assets/themes/tabletop-public/${asset}.webp`),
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

  // The private Classic art has separate redistribution terms. Copy only approved originals.
  const themes = join(staging, 'assets/themes');
  const classic = join(themes, 'tabletop');
  for (const name of terrainTypes) {
    renameSync(join(themes, 'tabletop-public', name + '.webp'), join(classic, name + '.webp'));
  }
  rmSync(join(themes, 'tabletop-public'), { recursive: true });
  mkdirSync(join(classic, 'cards'));
  for (const name of resourceTypes) {
    const artwork = join(themes, 'resources', name + '.webp');
    copyFileSync(artwork, join(classic, 'cards', name + '.webp'));
    copyFileSync(artwork, join(classic, 'icons', name + '.webp'));
  }

  const html = readFileSync(join(staging, 'index.html'), 'utf8');
  if (!html.includes('<html lang=') || !html.includes('<meta charset="utf-8">')) {
    throw new Error('Could not mark the game page as a public preview.');
  }
  const tag = `<meta name="openhexes-source" content="${source}">`;
  writeFileSync(join(staging, 'index.html'), html
    .replace('<html lang=', '<html data-public-preview lang=')
    .replace('<meta charset="utf-8">', '<meta charset="utf-8">\n  ' + tag));

  const network = readFileSync(join(staging, 'js/net.js'), 'utf8');
  if (!['APP', 'KEY'].every(key => network.includes(`const METERED_${key} = '';`))) {
    throw new Error('Review TURN configuration before publishing this snapshot.');
  }

  const license = git(['show', source + ':LICENSE']);
  const ionicons = git(['show', source + ':assets/themes/competitive/controls/LICENSE']);
  mkdirSync(join(destination, 'licenses'), { recursive: true });
  writeFileSync(join(destination, 'LICENSE'), license);
  writeFileSync(join(destination, 'licenses/Ionicons.txt'), ionicons);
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
