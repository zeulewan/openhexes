import { execFileSync } from 'node:child_process';

// Read the same revision as the game assets, even when staging an older commit.
export function releaseVersion(commit) {
  const project = execFileSync('git', ['show', commit + ':ios/OpenHexes.xcodeproj/project.pbxproj'], { encoding: 'utf8' });
  const versions = new Set([...project.matchAll(/^\s*MARKETING_VERSION = (.+);$/gm)].map(m => m[1]));
  const [version] = versions;
  if (versions.size !== 1 || !/^\d+\.\d+(?:\.\d+)?$/.test(version)) throw new Error('Expected one shared app version.');
  return version;
}
