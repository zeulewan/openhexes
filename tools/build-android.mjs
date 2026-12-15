// Build a self-contained APK using the Android SDK and JDK. Bundle the exact
// versioned web client so copied room and map links also work in a browser.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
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
const commit = git('rev-parse', 'HEAD');
const stamp = git('show', '-s', '--format=%ct', commit);
const out = join(root, 'android/build');
const work = mkdtempSync(join(tmpdir(), 'openhexes-android-'));
const apk = join(out, 'OpenHexes.apk');
const release = process.argv.includes('--release');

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

try {
  const key = signingKey();
  mkdirSync(out, { recursive: true });
  const assets = join(work, 'assets');
  mkdirSync(assets);
  run(process.execPath, 'tools/stage-preview.mjs', commit, join(work, 'site'));
  renameSync(join(work, 'site/releases', commit), join(assets, 'game'));
  const version = join(work, 'Release.java');
  writeFileSync(version, 'package com.openhexes.android; final class Release { static final String COMMIT = "' + commit + '"; }\n');
  const manifest = join(work, 'AndroidManifest.xml');
  writeFileSync(manifest, readFileSync('android/AndroidManifest.xml', 'utf8').replace('/COMMIT/', '/' + commit + '/'));
  const classes = join(work, 'classes');
  const jar = join(work, 'code.jar');
  const raw = join(work, 'package.apk');
  const aligned = join(work, 'aligned.apk');
  const res = join(work, 'res.zip');
  run('javac', '--release', '17', '-classpath', api, '-d', classes, version,
    'android/src/com/openhexes/android/MainActivity.java');
  run('jar', '--create', '--file', jar, '-C', classes, '.');
  android('d8', '--lib', api, '--min-api', '26', '--output', work, jar);
  android('aapt2', 'compile', '--dir', 'android/res', '-o', res);
  android('aapt2', 'link', '-I', api, '--manifest', manifest,
    '--version-code', stamp, '--version-name', '1.0-' + commit.slice(0, 7),
    ...(release ? [] : ['--debug-mode']), '-A', assets, '-o', raw, res);
  run('zip', '-qj', raw, join(work, 'classes.dex'));
  android('zipalign', '-f', '4', raw, aligned);
  android('apksigner', 'sign', ...key, '--out', apk, aligned);
  android('apksigner', 'verify', '--verbose', apk);
  console.log('Created ' + (release ? 'release' : 'debug') + ' APK at ' + apk);
} finally {
  rmSync(work, { recursive: true, force: true });
}
