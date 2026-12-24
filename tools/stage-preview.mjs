import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { releaseVersion } from './release-version.mjs';
import { PRESET_COAST_SHAPES } from '../js/ui/coastArt.js';

const [sourceArg, destinationArg, option] = process.argv.slice(2);
if (!/^[0-9a-f]{7,40}$/.test(sourceArg ?? '') || !destinationArg || (option && option !== '--with-android')) {
  throw new Error('Usage: node tools/stage-preview.mjs <source commit SHA> <deployment directory> [--with-android]');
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

function stageAndroid() {
  // Only publish the signed package for this exact game release.
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (!sdk) throw new Error('Set ANDROID_HOME to verify the release APK.');
  const tools = join(sdk, 'build-tools/36.0.0');
  const apk = join(root, 'android/build/OpenHexes-release.apk');
  const signing = execFileSync(join(tools, 'apksigner'), ['verify', '--print-certs', apk], { encoding: 'utf8' });
  const cert = '1d0bcd53e2993979331d20fbfe70c0aedf46160b0a5aafd58e6d9e97d8eadbf4';
  if (!signing.includes('Signer #1 certificate SHA-256 digest: ' + cert)) throw new Error('Wrong Android signing certificate.');
  const version = releaseVersion(source);
  const metadata = execFileSync(join(tools, 'aapt2'), ['dump', 'badging', apk], { encoding: 'utf8' });
  const html = execFileSync('unzip', ['-p', apk, 'assets/game/index.html'], { encoding: 'utf8' });
  if (!metadata.startsWith("package: name='com.openhexes.android'") || metadata.includes('application-debuggable')
      || !metadata.split('\n', 1)[0].includes("versionName='" + version + "'")
      || !html.includes('name="openhexes-source" content="' + source + '"')) throw new Error('Mismatched Android build.');
  const directory = join(destination, 'downloads');
  mkdirSync(directory, { recursive: true });
  const bytes = readFileSync(apk);
  const hash = createHash('sha256').update(bytes).digest('hex');
  const pinned = join(directory, 'v' + version);
  if (existsSync(pinned)) throw new Error('This Android version has already been staged.');
  mkdirSync(pinned);
  for (const folder of [pinned, directory]) {
    writeFileSync(join(folder, 'OpenHexes.apk'), bytes);
    writeFileSync(join(folder, 'OpenHexes.apk.sha256'), hash + '  OpenHexes.apk\n');
  }
  writeFileSync(join(destination, '_headers'), '/downloads/*\n  Cache-Control: no-cache\n' +
    '/downloads/OpenHexes.apk\n  Content-Type: application/vnd.android.package-archive\n' +
    '  Content-Disposition: attachment; filename="OpenHexes.apk"\n  X-Content-Type-Options: nosniff\n');
}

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
  if (option === '--with-android') stageAndroid();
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
