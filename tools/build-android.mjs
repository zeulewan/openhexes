// Build a self-contained APK using the Android SDK and JDK. Bundle the exact
// versioned web client so copied room and map links also work in a browser.
import { execFileSync } from 'node:child_process';
import { androidRelease } from './release-version.mjs';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
if (!sdk) throw new Error('Set ANDROID_HOME to your Android SDK directory.');
const tools = join(sdk, 'build-tools/36.0.0');
const api = join(sdk, 'platforms/android-36/android.jar');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const run = (exe, ...args) => execFileSync(exe, args, { stdio: 'inherit' });
const android = (exe, ...args) => run(join(tools, exe), ...args);
const [mode, revision, ...extra] = process.argv.slice(2);
const unsigned = mode === '--unsigned';
const release = unsigned || mode === '--release';
if ((mode && !release) || extra.length || (revision !== undefined && (!release || !/^[a-f0-9]{40}$/.test(revision)))) {
  throw new Error('Usage: node tools/build-android.mjs [--unsigned|--release [game-commit]]');
}
// Packaging-only changes can follow a release. Keep invitation URLs and
// version codes pinned to the published game, never to a metadata commit.
const commit = revision ?? git('rev-parse', 'HEAD');
if (revision) {
  git('merge-base', '--is-ancestor', revision, 'HEAD');
  git('diff', '--quiet', revision, '--', 'index.html', 'assets', 'js', 'css', 'android/src', 'android/res',
    'android/AndroidManifest.xml', 'LICENSE', 'tools/stage-preview.mjs', 'android/release.json');
}
const { version: appVersion, versionCode } = androidRelease(commit);
const stamp = git('show', '-s', '--format=%ct', commit);
const out = join(root, 'android/build');
const work = mkdtempSync(join(tmpdir(), 'openhexes-android-'));
const apk = join(out, unsigned ? 'OpenHexes-unsigned.apk' : release ? 'OpenHexes-release.apk' : 'OpenHexes.apk');

function signingKey() {
  if (release) {
    const { OPENHEXES_KEYSTORE: file, OPENHEXES_STORE_PASSWORD: password } = process.env;
    if (!file || !password) throw new Error('Set OPENHEXES_KEYSTORE and OPENHEXES_STORE_PASSWORD for release signing.');
    return ['--ks', file, '--ks-key-alias', 'openhexes', '--ks-pass', 'env:OPENHEXES_STORE_PASSWORD'];
  }
  const dir = join(homedir(), '.android');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'debug.keystore');
  if (!existsSync(file)) {
    run('keytool', '-genkeypair', '-keystore', file, '-storepass', 'android', '-keypass', 'android',
      '-alias', 'androiddebugkey', '-keyalg', 'RSA', '-validity', '10000', '-dname', 'CN=Android Debug');
  }
  return ['--ks', file, '--ks-pass', 'pass:android', '--ks-key-alias', 'androiddebugkey'];
}

function bundleAndroidAssets(game) {
  const vendor = join(game, 'vendor');
  mkdirSync(join(vendor, 'files'), { recursive: true });
  const styles = [];
  for (const [pkg, files] of [['@fontsource-variable/dm-sans', ['wght.css']], ['@fontsource/spectral', ['600.css', '700.css']]]) {
    const dir = join(root, 'node_modules', pkg);
    copyFileSync(join(dir, 'LICENSE'), join(vendor, pkg.split('/')[1] + '-LICENSE.txt'));
    for (const file of files) {
      const css = readFileSync(join(dir, file), 'utf8').replaceAll('DM Sans Variable', 'DM Sans');
      for (const [, path] of css.matchAll(/url\(\.\/(files\/[\w-]+\.woff2?)\)/g)) {
        copyFileSync(join(dir, path), join(vendor, path));
      }
      styles.push(css);
    }
  }
  writeFileSync(join(vendor, 'fonts.css'), styles.join('\n'));
  copyFileSync('node_modules/peerjs/dist/peerjs.min.js', join(vendor, 'peerjs.min.js'));
  copyFileSync('node_modules/peerjs/LICENSE', join(vendor, 'peerjs-LICENSE.txt'));
  copyFileSync('LICENSE', join(vendor, 'OpenHexes-LICENSE.txt'));

  // The shared menu and networking code use this marker only in the installed app.
  const entry = join(game, 'index.html');
  const html = readFileSync(entry, 'utf8')
    .replace('<html ', '<html data-android-app ')
    .replace(/^.*href="https:\/\/fonts\.(googleapis|gstatic)\.com[^"]*".*\n/gm, '')
    .replace('</head>', '  <link rel="stylesheet" href="vendor/fonts.css">\n</head>');
  if (!html.includes('data-android-app') || !html.includes('vendor/fonts.css')) throw new Error('Invalid Android entry page');
  writeFileSync(entry, html);
}

try {
  const key = unsigned ? null : signingKey();
  mkdirSync(out, { recursive: true });
  const assets = join(work, 'assets');
  mkdirSync(assets);
  run(process.execPath, 'tools/stage-preview.mjs', commit, join(work, 'site'));
  renameSync(join(work, 'site/releases', commit), join(assets, 'game'));
  bundleAndroidAssets(join(assets, 'game'));
  const version = join(work, 'Release.java');
  writeFileSync(version, 'package com.openhexes.android; final class Release { static final String COMMIT = "' + commit + '"; }\n');
  const manifest = join(work, 'AndroidManifest.xml');
  writeFileSync(manifest, readFileSync('android/AndroidManifest.xml', 'utf8').replace('/COMMIT/', '/' + commit + '/'));
  const classes = join(work, 'classes');
  const jar = join(work, 'code.jar');
  const raw = join(work, 'package.apk');
  const aligned = join(work, 'aligned.apk');
  const res = join(work, 'res.zip');
  const generated = join(work, 'generated');
  android('aapt2', 'compile', '--dir', 'android/res', '-o', res);
  android('aapt2', 'link', '-I', api, '--manifest', manifest, '--java', generated,
    '--version-code', String(versionCode), '--version-name', release ? appVersion : appVersion + '-' + commit.slice(0, 7),
    ...(release ? [] : ['--debug-mode']), '-A', assets, '-o', raw, res);
  run('javac', '--release', '17', '-classpath', api, '-d', classes, version,
    join(generated, 'com/openhexes/android/R.java'), 'android/src/com/openhexes/android/MainActivity.java');
  run('jar', '--create', '--file', jar, '-C', classes, '.');
  android('d8', '--lib', api, '--min-api', '26', '--output', work, jar);
  // Avoid storing the builder's clock, file mode, UID and GID in the APK.
  const dex = join(work, 'classes.dex');
  chmodSync(dex, 0o644);
  utimesSync(dex, Number(stamp), Number(stamp));
  process.env.TZ = 'UTC';
  run('zip', '-Xqj', raw, dex);
  android('zipalign', '-f', '4', raw, aligned);
  if (unsigned) {
    copyFileSync(aligned, apk);
  } else {
    android('apksigner', 'sign', ...key, '--alignment-preserved', 'true', '--out', apk, aligned);
    android('apksigner', 'verify', '--verbose', apk);
  }
  console.log('Created ' + (unsigned ? 'unsigned' : release ? 'release' : 'debug') + ' APK at ' + apk);
} finally {
  rmSync(work, { recursive: true, force: true });
}
