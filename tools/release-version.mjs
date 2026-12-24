import { execFileSync } from 'node:child_process';

// This maintenance release ships on web and Android while iPhone stays on its
// own review schedule. Its code sits between the 1.0.1 and staged 1.1.0 APKs.
export function androidRelease(commit) {
  const json = execFileSync('git', ['show', commit + ':android/release.json'], { encoding: 'utf8' });
  const { version, versionCode } = JSON.parse(json);
  if (!/^\d+\.\d+\.\d+$/.test(version) || !Number.isSafeInteger(versionCode)) throw new Error('Invalid Android version.');
  return { version, versionCode };
}

export const releaseVersion = commit => androidRelease(commit).version;
